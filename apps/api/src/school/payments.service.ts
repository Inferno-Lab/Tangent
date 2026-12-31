import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { roundToCurrency, toMinor, schoolCurrency, schoolZone, roundMoney, currencyDigits, schoolInstant, fmtMoney, addDays, schoolToday, type OnlinePaymentRow, type ReconRow, type RefundRow, type UpiCheckRow, type UpiTold, tx } from '@tangent/contracts';
import { newId, type Job } from '@tangent/db';
import type { PaymentEvent } from '@tangent/integrations';
import { ApiError, forbidden, notFound } from '@tangent/nest-kit';
import { ENV, type Env } from '../env.js';
import { TenantService, type AuthedUser, type TenantCtx } from '../tenancy/tenant.js';
import { feeTitle } from './approval-text.js';
import { BEING_CHECKED } from './billing.js';
import { FeesService } from './fees.service.js';
import { AuthService } from '../auth/auth.service.js';
import { HubService } from './hub.service.js';
import { AuditService, Messenger, SettingsService } from './support.js';

/** A bill as an order pays it: `owed` is what is left on it, or the part of that being paid. */
type Bill = { id: string; title: string; owed: number; student_id: string; student: string; checking: boolean };

// The provider's word for how it was paid, as the school's method kinds; anything else is "online".
const METHODS: Record<string, string> = { upi: 'upi', card: 'card', netbanking: 'netbanking', nb: 'netbanking', wallet: 'wallet', bank: 'bank' };





/**
 * Online fee payments through the Hub's `payments` route: the family pays on the provider's page (no SDK in the app), the provider's
 * signed webhook marks the order paid, and the receipt is written once however often the webhook repeats. Refunds above the
 * school's limit need a second person; a daily job reconciles the provider's settlements with the receipts.
 */
@Injectable()
export class PaymentsService implements OnModuleInit {
  constructor(
    private readonly hubs: HubService,
    private readonly fees: FeesService,
    private readonly audit: AuditService,
    private readonly messenger: Messenger,
    private readonly settings: SettingsService,
    private readonly tenants: TenantService,
    private readonly auth: AuthService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onModuleInit(): void {
    this.hubs.handle('payments.reconcile', (job) => this.reconcileJob(job));
    const daily = (fn: (t: TenantCtx, day: string) => Promise<string>) => async (job: Job) => {
      const s = await this.hubs.schoolPool(job.schoolId ?? '');
      if (!s) return 'School not found.';
      return fn(await this.tenants.resolve(s.slug), String(job.payload.day ?? schoolToday()));
    };
    this.hubs.handle('fees.reminders', daily((t, day) => this.fees.dailyReminders(t, day)));
    this.hubs.handle('fees.lateFines', daily((t, day) => this.fees.lateFines(t, day)));
  }

  /** Payments families made online, for the admin's refunds. */
  async online(t: TenantCtx): Promise<OnlinePaymentRow[]> {
    const { rows } = await t.pool.query(
      `select p.id, p.receipt_no, s.name student, i.title, p.amount, p.refunded, p.paid_on::text, p.method, p.provider_payment_id from payments p
       join fee_invoices i on i.id = p.invoice_id join students s on s.id = i.student_id where p.provider_payment_id is not null order by p.created_at desc limit 200`);
    return rows.map((p) => ({ id: p.id, receiptNo: p.receipt_no, student: p.student, title: feeTitle(p.title), amount: p.amount, refunded: p.refunded, paidOn: p.paid_on, method: p.method, providerPaymentId: p.provider_payment_id }));
  }

  private base(): string { return this.env.API_BASE_URL.replace(/\/$/, ''); }

  /** A checkout for what is still owed on one invoice. */
  async order(t: TenantCtx, user: AuthedUser, invoiceId: string, studentId: string, payBy?: 'upi', typed?: number): Promise<{ orderId: string; url: string; amount: number }> {
    return this.orderMany(t, user, [invoiceId], studentId, null, payBy, typed);
  }

  /**
   * One checkout for what is still owed on several of a family's bills; `studentId` is the child the app is showing. `payBy` is the
   * app saying it can ask for the UPI number afterwards: an older app would take the money and never tell the school. `typed` is
   * the family's own amount: it pays these bills first, then the child's others by due date, and never more than is owed.
   */
  async orderMany(t: TenantCtx, user: AuthedUser, invoiceIds: string[], studentId: string, children: string[] | null = null, payBy?: 'upi', typed?: number): Promise<{ orderId: string; url: string; amount: number }> {
    const bills = (await t.pool.query<Bill>(
      `select i.id, i.title, invoice_owed(i)::float8 owed, i.student_id, s.name student, ${BEING_CHECKED} checking from fee_invoices i join students s on s.id = i.student_id where i.id = any($1) order by i.due_on, i.id`, [invoiceIds])).rows;
    if (bills.length !== new Set(invoiceIds).size || bills.some((b) => (children ? !children.includes(b.student_id) : b.student_id !== studentId))) throw notFound('That fee');
    const open = bills.filter((b) => b.owed > 0);
    if (!open.length) throw new ApiError('conflict', bills.length === 1 ? 'That fee is already paid.' : tx('These fees are already paid.'));
    if (open.some((b) => b.checking)) throw new ApiError('conflict', tx('The school is already checking a payment for this fee.'));
    const due = roundMoney(open.reduce((a, b) => a + b.owed, 0));
    const amount = typed === undefined ? due : roundToCurrency(typed, t.info.currency);
    const lines = amount === due ? open : await this.spread(t, studentId, open, amount);
    const who = (await t.pool.query<{ phone: string | null; email: string | null }>(
      'select g.phone, g.email from student_guardians sg join guardians g on g.id = sg.guardian_id where sg.student_id = $1 and sg.is_primary limit 1', [studentId])).rows[0];
    const r = await this.hubs.hub.resolve('payments', t.info.id, t.info.slug).catch((e: Error) => { throw new ApiError('school_unavailable', e.message); });
    if (!r.adapter.payments) throw new ApiError('school_unavailable', 'Online payment is not set up for this school yet.');
    if (r.adapter.payments.direct && payBy !== 'upi') throw new ApiError('conflict', tx('Update the app to pay fees online.'));
    const orderId = newId('ord');
    const kids = [...new Set(lines.map((b) => b.student))];
    const link = await r.adapter.payments.createLink(r.ctx, {
      amountMinor: toMinor(amount, t.info.currency), currency: t.info.currency, reference: `${t.info.slug}:${orderId}`,
      description: `${lines.length === 1 ? feeTitle(lines[0]!.title) : tx('{n, plural, one {# fee} other {# fees}}', { n: lines.length })} · ${kids.join(', ')}`.slice(0, 250),
      customer: { name: kids[0]!, phone: who?.phone ?? undefined, email: who?.email ?? undefined }, callbackUrl: `${this.base()}/hooks/paid/${t.info.slug}/${orderId}`,
      expiresAt: new Date(Date.now() + 24 * 3600_000),
    }).catch((e: Error) => { throw new ApiError('school_unavailable', tx('The payment page could not be opened: {message}', { message: e.message })); });
    await t.pool.query('insert into payment_orders (id, invoice_id, student_id, amount, provider, provider_order_id, checkout_url, created_by, lines) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [orderId, lines[0]!.id, studentId, amount, r.conn?.provider ?? 'sandbox', link.linkId, link.url, user.id, JSON.stringify(lines.map((b) => ({ invoiceId: b.id, amount: b.owed })))]);
    return { orderId, url: link.url, amount };
  }

  /** A family's own amount over its bills: the ones it chose first, then the child's others, each up to what is owed on it. */
  private async spread(t: TenantCtx, studentId: string, chosen: Bill[], amount: number): Promise<Bill[]> {
    const no = (message: string) => new ApiError('validation', message, { fields: { amount: message } });
    if (!(await this.settings.value<boolean>(t, 'fees.anyAmount', true))) throw no(tx('The school takes each fee whole.'));
    if (amount <= 0) throw no(tx('Enter an amount'));
    const others = (await t.pool.query<Bill>(
      `select i.id, i.title, invoice_owed(i)::float8 owed, i.student_id, s.name student, false checking from fee_invoices i join students s on s.id = i.student_id
       where i.student_id = $1 and i.id <> all($2) and invoice_owed(i) > 0 and not ${BEING_CHECKED} order by i.due_on, i.id`, [studentId, chosen.map((b) => b.id)])).rows;
    let left = amount;
    const lines: Bill[] = [];
    for (const b of [...chosen, ...others]) {
      if (left <= 0) break;
      lines.push({ ...b, owed: Math.min(left, b.owed) });
      left = roundMoney(left - b.owed);
    }
    if (left > 0) throw no(tx('At most {p0}.', { p0: fmtMoney(roundMoney(amount - left)) }));
    return lines;
  }

  /**
   * A checkout for an online application's fee: no bill or student yet, so the order is the application's. Null when the school
   * takes no payments online (the office then marks the fee paid at the desk).
   */
  async applicationOrder(t: TenantCtx, enquiryId: string, amount: number, who: { child: string; phone: string; email: string | null }): Promise<string | null> {
    const r = await this.hubs.hub.resolve('payments', t.info.id, t.info.slug).catch(() => null);
    // Paid straight to the school's UPI ID, nothing would say it came: the office takes this fee at the desk.
    if (!r?.adapter.payments || r.adapter.payments.direct) return null;
    const orderId = newId('ord');
    const link = await r.adapter.payments.createLink(r.ctx, {
      amountMinor: toMinor(amount, t.info.currency), currency: t.info.currency, reference: `${t.info.slug}:${orderId}`,
      description: tx('Application fee · {child}', { child: who.child }).slice(0, 250),
      customer: { name: who.child, phone: who.phone, email: who.email ?? undefined }, callbackUrl: `${this.base()}/hooks/paid/${t.info.slug}/${orderId}`,
      expiresAt: new Date(Date.now() + 7 * 24 * 3600_000),
    }).catch(() => null);
    if (!link) return null;
    await t.pool.query('insert into payment_orders (id, enquiry_id, amount, provider, provider_order_id, checkout_url) values ($1,$2,$3,$4,$5,$6)',
      [orderId, enquiryId, amount, r.conn?.provider ?? 'sandbox', link.linkId, link.url]);
    return link.url;
  }

  /** What the app polls while the family pays: the order and, once paid, its receipt as the app shows receipts. */
  async orderStatus(t: TenantCtx, orderId: string, studentIds: string[] | null) {
    const o = (await t.pool.query<{ id: string; invoice_id: string; student_id: string; status: string; payment_id: string | null }>('select * from payment_orders where id = $1', [orderId])).rows[0];
    if (!o || (studentIds && !studentIds.includes(o.student_id))) throw notFound('That payment');
    // The whole receipt: an order for several bills paid them all under one number.
    const lines = o.payment_id ? (await t.pool.query<{ id: string; title: string; student: string; amount: number; paid_on: string; method: string; reference: string; receipt_no: string }>(
      `select p.id, i.title, s.name student, p.amount::float8 amount, p.paid_on::text, p.method, coalesce(p.reference, p.receipt_no) reference, p.receipt_no
       from payments p join fee_invoices i on i.id = p.invoice_id join students s on s.id = i.student_id
       where p.receipt_no = (select receipt_no from payments where id = $1) and ($2::text[] is null or s.id = any($2)) order by p.id = $1 desc, i.due_on, p.id`, [o.payment_id, studentIds])).rows : [];
    const p = lines[0];
    return { id: o.id, status: o.status, receipt: p ? {
      id: p.id, number: p.receipt_no, installmentId: o.invoice_id, title: lines.length > 1 ? tx('{n, plural, one {# fee} other {# fees}}', { n: lines.length }) : feeTitle(p.title),
      amount: roundMoney(lines.reduce((a, l) => a + l.amount, 0)), paidOn: p.paid_on, method: p.method, reference: p.reference,
      lines: lines.length > 1 ? lines.map((l) => ({ title: feeTitle(l.title), student: l.student, amount: l.amount })) : [],
    } : null };
  }

  /** A provider's payment event (from the webhook or the sandbox checkout). Applied once per provider payment ID. */
  async apply(ev: PaymentEvent, schoolId: string | null = null): Promise<string> {
    if (ev.kind === 'refunded') return this.refunded(ev, schoolId);
    const [slug, orderId] = ev.reference.split(':');
    if (!slug || !orderId) return `Not one of our orders: ${ev.reference}`;
    const t = await this.tenants.resolve(slug);
    if (ev.kind === 'failed') {
      await t.pool.query("update payment_orders set status = 'failed' where id = $1 and status = 'created'", [orderId]);
      return `Payment failed for ${orderId}`;
    }
    const claimed = (await t.pool.query<{ invoice_id: string; student_id: string; enquiry_id: string | null; amount: number; lines: { invoiceId: string; amount: number }[] | null }>(
      "update payment_orders set status = 'paid', provider_payment_id = $2, method = $3, paid_at = now() where id = $1 and status in ('created','failed') returning invoice_id, student_id, enquiry_id, amount::float8, lines",
      [orderId, ev.providerPaymentId, ev.method ?? null])).rows[0];
    if (!claimed) return `Already applied: ${ev.providerPaymentId}`;
    // In the school's currency, from the provider's smallest unit (paise, cents, fils).
    const paid = roundMoney(ev.amountMinor / 10 ** currencyDigits(t.info.currency));
    // An application's fee: kept on the application (there is no student or bill yet), and in reconciliation by its payment.
    if (claimed.enquiry_id) {
      await t.pool.query("update enquiries set fee_paid = $2, fee_paid_on = $3, fee_ref = $4, updated_at = now() where id = $1", [claimed.enquiry_id, paid, schoolToday(), ev.providerPaymentId.slice(0, 60)]);
      await this.audit.record(t, { actorName: 'Online payment', action: 'admission.fee_paid', entity: 'enquiry', entityId: claimed.enquiry_id, detail: { amount: paid } });
      return `Application fee ${fmtMoney(paid)} paid`;
    }
    try {
      // Several bills are paid as the order listed them, so only when what arrived is what was asked; one bill takes what came.
      const lines = claimed.lines?.length ? claimed.lines : [{ invoiceId: claimed.invoice_id, amount: paid }];
      if (claimed.lines?.length && Math.abs(paid - claimed.amount) > 1e-6) throw new Error(tx('{paid} arrived for an order of {amount}.', { paid: fmtMoney(paid), amount: fmtMoney(claimed.amount) }));
      const done = await this.fees.receipt(t, { id: 'online', name: 'Online payment' }, {
        studentId: claimed.student_id, lines, toCredit: 0, method: METHODS[ev.method ?? ''] ?? 'online', reference: ev.providerPaymentId.slice(0, 60),
      }, { providerPaymentId: ev.providerPaymentId });
      await t.pool.query('update payment_orders set payment_id = $2 where id = $1', [orderId, done.paymentIds[0]]);
      return `Paid ${fmtMoney(paid)}: receipt ${done.receiptNo}`;
    } catch (e) {
      // Money arrived but no receipt could be written (the invoice was settled at the desk meanwhile): listed for the office to refund,
      // and the family's app is told the school will sort it out rather than waiting for a receipt that will not come.
      await this.unreceipted(t, orderId, ev.providerPaymentId, paid, e as Error);
      return `Paid but not receipted: ${(e as Error).message}`;
    }
  }

  private async unreceipted(t: TenantCtx, orderId: string, paymentRef: string, paid: number, e: Error): Promise<void> {
    await t.pool.query("update payment_orders set status = 'review' where id = $1", [orderId]);
    await t.pool.query('insert into reconciliation (id, day, provider_payment_id, provider_amount, receipt_amount, problem) values ($1,$2,$3,$4,null,$5) on conflict do nothing',
      [newId('rec'), schoolToday(), paymentRef, paid, `Paid online but not receipted: ${e.message}`]);
  }

  // ── Paid straight to the school's UPI ID ────────────────────────────────────

  /**
   * What the family's phone says after the UPI app. A phone's word can be made up, so "paid" never pays the bill: it only puts the
   * payment, with its UPI number, in front of the office.
   */
  async upiTold(t: TenantCtx, orderId: string, studentIds: string[] | null, b: UpiTold): Promise<{ status: string }> {
    const o = (await t.pool.query<{ student_id: string; provider: string; lines: { invoiceId: string }[] }>('select student_id, provider, lines from payment_orders where id = $1', [orderId])).rows[0];
    if (!o || o.provider !== 'upi' || (studentIds && !studentIds.includes(o.student_id))) throw notFound('That payment');
    if (b.outcome === 'failed') {
      await t.pool.query("update payment_orders set status = 'failed' where id = $1 and status = 'created'", [orderId]);
    } else {
      const used = () => new ApiError('conflict', tx('This payment number was already used for a fee.'), { fields: { utr: tx('This payment number was already used for a fee.') } });
      if ((await t.pool.query("select 1 from payments where reference = $1 and cancelled_at is null", [b.utr])).rowCount) throw used();
      const client = await t.pool.connect();
      try {
        await client.query('begin');
        // The bills are held first and looked at after, so two phones cannot both put one bill in front of the office.
        const bills = o.lines.map((l) => l.invoiceId);
        await client.query('select 1 from fee_invoices where id = any($1) order by id for update', [bills]);
        if ((await client.query(`select 1 from payment_orders where status = 'checking' and id <> $2 and exists (select 1 from jsonb_array_elements(lines) l where l->>'invoiceId' = any($1))`, [bills, orderId])).rowCount) throw new ApiError('conflict', tx('The school is already checking a payment for this fee.'));
        const done = await client.query("update payment_orders set status = 'checking', utr = $2, claimed_at = now(), decided_by = null, decided_at = null, decline_note = '' where id = $1 and status in ('created','failed','checking')", [orderId, b.utr]);
        if (!done.rowCount) throw new ApiError('conflict', tx('The school has already answered this payment.'));
        await client.query('commit');
      } catch (e) {
        await client.query('rollback').catch(() => undefined);
        if ((e as { code?: string }).code === '23505') throw used();
        throw e;
      } finally {
        client.release();
      }
    }
    return { status: (await t.pool.query<{ status: string }>('select status from payment_orders where id = $1', [orderId])).rows[0]!.status };
  }

  /** Payments the office looks for in the bank: those waiting, the longest first, then what was answered lately. */
  async upiChecks(t: TenantCtx, id: string | null = null): Promise<UpiCheckRow[]> {
    const { rows } = await t.pool.query<{ id: string; status: string; amount: number; utr: string; claimed_at: Date; decided_at: Date | null; decline_note: string; decided_by: string | null; receipt_no: string | null; students: string[]; classes: string[]; titles: string[] }>(
      `select o.id, o.status, o.amount::float8, o.utr, o.claimed_at, o.decided_at, o.decline_note, u.name decided_by, p.receipt_no, b.students, b.classes, b.titles
       from payment_orders o left join users u on u.id = o.decided_by left join payments p on p.id = o.payment_id
       cross join lateral (select array_agg(distinct s.name) students, array_agg(distinct c.name) classes, array_agg(i.title order by i.due_on, i.id) titles from jsonb_array_elements(o.lines) l
         join fee_invoices i on i.id = l->>'invoiceId' join students s on s.id = i.student_id join classes c on c.id = s.class_id) b
       where o.claimed_at is not null and ($1::text is null or o.id = $1)
       order by o.status = 'checking' desc, case when o.status = 'checking' then o.claimed_at end, o.decided_at desc limit 200`, [id]);
    const state = { checking: 'checking', failed: 'not_received', review: 'review' } as const;
    return rows.map((r) => ({ id: r.id, student: (r.students ?? []).join(', '), className: (r.classes ?? []).join(', '), titles: (r.titles ?? []).map(feeTitle), amount: r.amount, utr: r.utr, claimedAt: r.claimed_at.toISOString(),
      status: state[r.status as keyof typeof state] ?? 'received', decidedBy: r.decided_by, decidedAt: r.decided_at?.toISOString() ?? null, note: r.decline_note, receiptNo: r.receipt_no }));
  }

  /** The office has looked in the bank. Received: the receipt is written, once however often it is pressed. Not there: the family is told why. */
  async upiDecide(t: TenantCtx, user: AuthedUser, id: string, b: { received: boolean; note: string }): Promise<UpiCheckRow> {
    const o = (await t.pool.query<{ student_id: string; amount: number; utr: string; lines: { invoiceId: string; amount: number }[] }>(
      `update payment_orders set status = $2, decided_by = $3, decided_at = now(), decline_note = $4, method = 'upi', paid_at = case when $2 = 'paid' then now() end
       where id = $1 and status = 'checking' returning student_id, amount::float8, utr, lines`, [id, b.received ? 'paid' : 'failed', user.id, b.received ? '' : b.note])).rows[0];
    if (!o) {
      if (!(await this.upiChecks(t, id)).length) throw notFound('That payment');
      throw new ApiError('conflict', tx('This payment has already been answered.'));
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: b.received ? 'upi.received' : 'upi.not_received', entity: 'payment_order', entityId: id, detail: { amount: o.amount, utr: o.utr } });
    if (b.received) {
      try {
        const done = await this.fees.receipt(t, user, { studentId: o.student_id, lines: o.lines, toCredit: 0, method: 'upi', reference: o.utr }, {});
        await t.pool.query('update payment_orders set payment_id = $2 where id = $1', [id, done.paymentIds[0]]);
      } catch (e) {
        await this.unreceipted(t, id, o.utr, o.amount, e as Error);
      }
    } else {
      const g = await t.pool.query<{ phone: string | null; email: string | null }>('select distinct g.phone, g.email from student_guardians sg join guardians g on g.id = sg.guardian_id where sg.student_id = $1 and sg.gets_bills', [o.student_id]);
      await this.messenger.notify(t, 'fees.notReceived', g.rows.filter((r) => r.phone || r.email).map((r) => ({ to: r.phone ?? '', email: r.email, vars: { amount: () => fmtMoney(o.amount), number: o.utr, reason: b.note } })));
    }
    return (await this.upiChecks(t, id))[0]!;
  }

  /** The provider confirms a refund: marked done in the connection's school, or (a Tangent-wide connection) whichever school sent it. */
  private async refunded(ev: PaymentEvent, schoolId: string | null): Promise<string> {
    if (!ev.refundId) return 'A refund without its ID';
    // ponytail: a shared connection looks through every live school; keep refund IDs in the registry if that list grows past a few hundred.
    const ids = schoolId ? [schoolId] : await this.hubs.liveSchools();
    for (const id of ids) {
      const s = await this.hubs.schoolPool(id).catch(() => null);
      const r = await s?.pool.query("update refunds set status = 'done', done_at = now() where provider_refund_id = $1 and status = 'sent'", [ev.refundId]);
      if (r?.rowCount) return `Refund ${ev.refundId} confirmed at ${s!.slug}`;
    }
    return `Refund ${ev.refundId} not found (already confirmed, or not ours)`;
  }

  // ── Refunds (admin) ─────────────────────────────────────────────────────────

  async refunds(t: TenantCtx, user: AuthedUser, id?: string): Promise<RefundRow[]> {
    const { rows } = await t.pool.query(
      `select r.*, p.receipt_no, s.name student, ru.name requested_name, au.name approved_name from refunds r join payments p on p.id = r.payment_id join fee_invoices i on i.id = p.invoice_id
       join students s on s.id = i.student_id left join users ru on ru.id = r.requested_by left join users au on au.id = r.approved_by where $1::text is null or r.id = $1 order by r.created_at desc limit 100`, [id ?? null]);
    // The one who asked decides it only where nobody else could.
    const alone = rows.some((r) => r.status === 'requested' && r.requested_by === user.id) && user.permissions.includes('fees.refund') && (await this.settings.nobodyElse(t, ['fees.refund'], [user.id]));
    return rows.map((r) => ({ mine: r.requested_by === user.id, ...(alone && r.requested_by === user.id ? { alone } : {}), id: r.id, paymentId: r.payment_id, receiptNo: r.receipt_no, student: r.student, amount: r.amount, reason: r.reason, status: r.status,
      requestedBy: r.requested_name, approvedBy: r.approved_name, error: r.error, createdAt: r.created_at.toISOString(), decisionNote: r.decision_note ?? '' }));
  }

  /** Asks for a refund on an online payment. Above the school's limit it waits for a second person with the same permission. */
  async requestRefund(t: TenantCtx, user: AuthedUser, paymentId: string, amount: number, reason: string): Promise<RefundRow> {
    const id = newId('rfd');
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      // The payment is locked while what is left on it is counted, so two refunds asked for at once cannot both take the same money.
      const p = (await client.query<{ amount: number; refunded: number; provider_payment_id: string | null }>('select amount, refunded, provider_payment_id from payments where id = $1 for update', [paymentId])).rows[0];
      if (!p) throw notFound('That payment');
      if (!p.provider_payment_id) throw new ApiError('validation', 'Only payments made online can be refunded here. Cash and cheques are returned at the desk.');
      // Waiting for approval: a refund sent is already in `refunded`.
      const pending = Number((await client.query<{ n: string }>("select coalesce(sum(amount), 0) n from refunds where payment_id = $1 and status = 'requested'", [paymentId])).rows[0]!.n);
      const left = p.amount - p.refunded - pending;
      if (amount > left) throw new ApiError('validation', tx('At most {p0} can be refunded on this payment.', { p0: fmtMoney(Math.max(0, left)) }), { fields: { amount: 'That is more than can be refunded.' } });
      await client.query('insert into refunds (id, payment_id, amount, reason, requested_by) values ($1,$2,$3,$4,$5)', [id, paymentId, amount, reason, user.id]);
      await client.query('commit');
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'refund.requested', entity: 'payment', entityId: paymentId, detail: { amount } });
    const limit = await this.settings.value<number>(t, 'fees.refundApprovalAbove', 5000);
    if (amount <= limit && (await this.claim(t, user, id))) await this.send(t, user, id);
    return (await this.refunds(t, user, id))[0]!;
  }

  /** Takes a waiting refund for one decision, once: two approvals at once (two people, or a double click) send it once. */
  // ponytail: a server that dies between the claim and the provider leaves the refund claimed; it is then handled by hand.
  private async claim(t: TenantCtx, user: AuthedUser, id: string): Promise<boolean> {
    return !!(await t.pool.query("update refunds set approved_by = $2 where id = $1 and status = 'requested' and approved_by is null", [id, user.id])).rowCount;
  }

  async decideRefund(t: TenantCtx, user: AuthedUser, id: string, yes: boolean, note = '', password?: string): Promise<RefundRow> {
    const r = (await t.pool.query<{ status: string; requested_by: string | null }>('select status, requested_by from refunds where id = $1', [id])).rows[0];
    if (!r) throw notFound('That refund');
    const alone = r.requested_by === user.id && (await this.settings.nobodyElse(t, ['fees.refund'], [user.id]));
    if (r.requested_by === user.id && !alone) throw forbidden('A second person has to approve this refund.');
    if (alone && yes) await this.auth.confirmPassword(t, user.id, password);
    if (r.status !== 'requested' || !(await this.claim(t, user, id))) throw new ApiError('conflict', 'This refund is not waiting for approval.');
    if (!yes) {
      await t.pool.query("update refunds set status = 'rejected', done_at = now(), decision_note = $2 where id = $1", [id, note]);
      await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'refund.rejected', entity: 'refund', entityId: id });
    } else {
      await this.send(t, user, id);
      if (alone) await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'approval.alone', entity: 'refund', entityId: id });
    }
    return (await this.refunds(t, user, id))[0]!;
  }

  /** Sends an approved refund to the provider and takes it off the receipt. */
  private async send(t: TenantCtx, user: AuthedUser, id: string): Promise<void> {
    const r = (await t.pool.query<{ amount: number; reason: string; payment_id: string; provider_payment_id: string; receipt_no: string; student_id: string }>(
      'select r.amount, r.reason, r.payment_id, p.provider_payment_id, p.receipt_no, i.student_id from refunds r join payments p on p.id = r.payment_id join fee_invoices i on i.id = p.invoice_id where r.id = $1', [id])).rows[0]!;
    try {
      const route = await this.hubs.hub.resolve('payments', t.info.id, t.info.slug);
      const out = await route.adapter.payments!.refund(route.ctx, r.provider_payment_id, toMinor(r.amount, t.info.currency), r.reason, t.info.currency);
      await t.pool.query("update refunds set status = 'sent', provider_refund_id = $2, approved_by = $3 where id = $1", [id, out.refundId, user.id]);
      await t.pool.query('update payments set refunded = refunded + $2 where id = $1', [r.payment_id, r.amount]);
      await t.pool.query("update payment_orders set status = case when (select amount - refunded from payments where id = $1) <= 0 then 'refunded' else 'partial_refund' end where payment_id = $1", [r.payment_id]);
      await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'refund.sent', entity: 'payment', entityId: r.payment_id, detail: { amount: r.amount, refundId: out.refundId } });
      const g = (await t.pool.query<{ phone: string | null; email: string | null }>('select g.phone, g.email from student_guardians sg join guardians g on g.id = sg.guardian_id where sg.student_id = $1 and sg.gets_bills', [r.student_id])).rows;
      await this.messenger.notify(t, 'fees.refunded', g.filter((x) => x.phone).map((x) => ({ to: x.phone!, email: x.email, vars: { receipt: r.receipt_no, amount: () => fmtMoney(r.amount) } })));
    } catch (e) {
      await t.pool.query("update refunds set status = 'failed', error = $2, approved_by = $3 where id = $1", [id, (e as Error).message.slice(0, 300), user.id]);
    }
  }

  // ── Reconciliation ──────────────────────────────────────────────────────────

  async reconciliation(t: TenantCtx): Promise<ReconRow[]> {
    const { rows } = await t.pool.query('select id, day::text as day, provider_payment_id, provider_amount, receipt_amount, problem, resolved_at, note from reconciliation order by 2 desc, created_at desc limit 200');
    return rows.map((r) => ({ id: r.id, day: r.day, providerPaymentId: r.provider_payment_id, providerAmount: r.provider_amount,
      receiptAmount: r.receipt_amount, problem: tx(r.problem), resolved: !!r.resolved_at, note: r.note ?? '' }));
  }

  async resolveRecon(t: TenantCtx, user: AuthedUser, id: string, note: string): Promise<void> {
    const { rowCount } = await t.pool.query('update reconciliation set resolved_at = now(), note = $2 where id = $1 and resolved_at is null', [id, note]);
    if (!rowCount) throw notFound('That finding');
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'reconciliation.resolved', entity: 'reconciliation', entityId: id });
  }

  /** Daily: yesterday's provider payments against yesterday's online receipts; each difference is listed once. */
  private async reconcileJob(job: Job): Promise<string> {
    const s = await this.hubs.schoolPool(job.schoolId ?? '');
    if (!s) return 'School not found.';
    const day = addDays(String(job.payload.day ?? schoolToday()), -1);
    const route = await this.hubs.hub.resolve('payments', s.id, s.slug).catch(() => null);
    if (!route?.adapter.payments?.settlements || route.sandbox) return 'No provider to reconcile with.';
    const from = schoolInstant(day);
    const theirs = await route.adapter.payments.settlements(route.ctx, from, new Date(from.getTime() + 24 * 3600_000));
    // Receipts, and application fees (paid online before there is a student to receipt).
    const ours = (await s.pool.query<{ provider_payment_id: string; amount: number }>(
      `select provider_payment_id, amount::float8 from payments where paid_on = $1 and provider_payment_id is not null
       union all select provider_payment_id, amount::float8 from payment_orders where enquiry_id is not null and status = 'paid' and (paid_at at time zone $2)::date = $1`, [day, schoolZone()])).rows;
    const mine = new Map(ours.map((o) => [o.provider_payment_id, o.amount]));
    const problems: [string, number | null, number | null, string][] = [];
    for (const p of theirs) {
      const r = mine.get(p.providerPaymentId);
      const theirAmount = roundMoney(p.amountMinor / 10 ** currencyDigits(schoolCurrency()));
      if (r === undefined) problems.push([p.providerPaymentId, theirAmount, null, 'The provider took this payment but there is no receipt.']);
      else if (toMinor(r, schoolCurrency()) !== p.amountMinor) problems.push([p.providerPaymentId, theirAmount, r, 'The amounts differ.']);
      mine.delete(p.providerPaymentId);
    }
    for (const [id, amount] of mine) problems.push([id, null, amount, 'There is a receipt but the provider has no such payment.']);
    for (const [id, theirAmt, ourAmt, problem] of problems) {
      await s.pool.query('insert into reconciliation (id, day, provider_payment_id, provider_amount, receipt_amount, problem) values ($1,$2,$3,$4,$5,$6) on conflict do nothing',
        [newId('rec'), day, id, theirAmt, ourAmt, problem]);
    }
    return `${theirs.length} provider payments, ${problems.length} differences on ${day}.`;
  }
}
