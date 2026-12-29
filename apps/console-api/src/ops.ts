import { Body, Controller, Delete, Get, HttpCode, Inject, Injectable, Logger, Param, Post, Put, Query, Res, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { POOLS, REGISTRY } from './tokens.js';
import { MODULES, activeModules, closeModules, featureByKey, moduleByKey } from '@tangent/config-engine';
import { fmtDate, fmtMoney, schoolToday, roundToCurrency, CellCreate, CellPatch, FlagSet, DEPLOY_TARGET_LABELS, auditLabel, auditDetail, CONSOLE_ROLES, type AuditRow, type ConsoleRole, type FleetSummary, type ConsoleUserRow, type FlagRow, type EntitlementDoc, type EntitlementRow, type InvoiceRowC, type SupportSessionRow, type SupportToken, type TeamAnswer, PolicyPut, type PolicyDoc, type PolicySaved, InvoicePayment, InvoiceNote, tx } from '@tangent/contracts';
import { fileName, migrate, newId, pg, scheduleJob, xlsx } from '@tangent/db';
import type { FastifyReply } from 'fastify';
import { ApiError, ZodPipe, alert, asXlsx, notFound } from '@tangent/nest-kit';
import { hashPassword, randomToken, seal, sealedWith, sha256, signJwt, unseal, verifyPassword } from '@tangent/security';
import type { PoolManager, Registry } from '@tangent/tenancy';
import { Db, Me, Needs, type AuditCheck, type ConsoleUser, type reg } from './core.js';
import { z } from 'zod';
import { ENV, testTrack, type Env } from './env.js';
import { adminUrlFor } from './provisioning/drivers.js';
import { PlatformHub } from './platform-hub.js';
import { Blueprints } from './provisioning/provisioner.js';
import { Wizard } from './wizard.js';
import { Actions } from './actions.js';
import { Policy, changesOf, loosens } from './policy.js';
import { Releases } from './releases.js';
import { Schools } from './schools.js';
import { PRICED_SCHOOLS, dueFor, inTrial, lastDayOf, priceMonth, type PricedSchool } from './pricing.js';

type SchoolRecord = typeof reg.schools.$inferSelect;

/** The first super admin's password when BOOTSTRAP_PASSWORD is not set: fine on a laptop, refused on a server people use. */
const DEFAULT_BOOTSTRAP_PASSWORD = 'nest2026';

const TeamInvite = z.object({ name: z.string().max(120), email: z.string().max(160), roles: z.array(z.string().max(40)).max(CONSOLE_ROLES.length) });
type TeamInvite = z.infer<typeof TeamInvite>;
const TeamPatch = z.object({ roles: z.array(z.string().max(40)).max(CONSOLE_ROLES.length).optional(), status: z.enum(['active', 'disabled']).optional(), resetAuthenticator: z.boolean().optional() });
type TeamPatch = z.infer<typeof TeamPatch>;

/** Looks at every school on a timer: is its database answering, how fast, and how many students. Opens and closes incidents. */
@Injectable()
export class Health implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('Health');
  private stop: (() => void) | undefined;
  private readonly misses = new Map<string, number>();

  constructor(
    private readonly db: Db,
    @Inject(POOLS) private readonly pools: PoolManager,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onApplicationBootstrap(): void {
    if (this.env.NODE_ENV === 'test' || !this.env.PROBE_SECONDS) return;
    this.stop = scheduleJob(this.db.pool, 'probes', this.env.PROBE_SECONDS * 1000, () => this.probeAll(), () => undefined);
  }

  onApplicationShutdown(): void {
    this.stop?.();
  }

  /** Checks every running school now, or just one (a school's Technical tab). */
  async probeAll(schoolId?: string): Promise<number> {
    const { rows } = await this.db.query<SchoolRecord>("select * from schools where deleted_at is null and db_url_sealed is not null and status in ('live','suspended') and ($1::text is null or id = $1)", [schoolId ?? null]);
    await Promise.all(rows.map((s) => this.probe(s).catch((err) => this.log.warn(`${s.slug}: ${(err as Error).message}`))));
    return rows.length;
  }

  private async probe(s: SchoolRecord): Promise<void> {
    const started = Date.now();
    let ok = true;
    let students = s.studentsCount;
    try {
      const pool = this.pools.get(s.slug, unseal(s.dbUrlSealed!, this.env.SECRETS_KEY));
      students = Number((await pool.query<{ n: string }>("select count(*) n from students where status = 'active'")).rows[0]?.n ?? 0);
    } catch {
      ok = false;
    }
    const ms = Date.now() - started;
    const health = !ok ? 'down' : ms > 1500 ? 'degraded' : 'ok';
    await this.db.pool.query('update schools set health = $2, health_ms = $3, health_at = now(), students_count = $4 where id = $1', [s.id, health, ok ? ms : null, students]);
    const missed = ok ? 0 : (this.misses.get(s.id) ?? 0) + 1;
    this.misses.set(s.id, missed);
    if (missed === 2) {
      await this.db.pool.query("insert into incidents (id, title, state, school_id) values ($1,$2,'open',$3)", [newId('inc'), `${s.name} is not answering`, s.id]);
      await this.db.pool.query('update schools set last_incident = $2 where id = $1', [s.id, `${s.name} was unreachable`]);
      alert(`${s.name} (${s.slug}) is not answering: two health checks in a row failed.`);
    }
    if (ok) {
      const r = await this.db.pool.query("update incidents set state = 'resolved', resolved_at = now() where school_id = $1 and state = 'open'", [s.id]);
      if (r.rowCount) alert(`${s.name} (${s.slug}) is answering again.`);
    }
  }
}

@Injectable()
export class Support {
  constructor(
    private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private row(r: typeof reg.supportSessions.$inferSelect): SupportSessionRow {
    return { id: r.id, schoolId: r.schoolId, schoolName: r.schoolName, reason: r.reason, status: r.status as SupportSessionRow['status'], expiresAt: r.expiresAt?.toISOString() ?? null, startedBy: r.startedBy };
  }

  async list(): Promise<SupportSessionRow[]> {
    await this.db.pool.query("update support_sessions set status = 'expired' where status = 'active' and expires_at < now()");
    const { rows } = await this.db.query<typeof reg.supportSessions.$inferSelect>('select * from support_sessions order by created_at desc limit 50');
    return rows.map((r) => this.row(r));
  }

  /** A read-only look inside one school for 30 minutes, with a reason on record. The token only opens that school. */
  async start(user: ConsoleUser, schoolId: string, reason: string): Promise<SupportToken & { session: SupportSessionRow }> {
    if (reason.trim().length < 5) throw new ApiError('validation', 'Say why you need to look inside, in a few words.', { fields: { reason: 'A reason is required.' } });
    const { rows } = await this.db.query<SchoolRecord>('select * from schools where (id = $1 or slug = $1) and deleted_at is null', [schoolId]);
    const school = rows[0];
    if (!school) throw notFound('That school');
    if (school.status === 'onboarding') throw new ApiError('conflict', 'This school is still being set up.');
    const id = newId('sup');
    const expires = new Date(Date.now() + 30 * 60_000);
    await this.db.pool.query("insert into support_sessions (id, school_id, school_name, reason, status, expires_at, started_by) values ($1,$2,$3,$4,'active',$5,$6)", [id, school.id, school.name, reason.trim(), expires, user.email]);
    await this.db.audit(user.email, 'support.started', 'school', school.id, { reason: reason.trim() });
    // Support looks at the whole school (classes.all widens what it reads; the session can change nothing).
    const perms = ['students.read', 'attendance.read', 'fees.read', 'notices.read', 'approvals.read', 'timetable.read', 'settings.read', 'staff.read', 'reports.read', 'classes.all'];
    const token = signJwt({ sub: `support:${user.id}`, aud: school.slug, sid: id, name: `${user.name} (Tangent support)`, perms, support: true }, this.env.JWT_SECRET, 30 * 60);
    const row = (await this.db.query<typeof reg.supportSessions.$inferSelect>('select * from support_sessions where id = $1', [id])).rows[0]!;
    return { token, adminUrl: adminUrlFor(this.env, school.webAddress || school.slug, school.addressing, school.customDomain), expiresAt: expires.toISOString(), session: this.row(row) };
  }

  async end(user: ConsoleUser, id: string): Promise<void> {
    await this.db.pool.query("update support_sessions set status = 'ended', expires_at = now() where id = $1 and status = 'active'", [id]);
    await this.db.audit(user.email, 'support.ended', 'support', id);
  }
}


@Injectable()
export class Admin {
  constructor(private readonly db: Db, @Inject(REGISTRY) private readonly registry: Registry, private readonly actions: Actions, private readonly platform: PlatformHub, @Inject(ENV) private readonly env: Env) {
    actions.handle('team.grant', (_school, params, by) => this.approvedTeamChange(params, by));
  }

  async flags(): Promise<FlagRow[]> {
    const { rows } = await this.db.pool.query<{ key: string; school_id: string; label: string; enabled: boolean; updated_by: string; updated_at: Date }>('select * from flags order by key, school_id');
    return rows.map((r) => ({ key: r.key, label: r.label, scope: r.school_id === '*' ? 'fleet' : 'school', schoolId: r.school_id === '*' ? null : r.school_id, enabled: r.enabled, updatedBy: r.updated_by, updatedAt: r.updated_at.toISOString() }));
  }

  async setFlag(user: string, key: string, schoolId: string | null, enabled: boolean, label?: string): Promise<void> {
    // A pause names a module or a feature, in the letters its key has (staffAttendance, transport.liveBus).
    const paused = key.startsWith('kill.') ? key.slice(5) : null;
    if (paused !== null && !moduleByKey(paused) && !featureByKey(paused)) throw new ApiError('validation', 'There is no such module or feature to pause.');
    if (paused === null && !/^[a-z][a-z0-9._-]{2,60}$/.test(key)) throw new ApiError('validation', 'A flag key is lowercase letters, numbers, dots or dashes.');
    await this.db.pool.query(
      `insert into flags (key, school_id, label, enabled, updated_by) values ($1,$2,$3,$4,$5)
       on conflict (key, school_id) do update set enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = now()`, [key, schoolId ?? '*', label || key, enabled, user]);
    await this.db.audit(user, 'flag.set', 'flag', key, { schoolId, enabled });
    // Schools' cached records carry their flags: a pause or a lift takes effect at once, not after the cache runs out.
    this.registry.invalidate();
  }

  /** A flag for one school is cleared (the fleet value applies again); a fleet flag goes with every school's value of it. */
  async removeFlag(user: string, key: string, schoolId: string | null): Promise<void> {
    const r = await this.db.pool.query(schoolId ? 'delete from flags where key = $1 and school_id = $2' : 'delete from flags where key = $1', schoolId ? [key, schoolId] : [key]);
    if (!r.rowCount) throw notFound('That flag');
    await this.db.audit(user, 'flag.removed', 'flag', key, { schoolId });
    this.registry.invalidate();
  }

  async invoices(): Promise<InvoiceRowC[]> {
    const { rows } = await this.db.pool.query<{ id: string; school_id: string; school_name: string; period: string; amount: string; status: string; lines: InvoiceRowC['lines']; sent_at: Date | null; sent_to: string | null;
      currency: string; cancelled_at: Date | null; cancel_note: string | null; dispute_note: string | null; reminders: InvoiceRowC['reminders']; payments: InvoiceRowC['payments'] | null }>(
      `select i.id, i.school_id, i.school_name, i.period, i.amount, i.currency, i.status, i.lines, i.sent_at, i.sent_to, i.cancelled_at, i.cancel_note, i.dispute_note, i.reminders,
         (select json_agg(json_build_object('id', p.id, 'amount', p.amount, 'paidOn', p.paid_on::text, 'reference', p.reference, 'by', p.created_by) order by p.paid_on, p.created_at) from invoice_payments p where p.invoice_id = i.id) payments
       from invoices i order by i.period desc, i.school_name limit 1000`);
    const today = new Date().toISOString().slice(0, 10);
    return rows.map((r) => {
      const dueOn = dueFor(r.period);
      const amount = Number(r.amount);
      const payments = (r.payments ?? []).map((p) => ({ ...p, amount: Number(p.amount) }));
      const paid = roundToCurrency(payments.reduce((a, p) => a + p.amount, 0), r.currency);
      const left = Math.max(0, roundToCurrency(amount - paid, r.currency));
      const status: InvoiceRowC['status'] = r.cancelled_at ? 'cancelled' : payments.length && left === 0 ? 'paid' : r.status === 'draft' && !payments.length ? 'draft'
        : dueOn < today ? 'overdue' : payments.length ? 'part' : 'sent';
      const last = payments.at(-1);
      return {
        id: r.id, schoolId: r.school_id, schoolName: r.school_name, period: r.period, amount, currency: r.currency, lines: r.lines ?? [], dueOn, status, paid, left, payments,
        dispute: r.dispute_note, cancelNote: r.cancel_note, reminders: r.reminders ?? [], sentAt: r.sent_at?.toISOString() ?? null, sentTo: r.sent_to,
        paidOn: status === 'paid' ? last?.paidOn ?? null : null, paidRef: status === 'paid' ? last?.reference ?? null : null,
      };
    });
  }

  private async invoice(id: string): Promise<InvoiceRowC> {
    const r = (await this.invoices()).find((x) => x.id === id);
    if (!r) throw notFound('That invoice');
    return r;
  }

  /** Emails the invoice (or a reminder of it) to the school's contact through Tangent's email connection, and says to whom. */
  async sendInvoice(user: string, id: string, hub: PlatformHub['hub'], reminder?: string): Promise<string> {
    const r = await this.invoice(id);
    if (r.status === 'paid') throw new ApiError('conflict', 'That invoice is paid already.');
    if (r.status === 'cancelled') throw new ApiError('conflict', tx('That invoice was cancelled with a credit note.'));
    const s = (await this.db.pool.query<{ name: string; contact: { name: string; email: string }; taxNumber: string }>('select name, contact, tax_number "taxNumber" from schools where id = $1', [r.schoolId])).rows[0]!;
    if (!s.contact?.email) throw new ApiError('validation', tx('{name} has no contact email. Add one under its details first.', { name: s.name }));
    // In the currency the invoice was made in: the school's contract's (D13).
    const m = (n: number) => fmtMoney(n, r.currency);
    const body = [`Dear ${s.contact.name},`, '', reminder ?? `Tangent invoice for ${s.name}, ${r.period}${s.taxNumber ? ` (tax number ${s.taxNumber})` : ''}:`, ...r.lines.map((l) => `  ${l.label}: ${m(l.amount)}`), `Total: ${m(r.amount)}`,
      ...(r.paid ? [`Paid so far: ${m(r.paid)}`, `Left to pay: ${m(r.left)}`] : []), `Due by ${r.dueOn}.`, '', 'Thank you.'].join('\n');
    await hub.send({ schoolId: null, schoolSlug: 'console', channel: 'email', to: s.contact.email, subject: `${reminder ? 'Reminder: ' : ''}Tangent invoice ${r.period} · ${s.name}`, body, now: true });
    if (!reminder) await this.db.pool.query("update invoices set status = 'sent', sent_at = now(), sent_to = $2 where id = $1", [id, s.contact.email]);
    await this.db.audit(user, reminder ? 'invoice.reminded' : 'invoice.sent', 'invoice', id, { to: s.contact.email });
    return s.contact.email;
  }

  /**
   * A payment towards an invoice: all that is left when no amount is given. Paying more than is left is recorded as it arrived,
   * and the extra shows as the school's credit on Money owed (to refund or carry), never rounded away.
   */
  async recordPayment(user: string, id: string, b: { amount: number | null; paidOn: string; reference: string }): Promise<void> {
    const r = await this.invoice(id);
    if (r.status === 'cancelled') throw new ApiError('conflict', tx('That invoice was cancelled with a credit note.'));
    if (r.status === 'paid') throw new ApiError('conflict', 'That invoice is paid already.');
    const amount = roundToCurrency(b.amount ?? r.left, r.currency);
    if (amount <= 0) throw new ApiError('validation', tx('Enter the amount paid.'), { fields: { amount: tx('Enter the amount paid.') } });
    // the console has no school zone: the day is "not in the future anywhere" (UTC+14 is the furthest ahead), so the page's own today is never refused
    if (b.paidOn > new Date(Date.now() + 14 * 3_600_000).toISOString().slice(0, 10)) throw new ApiError('validation', tx('A payment cannot be in the future.'), { fields: { paidOn: tx('Pick today or a day before.') } });
    await this.db.pool.query('insert into invoice_payments (id, invoice_id, amount, paid_on, reference, created_by) values ($1,$2,$3,$4,$5,$6)', [newId('ipy'), id, amount, b.paidOn, b.reference, user]);
    const after = await this.invoice(id);
    if (after.status === 'paid') await this.db.pool.query("update invoices set status = 'paid', paid_on = $2, paid_ref = $3 where id = $1", [id, b.paidOn, b.reference]);
    await this.db.audit(user, after.status === 'paid' ? 'invoice.paid' : 'invoice.part_paid', 'invoice', id, { amount, on: b.paidOn, ref: b.reference });
    if (after.paid > after.amount) alert(`Console billing: ${r.schoolName} paid ${fmtMoney(after.paid - after.amount, r.currency)} more than its ${r.period} invoice. Refund it or carry it to the next one.`);
  }

  /** Takes back the latest payment of an invoice (recorded by mistake). */
  async undoPayment(user: string, id: string): Promise<void> {
    const r = await this.invoice(id);
    const last = r.payments.at(-1);
    if (!last) throw new ApiError('conflict', tx('That invoice has no payment to take back.'));
    await this.db.pool.query('delete from invoice_payments where id = $1', [last.id]);
    await this.db.pool.query("update invoices set status = case when sent_at is null then 'draft' else 'sent' end, paid_on = null, paid_ref = null where id = $1 and status = 'paid'", [id]);
    await this.db.audit(user, 'invoice.unpaid', 'invoice', id, { amount: last.amount, ref: last.reference });
  }

  /** An invoice is never edited after it is made: a credit note cancels it, and the month can be invoiced again as it is now. */
  async cancelInvoice(user: string, id: string, note: string): Promise<void> {
    const r = await this.invoice(id);
    if (r.status === 'cancelled') throw new ApiError('conflict', tx('That invoice was cancelled already.'));
    if (r.payments.length) throw new ApiError('conflict', tx('Take back its payments first: a paid amount is not cancelled with it.'));
    await this.db.pool.query('update invoices set cancelled_at = now(), cancel_note = $2 where id = $1', [id, note]);
    await this.db.audit(user, 'invoice.cancelled', 'invoice', id, { note });
  }

  /** A school disputes an invoice: its reminders stop until the dispute is closed (note null). */
  async disputeInvoice(user: string, id: string, note: string | null): Promise<void> {
    await this.invoice(id);
    await this.db.pool.query('update invoices set dispute_note = $2 where id = $1', [id, note]);
    await this.db.audit(user, note ? 'invoice.disputed' : 'invoice.dispute_closed', 'invoice', id, note ? { note } : {});
  }

  /**
   * One invoice per live school for the month, from exactly what it has on the month's last day (priceMonth). A school in its
   * trial pays nothing; one billed in another currency without a rate or agreed price is left out (and named in the audit)
   * rather than billed in the wrong money. A cancelled invoice does not count, so a month can be made again. Safe to run twice.
   */
  async billMonth(user: string, period: string): Promise<number> {
    if (!/^\d{4}-\d{2}$/.test(period)) throw new ApiError('validation', 'Use a month like 2026-10.');
    const lastDay = lastDayOf(period);
    const { rows } = await this.db.pool.query<PricedSchool>(`${PRICED_SCHOOLS} and s.status = 'live'`);
    let made = 0;
    const unpriced: string[] = [];
    for (const s of rows) {
      if (inTrial(s, lastDay)) continue;
      const exists = await this.db.pool.query('select 1 from invoices where school_id = $1 and period = $2 and cancelled_at is null', [s.id, period]);
      if (exists.rowCount) continue;
      const p = priceMonth(s, lastDay);
      if (!p) { unpriced.push(s.name); continue; }
      await this.db.pool.query("insert into invoices (id, school_id, school_name, period, amount, status, lines, currency) values ($1,$2,$3,$4,$5,'draft',$6,$7)",
        [newId('inv'), s.id, s.name, period, p.total, JSON.stringify(p.lines.map(({ label, amount }) => ({ label, amount }))), p.currency]);
      made++;
    }
    await this.db.audit(user, 'billing.generated', 'invoice', period, { made, unpriced });
    return made;
  }

  async team(): Promise<ConsoleUserRow[]> {
    const { rows } = await this.db.pool.query<{ id: string; name: string; email: string; roles: ConsoleRole[]; status: ConsoleUserRow['status']; last_seen_at: Date | null; authenticator: boolean }>(
      'select id, name, email, roles, status, last_seen_at, totp_secret is not null authenticator from console_users order by name');
    return rows.map((r) => ({ id: r.id, name: r.name, email: r.email, roles: r.roles, status: r.status, lastSeenAt: r.last_seen_at?.toISOString() ?? null, authenticator: r.authenticator }));
  }

  /**
   * Invites a person: a link by email (through Tangent's email connection) where they choose their own password. The link comes
   * back only on a test track, or when the email could not go, so the person inviting never holds someone else's way in. Inviting
   * a super admin waits for another super admin while there is one.
   */
  async addMember(me: ConsoleUser, body: { name: string; email: string; roles: string[] }): Promise<TeamAnswer> {
    const roles = (body.roles ?? []).filter((r): r is ConsoleRole => (CONSOLE_ROLES as readonly string[]).includes(r));
    const name = String(body.name ?? '').trim();
    const email = String(body.email ?? '').trim().toLowerCase();
    if (!roles.length) throw new ApiError('validation', 'Choose at least one role.');
    if (name.length < 2) throw new ApiError('validation', 'Enter their name.', { fields: { name: 'Enter their name.' } });
    if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 160) throw new ApiError('validation', 'Enter a valid email.', { fields: { email: 'Enter a valid email.' } });
    const dupe = await this.db.pool.query('select 1 from console_users where lower(email) = $1', [email]);
    if (dupe.rowCount) throw new ApiError('conflict', 'That email already has an account.');
    if (roles.includes('super_admin') && await this.db.anotherSuperAdmin(me.id)) {
      const a = await this.actions.request(me, { action: 'team.grant', params: { kind: 'invite', name, email, roles, what: `Invite ${name} (${email}) as a super admin` }, dryRun: false });
      return { pending: true, actionId: a.id, sent: false };
    }
    return this.create(me.email, name, email, roles);
  }

  private async create(by: string, name: string, email: string, roles: ConsoleRole[]): Promise<TeamAnswer> {
    const id = newId('cus');
    await this.db.pool.query("insert into console_users (id, name, email, roles, status) values ($1,$2,$3,$4,'invited')", [id, name, email, JSON.stringify(roles)]);
    await this.db.audit(by, 'team.invited', 'user', email, { roles });
    if (roles.includes('super_admin')) alert(`Console team: ${by} invited ${name} (${email}) as a super admin.`);
    return this.invite(id);
  }

  /** A new invitation link (an earlier one stops working), valid for seven days. */
  async invite(id: string): Promise<TeamAnswer> {
    const m = (await this.db.pool.query<{ name: string; email: string; status: string }>('select name, email, status from console_users where id = $1', [id])).rows[0];
    if (!m) throw notFound('That person');
    if (m.status !== 'invited') throw new ApiError('conflict', tx('{name} has an account already. Change their password or authenticator instead.', { name: m.name }));
    const token = randomToken(24);
    await this.db.pool.query("update console_users set invite_hash = $2, invite_expires = now() + interval '7 days' where id = $1", [id, sha256(token)]);
    const link = `${this.env.CONSOLE_URL.replace(/\/$/, '')}/join?token=${token}`;
    const sent = await this.platform.hub.send({ schoolId: null, schoolSlug: 'console', channel: 'email', to: m.email, subject: 'You are invited to the Tangent console', body: `Hello ${m.name.split(' ')[0]},\n\nYou have been added to the Tangent console. Choose your password here (the link works for seven days):\n${link}\n\nAt your first sign-in you add the console to an authenticator app.`, now: true })
      .then(() => true, () => false);
    return testTrack(this.env) || !sent ? { link, sent } : { sent };
  }

  /** Someone invited who never signed in can be removed; anyone who did is switched off instead, so their history stays theirs. */
  async removeMember(user: string, id: string): Promise<void> {
    const r = await this.db.pool.query("delete from console_users where id = $1 and status = 'invited' and last_seen_at is null", [id]);
    if (!r.rowCount) throw new ApiError('conflict', 'Only someone who never signed in can be removed. Switch them off instead.');
    await this.db.audit(user, 'team.removed', 'user', id);
  }

  /**
   * Changes a person's roles, switches them on or off, or resets their authenticator. Making someone a super admin, and switching
   * off, demoting or resetting another super admin, waits for another super admin while there is one: one person alone cannot
   * take the console over or lock the other founders out. A change to the person's own account that lowers it goes at once.
   */
  async setMember(me: ConsoleUser, id: string, patch: { roles?: string[]; status?: string; resetAuthenticator?: boolean }): Promise<TeamAnswer> {
    const m = await this.member(id);
    const roles = patch.roles ? patch.roles.filter((r): r is ConsoleRole => (CONSOLE_ROLES as readonly string[]).includes(r)) : m.roles;
    const status = patch.status && ['active', 'disabled'].includes(patch.status) ? patch.status : m.status;
    if (!roles.length) throw new ApiError('validation', 'Choose at least one role.');
    const wasSuper = m.roles.includes('super_admin');
    const isSuper = roles.includes('super_admin');
    const sensitive = (isSuper && (!wasSuper || (m.status !== 'active' && status === 'active')))
      || (id !== me.id && wasSuper && m.status === 'active' && (!isSuper || status !== 'active' || !!patch.resetAuthenticator));
    if (sensitive && await this.db.anotherSuperAdmin(me.id)) {
      const what = isSuper && !wasSuper ? `Make ${m.name} a super admin` : status !== 'active' && m.status === 'active' ? `Switch off ${m.name}, a super admin`
        : !isSuper && wasSuper ? `Take super admin away from ${m.name}` : patch.resetAuthenticator ? `Reset the authenticator of ${m.name}, a super admin` : `Switch ${m.name} back on as a super admin`;
      const a = await this.actions.request(me, { action: 'team.grant', params: { kind: 'change', userId: id, roles, status, resetAuthenticator: !!patch.resetAuthenticator, what }, dryRun: false });
      return { pending: true, actionId: a.id };
    }
    await this.applyMember(me.email, id, roles, status, !!patch.resetAuthenticator);
    return {};
  }

  private async member(id: string): Promise<{ name: string; email: string; roles: ConsoleRole[]; status: string }> {
    const m = (await this.db.pool.query<{ name: string; email: string; roles: ConsoleRole[]; status: string }>('select name, email, roles, status from console_users where id = $1', [id])).rows[0];
    if (!m) throw notFound('That person');
    return m;
  }

  private async applyMember(by: string, id: string, roles: ConsoleRole[], status: string, resetAuthenticator: boolean): Promise<void> {
    const m = await this.member(id);
    const losesSuper = (m.roles.includes('super_admin') && m.status === 'active') && (!roles.includes('super_admin') || status !== 'active');
    if (losesSuper) {
      const others = await this.db.pool.query("select count(*) n from console_users where id <> $1 and status = 'active' and roles ? 'super_admin'", [id]);
      if (Number(others.rows[0]!.n) === 0) throw new ApiError('conflict', 'There must always be one active super admin.');
    }
    await this.db.pool.query('update console_users set roles = $2, status = $3, token_version = token_version + 1 where id = $1', [id, JSON.stringify(roles), status]);
    // A lost phone: the person adds a new authenticator at their next sign-in, and every open session ends. A forgotten password
    // is reset by the person themself ("Forgot it?"), so no one else ever knows it.
    if (resetAuthenticator) await this.db.pool.query('update console_users set totp_secret = null, totp_last = null where id = $1', [id]);
    if (status !== 'active' || resetAuthenticator) {
      await this.db.pool.query('update console_sessions set revoked_at = now() where user_id = $1 and revoked_at is null', [id]);
    }
    await this.db.audit(by, 'team.changed', 'user', id, { roles, status, ...(resetAuthenticator ? { authenticator: 'reset' } : {}) });
    // The team hears of every change to who may do what; the person hears when they lose access or their authenticator.
    const said = [m.status !== status ? (status === 'active' ? 'switched on' : 'switched off') : '', JSON.stringify(m.roles) !== JSON.stringify(roles) ? `roles now ${roles.join(', ')}` : '',
      resetAuthenticator ? 'authenticator reset' : ''].filter(Boolean).join(', ');
    if (said) alert(`Console team: ${by} changed ${m.name} (${m.email}): ${said}.`);
    if (m.status === 'active' && (status !== 'active' || resetAuthenticator || (m.roles.includes('super_admin') && !roles.includes('super_admin')))) {
      await this.platform.hub.send({ schoolId: null, schoolSlug: 'console', channel: 'email', to: m.email, subject: 'Your Tangent console account changed', body: `Hello ${m.name.split(' ')[0]},\n\n${by} changed your console account: ${said}.\n\nIf you did not expect this, tell the other founders at once.`, now: true }).catch(() => undefined);
    }
  }

  /** Runs an approved change of who is a super admin, checked again as things are now. */
  async approvedTeamChange(params: Record<string, unknown>, by: string): Promise<string> {
    if (params.kind === 'invite') {
      const email = String(params.email ?? '').toLowerCase();
      if ((await this.db.pool.query('select 1 from console_users where lower(email) = $1', [email])).rowCount) throw new Error('That email has an account already.');
      const r = await this.create(by, String(params.name ?? ''), email, (params.roles as ConsoleRole[]) ?? ['super_admin']);
      return r.sent ? `Invited ${String(params.name)}: the link went to ${email}.` : `Invited ${String(params.name)}, but the email did not go: send a new link from Team.`;
    }
    const id = String(params.userId ?? '');
    await this.applyMember(by, id, (params.roles as ConsoleRole[]) ?? [], String(params.status ?? 'active'), params.resetAuthenticator === true);
    return `${String(params.what ?? 'Changed')}: done.`;
  }

  /**
   * Console history, newest first, a page at a time (`before` is the id of the last line shown: lines written in the same
   * millisecond are told apart by id, so none is skipped between pages); filtered by school, person, action and dates.
   */
  async audit(limit = 100, entityId?: string, f: { actor?: string; action?: string; from?: string; to?: string; before?: string } = {}): Promise<AuditRow[]> {
    const { rows } = await this.db.pool.query<{ id: string; at: Date; actor: string; action: string; entity: string; detail: Record<string, unknown> }>(
      `select id, at, actor, action, entity, detail from console_audit where ($2::text is null or entity_id = $2) and ($3::text is null or actor = $3) and ($4::text is null or action like $4 || '%')
         and ($5::date is null or at >= $5::date) and ($6::date is null or at < $6::date + 1)
         and ($7::text is null or (at, id) < (select b.at, b.id from console_audit b where b.id = $7)) order by at desc, id desc limit $1`,
      [Math.min(500, limit), entityId ?? null, f.actor || null, f.action || null, f.from || null, f.to || null, f.before || null]);
    return rows.map((r) => ({ id: r.id, at: r.at.toISOString(), actor: r.actor, action: r.action, entity: r.entity, detail: auditDetail(r.detail ?? {}) }));
  }

  catalog(): CatalogResponse {
    return {
      modules: MODULES.map((m) => ({ key: m.key, name: m.name, blurb: m.blurb, requires: m.requires, backend: m.backend, core: !!m.core, state: m.state, addOnPerStudentYear: m.addOnPerStudentYear, features: m.features })),
    };
  }

  /** Every school against the catalogue, for the module grid. */
  async entitlements(): Promise<EntitlementRow[]> {
    const { rows } = await this.db.pool.query<{ id: string; name: string; slug: string; status: string; plan: string; entitlement: EntitlementDoc }>(
      'select id, name, slug, status, plan, entitlement from schools where deleted_at is null order by name');
    return rows.map((r) => ({
      id: r.id, name: r.name, slug: r.slug, status: r.status, plan: r.plan, modules: closeModules(r.entitlement.modules), active: activeModules(r.entitlement),
      features: r.entitlement.features ?? {}, dates: r.entitlement.dates ?? {}, trialUntil: r.entitlement.trialUntil ?? null, limits: r.entitlement.limits, locks: r.entitlement.locks ?? [],
    }));
  }
}

type CatalogResponse = { modules: { key: string; name: string; blurb: string; requires: string[]; backend: boolean; core: boolean; state: string; addOnPerStudentYear: number; features: { key: string; name: string; state: string }[] }[] };

/** First start: the cell, the plans, the setup recipes, and the first super admin. Does nothing the second time. */
@Injectable()
export class Bootstrap implements OnApplicationBootstrap {
  private readonly log = new Logger('Bootstrap');

  constructor(
    private readonly db: Db,
    private readonly wizard: Wizard,
    private readonly blueprints: Blueprints,
    private readonly policy: Policy,
    private readonly actions: Actions,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.run();
  }

  async run(): Promise<void> {
    await this.wizard.ensurePlans();
    await this.blueprints.ensureDefaults();
    const cells = await this.db.pool.query('select count(*) n from cells');
    if (Number(cells.rows[0]!.n) === 0) {
      const target = this.env.NODE_ENV === 'production' ? 'free-test' : 'local';
      await this.db.pool.query('insert into cells (key, target, region, max_schools) values ($1,$2,$3,$4)', [target === 'local' ? 'local-1' : 'test-1', target, target === 'local' ? 'this computer' : 'test track', 25]);
      this.log.log(`created the first cell on ${target}`);
    }
    const users = await this.db.pool.query('select count(*) n from console_users');
    const production = this.env.NODE_ENV === 'production';
    if (Number(users.rows[0]!.n) === 0) {
      // The first super admin of a server people use never starts with the password written in the code.
      if (production && (this.env.BOOTSTRAP_PASSWORD === DEFAULT_BOOTSTRAP_PASSWORD || this.env.BOOTSTRAP_PASSWORD.length < 12)) {
        throw new Error('Set BOOTSTRAP_PASSWORD to a password of at least 12 characters of your own before the first start: the console has no super admin yet.');
      }
      await this.db.pool.query('insert into console_users (id, name, email, password_hash, roles) values ($1,$2,$3,$4,$5)', [newId('cus'), this.env.BOOTSTRAP_NAME, this.env.BOOTSTRAP_EMAIL.toLowerCase(), await hashPassword(this.env.BOOTSTRAP_PASSWORD), JSON.stringify(['super_admin'])]);
      this.log.log(`created the first super admin ${this.env.BOOTSTRAP_EMAIL}`);
    } else if (production) {
      // A console set up before this check may still have the first super admin on the password written in the code.
      const first = (await this.db.pool.query<{ email: string; password_hash: string | null }>("select email, password_hash from console_users where status = 'active' and lower(email) = lower($1)", [this.env.BOOTSTRAP_EMAIL])).rows[0];
      if (first && await verifyPassword(DEFAULT_BOOTSTRAP_PASSWORD, first.password_hash)) alert(`Console: ${first.email} still signs in with the password written in the code. Change it under My account now.`);
    }
    await this.policy.get();
    await this.upgradeSchools();
    if (this.env.SECRETS_KEY_PREVIOUS) await this.reseal();
    if (this.env.NODE_ENV !== 'test') scheduleJob(this.db.pool, 'audit-anchor', 24 * 60 * 60 * 1000, () => this.anchor(), () => undefined);
  }

  /**
   * After SECRETS_KEY is rotated (the old one in SECRETS_KEY_PREVIOUS), every stored secret is sealed again with the new key: the
   * schools' database addresses, the connections' keys, authenticator keys, and in each school its staff's authenticator keys.
   * Safe to run again; the alert says when SECRETS_KEY_PREVIOUS can be removed (nothing left on the old key, nothing unreadable).
   */
  async reseal(): Promise<{ resealed: number; failed: string[] }> {
    const key = this.env.SECRETS_KEY;
    let resealed = 0;
    const failed: string[] = [];
    const redo = async (q: pg.Pool, where: string, table: string, col: string) => {
      const { rows } = await q.query<{ id: string; v: string }>(`select id, ${col} v from ${table} where ${col} is not null`);
      for (const r of rows) {
        if (sealedWith(r.v, key)) continue;
        let plain: string;
        try { plain = unseal(r.v, key); } catch { failed.push(`${where} ${table}.${col} ${r.id}`); continue; }
        // Only if nobody changed it meanwhile.
        const done = await q.query(`update ${table} set ${col} = $2 where id = $1 and ${col} = $3`, [r.id, seal(plain, key), r.v]);
        resealed += done.rowCount ?? 0;
      }
    };
    for (const [table, col] of [['schools', 'db_url_sealed'], ['integration_connections', 'secrets_sealed'], ['console_users', 'totp_secret'], ['console_otp', 'pending_secret'],
      ['vault_items', 'sealed'], ['vault_versions', 'sealed'], ['vault_files', 'sealed']] as const) {
      await redo(this.db.pool, 'registry', table, col);
    }
    const schools = (await this.db.pool.query<{ slug: string; db_url_sealed: string }>('select slug, db_url_sealed from schools where deleted_at is null and db_url_sealed is not null')).rows;
    for (const s of schools) {
      let pool: pg.Pool | null = null;
      try {
        pool = new pg.Pool({ connectionString: unseal(s.db_url_sealed, key), max: 1, connectionTimeoutMillis: 20_000 });
        await redo(pool, s.slug, 'users', 'totp_secret');
        await redo(pool, s.slug, 'otp_challenges', 'pending_secret');
      } catch (err) {
        failed.push(`${s.slug}: ${(err as Error).message}`);
      } finally {
        await pool?.end().catch(() => undefined);
      }
    }
    alert(failed.length
      ? `Console: re-sealed ${resealed} secrets with the new SECRETS_KEY, but ${failed.length} could not be: ${failed.slice(0, 5).join('; ')}. Keep SECRETS_KEY_PREVIOUS until a start says none are left.`
      : `Console: every secret is sealed with the new SECRETS_KEY (${resealed} re-sealed). SECRETS_KEY_PREVIOUS can be removed.`);
    return { resealed, failed };
  }

  /**
   * Once a day the history's length and latest fingerprint go to the team's Alerts: kept outside this database, they show if lines
   * were later changed or taken out, even the newest ones. A history that no longer adds up is told at once.
   */
  async anchor(): Promise<AuditCheck> {
    const c = await this.db.verifyAudit();
    alert(c.ok ? `Console history: ${c.entries} entries, latest fingerprint ${c.head?.slice(0, 16) ?? 'none'} (${c.headAt ?? 'no entries yet'}).`
      : `Console history no longer adds up: the entry of ${c.brokenAt!.at} (${c.brokenAt!.id}) was ${c.brokenAt!.why === 'changed' ? 'changed after it was written' : 'written after one that is now missing'}.`);
    return c;
  }

  /**
   * Every school runs this process's code, so every school's database is brought up to date before the server takes requests
   * (Nest awaits this hook before listening). Migrations are expand-first, so the previous code still running during a deploy is safe.
   * A school that fails is logged in the migration runs and skipped, so one broken database cannot keep the others offline.
   * Four schools at a time: start-up stays short as schools are added, and four pools of two fit any database's connection limit.
   */
  async upgradeSchools(): Promise<void> {
    const { rows } = await this.db.pool.query<{ id: string; slug: string; db_url_sealed: string }>(
      'select id, slug, db_url_sealed from schools where deleted_at is null and db_url_sealed is not null order by slug');
    const queue = [...rows];
    await Promise.all(Array.from({ length: Math.min(4, queue.length) }, async () => { for (let s = queue.shift(); s; s = queue.shift()) await this.upgradeSchool(s); }));
  }

  private async upgradeSchool(s: { id: string; slug: string; db_url_sealed: string }): Promise<void> {
    const started = Date.now();
    const pool = new pg.Pool({ connectionString: unseal(s.db_url_sealed, this.env.SECRETS_KEY), max: 2, connectionTimeoutMillis: 20_000 });
    try {
      const applied = await migrate(pool, 'school');
      for (const m of applied) await this.actions.recordMigration(m.tag, m.kind, s.id, 'applied', m.ms, null);
      if (applied.length) this.log.log(`${s.slug}: ${applied.length} migrations applied`);
    } catch (err) {
      alert(`${s.slug}: could not bring the database up to date at start-up: ${(err as Error).message}`);
      await this.actions.recordMigration('start-up', 'expand', s.id, 'failed', Date.now() - started, (err as Error).message.slice(0, 500)).catch(() => undefined);
    } finally {
      await pool.end();
    }
  }

}

@Controller('console/v1')
export class OpsController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly platform: PlatformHub,
    private readonly support: Support,
    private readonly admin: Admin,
    private readonly health: Health,
    private readonly releases: Releases,
    private readonly schools: Schools,
    private readonly db: Db,
  ) {}

  @Get('fleet') @Needs('schools.read')
  async fleet(@Me() me: ConsoleUser, @Query('tz') tz?: string): Promise<FleetSummary> {
    return { ...(await this.schools.fleet(me.id, tz)), release: await this.releases.latest() };
  }

  @Post('fleet/incident/:id/dismiss') @HttpCode(204) @Needs('schools.read')
  async dismiss(@Me() me: ConsoleUser, @Param('id') id: string): Promise<void> {
    await this.db.pool.query('update console_users set dismissed_incident = $2 where id = $1', [me.id, id]);
  }

  @Get('cells') @Needs('schools.read')
  async cells(): Promise<{ key: string; target: string; region: string; maxSchools: number; schools: number; accepting: boolean; connectionId: string | null; connectionName: string | null }[]> {
    const { rows } = await this.db.pool.query<{ key: string; target: string; region: string; max_schools: number; accepting: boolean; n: string; connection_id: string | null; connection_name: string | null }>(
      `select c.key, c.target, c.region, c.max_schools, c.accepting, c.connection_id, ic.name connection_name, (select count(*) from schools s where s.cell = c.key and s.deleted_at is null) n
       from cells c left join integration_connections ic on ic.id = c.connection_id order by c.key`);
    return rows.map((r) => ({ key: r.key, target: r.target, region: r.region, maxSchools: r.max_schools, schools: Number(r.n), accepting: r.accepting, connectionId: r.connection_id, connectionName: r.connection_name }));
  }

  /** The places a new cell can run on this deployment: this computer only in development, the free track only on the test track. */
  @Get('cells/targets') @Needs('schools.read')
  targets(): { key: string; label: string; note: string }[] {
    return [
      ...(this.env.NODE_ENV !== 'production' ? [{ key: 'local', label: DEPLOY_TARGET_LABELS.local, note: 'Databases on this machine’s PostgreSQL.' }] : []),
      ...(testTrack(this.env) ? [{ key: 'free-test', label: DEPLOY_TARGET_LABELS['free-test'], note: 'Databases on the registry’s own server, or a School databases connection.' }] : []),
      { key: 'aws-cell', label: DEPLOY_TARGET_LABELS['aws-cell'], note: 'Databases made through a School databases connection (Integrations → Databases).' },
    ];
  }

  @Delete('cells/:key') @HttpCode(204) @Needs('policy.write')
  async removeCell(@Me() me: ConsoleUser, @Param('key') key: string): Promise<void> {
    const n = (await this.db.pool.query<{ n: string }>('select count(*) n from schools where cell = $1', [key])).rows[0]!.n;
    if (Number(n)) throw new ApiError('conflict', tx('{n} {p1} on this cell (archived ones too). Move them first.', { n, p1: n === '1' ? 'school is' : 'schools are' }));
    const r = await this.db.pool.query('delete from cells where key = $1', [key]);
    if (!r.rowCount) throw notFound('That cell');
    await this.db.audit(me.email, 'cell.removed', 'cell', key);
  }

  /** The connection must exist and make databases. */
  private async databasesConnection(id: string | null | undefined): Promise<void> {
    if (!id) return;
    const { rows } = await this.db.pool.query<{ provider: string }>('select provider from integration_connections where id = $1', [id]);
    if (!rows[0] || !['postgres-server', 'neon'].includes(rows[0].provider)) throw new ApiError('validation', 'Choose a School databases connection.', { fields: { connectionId: 'Choose a School databases connection.' } });
  }

  /** A new cell. On the test track it is a name and a limit; on aws-cell the database server it points at must be configured first. */
  @Post('cells') @HttpCode(200) @Needs('policy.write')
  async createCell(@Me() me: ConsoleUser, @Body(new ZodPipe(CellCreate)) body: CellCreate): Promise<{ key: string; note: string }> {
    if ((await this.db.pool.query('select 1 from cells where key = $1', [body.key])).rowCount) throw new ApiError('validation', 'There is already a cell with that name.', { fields: { key: 'There is already a cell with that name.' } });
    await this.databasesConnection(body.connectionId);
    await this.db.pool.query('insert into cells (key, target, region, max_schools, connection_id) values ($1,$2,$3,$4,$5)', [body.key, body.target, body.region, body.maxSchools, body.connectionId]);
    await this.db.audit(me.email, 'cell.created', 'cell', body.key, { target: body.target, connectionId: body.connectionId });
    return { key: body.key, note: body.connectionId ? 'Ready. New schools placed here get their database through its connection.' : 'Ready. New schools placed here get a database on the registry’s own server.' };
  }

  @Put('cells/:key') @HttpCode(200) @Needs('policy.write')
  async patchCell(@Me() me: ConsoleUser, @Param('key') key: string, @Body(new ZodPipe(CellPatch)) body: CellPatch): Promise<{ ok: true }> {
    const cur = (await this.db.pool.query<{ n: string }>('select (select count(*) from schools s where s.cell = c.key and s.deleted_at is null) n from cells c where c.key = $1', [key])).rows[0];
    if (!cur) throw notFound('That cell');
    if (body.maxSchools !== undefined && body.maxSchools < Number(cur.n)) throw new ApiError('validation', tx('{n, plural, one {# school} other {# schools}} already run here, so the limit cannot go below that.', { n: cur.n }), { fields: { maxSchools: tx('At least {n}.', { n: cur.n }) } });
    if (body.connectionId !== undefined) {
      await this.databasesConnection(body.connectionId);
      if (Number(cur.n) > 0) throw new ApiError('conflict', tx('{n, plural, one {# school} other {# schools}} already run on this cell’s server, so its database connection stays. Move them to another cell first.', { n: cur.n }));
      await this.db.pool.query('update cells set connection_id = $2 where key = $1', [key, body.connectionId]);
    }
    await this.db.pool.query('update cells set region = coalesce($2, region), max_schools = coalesce($3, max_schools), accepting = coalesce($4, accepting) where key = $1', [key, body.region ?? null, body.maxSchools ?? null, body.accepting ?? null]);
    await this.db.audit(me.email, 'cell.changed', 'cell', key, { ...body });
    return { ok: true };
  }

  @Post('health/probe') @HttpCode(200) @Needs('schools.read')
  async probe(@Query('school') school?: string): Promise<{ probed: number }> {
    return { probed: await this.health.probeAll(school) };
  }

  @Get('support') @Needs('support.access')
  sessions(): Promise<SupportSessionRow[]> {
    return this.support.list();
  }

  @Post('support') @HttpCode(200) @Needs('support.access')
  startSupport(@Me() me: ConsoleUser, @Body() body: { schoolId: string; reason: string }): Promise<SupportToken & { session: SupportSessionRow }> {
    return this.support.start(me, String(body?.schoolId ?? ''), String(body?.reason ?? ''));
  }

  @Delete('support/:id') @HttpCode(204) @Needs('support.access')
  async endSupport(@Me() me: ConsoleUser, @Param('id') id: string): Promise<void> {
    await this.support.end(me, id);
  }

  @Get('flags') @Needs('schools.read')
  flags(): Promise<FlagRow[]> {
    return this.admin.flags();
  }

  @Put('flags/:key') @HttpCode(204) @Needs('flags.write')
  async setFlag(@Me() me: ConsoleUser, @Param('key') key: string, @Body(new ZodPipe(FlagSet)) body: FlagSet): Promise<void> {
    await this.admin.setFlag(me.email, key, body.schoolId ?? null, body.enabled, body.label);
  }

  @Delete('flags/:key') @HttpCode(204) @Needs('flags.write')
  async removeFlag(@Me() me: ConsoleUser, @Param('key') key: string, @Query('school') school?: string): Promise<void> {
    await this.admin.removeFlag(me.email, key, school || null);
  }

  @Get('billing/invoices') @Needs('billing.read')
  invoices(): Promise<InvoiceRowC[]> {
    return this.admin.invoices();
  }

  @Post('billing/generate') @HttpCode(200) @Needs('billing.write')
  async generate(@Me() me: ConsoleUser, @Body() body: { period: string }): Promise<{ created: number }> {
    return { created: await this.admin.billMonth(me.email, String(body?.period ?? '')) };
  }

  @Post('billing/invoices/:id/send') @HttpCode(200) @Needs('billing.write')
  async sendInvoice(@Me() me: ConsoleUser, @Param('id') id: string): Promise<{ to: string }> {
    return { to: await this.admin.sendInvoice(me.email, id, this.platform.hub) };
  }

  /** A payment towards the invoice: all that is left when no amount is given. */
  @Post('billing/invoices/:id/paid') @HttpCode(204) @Needs('billing.write')
  async paid(@Me() me: ConsoleUser, @Param('id') id: string, @Body(new ZodPipe(InvoicePayment)) body: { amount: number | null; paidOn: string; reference: string }): Promise<void> {
    await this.admin.recordPayment(me.email, id, body);
  }

  /** Takes back the latest payment. */
  @Delete('billing/invoices/:id/paid') @HttpCode(204) @Needs('billing.write')
  async unpaid(@Me() me: ConsoleUser, @Param('id') id: string): Promise<void> {
    await this.admin.undoPayment(me.email, id);
  }

  @Post('billing/invoices/:id/cancel') @HttpCode(204) @Needs('billing.write')
  async cancel(@Me() me: ConsoleUser, @Param('id') id: string, @Body(new ZodPipe(InvoiceNote)) body: { note: string }): Promise<void> {
    await this.admin.cancelInvoice(me.email, id, body.note);
  }

  @Put('billing/invoices/:id/dispute') @HttpCode(204) @Needs('billing.write')
  async dispute(@Me() me: ConsoleUser, @Param('id') id: string, @Body(new ZodPipe(InvoiceNote)) body: { note: string }): Promise<void> {
    await this.admin.disputeInvoice(me.email, id, body.note);
  }

  @Delete('billing/invoices/:id/dispute') @HttpCode(204) @Needs('billing.write')
  async undispute(@Me() me: ConsoleUser, @Param('id') id: string): Promise<void> {
    await this.admin.disputeInvoice(me.email, id, null);
  }

  /** Texts and other messages per school and month, for billing (moved from Integrations → Activity). */
  @Get('billing/usage') @Needs('billing.read')
  async usage(): Promise<{ schoolSlug: string; channel: string; month: string; count: number; costPaise: number }[]> {
    const { rows } = await this.db.pool.query<{ school_slug: string; channel: string; mon: string; n: number; cost: number }>(
      `select school_slug, channel, to_char(date_trunc('month', created_at), 'YYYY-MM') mon, count(*)::int n, coalesce(sum(cost_paise), 0)::int cost
       from message_log where created_at >= date_trunc('month', now()) - interval '11 months' and status not in ('refused') and school_slug <> 'console'
       group by 1, 2, 3 order by 3 desc, 1, 2`);
    return rows.map((t) => ({ schoolSlug: t.school_slug, channel: t.channel, month: t.mon, count: t.n, costPaise: t.cost }));
  }

  @Get('team') @Needs('schools.read')
  team(): Promise<ConsoleUserRow[]> {
    return this.admin.team();
  }

  @Post('team') @HttpCode(200) @Needs('team.write')
  add(@Me() me: ConsoleUser, @Body(new ZodPipe(TeamInvite)) body: TeamInvite): Promise<TeamAnswer> {
    return this.admin.addMember(me, body);
  }

  @Post('team/:id/invite') @HttpCode(200) @Needs('team.write')
  reinvite(@Param('id') id: string): Promise<TeamAnswer> {
    return this.admin.invite(id);
  }

  @Delete('team/:id') @HttpCode(204) @Needs('team.write')
  async remove(@Me() me: ConsoleUser, @Param('id') id: string): Promise<void> {
    await this.admin.removeMember(me.email, id);
  }

  @Put('team/:id') @HttpCode(200) @Needs('team.write')
  change(@Me() me: ConsoleUser, @Param('id') id: string, @Body(new ZodPipe(TeamPatch)) body: TeamPatch): Promise<TeamAnswer> {
    return this.admin.setMember(me, id, body);
  }

  /** Whether the console's history is whole (every line as written, none taken out between), and its latest fingerprint. */
  @Get('audit/verify') @Needs('audit.read')
  verifyAudit(): Promise<AuditCheck> {
    return this.db.verifyAudit();
  }

  @Get('audit') @Needs('audit.read')
  audit(@Query('school') school?: string, @Query('actor') actor?: string, @Query('action') action?: string, @Query('from') from?: string, @Query('to') to?: string, @Query('before') before?: string): Promise<AuditRow[]> {
    return this.admin.audit(50, school, { actor, action, from, to, before });
  }

  @Get('audit/export') @Needs('audit.read')
  async auditSheet(@Res({ passthrough: true }) reply: FastifyReply, @Query('school') school?: string, @Query('actor') actor?: string, @Query('action') action?: string, @Query('from') from?: string, @Query('to') to?: string): Promise<Buffer> {
    const rows = await this.admin.audit(500, school, { actor, action, from, to });
    const name = school ? (await this.db.pool.query<{ name: string }>('select name from schools where id = $1', [school])).rows[0]?.name ?? school : '';
    asXlsx(reply, fileName('Audit', name, schoolToday()));
    return xlsx([{ name: 'Audit', title: name ? `Audit of ${name}` : 'Audit', notes: [`${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}, newest first, on ${fmtDate(schoolToday(), 'long')}`],
      rows: [['When', 'Who', 'What', 'Details'], ...rows.map((r) => [fmtDate(r.at, 'dayYear') + ', ' + fmtDate(r.at, 'time'), r.actor, auditLabel(r.action), r.detail])], widths: [24, 34, 34, 70] }]);
  }

  @Get('catalog') @Needs('schools.read')
  catalog(): ReturnType<Admin['catalog']> {
    return this.admin.catalog();
  }

  @Get('entitlements') @Needs('schools.read')
  entitlements(): Promise<EntitlementRow[]> {
    return this.admin.entitlements();
  }

  @Get('current-release') @Needs('schools.read')
  current(): ReturnType<Releases['current']> {
    return this.releases.current();
  }
}

/**
 * The rules for risky changes. Tightening them (a rule that now needs a second person, a freeze) applies at once; loosening them
 * waits for another super admin while there is one, and is applied only to the rules it was asked against.
 */
@Controller('console/v1/policy')
export class PolicyController {
  constructor(private readonly policy: Policy, private readonly actions: Actions, private readonly db: Db) {
    actions.handle('policy.change', async (_school, params, by) => {
      if ((await this.policy.savedAt()) !== (params.base ?? null)) throw new Error('The rules changed after this was asked. Ask again with the rules as they are now.');
      await this.policy.set(by, PolicyPut.parse(params.doc));
      return 'The rules are changed.';
    });
  }

  @Get() @Needs('schools.read')
  get(): Promise<PolicyDoc> {
    return this.policy.get();
  }

  @Put() @HttpCode(200) @Needs('policy.write')
  async set(@Me() me: ConsoleUser, @Body(new ZodPipe(PolicyPut)) body: PolicyDoc): Promise<PolicySaved> {
    const before = await this.policy.get();
    const next = this.policy.check(body);
    const looser = loosens(before, next);
    if (!looser.length || !(await this.db.anotherSuperAdmin(me.id))) return this.policy.set(me.email, next);
    const a = await this.actions.request(me, { action: 'policy.change', params: { doc: next, base: await this.policy.savedAt(), what: looser.join('; '), diff: changesOf(before, next) }, dryRun: false });
    return { pending: true, actionId: a.id };
  }
}
