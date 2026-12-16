import { Body, Controller, Get, HttpCode, Inject, Injectable, Param, Post, Put, Query, type OnModuleInit } from '@nestjs/common';
import { MODULES, PRICE_CURRENCY, resolveConfig } from '@tangent/config-engine';
import { CostSettings, closedByWeek, closedRules, fmtMoney, roundToCurrency, textLang, tx, type CostRow, type CostsView, type OwedView, type RevenueView, type SchoolHealthRow, type Split, type WeeklySummary } from '@tangent/contracts';
import { scheduleJob } from '@tangent/db';
import { ApiError, ZodPipe, alert } from '@tangent/nest-kit';
import { unseal } from '@tangent/security';
import type { PoolManager } from '@tangent/tenancy';
import { Db, Me, Needs, type ConsoleUser } from './core.js';
import { ENV, type Env } from './env.js';
import { Admin } from './ops.js';
import { PlatformHub } from './platform-hub.js';
import { PRICED_SCHOOLS, inTrial, lastDayOf, priceMonth, toBase, type PricedSchool } from './pricing.js';
import { POOLS } from './tokens.js';

const DAY = 86_400_000;
const dayOf = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => dayOf(new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY));
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
const monthOf = (day: string) => day.slice(0, 7);
const addMonths = (period: string, n: number) => { const [y, m] = period.split('-').map(Number) as [number, number]; const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const base = (n: number) => roundToCurrency(n, PRICE_CURRENCY);
const GB = 1024 ** 3;
/** Invoice reminders: days from the due date, each sent once (the latest one due, if the job missed some); the last one is a call. */
const REMINDERS = [{ stage: 'before3', at: -3 }, { stage: 'after3', at: 3 }, { stage: 'after10', at: 10 }, { stage: 'call20', at: 20 }] as const;
/** Renewal reminders: days before the contract ends, each once. */
const RENEW_AT = [0, 30, 60, 90];
const HEALTH_MS = 10 * 60_000;

type SchoolRec = PricedSchool & { slug: string; status: string; went_live_at: Date | null; db_url_sealed: string | null; health: string; created_at: Date; deleted_at: Date | null };

/**
 * The founders' cockpit: how the business is doing, read from what Tangent already records (plans and prices, invoices and
 * their payments, the messages each school sends and their cost, its database, its sign-ins and attendance, its requests and
 * Tangent's own health checks). Every total is in the price-list currency, at each contract's rate; a school with no rate is
 * listed apart, never guessed. Daily it sends the invoice and renewal reminders and the cost alerts; weekly, the summary.
 */
@Injectable()
export class Cockpit implements OnModuleInit {
  private healthCache: { at: number; key: string; rows: SchoolHealthRow[] } | null = null;

  constructor(
    private readonly db: Db,
    private readonly admin: Admin,
    private readonly platform: PlatformHub,
    @Inject(POOLS) private readonly pools: PoolManager,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onModuleInit(): void {
    if (this.env.NODE_ENV === 'test') return;
    scheduleJob(this.db.pool, 'cockpit-daily', DAY, () => this.daily(), () => undefined);
    scheduleJob(this.db.pool, 'cockpit-weekly', 7 * DAY, () => this.sendSummary(null).then(() => undefined), () => undefined);
  }

  private async schools(where = "s.status in ('live', 'suspended')"): Promise<SchoolRec[]> {
    return (await this.db.pool.query<SchoolRec>(`${PRICED_SCHOOLS.replace('select s.id,', 'select s.slug, s.status, s.went_live_at, s.db_url_sealed, s.health, s.created_at, s.deleted_at, s.id,')} and ${where}`)).rows;
  }

  // Money coming in

  async revenue(): Promise<RevenueView> {
    const today = dayOf(new Date());
    const end = lastDayOf(monthOf(today));
    const plans = new Map((await this.db.pool.query<{ key: string; name: string }>('select key, name from plans')).rows.map((p) => [p.key, p.name]));
    const split = () => new Map<string, Split>();
    const add = (m: Map<string, Split>, key: string, label: string, amount: number) => { const x = m.get(key) ?? { key, label, amount: 0, schools: 0 }; x.amount = base(x.amount + amount); x.schools++; m.set(key, x); };
    const byPlan = split(), byModule = split(), byCountry = split();
    const byCurrency = new Map<string, { currency: string; amount: number; schools: number }>();
    const v: RevenueView = { currency: PRICE_CURRENCY, mrr: 0, arr: 0, paying: 0, apart: [], change: null, kept: null, history: [], liveThisMonth: 0, ending: [], byPlan: [], byModule: [], byCountry: [], byCurrency: [], top: [], trials: [], forecast: [] };
    const top: RevenueView['top'] = [];
    const horizon = lastDayOf(addMonths(monthOf(today), 3));
    for (const s of await this.schools("s.status = 'live'")) {
      if (s.went_live_at && monthOf(dayOf(s.went_live_at)) === monthOf(today)) v.liveThisMonth++;
      const p = priceMonth(s, end);
      if (inTrial(s, today)) { v.trials.push({ schoolId: s.id, name: s.name, until: s.entitlement.trialUntil!, wouldPay: p?.base ?? 0 }); continue; }
      if (!p || p.base === null) { v.apart.push({ schoolId: s.id, name: s.name, currency: p?.currency ?? s.contract?.currency ?? '', amount: p?.total ?? 0 }); continue; }
      v.paying++;
      v.mrr = base(v.mrr + p.base);
      top.push({ schoolId: s.id, name: s.name, amount: p.base, students: s.students_count });
      const ends = s.contract?.endsOn;
      if (ends && ends >= today && ends <= horizon) v.ending.push({ schoolId: s.id, name: s.name, endsOn: ends, amount: p.base, dealId: null, nextOn: null });
      add(byPlan, s.plan, plans.get(s.plan) ?? s.plan, p.lines[0] && p.total ? base((p.lines[0].amount * p.base) / p.total) : 0);
      for (const l of p.lines.slice(1)) add(byModule, l.key.slice(7), MODULES.find((m) => m.key === l.key.slice(7))?.name ?? l.key, p.total ? base((l.amount * p.base) / p.total) : 0);
      add(byCountry, s.country || '–', s.country || '–', p.base);
      const c = byCurrency.get(p.currency) ?? { currency: p.currency, amount: 0, schools: 0 };
      c.amount = roundToCurrency(c.amount + p.total, p.currency); c.schools++; byCurrency.set(p.currency, c);
    }
    v.arr = base(v.mrr * 12);
    const sorted = (m: Map<string, Split>) => [...m.values()].sort((a, b) => b.amount - a.amount);
    v.byPlan = sorted(byPlan); v.byModule = sorted(byModule); v.byCountry = sorted(byCountry);
    v.byCurrency = [...byCurrency.values()].sort((a, b) => b.schools - a.schools);
    v.top = top.sort((a, b) => b.amount - a.amount).slice(0, 10);
    v.trials.sort((a, b) => a.until.localeCompare(b.until));
    v.ending.sort((a, b) => a.endsOn.localeCompare(b.endsOn));
    // A renewal is the latest deal still open for the school.
    if (v.ending.length) {
      const deals = (await this.db.pool.query<{ id: string; school_id: string; next_on: string | null }>(
        "select id, school_id, next_on::text next_on from deals where school_id = any($1) and stage not in ('lost', 'agreed') order by updated_at desc", [v.ending.map((e) => e.schoolId)])).rows;
      for (const e of v.ending) { const d = deals.find((x) => x.school_id === e.schoolId); if (d) { e.dealId = d.id; e.nextOn = d.next_on; } }
    }
    // The next three months as they stand: a contract pays its last month and stops after it; with each trial converting on its last day.
    for (let i = 1; i <= 3; i++) {
      const month = addMonths(monthOf(today), i);
      const gone = v.ending.filter((e) => e.endsOn < `${month}-01`).reduce((a, e) => a + e.amount, 0);
      const steady = base(v.mrr - gone);
      v.forecast.push({ month, steady, withTrials: base(steady + v.trials.filter((t) => t.until <= lastDayOf(month)).reduce((a, t) => a + t.wouldPay, 0)),
        live: v.trials.filter((t) => monthOf(t.until) === month).map((t) => t.name), ending: v.ending.filter((e) => monthOf(e.endsOn) === month).map((e) => e.name) });
    }
    // Change and kept revenue from what was invoiced (cancelled invoices aside), each school at its own contract's rate. An
    // invoice's first line is its plan and the rest are modules added on top (priceMonth), so modules are told apart from size.
    const all = await this.schools('true');
    const contract = new Map(all.map((s) => [s.id, s.contract]));
    const named = new Map(all.map((s) => [s.id, s.name]));
    const inv = (await this.db.pool.query<{ school_id: string; period: string; amount: string; currency: string; lines: { amount: number }[] }>('select school_id, period, amount, currency, lines from invoices where cancelled_at is null')).rows;
    const at = new Map<string, Map<string, number>>(), mods = new Map<string, Map<string, number>>();
    for (const r of inv) {
      const b = toBase(Number(r.amount), r.currency, contract.get(r.school_id));
      if (b === null) continue;
      const m = at.get(r.period) ?? new Map<string, number>();
      m.set(r.school_id, base((m.get(r.school_id) ?? 0) + b)); at.set(r.period, m);
      const extra = toBase(r.lines.slice(1).reduce((a, l) => a + Number(l.amount), 0), r.currency, contract.get(r.school_id)) ?? 0;
      const x = mods.get(r.period) ?? new Map<string, number>();
      x.set(r.school_id, base((x.get(r.school_id) ?? 0) + extra)); mods.set(r.period, x);
    }
    const periods = [...at.keys()].sort().reverse();
    v.history = periods.slice(0, 12).reverse().map((period) => ({ period, amount: base([...at.get(period)!.values()].reduce((a, b) => a + b, 0)) }));
    if (periods.length >= 2) {
      const [last, prev] = [at.get(periods[0]!)!, at.get(periods[1]!)!];
      const [mLast, mPrev] = [mods.get(periods[0]!)!, mods.get(periods[1]!)!];
      const ch: NonNullable<RevenueView['change']> = { period: periods[0]!, previous: periods[1]!, added: 0, modules: 0, grew: 0, shrank: 0, left: 0, net: 0, who: { added: [], modules: [], grew: [], shrank: [], left: [] } };
      const by: Record<keyof typeof ch.who, [string, number][]> = { added: [], modules: [], grew: [], shrank: [], left: [] };
      for (const id of new Set([...last.keys(), ...prev.keys()])) {
        const a = prev.get(id) ?? 0, b = last.get(id) ?? 0, name = named.get(id) ?? id;
        if (!a && b) by.added.push([name, b]);
        else if (a && !b) by.left.push([name, a]);
        else if (b > a) {
          const m = Math.min(b - a, Math.max(0, (mLast.get(id) ?? 0) - (mPrev.get(id) ?? 0)));
          if (m) by.modules.push([name, m]);
          if (b - a - m > 0) by.grew.push([name, b - a - m]);
        } else if (b < a) by.shrank.push([name, a - b]);
      }
      for (const k of Object.keys(by) as (keyof typeof by)[]) {
        ch[k] = base(by[k].reduce((x, [, n]) => x + n, 0));
        ch.who[k] = by[k].sort((x, y) => y[1] - x[1]).map(([n]) => n);
      }
      ch.net = base(ch.added + ch.modules + ch.grew - ch.shrank - ch.left);
      v.change = ch;
      const then = at.get(addMonths(periods[0]!, -12));
      if (then?.size) {
        const was = [...then.values()].reduce((x, y) => x + y, 0);
        const now = [...then.keys()].reduce((x, id) => x + (last.get(id) ?? 0), 0);
        v.kept = was ? Math.round((now / was) * 1000) / 10 : null;
      }
    }
    return v;
  }

  // Money owed

  async owed(): Promise<OwedView> {
    const today = dayOf(new Date());
    const invoices = await this.admin.invoices();
    const rows = invoices.filter((r) => r.status !== 'cancelled' && r.status !== 'draft' && r.left > 0)
      .map((r) => ({ invoiceId: r.id, schoolId: r.schoolId, schoolName: r.schoolName, period: r.period, currency: r.currency, amount: r.amount, paid: r.paid, left: r.left, dueOn: r.dueOn,
        late: daysBetween(r.dueOn, today), dispute: r.dispute, reminders: r.reminders, payments: r.payments.map((p) => ({ amount: p.amount, paidOn: p.paidOn, reference: p.reference })) }))
      .sort((a, b) => b.late - a.late);
    const buckets = new Map<string, OwedView['buckets'][number]>();
    for (const r of rows) {
      const b = buckets.get(r.currency) ?? { currency: r.currency, notDue: 0, upTo30: 0, upTo60: 0, over60: 0, total: 0 };
      const k = r.late <= 0 ? 'notDue' : r.late <= 30 ? 'upTo30' : r.late <= 60 ? 'upTo60' : 'over60';
      b[k] = roundToCurrency(b[k] + r.left, r.currency);
      b.total = roundToCurrency(b.total + r.left, r.currency);
      buckets.set(r.currency, b);
    }
    const credit = new Map<string, OwedView['credits'][number]>();
    for (const r of invoices.filter((x) => x.status !== 'cancelled' && x.paid > x.amount)) {
      const key = `${r.schoolId}|${r.currency}`;
      const c = credit.get(key) ?? { schoolId: r.schoolId, name: r.schoolName, currency: r.currency, amount: 0 };
      c.amount = roundToCurrency(c.amount + r.paid - r.amount, r.currency); credit.set(key, c);
    }
    const week = addDays(today, -7);
    const paidWeek = invoices.filter((r) => r.status !== 'cancelled').flatMap((r) => r.payments.filter((p) => p.paidOn > week && p.paidOn <= today)
      .map((p) => ({ invoiceId: r.id, schoolId: r.schoolId, name: r.schoolName, currency: r.currency, amount: p.amount, paidOn: p.paidOn, reference: p.reference }))).sort((a, b) => b.paidOn.localeCompare(a.paidOn));
    return { rows, paidWeek, buckets: [...buckets.values()], credits: [...credit.values()] };
  }

  /** A founder reminds a school of one invoice now, in the words the daily reminders use; it counts as a reminder sent. */
  async remind(me: ConsoleUser, id: string): Promise<{ to: string }> {
    const r = (await this.admin.invoices()).find((x) => x.id === id);
    if (!r || r.status === 'cancelled' || r.status === 'draft' || r.left <= 0) throw new ApiError('conflict', tx('Only an invoice that was sent and is not paid can be reminded.'));
    if (r.dispute) throw new ApiError('conflict', tx('That invoice is disputed: settle the dispute before reminding.'));
    const today = dayOf(new Date());
    const words = daysBetween(r.dueOn, today) < 0 ? `A reminder that this invoice is due on ${r.dueOn}.` : `This invoice was due on ${r.dueOn} and ${fmtMoney(r.left, r.currency)} is still to pay.`;
    const to = await this.admin.sendInvoice(me.email, r.id, this.platform.hub, words);
    await this.db.pool.query('update invoices set reminders = reminders || $2::jsonb where id = $1', [r.id, JSON.stringify([{ stage: 'manual', at: new Date().toISOString() }])]);
    return { to };
  }

  // What each school costs

  async costSettings(): Promise<CostSettings> {
    const v = (await this.db.pool.query<{ value: unknown }>("select value from console_settings where key = 'cockpit.costs'")).rows[0]?.value;
    const p = CostSettings.safeParse(v ?? {});
    return p.success ? p.data : CostSettings.parse({});
  }

  async setCostSettings(me: ConsoleUser, s: CostSettings): Promise<CostSettings> {
    await this.db.pool.query("insert into console_settings (key, value, updated_by) values ('cockpit.costs', $1, $2) on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()", [JSON.stringify(s), me.email]);
    await this.db.audit(me.email, 'cockpit.costs_set', 'cockpit', 'costs', { budget: s.budget });
    return this.costSettings();
  }

  /** Four schools at a time, each in its own database; one that does not answer is named, never fatal. */
  private async perSchool<T>(list: SchoolRec[], fn: (s: SchoolRec, q: (sql: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>) => Promise<T>): Promise<Map<string, T | Error>> {
    const out = new Map<string, T | Error>();
    const queue = list.filter((s) => s.db_url_sealed);
    await Promise.all(Array.from({ length: Math.min(4, queue.length) }, async () => {
      for (let s = queue.shift(); s; s = queue.shift()) {
        try {
          const pool = this.pools.get(s.slug, unseal(s.db_url_sealed!, this.env.SECRETS_KEY));
          out.set(s.id, await fn(s, (sql, p) => pool.query(sql, p as unknown[])));
        } catch (e) { out.set(s.id, e as Error); }
      }
    }));
    return out;
  }

  async costs(period?: string): Promise<CostsView> {
    const month = period && /^\d{4}-\d{2}$/.test(period) ? period : monthOf(dayOf(new Date()));
    const settings = await this.costSettings();
    const list = await this.schools();
    const msgs = new Map((await this.db.pool.query<{ school_slug: string; n: number; cost: number }>(
      `select school_slug, count(*)::int n, coalesce(sum(cost_paise), 0)::int cost from message_log where to_char(created_at, 'YYYY-MM') = $1 and status <> 'refused' group by 1`, [month])).rows.map((r) => [r.school_slug, r]));
    const backups = new Map((await this.db.pool.query<{ school_id: string; bytes: string }>('select school_id, sum(bytes)::bigint bytes from school_backups group by 1')).rows.map((r) => [r.school_id, Number(r.bytes)]));
    const sizes = await this.perSchool(list, async (_s, q) => {
      const [f, d] = await Promise.all([q("select coalesce(sum(bytes), 0)::bigint n from files where deleted_at is null and status <> 'infected'"), q('select pg_database_size(current_database())::bigint n')]);
      return { files: Number(f.rows[0]!.n), db: Number(d.rows[0]!.n) };
    });
    const end = lastDayOf(month);
    const rows: CostRow[] = [];
    const unread: string[] = [];
    for (const s of list) {
      const size = sizes.get(s.id);
      if (size instanceof Error || (s.db_url_sealed && !size)) unread.push(s.name);
      const got = size && !(size instanceof Error) ? size : { files: 0, db: 0 };
      const m = msgs.get(s.slug);
      const storageBytes = got.files + (backups.get(s.id) ?? 0);
      // Message costs are kept in the price-list currency's smallest unit (two decimals).
      const messages = base((m?.cost ?? 0) / 100);
      const storage = base((storageBytes / GB) * settings.storagePerGb);
      const database = base((got.db / GB) * settings.databasePerGb);
      const total = base(messages + storage + database);
      const revenue = s.status === 'live' && !inTrial(s, end) ? priceMonth(s, end)?.base ?? 0 : 0;
      rows.push({ schoolId: s.id, name: s.name, messages, messageCount: m?.n ?? 0, storageBytes, databaseBytes: got.db, storage, database, total, revenue, margin: base(revenue - total) });
    }
    rows.sort((a, b) => a.margin - b.margin);
    const platform = settings.platform;
    const total = base(rows.reduce((a, r) => a + r.total, 0) + platform.reduce((a, p) => a + p.amount, 0));
    return { month, currency: PRICE_CURRENCY, rows, unread, platform, total, revenue: base(rows.reduce((a, r) => a + r.revenue, 0)), settings };
  }

  // How each school uses Tangent

  async health(fresh = false): Promise<SchoolHealthRow[]> {
    const list = await this.schools();
    // Kept ten minutes, but never past a school added, removed, paused or taken live (the start-up job runs before any exists).
    const key = `${textLang()}|${list.map((s) => `${s.id}:${s.status}:${s.went_live_at ? 1 : 0}`).join()}`;
    if (!fresh && this.healthCache?.key === key && Date.now() - this.healthCache.at < HEALTH_MS) return this.healthCache.rows;
    const today = dayOf(new Date());
    const owed = await this.owed();
    const requests = new Map((await this.db.pool.query<{ school_id: string; n: number }>("select school_id, count(*)::int n from change_requests where status = 'open' group by 1")).rows.map((r) => [r.school_id, r.n]));
    const incidents = new Map((await this.db.pool.query<{ school_id: string; n: number }>("select school_id, count(*)::int n from incidents where started_at > now() - interval '30 days' group by 1")).rows.map((r) => [r.school_id, r.n]));
    const from = addDays(today, -14);
    const data = await this.perSchool(list.filter((s) => s.status === 'live'), async (_s, q) => {
      const [people, settings, marked, holidays] = await Promise.all([
        q(`select u.kind = 'staff' staff, count(*)::int total, count(*) filter (where u.last_login_at > now() - interval '7 days'
             or exists (select 1 from sessions x where x.user_id = u.id and x.revoked_at is null and x.expires_at > now()))::int active
           from users u where u.status = 'active' and u.kind in ('staff', 'guardian') group by 1`),
        q("select key, value from settings where key in ('calendar.weeklyOff', 'calendar.weeksOffDay', 'calendar.weeksOff', 'calendar.studentsAway', 'app.roles')"),
        q('select distinct date::text d from attendance_sessions where date >= $1 and date < $2', [from, today]),
        q("select kind, (starts_at)::date::text s, (coalesce(ends_at, starts_at))::date::text e from events where kind in ('holiday', 'staff', 'ptm', 'exam') and coalesce(ends_at, starts_at) >= $1", [from]),
      ]);
      return { people: people.rows as { staff: boolean; total: number; active: number }[], settings: Object.fromEntries(settings.rows.map((r) => [r.key, r.value])),
        marked: new Set(marked.rows.map((r) => String(r.d))), holidays: holidays.rows as { kind: string; s: string; e: string }[] };
    });
    const rows: SchoolHealthRow[] = list.map((s) => {
      const signals: SchoolHealthRow['signals'] = { staffActive: 0, staffTotal: 0, familiesActive: 0, familiesTotal: 0, familiesOnApp: true, markedDays: 0, schoolDays: 0,
        openRequests: requests.get(s.id) ?? 0, overdueInvoices: owed.rows.filter((r) => r.schoolId === s.id && r.late > 0 && !r.dispute).length, health: s.health, incidents: incidents.get(s.id) ?? 0 };
      const row = (state: SchoolHealthRow['state'], reasons: string[] = [], todo: string[] = [], score: number | null = null): SchoolHealthRow => ({ schoolId: s.id, name: s.name, slug: s.slug, state, score, reasons, todo, signals });
      if (s.status === 'suspended') return row('paused', [tx('Paused: its apps show a pause message.')]);
      const d = data.get(s.id);
      if (!d || d instanceof Error) return row('unreadable', [tx('Its database did not answer just now.')], [tx('Check the school on Health.')]);
      for (const p of d.people) { if (p.staff) { signals.staffTotal = p.total; signals.staffActive = p.active; } else { signals.familiesTotal = p.total; signals.familiesActive = p.active; } }
      // Read as the school's own servers read them: its defaults, and anything Tangent set or locked for it.
      const ent = { ...s.entitlement, plan: s.plan, overrides: s.entitlement.overrides ?? {}, locks: s.entitlement.locks ?? [], lockNotes: s.entitlement.lockNotes ?? {} };
      const set = resolveConfig({ settings: { version: 1, values: d.settings, locked: [], updatedAt: null }, entitlement: ent }).settings;
      const roles = set['app.roles'];
      signals.familiesOnApp = !Array.isArray(roles) || roles.includes('parent');
      // School days in the last two weeks before today: not closed by the week's rules, a holiday or a day students stay home.
      const week = closedRules(set), away = ['holiday', ...((set['calendar.studentsAway'] as string[] | undefined) ?? [])];
      for (let day = from; day < today; day = addDays(day, 1)) {
        if (closedByWeek(week, day) || d.holidays.some((h) => away.includes(h.kind) && h.s <= day && day <= h.e)) continue;
        signals.schoolDays++;
        if (d.marked.has(day)) signals.markedDays++;
      }
      if (!s.went_live_at || daysBetween(dayOf(s.went_live_at), today) < 28) {
        return row('settling', [s.went_live_at ? tx('Went live less than four weeks ago: too soon to score.') : tx('Still moving in: go-live is not marked yet.')], s.went_live_at ? [] : [tx('Mark go-live on its Data tab once moving in is done.')]);
      }
      const reasons: [number, string, string][] = [];
      const ratio = (a: number, b: number) => (b ? a / b : 1);
      const staffR = ratio(signals.staffActive, signals.staffTotal);
      const famR = signals.familiesOnApp ? ratio(signals.familiesActive, signals.familiesTotal) : null;
      const use = famR === null ? staffR : (staffR + famR) / 2;
      const att = signals.schoolDays ? signals.markedDays / signals.schoolDays : 1;
      const pay = signals.overdueInvoices === 0 ? 1 : signals.overdueInvoices === 1 ? 0.5 : 0;
      const rel = Math.max(0, (s.health === 'down' ? 0 : s.health === 'degraded' ? 0.5 : 1) - signals.incidents * 0.2);
      const sup = signals.openRequests === 0 ? 1 : signals.openRequests <= 2 ? 0.6 : 0.2;
      const score = Math.round(use * 40 + att * 20 + pay * 15 + rel * 15 + sup * 10);
      if (staffR < 0.6) reasons.push([staffR, tx('{n} of {total} staff signed in this week.', { n: signals.staffActive, total: signals.staffTotal }), tx('Ask the principal which staff have not started, and send them their invitation again (Students and Staff in the admin).')]);
      if (famR !== null && famR < 0.5) reasons.push([famR, tx('{n} of {total} families signed in this week.', { n: signals.familiesActive, total: signals.familiesTotal }), tx('Families are not signing in: send the invitation reminder from Students → On the app.')]);
      if (att < 0.8) reasons.push([att, tx('Attendance marked on {n} of {total} school days.', { n: signals.markedDays, total: signals.schoolDays }), tx('Ask the office who marks attendance, and whether the classes are set up.')]);
      if (pay < 1) reasons.push([pay, tx('{n, plural, one {# invoice} other {# invoices}} overdue.', { n: signals.overdueInvoices }), tx('Look at Money owed and send a reminder.')]);
      if (rel < 1) reasons.push([rel, signals.incidents ? tx('Tangent was {state} for them ({n, plural, one {# incident} other {# incidents}} in 30 days).', { state: s.health === 'degraded' ? tx('slow') : tx('down'), n: signals.incidents }) : tx('Tangent was {state} for them.', { state: s.health === 'degraded' ? tx('slow') : tx('down') }), tx('Look at the school on Health.')]);
      if (sup < 1) reasons.push([sup, tx('{n, plural, one {# request} other {# requests}} waiting for an answer.', { n: signals.openRequests }), tx('Answer them under Requests.')]);
      reasons.sort((a, b) => a[0] - b[0]);
      return row(score >= 70 ? 'good' : score >= 45 ? 'watch' : 'risk', reasons.length ? reasons.map((r) => r[1]) : [tx('Staff and families use it, attendance is marked and invoices are paid.')], reasons.map((r) => r[2]), score);
    });
    const order = { risk: 0, watch: 1, unreadable: 2, good: 3, settling: 4, paused: 5 };
    rows.sort((a, b) => order[a.state] - order[b.state] || (a.score ?? 101) - (b.score ?? 101));
    this.healthCache = { at: Date.now(), key, rows };
    return rows;
  }

  // The weekly summary

  async summary(): Promise<WeeklySummary> {
    const [rev, owed, health] = await Promise.all([this.revenue(), this.owed(), this.health()]);
    const last = (await this.db.pool.query<{ value: { mrr: number } }>("select value from console_settings where key = 'cockpit.summary'")).rows[0]?.value;
    const week = "now() - interval '7 days'";
    const names = async (sql: string) => (await this.db.pool.query<{ name: string }>(sql)).rows.map((r) => r.name);
    const count = async (sql: string) => Number((await this.db.pool.query<{ n: string }>(sql)).rows[0]?.n ?? 0);
    const paid = (await this.db.pool.query<{ currency: string; n: string }>(`select i.currency, sum(p.amount) n from invoice_payments p join invoices i on i.id = p.invoice_id where p.created_at > ${week} group by 1`)).rows;
    const today = dayOf(new Date());
    const renewals = (await this.schools("s.status = 'live'")).map((s) => ({ name: s.name, endsOn: (s.contract as { endsOn?: string | null }).endsOn ?? null }))
      .filter((r): r is { name: string; endsOn: string } => !!r.endsOn && r.endsOn >= today && r.endsOn <= addDays(today, 30));
    return {
      at: new Date().toISOString(), currency: rev.currency, mrr: rev.mrr, mrrBefore: last?.mrr ?? null,
      paidThisWeek: paid.map((p) => ({ currency: p.currency, amount: Number(p.n) })), owed: owed.buckets.map((b) => ({ currency: b.currency, amount: b.total })),
      schools: {
        added: await names(`select name from schools where created_at > ${week} and deleted_at is null`), wentLive: await names(`select name from schools where went_live_at > ${week}`),
        paused: await names("select name from schools where status = 'suspended' and deleted_at is null"), left: await names(`select name from schools where deleted_at > ${week}`),
      },
      lowest: health.filter((h) => h.score !== null).sort((a, b) => a.score! - b.score!).slice(0, 5).map((h) => ({ name: h.name, score: h.score, reason: h.reasons[0] ?? '' })),
      incidents: await count(`select count(*) n from incidents where started_at > ${week}`), errors: await count(`select count(*) n from error_reports where first_at > ${week}`),
      // A live school whose last backup is more than two days old: the daily backup did not run or failed for it.
      missedBackups: await count("select count(*) n from schools s where s.status = 'live' and s.deleted_at is null and s.db_url_sealed is not null and not exists (select 1 from school_backups b where b.school_id = s.id and b.taken_at > now() - interval '2 days')"),
      failedDrills: await count(`select count(*) n from restore_drills where not ok and at > ${week}`),
      approvals: await count("select count(*) n from actions where status = 'pending_approval'"), requests: await count("select count(*) n from change_requests where status = 'open'"),
      renewals, vaultDue: await count(`select count(*) n from vault_items where deleted_at is null and (expires_on <= current_date + 30 or (rotate_days is not null and secret_changed_at + rotate_days * interval '1 day' <= now() + interval '30 days'))`),
    };
  }

  /** The summary by email: to `me` when asked from the page, else (weekly) to every super admin and finance person. */
  async sendSummary(me: ConsoleUser | null): Promise<{ to: string[]; summary: WeeklySummary }> {
    const s = await this.summary();
    const to = me ? [me.email] : (await this.db.pool.query<{ email: string }>("select email from console_users where status = 'active' and (roles ? 'super_admin' or roles ? 'finance')")).rows.map((r) => r.email);
    const m = (n: number, c = s.currency) => fmtMoney(n, c);
    const list = (l: string[]) => (l.length ? l.join(', ') : 'none');
    const body = [
      `Tangent this week (${s.at.slice(0, 10)})`, '',
      `Recurring revenue: ${m(s.mrr)} a month${s.mrrBefore !== null ? ` (${s.mrr >= s.mrrBefore ? 'up' : 'down'} ${m(Math.abs(s.mrr - s.mrrBefore))} since the last summary)` : ''}.`,
      `Paid this week: ${s.paidThisWeek.length ? s.paidThisWeek.map((p) => m(p.amount, p.currency)).join(' + ') : 'nothing'}. Owed: ${s.owed.length ? s.owed.map((p) => m(p.amount, p.currency)).join(' + ') : 'nothing'}.`,
      `Schools: added ${list(s.schools.added)}; went live ${list(s.schools.wentLive)}; paused ${list(s.schools.paused)}; left ${list(s.schools.left)}.`,
      `Lowest health: ${s.lowest.length ? s.lowest.map((l) => `${l.name} ${l.score} (${l.reason})`).join('; ') : 'none to score yet'}.`,
      `Incidents ${s.incidents}, new errors ${s.errors}, schools without a backup in two days ${s.missedBackups}, failed restore drills ${s.failedDrills}.`,
      `Waiting for a founder: ${s.approvals} approvals, ${s.requests} school requests.`,
      `In the next 30 days: ${s.renewals.length ? s.renewals.map((r) => `${r.name}'s contract ends ${r.endsOn}`).join('; ') : 'no contract ends'}; ${s.vaultDue} vault item${s.vaultDue === 1 ? '' : 's'} expire or are due to change.`,
    ].join('\n');
    const failed: string[] = [];
    for (const t of to) {
      await this.platform.hub.send({ schoolId: null, schoolSlug: 'console', channel: 'email', to: t, subject: 'Tangent this week', body, now: true }).catch(() => failed.push(t));
    }
    if (!me) {
      await this.db.pool.query("insert into console_settings (key, value, updated_by) values ('cockpit.summary', $1, 'system') on conflict (key) do update set value = excluded.value, updated_at = now()", [JSON.stringify({ mrr: s.mrr, at: s.at })]);
    }
    if (failed.length) alert(`Console: the weekly summary email did not go to ${failed.join(', ')}. It is on the Cockpit page.`);
    return { to: to.filter((t) => !failed.includes(t)), summary: s };
  }

  // Once a day

  async daily(): Promise<void> {
    await this.remindInvoices().catch((e: Error) => alert(`Console: the invoice reminders failed: ${e.message}`));
    await this.remindRenewals().catch((e: Error) => alert(`Console: the renewal reminders failed: ${e.message}`));
    await this.costAlerts().catch((e: Error) => alert(`Console: the cost alerts failed: ${e.message}`));
  }

  /** The latest reminder each sent, unpaid, undisputed invoice is due for, once; at twenty days late a founder is told to call. */
  async remindInvoices(): Promise<number> {
    const today = dayOf(new Date());
    let sent = 0;
    for (const r of (await this.admin.invoices()).filter((x) => (x.status === 'sent' || x.status === 'part' || x.status === 'overdue') && x.left > 0 && !x.dispute && x.sentAt)) {
      const late = daysBetween(r.dueOn, today);
      const due = [...REMINDERS].reverse().find((x) => late >= x.at);
      if (!due || r.reminders.some((x) => x.stage === due.stage) || r.reminders.some((x) => REMINDERS.findIndex((y) => y.stage === x.stage) > REMINDERS.findIndex((y) => y.stage === due.stage))) continue;
      if (due.stage === 'call20') alert(`Console billing: ${r.schoolName}'s ${r.period} invoice is ${late} days late (${fmtMoney(r.left, r.currency)} left). Call them.`);
      else {
        const words = late < 0 ? `A reminder that this invoice is due on ${r.dueOn}.` : `This invoice was due on ${r.dueOn} and ${fmtMoney(r.left, r.currency)} is still to pay.`;
        try { await this.admin.sendInvoice('system', r.id, this.platform.hub, words); } catch (e) { alert(`Console billing: no reminder went to ${r.schoolName}: ${(e as Error).message}`); continue; }
      }
      await this.db.pool.query("update invoices set reminders = reminders || $2::jsonb where id = $1", [r.id, JSON.stringify([{ stage: due.stage, at: new Date().toISOString() }])]);
      sent++;
    }
    return sent;
  }

  /** 90, 60 and 30 days before a contract ends, and on the day: once each, to the team. */
  async remindRenewals(): Promise<number> {
    const today = dayOf(new Date());
    let n = 0;
    for (const s of (await this.db.pool.query<{ id: string; name: string; contract: { endsOn?: string | null; noticeDays?: number }; renewal_reminded: number | null }>(
      "select id, name, contract, renewal_reminded from schools where deleted_at is null and status in ('live', 'suspended') and contract->>'endsOn' is not null")).rows) {
      const left = daysBetween(today, s.contract.endsOn!);
      const at = RENEW_AT.find((t) => left <= t);
      if (at === undefined || (s.renewal_reminded !== null && at >= s.renewal_reminded) || left < -30) continue;
      const noticeBy = addDays(s.contract.endsOn!, -(s.contract.noticeDays ?? 60));
      alert(`Console renewals: ${s.name}'s contract ends ${left < 0 ? `${-left} days ago` : left === 0 ? 'today' : `in ${left} days`} (${s.contract.endsOn}); notice by ${noticeBy}.`);
      await this.db.pool.query('update schools set renewal_reminded = $2 where id = $1', [s.id, at]);
      n++;
    }
    return n;
  }

  /** The month's costs at 80% and 100% of the budget (once each a month), and a school whose texts cost twice its usual in a day. */
  async costAlerts(): Promise<void> {
    const month = monthOf(dayOf(new Date()));
    const sent = ((await this.db.pool.query<{ value: { month?: string; budget?: number[]; spikes?: Record<string, string> } }>("select value from console_settings where key = 'cockpit.alerts'")).rows[0]?.value) ?? {};
    const state = { month, budget: sent.month === month ? sent.budget ?? [] : [], spikes: sent.spikes ?? {} };
    const v = await this.costs(month);
    if (v.settings.budget) {
      for (const pct of [80, 100]) {
        if (v.total >= (v.settings.budget * pct) / 100 && !state.budget.includes(pct)) {
          alert(`Console costs: this month's costs are ${fmtMoney(v.total, v.currency)}, ${Math.round((v.total / v.settings.budget) * 100)}% of the ${fmtMoney(v.settings.budget, v.currency)} budget.`);
          state.budget.push(pct);
        }
      }
    }
    const today = dayOf(new Date());
    for (const r of (await this.db.pool.query<{ school_slug: string; y: number; avg: number }>(
      `select school_slug, coalesce(sum(cost_paise) filter (where created_at::date = current_date - 1), 0)::int y,
         coalesce(sum(cost_paise) filter (where created_at::date between current_date - 8 and current_date - 2), 0)::float / 7 avg
       from message_log where created_at > now() - interval '9 days' and status <> 'refused' and school_slug <> 'console' group by 1`)).rows) {
      // Twice the week's daily average, and at least 100 in the smallest unit (one rupee), so a quiet school's first texts do not ring.
      if (r.y >= 100 && r.y > 2 * r.avg && state.spikes[r.school_slug] !== today) {
        alert(`Console costs: ${r.school_slug}'s messages cost ${fmtMoney(r.y / 100, PRICE_CURRENCY)} yesterday, against ${fmtMoney(r.avg / 100, PRICE_CURRENCY)} a day the week before.`);
        state.spikes[r.school_slug] = today;
      }
    }
    await this.db.pool.query("insert into console_settings (key, value, updated_by) values ('cockpit.alerts', $1, 'system') on conflict (key) do update set value = excluded.value, updated_at = now()", [JSON.stringify(state)]);
  }
}

@Controller('console/v1/cockpit')
export class CockpitController {
  constructor(private readonly cockpit: Cockpit) {}

  @Get('revenue') @Needs('billing.read')
  revenue(): Promise<RevenueView> { return this.cockpit.revenue(); }

  @Get('owed') @Needs('billing.read')
  owed(): Promise<OwedView> { return this.cockpit.owed(); }

  @Post('owed/:id/remind') @HttpCode(200) @Needs('billing.write')
  remind(@Me() me: ConsoleUser, @Param('id') id: string): Promise<{ to: string }> { return this.cockpit.remind(me, id); }

  @Get('costs') @Needs('billing.read')
  costs(@Query('month') month?: string): Promise<CostsView> { return this.cockpit.costs(month); }

  @Put('costs/settings') @Needs('billing.write')
  setCosts(@Me() me: ConsoleUser, @Body(new ZodPipe(CostSettings)) b: CostSettings): Promise<CostSettings> { return this.cockpit.setCostSettings(me, b); }

  @Get('health') @Needs('billing.read')
  health(@Query('fresh') fresh?: string): Promise<SchoolHealthRow[]> { return this.cockpit.health(fresh === '1'); }

  @Get('summary') @Needs('billing.read')
  summary(): Promise<WeeklySummary> { return this.cockpit.summary(); }

  @Post('summary/send') @HttpCode(200) @Needs('billing.read')
  async send(@Me() me: ConsoleUser): Promise<{ to: string[] }> {
    const r = await this.cockpit.sendSummary(me);
    if (!r.to.length) throw new ApiError('conflict', 'The email did not go. Check the email connection under Integrations.');
    return { to: r.to };
  }
}
