import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Post, Query } from '@nestjs/common';
import { DaycareBill, DaycareBook, DaycareMark, MedicineAnswer, addDays, fmtDate, fmtMoney, itemName, roundMoney, schoolInstant, schoolMinutes, schoolToday, tx, type DaycareBillLine, type DaycareBooking, type DaycareDay, type DaycarePlan, type FamilyDaycare } from '@tangent/contracts';
import { newId } from '@tangent/db';
import { ApiError, ZodPipe, forbidden, notFound } from '@tangent/nest-kit';
import type { z } from 'zod';
import { CurrentUser, Require, RequireModule } from '../auth/guards.js';
import { Tenant, type AuthedUser, type TenantCtx } from '../tenancy/tenant.js';
import { keep } from './approval-text.js';
import { ownHead } from './billing.js';
import { appParent, appStaff, familiesOf, kidOf, type Actor } from './early-years.js';
import { FamilyService } from './family.service.js';
import { AuditService, Messenger, SettingsService, classScope } from './support.js';

type Kid = { student_id: string; student: string; class_name: string };
type BookRaw = Kid & { id: string; plan: string; from_date: string; to_date: string | null; days: string[]; note: string; status: DaycareBooking['status'] };
type DayRaw = Kid & { on_date: string; plan: string; in_at: string | null; out_at: string | null; late_minutes: number; late_charge: string };
const KID = 's.id student_id, s.name student, c.name class_name';
const JOIN = 'join students s on s.id = x.student_id join classes c on c.id = s.class_id';
const WEEK = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const dayKey = (d: string) => WEEK[new Date(`${d}T00:00:00Z`).getUTCDay()]!;
const mins = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const kid = (r: Kid) => ({ studentId: r.student_id, studentName: r.student, className: r.class_name });

/**
 * Daycare and extra hours (preschool plan §7.1): the school's plans, who is booked on which days, when each child came and left,
 * the charge for a late pick-up, and the month's bill on the family's fees.
 */
@Injectable()
export class DaycareService {
  constructor(private readonly settings: SettingsService, private readonly audit: AuditService, private readonly messenger: Messenger) {}

  private plans(t: TenantCtx): Promise<DaycarePlan[]> { return this.settings.value(t, 'daycare.plans', []); }
  private async planOf(t: TenantCtx, key: string, live = true): Promise<DaycarePlan> {
    const p = (await this.plans(t)).find((x) => x.key === key && (!live || x.active !== false));
    if (!p) throw new ApiError('validation', tx('Choose one of the school’s plans.'), { fields: { plan: tx('Choose from the list.') } });
    return p;
  }

  private async rows(t: TenantCtx, where: string, args: unknown[]): Promise<DaycareBooking[]> {
    const plans = await this.plans(t);
    const { rows } = await t.pool.query<BookRaw>(`select x.id, x.plan, x.from_date::text, x.to_date::text, x.days, x.note, x.status, ${KID} from daycare_bookings x ${JOIN} where s.status = 'active' and ${where}
      order by (x.status = 'asked') desc, (x.status = 'on') desc, s.name, x.from_date desc limit 1000`, args);
    return rows.map((r) => { const p = plans.find((y) => y.key === r.plan); return { ...kid(r), id: r.id, plan: r.plan, planName: p ? itemName(p) : r.plan, from: r.from_date, to: r.to_date, days: r.days, note: r.note, status: r.status }; });
  }

  async bookings(t: TenantCtx, who: Actor): Promise<DaycareBooking[]> { return this.rows(t, '($1::text[] is null or s.class_id = any($1))', [await classScope(t, who)]); }

  private async insert(t: TenantCtx, by: { id: string; name: string }, b: z.output<typeof DaycareBook>, status: 'asked' | 'on'): Promise<DaycareBooking> {
    await this.planOf(t, b.plan);
    if (b.to && b.to < schoolToday()) throw new ApiError('validation', tx('This has already ended.'), { fields: { to: tx('Pick today or a later day.') } });
    const clash = await t.pool.query(`select 1 from daycare_bookings where student_id = $1 and status in ('asked','on') and from_date <= coalesce($3::date, 'infinity') and coalesce(to_date, 'infinity') >= $2::date and days ?| $4`, [b.studentId, b.from, b.to, b.days]);
    if (clash.rowCount) throw new ApiError('conflict', tx('This child already has daycare on some of these days.'), { fields: { days: tx('Already booked.') } });
    const id = newId('dcb');
    await t.pool.query('insert into daycare_bookings (id, student_id, plan, from_date, to_date, days, note, status, by_id, by_name) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [id, b.studentId, b.plan, b.from, b.to, JSON.stringify([...new Set(b.days)]), b.note, status, by.id, by.name]);
    await this.audit.record(t, { actorId: by.id, actorName: by.name, action: status === 'on' ? 'daycare.booked' : 'daycare.asked', entity: 'student', entityId: b.studentId });
    return (await this.rows(t, 'x.id = $1', [id]))[0]!;
  }

  async book(t: TenantCtx, who: Actor, b: z.output<typeof DaycareBook>): Promise<DaycareBooking> { await kidOf(t, who, b.studentId); return this.insert(t, who, b, 'on'); }

  private async one(t: TenantCtx, id: string): Promise<DaycareBooking> {
    const r = (await this.rows(t, 'x.id = $1', [id]))[0];
    if (!r) throw notFound(tx('That booking'));
    return r;
  }

  async answer(t: TenantCtx, who: Actor, id: string, b: z.output<typeof MedicineAnswer>): Promise<DaycareBooking> {
    const was = await this.one(t, id);
    await kidOf(t, who, was.studentId);
    const r = await t.pool.query("update daycare_bookings set status = $2, note = case when $3 <> '' then $3 else note end where id = $1 and status = 'asked'", [id, b.yes ? 'on' : 'declined', b.note]);
    if (!r.rowCount) throw new ApiError('conflict', tx('This was already answered.'));
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'daycare.answered', entity: 'student', entityId: was.studentId, detail: { yes: b.yes } });
    const plan = (await this.plans(t)).find((p) => p.key === was.plan);
    await this.messenger.notify(t, 'daycare.answered', (await familiesOf(t, [was.studentId])).map((f) => ({ to: f.to, email: f.email, vars: { student: f.student, plan: () => (plan ? itemName(plan) : was.plan), answer: () => (b.yes ? tx('booked from {date}', { date: fmtDate(was.from, 'day') }) : tx('there is no place. {why}', { why: b.note })) } })));
    return this.one(t, id);
  }

  /** Ends a booking after today; one that has not begun, or was only asked for, goes away. */
  async end(t: TenantCtx, by: { id: string; name: string }, id: string): Promise<void> {
    const was = await this.one(t, id), today = schoolToday();
    await t.pool.query(`update daycare_bookings set status = 'ended', to_date = case when from_date > $2::date then from_date else least(coalesce(to_date, $2::date), $2::date) end where id = $1 and status in ('asked','on')`, [id, today]);
    if (was.status === 'asked' || was.from > today) await t.pool.query('delete from daycare_bookings where id = $1', [id]);
    await this.audit.record(t, { actorId: by.id, actorName: by.name, action: 'daycare.ended', entity: 'student', entityId: was.studentId });
  }

  // ── The day ─────────────────────────────────────────────────────────────────

  /** Everyone booked for the day (when the school is open) and anyone else marked in. */
  async day(t: TenantCtx, who: Actor, date: string): Promise<DaycareDay[]> {
    const scope = await classScope(t, who), plans = await this.plans(t), open = (await this.settings.openDays(t, 0, date)).last === date;
    // An ended booking still counts for the days it ran.
    const booked = open ? (await t.pool.query<Kid & { plan: string }>(`select x.plan, ${KID} from daycare_bookings x ${JOIN} where s.status = 'active' and x.status in ('on','ended') and x.from_date <= $1 and coalesce(x.to_date, 'infinity') >= $1::date and x.days ? $2
      and ($3::text[] is null or s.class_id = any($3)) order by (x.status = 'on') desc, s.name`, [date, dayKey(date), scope])).rows.filter((r, i, l) => l.findIndex((y) => y.student_id === r.student_id) === i) : [];
    const marked = (await t.pool.query<DayRaw>(`select x.plan, x.in_at, x.out_at, x.late_minutes, x.late_charge, ${KID} from daycare_days x ${JOIN} where x.on_date = $1 and ($2::text[] is null or s.class_id = any($2)) order by s.name`, [date, scope])).rows;
    const all: (Kid & { plan: string })[] = [...booked, ...marked.filter((m) => !booked.some((b) => b.student_id === m.student_id))];
    return all.map((r) => {
      const m = marked.find((x) => x.student_id === r.student_id), p = plans.find((x) => x.key === (m?.plan ?? r.plan));
      return { ...kid(r), plan: m?.plan ?? r.plan, planName: p ? itemName(p) : m?.plan ?? r.plan, from: p?.from ?? '', to: p?.to ?? '', booked: booked.some((b) => b.student_id === r.student_id), in: m?.in_at ?? null, out: m?.out_at ?? null, lateMinutes: m?.late_minutes ?? 0, lateCharge: Number(m?.late_charge ?? 0) };
    });
  }

  /** How late a child left, past the plan's end and the school's grace, and what it costs. */
  private async late(t: TenantCtx, p: DaycarePlan, out: string | null): Promise<{ minutes: number; charge: number }> {
    const over = out ? mins(out) - mins(p.to) : 0;
    if (over <= (await this.settings.value<number>(t, 'daycare.graceMinutes', 10))) return { minutes: 0, charge: 0 };
    const [charge, every] = [await this.settings.value<number>(t, 'daycare.lateCharge', 0), await this.settings.value<number>(t, 'daycare.lateEvery', 30)];
    return { minutes: over, charge: roundMoney(Math.ceil(over / every) * charge) };
  }

  async mark(t: TenantCtx, who: Actor, b: z.output<typeof DaycareMark>): Promise<DaycareDay[]> {
    const k = await kidOf(t, who, b.studentId), today = schoolToday();
    if (b.date > today || b.date < addDays(today, -31)) throw new ApiError('validation', tx('Pick today or a day of the last month.'), { fields: { date: tx('Pick another day.') } });
    const now = (await this.day(t, who, b.date)).find((x) => x.studentId === k.id);
    const plan = b.plan ?? now?.plan;
    if (!plan) throw new ApiError('validation', tx('Choose the plan for a child who is not booked.'), { fields: { plan: tx('Choose from the list.') } });
    const p = await this.planOf(t, plan, plan !== now?.plan);
    const inAt = b.in === undefined ? now?.in ?? null : b.in, outAt = b.out === undefined ? now?.out ?? null : b.out;
    if (!inAt && outAt) throw new ApiError('validation', tx('Mark the child in first.'), { fields: { in: tx('Mark the child in first.') } });
    if (inAt && outAt && outAt < inAt) throw new ApiError('validation', tx('They cannot leave before they came.'), { fields: { out: tx('Pick a later time.') } });
    if (b.date === today && [b.in, b.out].some((x) => x && mins(x) > schoolMinutes() + 5)) throw new ApiError('validation', tx('Pick a time that has passed.'), { fields: { [b.out ? 'out' : 'in']: tx('Pick a time that has passed.') } });
    if (!inAt) await t.pool.query('delete from daycare_days where student_id = $1 and on_date = $2', [k.id, b.date]);
    else {
      const l = await this.late(t, p, outAt);
      await t.pool.query(`insert into daycare_days (student_id, on_date, plan, in_at, out_at, late_minutes, late_charge, by_id, by_name) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        on conflict (student_id, on_date) do update set plan = excluded.plan, in_at = excluded.in_at, out_at = excluded.out_at, late_minutes = excluded.late_minutes, late_charge = excluded.late_charge, by_id = excluded.by_id, by_name = excluded.by_name`,
        [k.id, b.date, plan, inAt, outAt, l.minutes, l.charge, who.id, who.name]);
      if (l.charge > 0 && l.charge !== now?.lateCharge) await this.messenger.notify(t, 'daycare.late', (await familiesOf(t, [k.id])).map((f) => ({ to: f.to, email: f.email, vars: { student: f.student, time: () => fmtDate(schoolInstant(b.date, outAt!), 'time'), amount: () => fmtMoney(l.charge) } })));
    }
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'daycare.marked', entity: 'student', entityId: k.id, detail: { name: k.name, date: b.date, in: inAt, out: outAt } });
    return this.day(t, who, b.date);
  }

  // ── The month's bill ────────────────────────────────────────────────────────

  /** By the month: once for each plan booked in it; by the day or hour: what was used. Late pick-ups are added. */
  async lines(t: TenantCtx, month: string): Promise<DaycareBillLine[]> {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ApiError('validation', tx('Pick a month.'), { fields: { month: tx('Pick a month.') } });
    const from = `${month}-01`, to = addDays(addDays(from, 32).slice(0, 7) + '-01', -1), plans = await this.plans(t);
    const books = (await t.pool.query<Kid & { plan: string }>(`select distinct x.plan, ${KID} from daycare_bookings x ${JOIN} where x.status in ('on','ended') and x.from_date <= $2 and coalesce(x.to_date, 'infinity') >= $1::date`, [from, to])).rows;
    const days = (await t.pool.query<DayRaw>(`select x.plan, x.in_at, x.out_at, x.late_charge, ${KID} from daycare_days x ${JOIN} where x.on_date between $1 and $2`, [from, to])).rows;
    const billed = new Map((await t.pool.query<{ student_id: string; n: string }>('select student_id, sum(amount) n from daycare_bills where month = $1 group by student_id', [month])).rows.map((r) => [r.student_id, Number(r.n)]));
    const by = new Map<string, DaycareBillLine & { hoursAt: number }>();
    const line = (r: Kid) => by.get(r.student_id) ?? by.set(r.student_id, { ...kid(r), days: 0, hours: 0, amount: 0, late: 0, total: 0, billed: billed.get(r.student_id) ?? 0, hoursAt: 0 }).get(r.student_id)!;
    for (const b of books) { const p = plans.find((x) => x.key === b.plan); if (p?.by === 'month') line(b).amount += p.price; }
    for (const d of days) {
      const l = line(d), p = plans.find((x) => x.key === d.plan), hours = d.in_at ? Math.max(0, mins(d.out_at ?? p?.to ?? d.in_at) - mins(d.in_at)) / 60 : 0;
      l.days++; l.hoursAt += hours; l.late += Number(d.late_charge);
      if (p?.by === 'day') l.amount += p.price;
      if (p?.by === 'hour') l.amount += p.price * hours;
    }
    return [...by.values()].map(({ hoursAt, ...l }) => ({ ...l, hours: Math.round(hoursAt * 10) / 10, amount: roundMoney(l.amount), late: roundMoney(l.late), total: roundMoney(l.amount + l.late) })).filter((l) => l.total > 0 || l.billed > 0)
      .sort((a, b) => a.className.localeCompare(b.className) || a.studentName.localeCompare(b.studentName));
  }

  /** Puts what is not billed yet on each family's fees; billing the month again adds only what is new. */
  async bill(t: TenantCtx, who: Actor, b: DaycareBill): Promise<{ billed: number; amount: number }> {
    if (!(await this.settings.effective(t)).modules.includes('fees')) throw new ApiError('conflict', tx('Your school does not keep fees here, so there is nothing to bill.'));
    const due = (await this.lines(t, b.month)).map((l) => ({ ...l, left: roundMoney(l.total - l.billed) })).filter((l) => l.left > 0);
    if (!due.length) throw new ApiError('conflict', tx('Everything of this month is billed.'));
    await ownHead(t.pool, 'daycare');
    const client = await t.pool.connect();
    let amount = 0;
    try {
      await client.query('begin');
      // One bill at a time, so two people pressing the button never charge a family twice.
      await client.query("select pg_advisory_xact_lock(hashtext('daycare.bill'))");
      const now = new Map((await client.query<{ student_id: string; n: string }>('select student_id, sum(amount) n from daycare_bills where month = $1 group by student_id', [b.month])).rows.map((r) => [r.student_id, Number(r.n)]));
      if (due.some((l) => (now.get(l.studentId) ?? 0) !== l.billed)) throw new ApiError('conflict', tx('Someone else just billed this month. Look again.'));
      for (const l of due) {
        const inv = newId('inv'), full = await this.settings.billed(t, 'daycare', l.left);
        amount += full;
        await client.query("insert into fee_invoices (id, student_id, head, title, amount, due_on) values ($1,$2,'daycare',$3,$4,$5)", [inv, l.studentId, keep('daycareFee', { month: fmtDate(`${b.month}-01`, 'month', 'en') }).slice(0, 80), full, b.dueOn]);
        await client.query('insert into daycare_bills (id, student_id, month, amount, invoice_id, by_id, by_name) values ($1,$2,$3,$4,$5,$6,$7)', [newId('dbl'), l.studentId, b.month, l.left, inv, who.id, who.name]);
      }
      await client.query('commit');
    } catch (e) { await client.query('rollback'); throw e; } finally { client.release(); }
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'daycare.billed', entity: 'daycare', entityId: b.month, detail: { children: due.length, amount: roundMoney(amount) } });
    return { billed: due.length, amount: roundMoney(amount) };
  }

  // ── The family ──────────────────────────────────────────────────────────────

  async forChild(t: TenantCtx, children: string[], studentId: string): Promise<FamilyDaycare> {
    if (!children.includes(studentId)) throw notFound(tx('That student'));
    const days = (await t.pool.query<DayRaw>("select on_date::text, in_at, out_at, late_charge from daycare_days where student_id = $1 order by on_date desc limit 40", [studentId])).rows;
    return { plans: (await this.plans(t)).filter((p) => p.active !== false).map((p) => ({ key: p.key, name: itemName(p), from: p.from, to: p.to, by: p.by, price: p.price })), canAsk: await this.settings.value<boolean>(t, 'daycare.familiesAsk', true),
      bookings: await this.rows(t, 's.id = $1', [studentId]), days: days.map((d) => ({ date: d.on_date, in: d.in_at, out: d.out_at, lateCharge: Number(d.late_charge) })) };
  }

  async ask(t: TenantCtx, by: { id: string; name: string }, b: z.output<typeof DaycareBook>): Promise<DaycareBooking> {
    if (!(await this.settings.value<boolean>(t, 'daycare.familiesAsk', true))) throw forbidden(tx('Your school takes this at the office.'));
    if (b.from < schoolToday()) throw new ApiError('validation', tx('Pick today or a later day.'), { fields: { from: tx('Pick today or a later day.') } });
    return this.insert(t, by, b, 'asked');
  }

  async childOf(t: TenantCtx, id: string): Promise<string> { return (await this.one(t, id)).studentId; }
  static now(): string { return hm(schoolMinutes()); }
}

@Controller('v1/daycare')
@RequireModule('daycare')
export class DaycareController {
  constructor(private readonly s: DaycareService) {}

  @Get('day') @Require('daycare.read')
  day(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query('date') date?: string) { return this.s.day(t, u, /^\d{4}-\d{2}-\d{2}$/.test(date ?? '') ? date! : schoolToday()); }

  @Post('mark') @HttpCode(200) @Require('daycare.mark')
  mark(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(DaycareMark)) b: z.output<typeof DaycareMark>) { return this.s.mark(t, u, b); }

  @Get('bookings') @Require('daycare.read')
  bookings(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser) { return this.s.bookings(t, u); }

  @Post('bookings') @HttpCode(200) @Require('daycare.manage')
  book(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(DaycareBook)) b: z.output<typeof DaycareBook>) { return this.s.book(t, u, b); }

  @Post('bookings/:id/answer') @HttpCode(200) @Require('daycare.manage')
  answer(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(MedicineAnswer)) b: z.output<typeof MedicineAnswer>) { return this.s.answer(t, u, id, b); }

  @Delete('bookings/:id') @HttpCode(204) @Require('daycare.manage')
  end(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string) { return this.s.end(t, u, id); }

  @Get('bill') @RequireModule('daycare.billing') @Require('daycare.manage')
  lines(@Tenant() t: TenantCtx, @Query('month') month: string) { return this.s.lines(t, month ?? ''); }

  @Post('bill') @RequireModule('daycare.billing') @HttpCode(200) @Require('daycare.manage')
  bill(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(DaycareBill)) b: DaycareBill) { return this.s.bill(t, u, b); }
}

/** The app: a teacher marks children in and out, a parent books and sees the hours. */
@Controller('v1/f/daycare')
@RequireModule('daycare')
export class FamilyDaycareController {
  constructor(private readonly s: DaycareService, private readonly f: FamilyService) {}

  @Get('day')
  async day(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser) { return this.s.day(t, await appStaff(this.f, t, u, 'daycare.mark'), schoolToday()); }

  /** In or out now, by the school's own clock. */
  @Post('day/:studentId/:way') @HttpCode(200)
  async mark(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('studentId') studentId: string, @Param('way') way: string) {
    if (way !== 'in' && way !== 'out') throw notFound(tx('That page'));
    return this.s.mark(t, await appStaff(this.f, t, u, 'daycare.mark'), { studentId, date: schoolToday(), [way]: DaycareService.now() });
  }

  @Get('student/:id')
  async child(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string) { return this.s.forChild(t, (await this.f.who(t, u)).children, id); }

  @Post('bookings') @HttpCode(200)
  async ask(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(DaycareBook)) b: z.output<typeof DaycareBook>) { return this.s.ask(t, await appParent(this.f, t, u, b.studentId), b); }

  @Delete('bookings/:id') @HttpCode(204)
  async end(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string) { return this.s.end(t, await appParent(this.f, t, u, await this.s.childOf(t, id)), id); }
}
