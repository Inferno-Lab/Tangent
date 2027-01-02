import { Body, Controller, Get, Inject, Injectable, Param, Patch, Query } from '@nestjs/common';
import { POOLS } from './tokens.js';
import { PRICE_CURRENCY, activeModules, closeModules, moduleByKey } from '@tangent/config-engine';
import { SchoolDetailsPatch, SchoolPrice, formatProblem, fullPhone, isZone, tx, type BuildRow, type DeployTarget, type FleetSummary, type SchoolDetail, type SchoolRow, type SchoolStatus } from '@tangent/contracts';
import { newId } from '@tangent/db';
import { notFound, ApiError, ZodPipe } from '@tangent/nest-kit';
import type { PoolManager } from '@tangent/tenancy';
import { unseal } from '@tangent/security';
import { adminUrlFor } from './provisioning/drivers.js';
import { Provisioner } from './provisioning/provisioner.js';
import { Db, Needs, Me, type ConsoleUser, type reg } from './core.js';
import { ENV, type Env } from './env.js';

type SchoolRecord = typeof reg.schools.$inferSelect;

const CHECKLIST_LABELS: Record<string, string> = {
  apple_org: 'Apple: the school’s organisation account',
  apple_key: 'Apple: Tangent invited, API key received',
  play_verify: 'Google Play: the school’s account is verified',
  first_build: 'First build to TestFlight and Play testing',
};

@Injectable()
export class Schools {
  constructor(
    private readonly db: Db,
    private readonly provisioner: Provisioner,
    @Inject(POOLS) private readonly pools: PoolManager,
    @Inject(ENV) private readonly env: Env,
  ) {}

  row(r: SchoolRecord): SchoolRow {
    return {
      id: r.id, slug: r.slug, name: r.name, shortName: r.shortName, color: r.color, logoText: r.logoText, status: r.status as SchoolStatus, plan: r.plan, cell: r.cell, target: r.target as DeployTarget,
      region: r.region, country: r.country, schoolType: r.schoolType, versions: { api: r.apiVersion, admin: r.adminVersion, app: r.appVersion }, configVersion: r.configVersion, students: r.studentsCount, health: r.health as SchoolRow['health'],
      healthMs: r.healthMs, onboarding: { done: r.onboardingDone, total: r.onboardingTotal }, lastIncident: r.lastIncident, adminUrl: adminUrlFor(this.env, r), createdAt: r.createdAt.toISOString(), wentLiveAt: r.wentLiveAt?.toISOString() ?? null,
    };
  }

  async raw(id: string): Promise<SchoolRecord> {
    const { rows } = await this.db.query<SchoolRecord>('select * from schools where (id = $1 or slug = $1) and deleted_at is null', [id]);
    if (!rows[0]) throw notFound('That school');
    return rows[0];
  }

  async list(q: { status?: string; cell?: string; query?: string } = {}): Promise<SchoolRow[]> {
    const { rows } = await this.db.query<SchoolRecord>(
      `select * from schools where deleted_at is null and ($1::text is null or status = $1) and ($2::text is null or cell = $2)
       and ($3::text is null or name ilike '%' || $3 || '%' or slug ilike '%' || $3 || '%' or web_address ilike '%' || $3 || '%') order by created_at desc, name`, [q.status ?? null, q.cell ?? null, q.query ?? null]);
    return rows.map((r) => this.row(r));
  }

  async detail(id: string): Promise<SchoolDetail> {
    const r = await this.raw(id);
    const month = new Date();
    month.setUTCDate(1);
    month.setUTCHours(0, 0, 0, 0);
    const [sms, builds, runs] = await Promise.all([
      this.db.pool.query<{ n: string }>("select coalesce(sum(coalesce(segments, 1)), 0) n from message_log where school_slug = $1 and channel = 'sms' and status not in ('refused','failed') and created_at >= $2", [r.slug, month]),
      this.db.pool.query<{ id: string; school_id: string; platform: BuildRow['platform']; version: string; status: BuildRow['status']; url: string | null; note: string; created_at: Date }>('select * from builds where school_id = $1 order by created_at desc limit 10', [r.id]),
      this.provisioner.forSchool(r.id),
    ]);
    let staff = 0;
    let bytes = 0;
    if (r.dbUrlSealed && r.status !== 'onboarding') {
      try {
        const pool = this.pools.get(r.slug, unseal(r.dbUrlSealed, this.env.SECRETS_KEY));
        staff = Number((await pool.query('select count(*) n from staff')).rows[0]?.n ?? 0);
        bytes = Number((await pool.query('select coalesce(sum(bytes), 0) n from files where deleted_at is null')).rows[0]?.n ?? 0);
      } catch { /* the database is not answering: the health tab says so */ }
    }
    const ent = r.entitlement;
    return {
      ...this.row(r),
      webAddress: r.webAddress, contact: r.contact, taxNumber: r.taxNumber, board: r.board, contract: { currency: '', rate: null, perStudentYear: null, modules: {}, endsOn: null, noticeDays: 60, ...(r.contract as object) }, residency: r.residency, group: await this.group(r.id), entitlement: {
        plan: r.plan, modules: closeModules(ent.modules), active: activeModules(ent), features: ent.features ?? {}, dates: ent.dates ?? {}, trialUntil: ent.trialUntil ?? null,
        limits: ent.limits, locks: ent.locks, version: ent.version,
      },
      usage: { students: r.studentsCount, storageGb: Math.round((bytes / 1024 ** 3) * 100) / 100, sms: Number(sms.rows[0]?.n ?? 0), staff },
      checklist: Object.entries(CHECKLIST_LABELS).map(([key, label]) => {
        const who = r.checklist[`${key}@`] as { by?: string; at?: string } | undefined;
        return { key, label, state: (r.checklist[key] as 'done' | 'waiting' | 'todo' | undefined) ?? 'todo', by: who?.by ?? null, at: who?.at ?? null };
      }),
      runs, builds: builds.rows.map((b) => ({ id: b.id, schoolId: b.school_id, platform: b.platform, version: b.version, status: b.status, url: b.url, note: b.note, createdAt: b.created_at.toISOString() })),
    };
  }

  private async group(id: string): Promise<SchoolDetail['group']> {
    const { rows } = await this.db.pool.query<{ name: string; schools: string[] }>(`select g.name, array(select o.name from schools o where o.group_id = g.id and o.id <> s.id and o.deleted_at is null order by o.name) schools
      from schools s join school_groups g on g.id = s.group_id where s.id = $1`, [id]);
    return rows[0] ?? { name: '', schools: [] };
  }

  /** Joins the group of this name, made when it is the first school in it; a group left empty goes. */
  private async setGroup(id: string, name: string): Promise<void> {
    if ((await this.group(id)).name === name) return;
    const key = name ? (await this.db.pool.query<{ id: string }>('select id from school_groups where lower(name) = lower($1)', [name])).rows[0]?.id
      ?? (await this.db.pool.query<{ id: string }>('insert into school_groups (id, name) values ($1, $2) returning id', [newId('grp'), name])).rows[0]!.id : null;
    await this.db.pool.query('update schools set group_id = $2 where id = $1', [id, key]);
    await this.db.pool.query('delete from school_groups g where not exists (select 1 from schools s where s.group_id = g.id)');
  }

  async setDetails(user: string, id: string, b: SchoolDetailsPatch): Promise<void> {
    const r = await this.raw(id);
    // The contact's phone and email, and the tax number, have the shapes of the school's country.
    const country = String((r as { country?: string }).country ?? '');
    const shapes = Object.entries({ phone: formatProblem('phone', b.contact.phone, country), email: formatProblem('email', b.contact.email, country), taxNumber: formatProblem('taxNumber', b.taxNumber, country) })
      .filter((x): x is [string, string] => !!x[1]);
    if (shapes.length) throw new ApiError('validation', shapes[0]![1], { fields: Object.fromEntries(shapes) });
    // The data stays where the contract says: the school must already run in that region.
    if (b.residency && b.residency !== r.region) throw new ApiError('validation', tx('{name} runs in {region}. Move it to a cell in {residency} first.', { name: r.name, region: r.region, residency: b.residency }), { fields: { residency: tx('Move the school first.') } });
    // Its own slug needs no second name. Another school's name, first or given, would open the wrong school.
    const web = b.webAddress === undefined ? r.webAddress : b.webAddress === r.slug ? '' : b.webAddress;
    if (web && (await this.db.pool.query('select 1 from schools where (slug = $1 or web_address = $1) and id <> $2 and deleted_at is null', [web, r.id])).rowCount) {
      throw new ApiError('conflict', tx('“{address}” is already used by another school.', { address: web }), { fields: { webAddress: tx('Choose another address.') } });
    }
    // A new end date (or notice) starts the renewal reminders again.
    const was = r.contract as { endsOn?: string | null; noticeDays?: number };
    const renewalMoved = !!b.contract && ((was.endsOn ?? null) !== b.contract.endsOn || (was.noticeDays ?? 60) !== b.contract.noticeDays);
    await this.db.pool.query('update schools set contact = $2, tax_number = $3, board = $4, contract = contract || $5::jsonb, residency = $6, renewal_reminded = case when $7 then null else renewal_reminded end, web_address = $8 where id = $1',
      [r.id, JSON.stringify({ ...b.contact, phone: fullPhone(b.contact.phone, country) }), b.taxNumber, b.board, JSON.stringify(b.contract ?? {}), b.residency, renewalMoved, web]);
    await this.setGroup(r.id, b.group);
    await this.db.audit(user, 'school.details', 'school', r.id, { board: b.board, contract: b.contract, residency: b.residency, group: b.group, webAddress: web });
  }

  /** What this school pays. The next invoice made uses it; invoices already made stay as they are. */
  async setPrice(user: string, id: string, b: SchoolPrice): Promise<void> {
    const r = await this.raw(id);
    // Another currency needs the rate it is billed at: the price list is in one currency.
    if (b.currency && b.currency !== PRICE_CURRENCY && !b.rate && b.perStudentYear === null) {
      throw new ApiError('validation', tx('Billing in {currency} needs the rate from {list}, or a price per student.', { currency: b.currency, list: PRICE_CURRENCY }), { fields: { rate: tx('Give the rate.') } });
    }
    const unknown = Object.keys(b.modules).find((k) => !moduleByKey(k));
    if (unknown) throw new ApiError('validation', `There is no module “${unknown}”.`);
    await this.db.pool.query('update schools set contract = contract || $2::jsonb where id = $1', [r.id, JSON.stringify(b)]);
    await this.db.audit(user, 'school.price', 'school', r.id, { ...b });
  }

  async setChecklist(user: string, id: string, key: string, state: string): Promise<void> {
    if (!(key in CHECKLIST_LABELS)) throw new ApiError('validation', 'That is not a checklist item.');
    if (!['done', 'waiting', 'todo'].includes(state)) throw new ApiError('validation', 'State must be done, waiting or todo.');
    const r = await this.raw(id);
    const next = { ...r.checklist, [key]: state, [`${key}@`]: { by: user, at: new Date().toISOString() } };
    const done = Object.values(next).filter((v) => v === 'done').length;
    await this.db.pool.query('update schools set checklist = $2, onboarding_done = case when status = $4 then least(onboarding_total, 5 + $3) else onboarding_done end where id = $1', [r.id, JSON.stringify(next), done, 'live']);
    await this.db.audit(user, 'checklist.changed', 'school', r.id, { key, state });
  }

  /** The fleet at a glance; requests per hour are counted on the reader's own clock (`tz`, their browser's zone). */
  async fleet(userId: string, tz = 'UTC'): Promise<FleetSummary> {
    const zone = isZone(tz) ? tz : 'UTC';
    const [schools, cells, series, p95, incident, seen] = await Promise.all([
      this.db.pool.query<{ status: string; health: string; cell: string; slug: string; name: string; id: string; created_at: Date }>('select id, slug, name, status, health, cell, created_at from schools where deleted_at is null'),
      this.db.pool.query<{ key: string; target: DeployTarget; region: string; max_schools: number }>('select key, target, region, max_schools from cells order by key'),
      this.db.pool.query<{ hour: number; day: string; per_min: number }>(
        `select extract(hour from m.at at time zone $1)::int as hour, case when (m.at at time zone $1)::date = (now() at time zone $1)::date then 'today' else 'previous' end as day,
           sum(m.requests)::float / 60 as per_min
         from metrics_minute m where m.at >= (date_trunc('day', now() at time zone $1) - interval '1 day') at time zone $1 group by 1, 2`, [zone]),
      this.db.pool.query<{ p95: number | null; at: Date | null }>("select max(p95_ms) p95, (select max(at) from metrics_minute) at from metrics_minute where at >= now() - interval '1 hour'"),
      this.db.pool.query<{ id: string; title: string; state: 'open' | 'resolved'; started_at: Date; school_id: string | null; school_name: string | null }>(
        `select i.id, i.title, i.state, i.started_at, i.school_id, s.name school_name from incidents i left join schools s on s.id = i.school_id
         where i.state = 'open' or i.resolved_at > now() - interval '1 hour' order by i.started_at desc limit 1`),
      this.db.pool.query<{ dismissed_incident: string | null }>('select dismissed_incident from console_users where id = $1', [userId]),
    ]);
    const list = schools.rows;
    const by = (h: string) => list.filter((s) => s.health === h).length;
    const today = new Map<number, number>();
    const prev = new Map<number, number>();
    for (const r of series.rows) (r.day === 'today' ? today : prev).set(r.hour, Number(r.per_min));
    // One the person dismissed stays dismissed for them.
    const inc = incident.rows[0]?.id === seen.rows[0]?.dismissed_incident ? undefined : incident.rows[0];
    const soon = list.filter((s) => s.status === 'onboarding').slice(0, 2).map((s) => ({ name: s.name, id: s.id }));
    return {
      schools: list.length, live: list.filter((s) => s.status === 'live').length, onboarding: list.filter((s) => s.status === 'onboarding').length,
      healthy: by('ok') + by('unknown'), degraded: by('degraded'),
      requests24h: Array.from({ length: 24 }, (_, hour) => ({ hour, value: Math.round((today.get(hour) ?? 0) * 100) / 100, previous: Math.round((prev.get(hour) ?? 0) * 100) / 100 })),
      p95Ms: p95.rows[0]?.p95 ?? 0,
      cells: cells.rows.map((c) => ({ key: c.key, target: c.target, schools: list.filter((s) => s.cell === c.key).length, max: c.max_schools, region: c.region })),
      incident: inc ? { id: inc.id, title: inc.title, body: inc.state === 'open' ? 'We are looking at it. Schools may see slower pages for a moment.' : 'It cleared by itself. No data was lost.', state: inc.state, startedAt: inc.started_at.toISOString(), schoolId: inc.school_id, schoolName: inc.school_name } : null,
      readingAt: p95.rows[0]?.at?.toISOString() ?? null,
      upcoming: soon,
      release: null,
    };
  }

}

@Controller('console/v1/schools')
export class SchoolsController {
  constructor(private readonly schools: Schools) {}

  @Get() @Needs('schools.read')
  list(@Query() q: { status?: string; cell?: string; query?: string }): Promise<SchoolRow[]> {
    return this.schools.list(q);
  }

  @Get(':id') @Needs('schools.read')
  detail(@Param('id') id: string): Promise<SchoolDetail> {
    return this.schools.detail(id);
  }

  @Patch(':id/details') @Needs('schools.write')
  async details(@Me() me: ConsoleUser, @Param('id') id: string, @Body(new ZodPipe(SchoolDetailsPatch)) body: SchoolDetailsPatch): Promise<{ ok: true }> {
    await this.schools.setDetails(me.email, id, body);
    return { ok: true };
  }

  @Patch(':id/price') @Needs('billing.write')
  async price(@Me() me: ConsoleUser, @Param('id') id: string, @Body(new ZodPipe(SchoolPrice)) body: SchoolPrice): Promise<{ ok: true }> {
    await this.schools.setPrice(me.email, id, body);
    return { ok: true };
  }

  @Patch(':id/checklist') @Needs('schools.write')
  async checklist(@Me() me: ConsoleUser, @Param('id') id: string, @Body() body: { key: string; state: string }): Promise<{ ok: true }> {
    await this.schools.setChecklist(me.email, id, body.key, body.state);
    return { ok: true };
  }
}
