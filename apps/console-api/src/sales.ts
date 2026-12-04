import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Post, Put } from '@nestjs/common';
import { MODULES, PRICE_CURRENCY, closeModules } from '@tangent/config-engine';
import { DealInput, roundToCurrency, tx, type DealRow, type RenewalRow } from '@tangent/contracts';
import { newId } from '@tangent/db';
import { ApiError, ZodPipe, notFound } from '@tangent/nest-kit';
import { Db, Me, Needs, type ConsoleUser } from './core.js';
import { PRICED_SCHOOLS, inTrial, lastDayOf, priceMonth, type PricedSchool } from './pricing.js';
import { Wizard } from './wizard.js';
import type { z } from 'zod';

type Deal = z.output<typeof DealInput>;
type Raw = { id: string; school_name: string; contact_name: string; contact_email: string; contact_phone: string; country: string; source: string; students: number; stage: Deal['stage']; next_step: string;
  next_on: string | null; plan: string; modules: string[]; discount_pct: string; notes: string; lost_reason: string; draft_id: string | null; school_id: string | null; created_by: string; created_at: Date; updated_at: Date };
const dayOf = (d: Date) => d.toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
/** A name as two schools would be compared: case, punctuation and the usual words aside. */
const plain = (s: string) => s.toLowerCase().replace(/\b(the|school|international|public|academy|of)\b/g, '').replace(/[^a-z0-9]/g, '');

/**
 * The sales tracker: schools being talked to, from first contact to agreed (or lost), each with its next step, and the proposal
 * worked out from the price list. An agreed deal starts the new-school wizard with what is known, so nothing is typed twice.
 * Renewals list every running school's contract end and the last day to give notice.
 */
@Injectable()
export class Sales {
  constructor(private readonly db: Db, private readonly wizard: Wizard) {}

  /** A year and a month of the proposal: the plan's price per student and each module on top of it, less the discount. */
  private async price(d: Pick<Deal, 'plan' | 'modules' | 'students' | 'discountPct'>): Promise<{ yearly: number; monthly: number }> {
    const plan = (await this.db.pool.query<{ per: number; modules: string[] }>('select per_student_year per, modules from plans where key = $1', [d.plan])).rows[0];
    if (!plan) return { yearly: 0, monthly: 0 };
    const inPlan = closeModules(plan.modules);
    const extra = d.modules.filter((k) => !inPlan.includes(k)).reduce((a, k) => a + (MODULES.find((m) => m.key === k)?.addOnPerStudentYear ?? 0), 0);
    const yearly = roundToCurrency(d.students * (Number(plan.per) + extra) * (1 - d.discountPct / 100), PRICE_CURRENCY);
    return { yearly, monthly: roundToCurrency(yearly / 12, PRICE_CURRENCY) };
  }

  private async row(r: Raw): Promise<DealRow> {
    const d = { schoolName: r.school_name, contactName: r.contact_name, contactEmail: r.contact_email, contactPhone: r.contact_phone, country: r.country, source: r.source, students: r.students,
      stage: r.stage, nextStep: r.next_step, nextOn: r.next_on, plan: r.plan, modules: r.modules ?? [], discountPct: Number(r.discount_pct), notes: r.notes, lostReason: r.lost_reason,
      // a deal set up as a new school has a draft; one with a school and no draft renews that school's contract
      renews: r.draft_id ? null : r.school_id };
    return { ...d, ...(await this.price(d)), id: r.id, draftId: r.draft_id, schoolId: r.school_id, createdBy: r.created_by, createdAt: r.created_at.toISOString(), updatedAt: r.updated_at.toISOString() };
  }

  async list(): Promise<DealRow[]> {
    const rows = (await this.db.pool.query<Raw>("select *, next_on::text next_on from deals order by (stage = 'lost'), coalesce(next_on, '9999-12-31'::date), updated_at desc")).rows;
    return Promise.all(rows.map((r) => this.row(r)));
  }

  /** Another deal or school that looks like this one (the same name, email or phone), so the same school is not entered twice. */
  private async similar(d: Deal, except?: string): Promise<string[]> {
    const name = plain(d.schoolName);
    const deals = (await this.db.pool.query<{ id: string; school_name: string; contact_email: string; contact_phone: string }>('select id, school_name, contact_email, contact_phone from deals where id <> $1', [except ?? ''])).rows;
    const schools = (await this.db.pool.query<{ name: string }>('select name from schools where deleted_at is null')).rows;
    const phone = (p: string) => p.replace(/\D/g, '').slice(-9);
    return [
      ...deals.filter((x) => (name && plain(x.school_name) === name) || (d.contactEmail && x.contact_email.toLowerCase() === d.contactEmail.toLowerCase()) || (phone(d.contactPhone).length >= 7 && phone(x.contact_phone) === phone(d.contactPhone))).map((x) => x.school_name),
      ...schools.filter((s) => name && plain(s.name) === name).map((s) => tx('{name} (already a school)', { name: s.name })),
    ];
  }

  private async check(d: Deal, except?: string): Promise<void> {
    if (d.plan && !(await this.db.pool.query('select 1 from plans where key = $1', [d.plan])).rowCount) throw new ApiError('validation', tx('That plan does not exist.'), { fields: { plan: tx('Choose a plan.') } });
    const unknown = d.modules.filter((k) => !MODULES.some((m) => m.key === k));
    if (unknown.length) throw new ApiError('validation', tx('Unknown modules: {list}.', { list: unknown.join(', ') }));
    if (!d.force) {
      const like = await this.similar(d, except);
      if (like.length) throw new ApiError('conflict', tx('This looks like {list}. Save it anyway if it is another school.', { list: like.join(', ') }));
    }
  }

  async create(me: ConsoleUser, d: Deal): Promise<DealRow> {
    const renews = d.renews ? (await this.db.pool.query<{ id: string; name: string }>('select id, name from schools where id = $1 and deleted_at is null', [d.renews])).rows[0] : null;
    if (d.renews && !renews) throw notFound('That school');
    await this.check({ ...d, force: d.force || (!!renews && plain(renews.name) === plain(d.schoolName)) });
    const id = newId('del');
    await this.db.pool.query(
      `insert into deals (id, school_name, contact_name, contact_email, contact_phone, country, source, students, stage, next_step, next_on, plan, modules, discount_pct, notes, lost_reason, created_by, school_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [id, d.schoolName, d.contactName, d.contactEmail, d.contactPhone, d.country.toUpperCase(), d.source, d.students, d.stage, d.nextStep, d.nextOn, d.plan, JSON.stringify(d.modules), d.discountPct, d.notes, d.stage === 'lost' ? d.lostReason : '', me.email, renews?.id ?? null]);
    await this.db.audit(me.email, 'deal.added', 'deal', id, { stage: d.stage });
    return this.get(id);
  }

  async get(id: string): Promise<DealRow> {
    const r = (await this.db.pool.query<Raw>('select *, next_on::text next_on from deals where id = $1', [id])).rows[0];
    if (!r) throw notFound('That deal');
    return this.row(r);
  }

  async update(me: ConsoleUser, id: string, d: Deal): Promise<DealRow> {
    const was = await this.get(id);
    await this.check({ ...d, force: d.force || plain(was.schoolName) === plain(d.schoolName) }, id);
    await this.db.pool.query(
      `update deals set school_name = $2, contact_name = $3, contact_email = $4, contact_phone = $5, country = $6, source = $7, students = $8, stage = $9, next_step = $10, next_on = $11, plan = $12,
         modules = $13, discount_pct = $14, notes = $15, lost_reason = $16, updated_at = now() where id = $1`,
      [id, d.schoolName, d.contactName, d.contactEmail, d.contactPhone, d.country.toUpperCase(), d.source, d.students, d.stage, d.nextStep, d.nextOn, d.plan, JSON.stringify(d.modules), d.discountPct, d.notes, d.stage === 'lost' ? d.lostReason : '']);
    await this.db.audit(me.email, 'deal.changed', 'deal', id, { stage: d.stage, from: was.stage });
    return this.get(id);
  }

  async remove(me: ConsoleUser, id: string): Promise<void> {
    const r = await this.db.pool.query('delete from deals where id = $1', [id]);
    if (!r.rowCount) throw notFound('That deal');
    await this.db.audit(me.email, 'deal.removed', 'deal', id);
  }

  /**
   * An agreed deal becomes a new-school draft in the wizard with its name, contact, country, plan, modules and students; asked
   * again, it opens the same draft (while it exists) instead of making a second.
   */
  async setUp(me: ConsoleUser, id: string): Promise<{ draftId: string }> {
    const d = await this.get(id);
    if (d.stage !== 'agreed') throw new ApiError('conflict', tx('Mark the deal agreed first.'));
    if (d.renews) throw new ApiError('conflict', tx('This deal renews a school that is already set up.'));
    if (d.draftId && (await this.db.pool.query('select 1 from wizard_drafts where id = $1', [d.draftId])).rowCount) return { draftId: d.draftId };
    const draft = await this.wizard.saveDraft(me.email, null, {
      name: d.schoolName, step: 0,
      data: { basics: { name: d.schoolName, contactName: d.contactName, contactEmail: d.contactEmail, contactPhone: d.contactPhone, ...(d.country ? { country: d.country } : {}) },
        ...(d.plan ? { plan: { plan: d.plan, modules: d.modules, students: d.students || 500 } } : {}), admin: { name: d.contactName, email: d.contactEmail, phone: d.contactPhone } },
    });
    await this.db.pool.query('update deals set draft_id = $2, updated_at = now() where id = $1', [id, draft.id]);
    await this.db.audit(me.email, 'deal.set_up', 'deal', id, { draft: draft.id });
    return { draftId: draft.id };
  }

  /** Every running school's contract end, the last day to give notice, and what it pays a month now. */
  async renewals(): Promise<RenewalRow[]> {
    const today = dayOf(new Date());
    const end = lastDayOf(today.slice(0, 7));
    const rows = (await this.db.pool.query<PricedSchool>(`${PRICED_SCHOOLS} and s.status in ('live', 'suspended') order by s.name`)).rows;
    return rows.map((s) => {
      const c = s.contract as { endsOn?: string | null; noticeDays?: number };
      const endsOn = c.endsOn ?? null;
      const noticeDays = c.noticeDays ?? 60;
      const noticeBy = endsOn ? dayOf(new Date(Date.parse(`${endsOn}T00:00:00Z`) - noticeDays * 86_400_000)) : null;
      const daysLeft = endsOn ? daysBetween(today, endsOn) : null;
      const state: RenewalRow['state'] = !endsOn ? 'none' : daysLeft! < 0 ? 'ended' : noticeBy! < today ? 'notice' : daysLeft! <= 90 ? 'soon' : 'ok';
      const p = inTrial(s, today) ? null : priceMonth(s, end);
      return { schoolId: s.id, name: s.name, endsOn, noticeDays, noticeBy, daysLeft, state, monthly: p?.total ?? 0, currency: p?.currency ?? (s.contract?.currency || PRICE_CURRENCY) };
    }).sort((a, b) => (a.daysLeft ?? 99_999) - (b.daysLeft ?? 99_999));
  }
}

@Controller('console/v1/sales')
export class SalesController {
  constructor(private readonly sales: Sales) {}

  @Get('deals') @Needs('billing.read')
  list(): Promise<DealRow[]> { return this.sales.list(); }

  @Post('deals') @HttpCode(200) @Needs('billing.write')
  create(@Me() me: ConsoleUser, @Body(new ZodPipe(DealInput)) b: Deal): Promise<DealRow> { return this.sales.create(me, b); }

  @Put('deals/:id') @Needs('billing.write')
  update(@Me() me: ConsoleUser, @Param('id') id: string, @Body(new ZodPipe(DealInput)) b: Deal): Promise<DealRow> { return this.sales.update(me, id, b); }

  @Delete('deals/:id') @HttpCode(204) @Needs('billing.write')
  async remove(@Me() me: ConsoleUser, @Param('id') id: string): Promise<void> { await this.sales.remove(me, id); }

  /** The wizard is the onboarding team's (schools.write), so setting up from a deal needs it too. */
  @Post('deals/:id/setup') @HttpCode(200) @Needs('billing.write', 'schools.write')
  setUp(@Me() me: ConsoleUser, @Param('id') id: string): Promise<{ draftId: string }> { return this.sales.setUp(me, id); }

  @Get('renewals') @Needs('billing.read')
  renewals(): Promise<RenewalRow[]> { return this.sales.renewals(); }
}
