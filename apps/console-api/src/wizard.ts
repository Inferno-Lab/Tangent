import { Body, Controller, Delete, Get, HttpCode, Inject, Injectable, Param, Post, Put, Query } from '@nestjs/common';
import { CORE_MODULES, DEFAULT_PLANS, catalogueName, closeModules, featureByKey, featureOn, moduleByKey, validateSettingsChanges, PRICE_CURRENCY } from '@tangent/config-engine';
import { fmtMoney, fmtNumber, BlueprintInput, PlanSave, RESERVED_SLUGS, SETTINGS_META, classSections, STEP_LABELS, WIZARD_STEPS, WizardPayload, WizardDraftSave, type BlueprintRow, type PlanRow, type ProvisionRunRow, type WizardDraftRow, type WizardReview, tx } from '@tangent/contracts';
import { newId } from '@tangent/db';
import { ApiError, ZodPipe, notFound } from '@tangent/nest-kit';
import { Db, Me, Needs, type ConsoleUser, type reg } from './core.js';
import { ENV, type Env } from './env.js';
import { adminUrlFor, driversFor } from './provisioning/drivers.js';
import { Blueprints, Provisioner } from './provisioning/provisioner.js';
import { Policy, SchoolTypes } from './policy.js';

@Injectable()
export class Wizard {
  constructor(
    private readonly db: Db,
    private readonly blueprints: Blueprints,
    private readonly provisioner: Provisioner,
    private readonly policy: Policy,
    private readonly types: SchoolTypes,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async plans(): Promise<PlanRow[]> {
    const { rows } = await this.db.pool.query<{ key: string; name: string; per_student_year: number; modules: string[]; features: Record<string, boolean>; limits: PlanRow['limits']; schools: string }>(
      'select p.*, (select count(*) from schools s where s.plan = p.key and s.deleted_at is null) schools from plans p order by per_student_year, name');
    return rows.map((r) => ({ key: r.key, name: r.name, perStudentYear: r.per_student_year, modules: r.modules, features: r.features ?? {}, limits: r.limits, schools: Number(r.schools) }));
  }

  /**
   * A plan is what a school starts from: changing one changes the price on the next invoices and what new schools get, never
   * the modules a school already has (those change on its own Plan and modules tab, reviewed).
   */
  async savePlan(me: ConsoleUser, key: string | null, body: PlanSave): Promise<PlanRow[]> {
    const unknown = body.modules.filter((m) => !moduleByKey(m));
    if (unknown.length) throw new ApiError('validation', tx('There is no module called {p0}.', { p0: unknown.join(', ') }));
    const modules = closeModules(body.modules).filter((m) => !CORE_MODULES.includes(m) || body.modules.includes(m));
    const was = key ? (await this.db.pool.query('select 1 from plans where key = $1', [key])).rowCount : 0;
    if (key && !was) throw notFound('That plan');
    if (!key && (await this.db.pool.query('select 1 from plans where key = $1', [body.key])).rowCount) {
      throw new ApiError('validation', 'A plan already has that key.', { fields: { key: 'A plan already has that key.' } });
    }
    await this.db.pool.query(
      `insert into plans (key, name, per_student_year, modules, features, limits) values ($1,$2,$3,$4,$5,$6)
       on conflict (key) do update set name = excluded.name, per_student_year = excluded.per_student_year, modules = excluded.modules, features = excluded.features, limits = excluded.limits`,
      [key ?? body.key, body.name, body.perStudentYear, JSON.stringify(modules), JSON.stringify(body.features), JSON.stringify(body.limits)]);
    await this.db.audit(me.email, key ? 'plan.changed' : 'plan.added', 'plan', key ?? body.key, { name: body.name, price: body.perStudentYear, modules: modules.length });
    return this.plans();
  }

  async removePlan(me: ConsoleUser, key: string): Promise<PlanRow[]> {
    const p = (await this.plans()).find((x) => x.key === key);
    if (!p) throw notFound('That plan');
    if (p.schools) throw new ApiError('conflict', tx('{schools} {p1} on {name}. Move them to another plan first.', { schools: p.schools, p1: p.schools === 1 ? 'school is' : 'schools are', name: p.name }));
    await this.db.pool.query('delete from plans where key = $1', [key]);
    await this.db.audit(me.email, 'plan.removed', 'plan', key, { name: p.name });
    return this.plans();
  }

  async ensurePlans(): Promise<void> {
    for (const p of DEFAULT_PLANS) {
      await this.db.pool.query('insert into plans (key, name, per_student_year, modules, features, limits) values ($1,$2,$3,$4,$5,$6) on conflict (key) do nothing', [p.key, p.name, p.perStudentYear, JSON.stringify(p.modules), JSON.stringify(p.features ?? {}), JSON.stringify(p.limits)]);
    }
  }

  private draftRow(r: { id: string; name: string; step: number; data: Record<string, unknown>; updated_by: string; updated_at: Date }): WizardDraftRow {
    return { id: r.id, name: r.name, step: r.step, data: r.data as WizardDraftRow['data'], updatedBy: r.updated_by, updatedAt: r.updated_at.toISOString() };
  }

  async drafts(): Promise<WizardDraftRow[]> {
    const { rows } = await this.db.pool.query('select * from wizard_drafts order by updated_at desc limit 50');
    return rows.map((r) => this.draftRow(r));
  }

  async draft(id: string): Promise<WizardDraftRow> {
    const { rows } = await this.db.pool.query('select * from wizard_drafts where id = $1', [id]);
    if (!rows[0]) throw notFound('That draft');
    return this.draftRow(rows[0]);
  }

  async saveDraft(user: string, id: string | null, body: WizardDraftSave): Promise<WizardDraftRow> {
    const data = body.data ?? {};
    const name = body.name?.trim() || (data.basics as { name?: string } | undefined)?.name || 'New school';
    if (!id) {
      const nid = newId('wzd');
      await this.db.pool.query('insert into wizard_drafts (id, name, step, data, updated_by) values ($1,$2,$3,$4,$5)', [nid, name, body.step ?? 0, JSON.stringify(data), user]);
      return this.draft(nid);
    }
    await this.draft(id);
    await this.db.pool.query('update wizard_drafts set name = $2, step = $3, data = $4, updated_by = $5, updated_at = now() where id = $1', [id, name, Math.max(0, Math.min(WIZARD_STEPS.length, body.step ?? 0)), JSON.stringify(data), user]);
    return this.draft(id);
  }

  async deleteDraft(id: string): Promise<void> {
    await this.db.pool.query('delete from wizard_drafts where id = $1', [id]);
  }

  /** A plain list of what Launch will do, and anything that would stop it. Nothing is created. */
  /** Whether a school's address name can be used: checked as soon as it is typed, not only at review. */
  async slug(value: string): Promise<{ free: boolean; problem: string }> {
    const v = value.trim().toLowerCase();
    if (!new RegExp((await this.policy.get()).naming.slugPattern).test(v)) return { free: false, problem: 'Use 4 to 32 lowercase letters, numbers or dashes, starting with a letter.' };
    if ((RESERVED_SLUGS as readonly string[]).includes(v)) return { free: false, problem: 'That address is reserved. Choose another.' };
    const taken = await this.db.pool.query('select 1 from schools where (slug = $1 or web_address = $1) and deleted_at is null', [v]);
    return taken.rowCount ? { free: false, problem: `“${v}” is already used by another school.` } : { free: true, problem: '' };
  }

  async review(payload: WizardPayload): Promise<WizardReview> {
    const problems: string[] = [];
    const taken = await this.db.pool.query('select 1 from schools where (slug = $1 or web_address = $1) and deleted_at is null', [payload.basics.slug]);
    if (taken.rowCount) problems.push(`The address “${payload.basics.slug}” is already used by another school.`);
    const plan = (await this.plans()).find((p) => p.key === payload.plan.plan);
    if (!plan) problems.push(`Plan “${payload.plan.plan}” does not exist.`);
    const cell = await this.db.pool.query<{ key: string; target: string; max_schools: number; accepting: boolean; n: string }>(
      'select c.key, c.target, c.max_schools, c.accepting, (select count(*) from schools s where s.cell = c.key and s.deleted_at is null) n from cells c where c.key = $1', [payload.placement.cell]);
    const c = cell.rows[0];
    if (!c) problems.push(`Cell “${payload.placement.cell}” does not exist.`);
    else if (c.target !== payload.placement.target) problems.push(`Cell ${c.key} runs on ${c.target}, not ${payload.placement.target}.`);
    if (c && !c.accepting) problems.push(`Cell ${c.key} is closed to new schools. Choose another cell.`);
    if (c && Number(c.n) >= c.max_schools) problems.push(`Cell ${c.key} is full (${c.n} of ${c.max_schools} schools).`);
    if (plan) {
      const extra = closeModules(payload.plan.modules).filter((m) => !closeModules(plan.modules).includes(m));
      if (extra.length) problems.push(`Modules outside the ${plan.name} plan: ${extra.join(', ')}. Pick a bigger plan or switch them off.`);
      const lost = Object.keys(payload.plan.features).filter((f) => !featureByKey(f) || (payload.plan.features[f] && (plan.features?.[f] === false || featureByKey(f)!.state === 'planned')));
      if (lost.length) problems.push(`Not in the ${plan.name} plan: ${lost.map(catalogueName).join(', ')}. Pick another plan or switch them off.`);
      if (payload.plan.students > plan.limits.students) problems.push(`${payload.plan.students} students is above the ${plan.name} plan’s ${plan.limits.students}.`);
    }
    if (payload.placement.customDomain && !/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(payload.placement.customDomain)) problems.push('That custom domain does not look right.');
    const type = (await this.types.list()).find((t) => t.key === payload.basics.schoolType);
    if (!type) problems.push(`“${payload.basics.schoolType}” is not a kind of school. Choose one in the first step.`);
    const chosen = validateSettingsChanges(payload.settings, [], payload.basics.country);
    if (!chosen.ok) problems.push(...chosen.problems.map((p) => `${SETTINGS_META[p.key as keyof typeof SETTINGS_META]?.label ?? p.key}: ${p.message}`));
    const classes = classSections(payload.classes.rows);
    let willDo: WizardReview['willDo'] = [];
    try {
      const bp = await this.blueprints.pick(payload.placement.target, payload.plan.plan);
      const dctx = { env: this.env, slug: payload.basics.slug, payload, target: payload.placement.target };
      const drivers = driversFor(payload.placement.target);
      willDo = bp.steps.filter((s) => s.enabled).map((s) => ({ key: s.key, label: STEP_LABELS[s.key], detail: drivers[s.key].describe(dctx), optional: s.optional }));
    } catch (err) {
      problems.push(err instanceof Error ? err.message : 'No setup blueprint is available.');
    }
    const policy = await this.policy.get();
    return {
      summary: [
        { label: 'School', detail: `${payload.basics.name} · ${payload.basics.slug} · ${type?.name ?? payload.basics.schoolType}` },
        { label: 'Plan', detail: `${plan?.name ?? payload.plan.plan} · ${closeModules(payload.plan.modules).length} modules · ${fmtNumber(payload.plan.students)} students expected${payload.plan.perStudentYear === null ? '' : ` at ${fmtMoney(payload.plan.perStudentYear, PRICE_CURRENCY)} each a year (its own price)`}${plan ? `, up to ${fmtNumber(plan.limits.students)} on this plan` : ''}` },
        { label: 'Where', detail: `${payload.placement.target} · cell ${payload.placement.cell} · ${adminUrlFor(this.env, { slug: payload.basics.slug, customDomain: payload.placement.customDomain }).replace(/^https?:\/\//, '')}${payload.placement.customDomain ? ` and ${payload.placement.customDomain}` : ''}` },
        { label: 'First admin', detail: `${payload.admin.name} · ${payload.admin.designation || type?.admin.designation || ''} · ${payload.admin.email}` },
        { label: 'Starting data', detail: payload.data.start === 'import' ? 'Empty, ready for the school’s files' : 'Its day, its subjects and its classes, and no people yet' },
        ...(payload.data.start === 'import' ? [] : [{ label: 'Classes', detail: classes.length ? classes.map((c) => c.name).join(', ') : 'None yet: the school adds them' }]),
      ],
      willDo,
      capacity: { cell: payload.placement.cell, schools: Number(c?.n ?? 0), max: c?.max_schools ?? 0, ok: !!c && Number(c.n) < c.max_schools },
      needsApproval: policy.freeze,
      problems,
    };
  }

  /** Creates the school record and starts its setup. A dry run checks everything and creates nothing. */
  async launch(user: ConsoleUser, payload: WizardPayload, opts: { dryRun: boolean; draftId?: string }): Promise<ProvisionRunRow> {
    const review = await this.review(payload);
    if (review.problems.length) throw new ApiError('validation', review.problems[0]!, { fields: { review: review.problems.join(' ') } });
    if ((await this.policy.get()).freeze) throw new ApiError('locked', 'Changes are frozen right now. A super admin can lift the freeze under Console settings.');
    const plan = (await this.plans()).find((p) => p.key === payload.plan.plan)!;
    const bp = await this.blueprints.pick(payload.placement.target, payload.plan.plan);
    const cell = (await this.db.pool.query<{ region: string }>('select region from cells where key = $1', [payload.placement.cell])).rows[0]!;
    const id = newId('sch');
    // Only what differs from each feature's own default is kept, as a later change to the plan keeps it.
    const features = Object.fromEntries(Object.entries({ ...plan.features, ...payload.plan.features }).filter(([k, on]) => on !== featureOn(k, undefined)));
    const entitlement = { modules: closeModules(payload.plan.modules), features, limits: plan.limits, locks: payload.plan.locks, overrides: {}, version: 1 };
    const school = (await this.db.query<typeof reg.schools.$inferSelect>(
      `insert into schools (id, slug, name, short_name, color, logo_text, status, plan, cell, target, region, entitlement, contact, tax_number, board, address, custom_domain, app_name, created_by, ring, api_version, admin_version, country, timezone, locale, currency, school_type, contract)
       values ($1,$2,$3,$4,$5,$6,'onboarding',$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,'rest',$19,$19,$20,$21,$22,$23,$24,$25) returning *`,
      [id, payload.basics.slug, payload.basics.name, payload.basics.shortName, payload.branding.color, payload.branding.logoText, payload.plan.plan, payload.placement.cell, payload.placement.target, cell.region,
        JSON.stringify(entitlement), JSON.stringify({ name: payload.basics.contactName, phone: payload.basics.contactPhone, email: payload.basics.contactEmail }), payload.basics.taxNumber, payload.basics.board,
        [payload.basics.address, payload.basics.city].filter(Boolean).join(', '), payload.placement.customDomain, payload.branding.appName, user.email, this.env.APP_VERSION, payload.basics.country, payload.basics.timezone, payload.basics.locale, payload.basics.currency, payload.basics.schoolType, JSON.stringify(payload.plan.perStudentYear === null ? {} : { perStudentYear: payload.plan.perStudentYear })])).rows[0]!;
    if (opts.dryRun) {
      // A dry run needs a school record to read from; it is removed as soon as the run has finished.
      try {
        const run = await this.provisioner.start(school, bp, payload, true, user.email);
        return await this.provisioner.settled(run.id);
      } finally {
        await this.db.pool.query('delete from schools where id = $1', [school.id]);
      }
    }
    await this.db.audit(user.email, 'school.created', 'school', school.id, { slug: school.slug, plan: school.plan, target: school.target, type: school.schoolType });
    if (opts.draftId) await this.deleteDraft(opts.draftId);
    return this.provisioner.start(school, bp, payload, false, user.email);
  }
}

@Controller('console/v1')
export class WizardController {
  constructor(
    private readonly wizard: Wizard,
    private readonly provisioner: Provisioner,
    private readonly blueprints: Blueprints,
  ) {}

  @Get('plans') @Needs('schools.read')
  plans(): Promise<PlanRow[]> {
    return this.wizard.plans();
  }

  @Post('plans') @HttpCode(200) @Needs('billing.write')
  addPlan(@Me() me: ConsoleUser, @Body(new ZodPipe(PlanSave)) body: PlanSave): Promise<PlanRow[]> {
    return this.wizard.savePlan(me, null, body);
  }

  @Put('plans/:key') @Needs('billing.write')
  savePlan(@Me() me: ConsoleUser, @Param('key') key: string, @Body(new ZodPipe(PlanSave)) body: PlanSave): Promise<PlanRow[]> {
    return this.wizard.savePlan(me, key, body);
  }

  @Delete('plans/:key') @Needs('billing.write')
  removePlan(@Me() me: ConsoleUser, @Param('key') key: string): Promise<PlanRow[]> {
    return this.wizard.removePlan(me, key);
  }

  @Get('wizard/slug') @Needs('schools.write')
  slug(@Query('value') value = ''): Promise<{ free: boolean; problem: string }> {
    return this.wizard.slug(value);
  }

  @Get('wizard/drafts') @Needs('schools.write')
  drafts(): Promise<WizardDraftRow[]> {
    return this.wizard.drafts();
  }

  @Get('wizard/drafts/:id') @Needs('schools.write')
  draft(@Param('id') id: string): Promise<WizardDraftRow> {
    return this.wizard.draft(id);
  }

  @Post('wizard/drafts') @Needs('schools.write')
  create(@Me() me: ConsoleUser, @Body(new ZodPipe(WizardDraftSave)) body: WizardDraftSave): Promise<WizardDraftRow> {
    return this.wizard.saveDraft(me.email, null, body);
  }

  @Put('wizard/drafts/:id') @Needs('schools.write')
  save(@Me() me: ConsoleUser, @Param('id') id: string, @Body(new ZodPipe(WizardDraftSave)) body: WizardDraftSave): Promise<WizardDraftRow> {
    return this.wizard.saveDraft(me.email, id, body);
  }

  @Delete('wizard/drafts/:id') @HttpCode(204) @Needs('schools.write')
  async remove(@Param('id') id: string): Promise<void> {
    await this.wizard.deleteDraft(id);
  }

  @Post('wizard/review') @HttpCode(200) @Needs('schools.write')
  review(@Body(new ZodPipe(WizardPayload)) body: WizardPayload): Promise<WizardReview> {
    return this.wizard.review(body);
  }

  @Post('wizard/launch') @HttpCode(200) @Needs('schools.write')
  launch(@Me() me: ConsoleUser, @Body() body: { payload: unknown; dryRun?: boolean; draftId?: string }): Promise<ProvisionRunRow> {
    const payload = new ZodPipe(WizardPayload).transform(body?.payload);
    return this.wizard.launch(me, payload, { dryRun: !!body.dryRun, draftId: body.draftId });
  }

  @Get('runs/:id') @Needs('schools.read')
  run(@Param('id') id: string): Promise<ProvisionRunRow> {
    return this.provisioner.get(id);
  }

  @Post('runs/:id/retry') @HttpCode(200) @Needs('schools.write')
  retry(@Me() me: ConsoleUser, @Param('id') id: string): Promise<ProvisionRunRow> {
    return this.provisioner.retry(id, me.email);
  }

  @Post('runs/:id/skip/:step') @HttpCode(200) @Needs('schools.write')
  skip(@Me() me: ConsoleUser, @Param('id') id: string, @Param('step') step: string): Promise<ProvisionRunRow> {
    return this.provisioner.skip(id, step as never, me.email);
  }

  @Get('blueprints') @Needs('schools.read')
  listBlueprints(): Promise<BlueprintRow[]> {
    return this.blueprints.list();
  }

  @Post('blueprints') @HttpCode(200) @Needs('blueprints.write')
  saveBlueprint(@Me() me: ConsoleUser, @Body(new ZodPipe(BlueprintInput)) body: BlueprintInput): Promise<BlueprintRow> {
    return this.blueprints.save(me.email, body);
  }

  @Post('blueprints/:id/activate') @HttpCode(204) @Needs('blueprints.write')
  async activateBlueprint(@Me() me: ConsoleUser, @Param('id') id: string): Promise<void> {
    await this.blueprints.activate(me.email, id);
  }
}
