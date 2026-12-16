import { Body, Controller, Delete, Get, HttpCode, Inject, Injectable, Param, Post, Put, Query, Req, Res } from '@nestjs/common';
import { signLink } from '@tangent/integrations';
import type { FastifyReply } from 'fastify';
import {
  PayRunCreate, StaffPayPut, fmtDate, fmtMoney, itemName, numberInWords, ownText, schoolLocale, schoolToday, taxYearOf, taxYearSpan, titleCase, tx, wordStyle, workPay,
  type PayDayBasis, type PayHead, type PayLine, type PayRule, type PayRun, type PayRunDetail, type PayRunStatus, type Payslip, type StaffMonthRow, type StaffPay,
} from '@tangent/contracts';
import { fileName, newId, xlsx } from '@tangent/db';
import { ApiError, ZodPipe, asXlsx, forbidden, notFound } from '@tangent/nest-kit';
import { CurrentUser, Require, RequireModule } from '../auth/guards.js';
import { Tenant, type AuthedUser, type TenantCtx } from '../tenancy/tenant.js';
import { ENV, type Env } from '../env.js';
import { requestLanguage } from '@tangent/tenancy';
import type { DocLink } from './hooks.controller.js';
import { keep } from './approval-text.js';
import { ApprovalsService } from './approvals.service.js';
import { DocumentsService } from './documents.service.js';
import { FamilyService } from './family.service.js';
import { sendPdf, type PdfLine } from './pdf.js';
import { StaffTimeService } from './staff-time.js';
import { AuditService, Messenger, SettingsService, announceApproval } from './support.js';

type RunRow = { id: string; month: string; status: PayRunStatus; made_by_id: string | null; made_by_name: string; approved_by_name: string | null; paid_on: string | null; created_at: Date;
  people: string; gross: string | null; deductions: string | null; net: string | null; employer: string | null };
type SlipRow = { id: string; run_id: string; month: string; user_id: string; name: string; designation: string; days: Payslip['days']; lines: PayLine[]; gross: string; deductions: string;
  net: string; employer: string; account: string; bank_code: string; bank: string };
const RUN = `select r.id, r.month, r.status, r.made_by_id, r.made_by_name, r.approved_by_name, r.paid_on::text, r.created_at, count(p.id) people,
  sum(p.gross) gross, sum(p.deductions) deductions, sum(p.net) net, sum(p.employer) employer from pay_runs r left join payslips p on p.run_id = r.id`;
const run = (r: RunRow): PayRun => ({ id: r.id, month: r.month, status: r.status, people: Number(r.people), gross: Number(r.gross ?? 0), deductions: Number(r.deductions ?? 0), net: Number(r.net ?? 0),
  employer: Number(r.employer ?? 0), madeBy: r.made_by_name, approvedBy: r.approved_by_name, paidOn: r.paid_on, createdAt: r.created_at.toISOString() });
const SLIP = 'select p.id, p.run_id, r.month, p.user_id, p.name, p.designation, p.days, p.lines, p.gross, p.deductions, p.net, p.employer, p.account, p.bank_code, p.bank from payslips p join pay_runs r on r.id = p.run_id';
const slip = (r: SlipRow): Payslip => ({ id: r.id, runId: r.run_id, month: r.month, userId: r.user_id, name: r.name, designation: r.designation, days: r.days, lines: r.lines,
  gross: Number(r.gross), deductions: Number(r.deductions), net: Number(r.net), employer: Number(r.employer) });
/** Staff who are paid: the same people as the staff attendance register (staff-time.ts). */
const STAFF = "select u.id, u.name, coalesce(s.designation, '') designation from users u join staff s on s.user_id = u.id where u.kind = 'staff' and u.status = 'active'";
const monthOf = (m: string) => fmtDate(`${m}-01`, 'month');
const lastDay = (m: string) => [31, 30, 29, 28].map((n) => `${m}-${n}`).find((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d)!;

/**
 * Payroll (docs/module-plan.md §5.10): each person's pay by the school's heads, a month's run worked out from the staff
 * attendance register (absence and unpaid leave come off), approved by a second person in Approvals where the school asks for
 * one, then paid by a bank file; each person reads their payslip in the app, and the year's tax form adds up their payslips.
 */
@Injectable()
export class PayrollService {
  constructor(
    private readonly audit: AuditService,
    private readonly messenger: Messenger,
    private readonly settings: SettingsService,
    private readonly staffTime: StaffTimeService,
    private readonly docs: DocumentsService,
    approvals: ApprovalsService,
  ) {
    // A month's pay is approved by someone other than the one who worked it out; turned down, it goes back to be changed.
    approvals.effect('payroll', {
      done: 'Pay approved',
      apply: async (client, r, decision, by) => {
        const id = (r.payload as { runId: string }).runId;
        if (decision === 'approve') await client.query("update pay_runs set status = 'approved', approved_by_name = $2 where id = $1 and status = 'waiting'", [id, by.name]);
        else if (decision === 'reject') await client.query("update pay_runs set status = 'draft' where id = $1 and status = 'waiting'", [id]);
        else if (decision === 'undo') await client.query("update pay_runs set status = 'waiting', approved_by_name = null where id = $1 and status = 'approved'", [id]);
      },
      check: async (t, r, decision) => {
        if (decision !== 'undo') return;
        const s = (await t.pool.query<{ status: string }>('select status from pay_runs where id = $1', [(r.payload as { runId: string }).runId])).rows[0];
        if (s?.status === 'paid') throw new ApiError('conflict', tx('That month’s pay has been paid: it cannot be taken back.'));
      },
    });
  }

  private async rules(t: TenantCtx): Promise<{ heads: PayHead[]; rules: PayRule[]; basis: PayDayBasis; second: boolean }> {
    const v = <T>(k: string, d: T) => this.settings.value<T>(t, `payroll.${k}`, d);
    const [heads, rules, basis, second] = await Promise.all([v<PayHead[]>('heads', []), v<PayRule[]>('rules', []), v<PayDayBasis>('dayBasis', 'calendar'), v('secondPerson', true)]);
    // Kept as the school names them; a payslip is read in the reader's language (read()), not the language of whoever made it.
    return { heads, rules, basis, second };
  }

  /** Payslips as their reader reads them: each line named in the reader's language, as the school names it there. */
  private async read(t: TenantCtx, rows: SlipRow[]): Promise<Payslip[]> {
    const { heads, rules } = await this.rules(t);
    const byKey = new Map<string, { name: string; names?: Record<string, string> }>([...heads, ...rules].map((x) => [x.key, x]));
    // A line keeps the name it had when the month was made; the school's own translation is used while the name is the same.
    const named = (key: string, name: string) => { const x = byKey.get(key); return x && x.name === name ? itemName(x) : tx(name); };
    return rows.map(slip).map((s) => ({ ...s, lines: s.lines.map((l) => ({ ...l, name: named(l.key, l.name) })) }));
  }

  // ── Each person's pay ─────────────────────────────────────────────────────────

  async pays(t: TenantCtx): Promise<StaffPay[]> {
    const { heads } = await this.rules(t);
    const paid = new Set(heads.filter((h) => h.kind === 'earning').map((h) => h.key));
    const { rows } = await t.pool.query<{ id: string; name: string; designation: string; amounts: Record<string, number> | null; skip: string[] | null; account: string | null; bank_code: string | null; bank: string | null }>(
      `select x.*, p.amounts, p.skip, p.account, p.bank_code, p.bank from (${STAFF}) x left join staff_pay p on p.user_id = x.id order by x.name`);
    return rows.map((r) => ({ userId: r.id, name: r.name, designation: r.designation, amounts: r.amounts ?? {}, skip: r.skip ?? [], account: r.account ?? '', bankCode: r.bank_code ?? '', bank: r.bank ?? '',
      gross: Object.entries(r.amounts ?? {}).reduce((a, [k, n]) => a + (paid.has(k) ? n : 0), 0), set: r.amounts !== null }));
  }

  async setPay(t: TenantCtx, by: AuthedUser, userId: string, b: StaffPayPut): Promise<StaffPay> {
    const who = (await t.pool.query<{ name: string }>(`${STAFF} and u.id = $1`, [userId])).rows[0];
    if (!who) throw notFound(tx('That member of staff'));
    const { heads, rules } = await this.rules(t);
    const unknown = Object.keys(b.amounts).find((k) => !heads.some((h) => h.key === k));
    if (unknown) throw new ApiError('validation', tx('The salary head {key} is not one of the school’s now.', { key: unknown }));
    const skip = b.skip.filter((k) => rules.some((r) => r.key === k));
    const amounts = Object.fromEntries(Object.entries(b.amounts).filter(([, n]) => n > 0));
    await t.pool.query(`insert into staff_pay (user_id, amounts, skip, account, bank_code, bank, by_name) values ($1,$2,$3,$4,$5,$6,$7)
      on conflict (user_id) do update set amounts = excluded.amounts, skip = excluded.skip, account = excluded.account, bank_code = excluded.bank_code, bank = excluded.bank, by_name = excluded.by_name, updated_at = now()`,
      [userId, JSON.stringify(amounts), JSON.stringify(skip), b.account, b.bankCode, b.bank, by.name]);
    await this.audit.record(t, { actorId: by.id, actorName: by.name, action: 'payroll.pay_set', entity: 'staff', entityId: userId, detail: { name: who.name } });
    return (await this.pays(t)).find((p) => p.userId === userId)!;
  }

  // ── A month's run ─────────────────────────────────────────────────────────────

  async runs(t: TenantCtx): Promise<PayRun[]> {
    return (await t.pool.query<RunRow>(`${RUN} group by r.id order by r.month desc`)).rows.map(run);
  }

  async detail(t: TenantCtx, user: AuthedUser, id: string): Promise<PayRunDetail> {
    const r = (await t.pool.query<RunRow>(`${RUN} where r.id = $1 group by r.id`, [id])).rows[0];
    if (!r) throw notFound(tx('That month’s pay'));
    const slips = await this.read(t, (await t.pool.query<SlipRow>(`${SLIP} where p.run_id = $1 order by p.name`, [id])).rows);
    const missing = (await this.pays(t)).filter((p) => !p.set).map((p) => ({ userId: p.userId, name: p.name }));
    const { second } = await this.rules(t);
    return { ...run(r), slips, missing, secondPerson: second, canDecide: !second && user.permissions.includes('payroll.manage') };
  }

  /** Works out a month's pay for everyone whose pay is set, or works it out again while it has not gone for approval. */
  async make(t: TenantCtx, by: AuthedUser, month: string): Promise<PayRunDetail> {
    if (month > schoolToday().slice(0, 7)) throw new ApiError('validation', tx('That month has not started yet.'), { fields: { month: tx('Pick this month or one before it.') } });
    const was = (await t.pool.query<{ id: string; status: PayRunStatus }>('select id, status from pay_runs where month = $1', [month])).rows[0];
    if (was && was.status !== 'draft') throw new ApiError('conflict', tx('{month}’s pay has gone for approval: it cannot be worked out again.', { month: monthOf(month) }));
    const { heads, rules, basis } = await this.rules(t);
    const pays = (await this.pays(t)).filter((p) => p.set);
    if (!pays.length) throw new ApiError('conflict', tx('Set each member of staff’s pay first, on Staff pay.'));
    const register = (await this.settings.effective(t)).modules.includes('staffAttendance') ? await this.staffTime.month(t, month) : [];
    const days = new Map<string, StaffMonthRow>(register.map((r) => [r.userId, r]));
    const monthDays = Number(lastDay(month).slice(8));
    const id = was?.id ?? newId('pay');
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      if (was) await client.query('delete from payslips where run_id = $1', [id]);
      else await client.query('insert into pay_runs (id, month, made_by_id, made_by_name) values ($1,$2,$3,$4)', [id, month, by.id, by.name]);
      await client.query('update pay_runs set made_by_id = $2, made_by_name = $3, created_at = now() where id = $1', [id, by.id, by.name]);
      for (const p of pays) {
        const d = days.get(p.userId);
        const base = basis === 'working' ? (d?.schoolDays ?? monthDays) : basis === 'calendar' ? monthDays : Number(basis);
        const unpaid = Math.min(base, (d?.absent ?? 0) + (d?.leaveUnpaid ?? 0));
        const w = workPay(heads, rules, p.amounts, p.skip, { base, unpaid }, Number(month.slice(5)));
        await client.query(`insert into payslips (id, run_id, user_id, name, designation, days, lines, gross, deductions, net, employer, account, bank_code, bank)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
          [newId('slp'), id, p.userId, p.name, p.designation, JSON.stringify({ base, unpaid, paid: base - unpaid }), JSON.stringify(w.lines), w.gross, w.deductions, w.net, w.employer, p.account, p.bankCode, p.bank]);
      }
      await client.query('commit');
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    await this.audit.record(t, { actorId: by.id, actorName: by.name, action: 'payroll.run_made', entity: 'pay_run', entityId: id, detail: { month, people: pays.length } });
    return this.detail(t, by, id);
  }

  async remove(t: TenantCtx, by: AuthedUser, id: string): Promise<void> {
    const r = (await t.pool.query<{ month: string; status: PayRunStatus }>('select month, status from pay_runs where id = $1', [id])).rows[0];
    if (!r) throw notFound(tx('That month’s pay'));
    if (r.status !== 'draft') throw new ApiError('conflict', tx('{month}’s pay has gone for approval: it cannot be removed.', { month: monthOf(r.month) }));
    await t.pool.query('delete from pay_runs where id = $1', [id]);
    await this.audit.record(t, { actorId: by.id, actorName: by.name, action: 'payroll.run_removed', entity: 'pay_run', entityId: id, detail: { month: r.month } });
  }

  /** Sends the month's pay to the school's steps in Approvals, or approves it here where the school asks for no second person. */
  async approve(t: TenantCtx, by: AuthedUser, id: string): Promise<PayRunDetail> {
    const d = await this.detail(t, by, id);
    if (d.status !== 'draft') throw new ApiError('conflict', tx('{month}’s pay has already gone for approval.', { month: monthOf(d.month) }));
    if (!d.slips.length) throw new ApiError('conflict', tx('Nobody is paid in {month}: set each member of staff’s pay first.', { month: monthOf(d.month) }));
    if (!d.secondPerson) {
      await t.pool.query("update pay_runs set status = 'approved', approved_by_name = $2 where id = $1 and status = 'draft'", [id, by.name]);
      await this.audit.record(t, { actorId: by.id, actorName: by.name, action: 'payroll.run_approved', entity: 'pay_run', entityId: id, detail: { month: d.month } });
      return this.detail(t, by, id);
    }
    const aid = newId('apr');
    const moved = await t.pool.query("update pay_runs set status = 'waiting' where id = $1 and status = 'draft'", [id]);
    if (!moved.rowCount) throw new ApiError('conflict', tx('{month}’s pay has already gone for approval.', { month: monthOf(d.month) }));
    // The amount lets a school add a step for a large month (Approvals → Settings: a step "above" an amount).
    await t.pool.query("insert into approvals (id, kind, title, subtitle, requester_name, requested_by, subject_ref, payload) values ($1,'payroll',$2,$3,$4,$5,$6,$7)",
      [aid, keep('payroll', { month: d.month }), keep('payrollWho', { n: String(d.people), net: String(d.net) }), by.name, by.id, id, JSON.stringify({ runId: id, month: d.month, amount: Math.round(d.net) })]);
    await announceApproval(t, aid);
    await this.audit.record(t, { actorId: by.id, actorName: by.name, action: 'payroll.run_sent', entity: 'pay_run', entityId: id, detail: { month: d.month } });
    return this.detail(t, by, id);
  }

  /** Marks an approved month paid; each person hears their pay is on its way and finds the payslip in the app. */
  async paid(t: TenantCtx, by: AuthedUser, id: string): Promise<PayRunDetail> {
    const d = await this.detail(t, by, id);
    if (d.status !== 'approved') throw new ApiError('conflict', d.status === 'paid' ? tx('{month}’s pay is already paid.', { month: monthOf(d.month) }) : tx('{month}’s pay is not approved yet.', { month: monthOf(d.month) }));
    await t.pool.query("update pay_runs set status = 'paid', paid_on = $2 where id = $1 and status = 'approved'", [id, schoolToday()]);
    await this.audit.record(t, { actorId: by.id, actorName: by.name, action: 'payroll.run_paid', entity: 'pay_run', entityId: id, detail: { month: d.month } });
    const to = (await t.pool.query<{ id: string; phone: string | null; email: string | null }>('select id, phone, email from users where id = any($1)', [d.slips.map((s) => s.userId)])).rows;
    const net = new Map(d.slips.map((s) => [s.userId, s.net]));
    await this.messenger.notify(t, 'payroll.paid', to.filter((u) => u.phone || u.email).map((u) => ({ to: u.phone ?? '', email: u.email, vars: { month: () => monthOf(d.month), net: () => fmtMoney(net.get(u.id) ?? 0) } })));
    return this.detail(t, by, id);
  }

  // ── What comes out of it ──────────────────────────────────────────────────────

  /** The bank file: who is paid, into which account, how much. Only for a month that is approved. */
  async bankFile(t: TenantCtx, id: string): Promise<{ name: string; data: Buffer }> {
    const r = (await t.pool.query<{ month: string; status: PayRunStatus }>('select month, status from pay_runs where id = $1', [id])).rows[0];
    if (!r) throw notFound(tx('That month’s pay'));
    if (r.status !== 'approved' && r.status !== 'paid') throw new ApiError('conflict', tx('{month}’s pay is not approved yet.', { month: monthOf(r.month) }));
    const slips = (await t.pool.query<SlipRow>(`${SLIP} where p.run_id = $1 and p.net > 0 order by p.name`, [id])).rows;
    const code = await this.settings.value<string>(t, 'payroll.bankCodeName', 'Bank code');
    const title = tx('Bank file');
    const rows: (string | number)[][] = [[tx('Name'), tx('Account number'), ownText(code), tx('Bank'), tx('Amount'), tx('Reference')],
      ...slips.map((s) => [s.name, s.account, s.bank_code, s.bank, Number(s.net), tx('Pay {month}', { month: monthOf(r.month) })])];
    const missing = slips.filter((s) => !s.account).length;
    return { name: fileName(title, r.month), data: xlsx([{ name: title, title, money: [4], widths: [28, 22, 14, 22, 14, 22], rows,
      notes: [monthOf(r.month), ...(missing ? [tx('{n, plural, one {# person has} other {# people have}} no account number: pay them another way.', { n: missing })] : [])] }], await this.settings.look(t)) };
  }

  /** The month's register: every payslip in one sheet, a column for each head and deduction. */
  async register(t: TenantCtx, id: string): Promise<{ name: string; data: Buffer }> {
    const r = (await t.pool.query<{ month: string }>('select month from pay_runs where id = $1', [id])).rows[0];
    if (!r) throw notFound(tx('That month’s pay'));
    const slips = await this.read(t, (await t.pool.query<SlipRow>(`${SLIP} where p.run_id = $1 order by p.name`, [id])).rows);
    const cols = [...new Map(slips.flatMap((s) => s.lines).map((l) => [l.key, l.name])).entries()];
    const employer = [...new Map(slips.flatMap((s) => s.lines).filter((l) => l.employer).map((l) => [l.key, l.name])).entries()];
    const title = tx('Pay register');
    const head = [tx('Name'), tx('Days paid'), ...cols.map(([, n]) => n), tx('Earned'), tx('Taken off'), tx('Paid'), ...employer.map(([, n]) => tx('{name}: the school’s share', { name: n }))];
    const rows = slips.map((s) => [s.name, s.days.paid, ...cols.map(([k]) => s.lines.find((l) => l.key === k)?.amount ?? 0), s.gross, s.deductions, s.net,
      ...employer.map(([k]) => s.lines.find((l) => l.key === k)?.employer ?? 0)]);
    const money = head.map((_, i) => i).filter((i) => i >= 2);
    return { name: fileName(title, r.month), data: xlsx([{ name: title, title, notes: [monthOf(r.month)], money, rows: [head, ...rows] }], await this.settings.look(t)) };
  }

  /** One payslip as the school's template prints it; `own` limits it to that person's (the app). */
  async payslipPdf(t: TenantCtx, id: string, own?: string): Promise<{ name: string; data: Buffer }> {
    const s = (await t.pool.query<SlipRow & { status: PayRunStatus }>(`${SLIP.replace('select p.id', 'select r.status, p.id')} where p.id = $1`, [id])).rows[0];
    if (!s || (own && (s.user_id !== own || s.status !== 'paid'))) throw notFound(tx('That payslip'));
    const [p] = await this.read(t, [s]);
    if (!p) throw notFound(tx('That payslip'));
    const lines: PdfLine[] = [{ as: 'th', text: tx('Head'), right: tx('Amount'), bold: true },
      ...p.lines.filter((l) => l.kind === 'earning').map((l): PdfLine => ({ as: 'row', text: l.name, right: fmtMoney(l.amount), size: 11 })),
      ...p.lines.filter((l) => l.kind !== 'earning').map((l): PdfLine => ({ as: 'row', text: tx('{name} (taken off)', { name: l.name }), right: fmtMoney(l.amount), size: 11 }))];
    const school = String((await this.settings.doc(t)).values['school.name'] ?? t.info.name);
    const fill = { school, name: p.name, designation: p.designation, month: monthOf(p.month), days: String(p.days.base), paidDays: String(p.days.paid), gross: fmtMoney(p.gross),
      deductions: fmtMoney(p.deductions), net: fmtMoney(p.net), netInWords: titleCase(numberInWords(p.net, wordStyle(schoolLocale()))), account: [s.bank, s.account].filter(Boolean).join(' · '), date: fmtDate(schoolToday(), 'dayYear') };
    return { name: `${tx('Payslip')} ${p.month} ${p.name}.pdf`.replace(/[\\/:*?"<>|]+/g, '-'), ...(await this.docs.render(t, 'payslip', fill, lines)) };
  }

  /** The year's pay and tax form for one person: each month's pay and the tax taken off, for the tax year that starts in `year`. */
  async taxForm(t: TenantCtx, userId: string, year: number, own?: string): Promise<{ name: string; data: Buffer }> {
    if (own && own !== userId) throw notFound(tx('That form'));
    const v = await this.settings.settingsOf(t);
    const span = taxYearSpan(year, String(v['tax.yearStarts'] ?? '01-01'));
    const who = (await t.pool.query<{ name: string; designation: string; custom: Record<string, unknown> | null }>(
      'select u.name, coalesce(s.designation, \'\') designation, s.custom from users u left join staff s on s.user_id = u.id where u.id = $1', [userId])).rows[0];
    if (!who) throw notFound(tx('That member of staff'));
    const slips = (await t.pool.query<SlipRow>(`${SLIP} where p.user_id = $1 and r.status in ('approved', 'paid') and r.month between $2 and $3 order by r.month`,
      [userId, span.from.slice(0, 7), span.to.slice(0, 7)])).rows.map(slip);
    const rules = (await this.rules(t)).rules;
    const taxes = new Set(rules.filter((r) => r.kind === 'tax').map((r) => r.key));
    const taxOf = (s: Payslip) => s.lines.filter((l) => taxes.has(l.key)).reduce((a, l) => a + l.amount, 0);
    const lines: PdfLine[] = [{ as: 'th', text: tx('Month'), right: tx('Earned · tax taken off'), bold: true },
      ...slips.map((s): PdfLine => ({ as: 'row', text: monthOf(s.month), right: `${fmtMoney(s.gross)} · ${fmtMoney(taxOf(s))}`, size: 11 }))];
    if (!slips.length) lines.push({ text: tx('Nothing was paid in this year.'), size: 11 });
    const gross = slips.reduce((a, s) => a + s.gross, 0), tax = slips.reduce((a, s) => a + taxOf(s), 0), net = slips.reduce((a, s) => a + s.net, 0);
    const field = String(v['payroll.taxNumberField'] ?? '');
    const fill = { school: String(v['school.name'] ?? t.info.name), title: ownText(String(v['payroll.taxFormTitle'] ?? 'Pay and tax for the year')), name: who.name, designation: who.designation,
      taxNumber: field ? String(who.custom?.[field] ?? '') : '', from: fmtDate(span.from, 'dayYear'), to: fmtDate(span.to, 'dayYear'), year: span.label, gross: fmtMoney(gross), tax: fmtMoney(tax),
      net: fmtMoney(net), date: fmtDate(schoolToday(), 'dayYear') };
    return { name: `${who.name} ${span.label}.pdf`.replace(/[\\/:*?"<>|]+/g, '-'), ...(await this.docs.render(t, 'payTaxForm', fill, lines)) };
  }

  /** The tax year a day falls in, by the school's tax year (tax.yearStarts). */
  async taxYear(t: TenantCtx, day = schoolToday()): Promise<number> {
    return taxYearOf(day, await this.settings.value<string>(t, 'tax.yearStarts', '01-01'));
  }

  /** The app: a member of staff's own payslips, once each month is paid. */
  async mine(t: TenantCtx, userId: string): Promise<Payslip[]> {
    return this.read(t, (await t.pool.query<SlipRow>(`${SLIP} where p.user_id = $1 and r.status = 'paid' order by r.month desc limit 36`, [userId])).rows);
  }
}

@Controller('v1/payroll')
@RequireModule('payroll')
export class PayrollController {
  constructor(private readonly s: PayrollService) {}

  @Get('pay') @Require('payroll.read')
  pays(@Tenant() t: TenantCtx): Promise<StaffPay[]> { return this.s.pays(t); }

  @Put('pay/:userId') @Require('payroll.manage')
  setPay(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('userId') id: string, @Body(new ZodPipe(StaffPayPut)) b: StaffPayPut) { return this.s.setPay(t, u, id, b); }

  @Get('runs') @Require('payroll.read')
  runs(@Tenant() t: TenantCtx): Promise<PayRun[]> { return this.s.runs(t); }

  @Post('runs') @Require('payroll.manage')
  make(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(PayRunCreate)) b: PayRunCreate) { return this.s.make(t, u, b.month); }

  @Get('runs/:id') @Require('payroll.read')
  detail(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<PayRunDetail> { return this.s.detail(t, u, id); }

  @Delete('runs/:id') @HttpCode(204) @Require('payroll.manage')
  remove(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<void> { return this.s.remove(t, u, id); }

  @Post('runs/:id/approve') @HttpCode(200) @Require('payroll.manage')
  approve(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string) { return this.s.approve(t, u, id); }

  @Post('runs/:id/paid') @HttpCode(200) @Require('payroll.manage')
  paid(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string) { return this.s.paid(t, u, id); }

  @Get('runs/:id/bank.xlsx') @Require('payroll.manage')
  async bank(@Tenant() t: TenantCtx, @Param('id') id: string, @Res({ passthrough: true }) reply: FastifyReply): Promise<Buffer> {
    const f = await this.s.bankFile(t, id);
    asXlsx(reply, f.name);
    return f.data;
  }

  @Get('runs/:id/register.xlsx') @Require('payroll.read')
  async register(@Tenant() t: TenantCtx, @Param('id') id: string, @Res({ passthrough: true }) reply: FastifyReply): Promise<Buffer> {
    const f = await this.s.register(t, id);
    asXlsx(reply, f.name);
    return f.data;
  }

  @Get('slips/:id.pdf') @Require('payroll.read')
  async slipPdf(@Tenant() t: TenantCtx, @Param('id') id: string, @Res() reply: FastifyReply): Promise<void> { sendPdf(reply, await this.s.payslipPdf(t, id)); }

  @Get('tax-form/:userId.pdf') @Require('payroll.read')
  async taxForm(@Tenant() t: TenantCtx, @Param('userId') id: string, @Query('year') year: string | undefined, @Res() reply: FastifyReply): Promise<void> {
    sendPdf(reply, await this.s.taxForm(t, id, year && /^\d{4}$/.test(year) ? Number(year) : await this.s.taxYear(t)));
  }
}

/** The app: a member of staff's own payslips. */
@Controller('v1/f/payslips')
@RequireModule('payroll.appSlips')
export class FamilyPayrollController {
  constructor(private readonly s: PayrollService, private readonly f: FamilyService, @Inject(ENV) private readonly env: Env) {}

  private async me(t: TenantCtx, u: AuthedUser): Promise<string> {
    const w = await this.f.who(t, u);
    if (w.kind !== 'staff') throw forbidden(tx('This is for members of staff.'));
    return w.id;
  }

  @Get()
  async mine(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser): Promise<Payslip[]> { return this.s.mine(t, await this.me(t, u)); }

  @Get(':id.pdf')
  async pdf(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Res() reply: FastifyReply): Promise<void> {
    sendPdf(reply, await this.s.payslipPdf(t, id, await this.me(t, u)));
  }

  /** A ten-minute link the phone opens outside the app (as receipts are), checked now for this person's own paid slip. */
  @Post(':id/link') @HttpCode(200)
  async link(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Req() req: { headers: Record<string, string | string[] | undefined> }): Promise<{ url: string }> {
    const own = await this.me(t, u);
    await this.s.payslipPdf(t, id, own);
    const token = signLink(this.env.SECRETS_KEY, { p: 'doc', slug: t.info.slug, kind: 'payslip', id, own, lang: requestLanguage(req.headers['accept-language']) } satisfies DocLink, 600);
    return { url: `${this.env.API_BASE_URL.replace(/\/$/, '')}/hooks/doc/${token}` };
  }
}
