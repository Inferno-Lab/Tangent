import { Injectable } from '@nestjs/common';
import { nextNumber, commitImport, newId, previewImport, xlsx } from '@tangent/db';
import { signInSteps, fmtDate, importKind, listLabel, type AttendanceMarkDef, schoolInstant, addDays, dayLabel, initials, schoolToday, type AssignFee, type AttendanceStatus, type ContactReveal, type FeeStatus, type ImportResult, type MessageRequest, type GuardianRow, type GuardiansPut, type Paged, type StudentCreate, type StudentDetail, type StudentPatch, type StudentQuery, type StudentFilter, type StudentRow, type StudentSummary, type StudentViews, type ListItem, listKey, tx, addressProblems, joinAddress, type AddressFormat, composeName, type ContactChannel, type LeavingKind, type StudentLeaveInput, checkCustom, shownFields, type CustomFieldsSetting, type CustomValues, presentSql, attendancePct, papersHeld, itemName, type StudentPaper } from '@tangent/contracts';
import { maskPhone } from '@tangent/security';
import { ApiError, notFound } from '@tangent/nest-kit';
import { feeTitle, keep, leaveWhen } from './approval-text.js';
import type { TenantCtx } from '../tenancy/tenant.js';
import { AuditService, Messenger, SettingsService, checkLeaveClash, daySql } from './support.js';
import { LearningService } from './learning.service.js';
import { leaveOnRegister } from './attendance.service.js';
import { SIBLINGS_SQL, billJoiner, reprice } from './billing.js';
import { claimFiles } from './files.service.js';

const FEE_HORIZON_DAYS = 30;

interface ListRow {
  id: string; admission_no: string; name: string; class_id: string; class_name: string; roll_no: string; house: string | null; status: string;
  guardian_name: string | null; overdue: string; due: string; pct: number | null; total: string;
}

const esc = (q: string) => q.replace(/[\\%_]/g, (c) => `\\${c}`);

@Injectable()
export class StudentsService {
  constructor(
    private readonly audit: AuditService,
    private readonly messenger: Messenger,
    private readonly settings: SettingsService,
    private readonly learning: LearningService,
  ) {}

  /** The latest school day and the ten before it, for the tick marks. */
  private async days(t: TenantCtx, n = 10): Promise<{ last: string; days: string[]; today: string }> {
    return { today: schoolToday(), ...(await this.settings.openDays(t, n)) };
  }

  private baseSql(): string {
    return `
      with fee as (
        select i.student_id,
          coalesce(sum(invoice_owed(i)) filter (where i.due_on < $1::date), 0) overdue,
          coalesce(sum(invoice_owed(i)) filter (where i.due_on >= $1::date and i.due_on <= $2::date), 0) due
        from fee_invoices i group by i.student_id),
      att as (
        select m.student_id, avg(case when ${presentSql('m.status')} then 1.0 else 0.0 end) pct
        from attendance_marks m join attendance_sessions s on s.id = m.session_id group by m.student_id)
      select s.id, s.admission_no, s.name, s.class_id, c.name class_name, s.roll_no, s.house, s.status, g.name guardian_name,
        coalesce(fee.overdue, 0) overdue, coalesce(fee.due, 0) due, att.pct, count(*) over() total
      from students s join classes c on c.id = s.class_id
        left join student_guardians sg on sg.student_id = s.id and sg.is_primary left join guardians g on g.id = sg.guardian_id
        left join fee on fee.student_id = s.id left join att on att.student_id = s.id`;
  }

  /**
   * What a student record may show this person: the modules the school has, and of those what the person may see (a teacher
   * sees no fees without fees.read, and families' phone, email and address only with students.contacts). The rest is left out
   * of every answer, not only hidden on the page.
   */
  private async has(t: TenantCtx, perms: readonly string[]): Promise<Record<'fees' | 'attendance' | 'exams' | 'homework' | 'library' | 'transport' | 'contacts', boolean>> {
    const { modules } = await this.settings.effective(t);
    return { contacts: perms.includes('students.contacts'), fees: modules.includes('fees') && perms.includes('fees.read'), attendance: modules.includes('attendance'), exams: modules.includes('exams'), homework: modules.includes('homework'), library: modules.includes('library'), transport: modules.includes('transport') };
  }

  private mask<T extends StudentRow>(row: T, has: Awaited<ReturnType<StudentsService['has']>>): T {
    return {
      ...row,
      ...(has.fees ? {} : { feeStatus: 'paid' as const, amountDue: 0 }),
      ...(has.attendance ? {} : { attendance10: row.attendance10.map(() => null), attendancePct: null }),
    };
  }

  /** Which students a list shows: the one filter the list and its summary share, over baseSql's fee and att. */
  private async filter(t: TenantCtx, q: StudentFilter, scope: string[] | null, add: (v: unknown) => string): Promise<string[]> {
    const where: string[] = [];
    if (q.query) where.push(`(s.name ilike ${add(`%${esc(q.query)}%`)} or s.name_local ilike ${add(`%${esc(q.query)}%`)} or s.admission_no ilike ${add(`%${esc(q.query)}%`)})`);
    if (q.classId) where.push(`s.class_id = ${add(q.classId)}`);
    if (scope) where.push(`s.class_id = any(${add(scope)}::text[])`);
    if (q.house) where.push(`s.house = ${add(q.house)}`);
    if (q.medium) where.push(`s.class_id in (select id from classes where medium = ${add(q.medium)})`);
    if (q.feeStatus === 'overdue') where.push('coalesce(fee.overdue, 0) > 0');
    else if (q.feeStatus === 'due') where.push('coalesce(fee.overdue, 0) = 0 and coalesce(fee.due, 0) > 0');
    else if (q.feeStatus === 'paid') where.push('coalesce(fee.overdue, 0) = 0 and coalesce(fee.due, 0) = 0');
    // "Low" is below the school's attendance goal (console: Attendance → goal).
    if (q.attendance === 'low') where.push(`coalesce(att.pct, 1) < ${add((await this.settings.value<number>(t, 'attendance.goalPct', 95)) / 100)}`);
    if (q.attendance === 'perfect') where.push('coalesce(att.pct, 0) >= 0.999');
    if (q.newThisYear) where.push(`s.admitted_on >= (select starts_on from academic_years where current limit 1)`);
    // On the roll, or (the "Left the school" view, counted the same way) those who left and are still on record; never both.
    where.push(q.left ? "s.status = 'left' and s.erased_at is null" : "s.status = 'active'");
    return where;
  }

  async list(t: TenantCtx, query: StudentQuery, scope: string[] | null, perms: readonly string[]): Promise<Paged<StudentRow>> {
    const has = await this.has(t, perms);
    // Filters and sorts on a module the school does not have are ignored rather than answered.
    const q: StudentQuery = {
      ...query, feeStatus: has.fees ? query.feeStatus : undefined, attendance: has.attendance ? query.attendance : undefined,
      sort: (!has.fees && query.sort === 'due') || (!has.attendance && query.sort === 'attendance') ? 'name' : query.sort,
    };
    const { today, days } = await this.days(t);
    const params: unknown[] = [today, addDays(today, FEE_HORIZON_DAYS)];
    const add = (v: unknown) => { params.push(v); return `$${params.length}`; };
    const where = await this.filter(t, q, scope, add);
    const dir = q.dir === 'desc' ? 'desc' : 'asc';
    const order = {
      name: `lower(s.name) ${dir}`,
      class: `c.grade ${dir}, c.section ${dir}, s.roll_no ${dir}`,
      attendance: `att.pct ${dir} nulls last`,
      due: `(coalesce(fee.overdue,0) + coalesce(fee.due,0)) ${dir}`,
    }[q.sort];
    const limit = add(q.limit);
    const offset = add((q.page - 1) * q.limit);
    const { rows } = await t.pool.query<ListRow>(
      `${this.baseSql()} ${where.length ? `where ${where.join(' and ')}` : ''} order by ${order}, s.id limit ${limit} offset ${offset}`, params);
    const ticks = await this.ticks(t, rows.map((r) => r.id), days);
    return {
      items: rows.map((r) => this.mask(this.row(r, ticks.get(r.id) ?? days.map(() => null)), has)),
      total: Number(rows[0]?.total ?? 0), page: q.page, limit: q.limit,
    };
  }

  private row(r: ListRow, attendance10: (AttendanceStatus | null)[]): StudentRow {
    const overdue = Number(r.overdue);
    const due = Number(r.due);
    const feeStatus: FeeStatus = overdue > 0 ? 'overdue' : due > 0 ? 'due' : 'paid';
    return {
      id: r.id, admissionNo: r.admission_no, name: r.name, initials: initials(r.name), classId: r.class_id, className: r.class_name,
      rollNo: r.roll_no, house: r.house, guardianName: r.guardian_name ?? '', feeStatus, amountDue: overdue + due, attendance10,
      attendancePct: r.pct === null ? null : attendancePct(r.pct, 1), status: r.status === 'active' ? 'active' : 'inactive',
    };
  }

  private async ticks(t: TenantCtx, ids: string[], days: string[]): Promise<Map<string, (AttendanceStatus | null)[]>> {
    const out = new Map<string, (AttendanceStatus | null)[]>();
    if (!ids.length) return out;
    const { rows } = await t.pool.query<{ student_id: string; date: string; status: AttendanceStatus }>(
      `select d.student_id, to_char(d.date, 'YYYY-MM-DD') date, d.status from attendance_days d where d.student_id = any($1) and d.date = any($2::date[])`, [ids, days]);
    for (const id of ids) out.set(id, days.map(() => null));
    for (const r of rows) out.get(r.student_id)![days.indexOf(r.date)] = r.status;
    return out;
  }

  async summary(t: TenantCtx, query: StudentFilter, scope: string[] | null, perms: readonly string[]): Promise<StudentSummary> {
    const has = await this.has(t, perms);
    const q: StudentFilter = { ...query, feeStatus: has.fees ? query.feeStatus : undefined, attendance: has.attendance ? query.attendance : undefined };
    const { today, last } = await this.days(t);
    // The students in view are the list's, by the list's own filter, so the summary and the list never disagree.
    const vp: unknown[] = [today, addDays(today, FEE_HORIZON_DAYS)];
    const where = await this.filter(t, q, scope, (v) => { vp.push(v); return `$${vp.length}`; });
    const inView = (await t.pool.query<{ id: string }>(`select id from (${this.baseSql()} where ${where.join(' and ')}) v`, vp)).rows.map((r) => r.id);
    const params: unknown[] = [today, last, inView];
    const w = 'where s.id = any($3::text[])';
    const split = addDays(last, -12);
    const { rows } = await t.pool.query<{ in_view: string; present: string; marked: string; since: string; overdue_amt: string; overdue_fam: string; a_now: number | null; a_prev: number | null }>(
      // (attendance is worked out once for everyone: once per student, a school of 840 waited two seconds for it)
      `with od as (select i.student_id, sum(invoice_owed(i)) amt from fee_invoices i where i.due_on < $1::date group by i.student_id having sum(invoice_owed(i)) > 0),
       a as (select m.student_id,
          avg(case when ses.date > '${split}' then (case when ${presentSql('m.status')} then 1.0 else 0.0 end) end) now_pct,
          avg(case when ses.date <= '${split}' then (case when ${presentSql('m.status')} then 1.0 else 0.0 end) end) prev_pct
          from attendance_marks m join attendance_sessions ses on ses.id = m.session_id where m.student_id = any($3::text[]) group by m.student_id)
       select count(*) in_view,
         count(*) filter (where ${presentSql('td.status')}) present, count(td.status) marked,
         count(*) filter (where ${presentSql('td.status')} and td.submitted_at >= ($2::date + time '03:30' )::timestamptz) since,
         coalesce(sum(od.amt),0) overdue_amt, count(od.student_id) overdue_fam,
         avg(a.now_pct) a_now, avg(a.prev_pct) a_prev
       from students s
       left join od on od.student_id = s.id
       left join a on a.student_id = s.id
       left join lateral (select d.status, d.submitted_at from attendance_days d where d.student_id = s.id and d.date = $2::date) td on true
       ${w}`, params);
    const r = rows[0]!;
    // The school's roll: students who have left are kept on record but are no longer in the total.
    const total = Number((await t.pool.query<{ n: string }>("select count(*) n from students where status = 'active' and ($1::text[] is null or class_id = any($1::text[]))", [scope])).rows[0]!.n);
    const now = r.a_now;
    const prev = r.a_prev ?? now;
    const out: StudentSummary = {
      inView: Number(r.in_view), total, presentToday: Number(r.present), markedToday: Number(r.marked), presentSince: Number(r.since),
      overdueAmount: Number(r.overdue_amt), overdueFamilies: Number(r.overdue_fam), avgAttendance: now === null ? null : Math.round(now * 1000) / 10,
      avgDelta: now === null ? 0 : Math.round((now - prev!) * 1000) / 10, dayLabel: dayLabel(last),
    };
    return this.maskSummary(out, has);
  }

  private maskSummary(out: StudentSummary, has: Awaited<ReturnType<StudentsService['has']>>): StudentSummary {
    return {
      ...out,
      ...(has.fees ? {} : { overdueAmount: 0, overdueFamilies: 0 }),
      ...(has.attendance ? {} : { presentToday: 0, markedToday: 0, presentSince: 0, avgAttendance: null, avgDelta: 0 }),
    };
  }

  /** The page's starting views. The pinned class is the person's own (remembered when they pick one), else the class they teach. */
  async views(t: TenantCtx, userId: string, scope: string[] | null, perms: readonly string[]): Promise<StudentViews> {
    const { today } = await this.days(t);
    const own = await t.pool.query<{ value: string }>("select value #>> '{}' as value from user_prefs where user_id = $1 and key = 'students.class'", [userId]);
    const taught = own.rows[0] ? null : await t.pool.query<{ id: string }>('select id from classes where class_teacher_id = $1 order by grade, section limit 1', [userId]).catch(() => ({ rows: [] as { id: string }[] }));
    const pinnedId = [own.rows[0]?.value, taught?.rows[0]?.id, scope?.[0]].find((c) => c && (!scope || scope.includes(c))) ?? null;
    const [counts, pinned] = await Promise.all([
      t.pool.query<{ all: string; overdue: string; fresh: string; left: string }>(
        `with od as (select distinct i.student_id from fee_invoices i where i.due_on < $1::date and invoice_owed(i) > 0)
         select (select count(*) from students where status = 'active' and ($2::text[] is null or class_id = any($2::text[]))) "all",
           (select count(*) from od join students s on s.id = od.student_id and s.status = 'active' and ($2::text[] is null or s.class_id = any($2::text[]))) overdue,
           (select count(*) from students where status = 'active' and ($2::text[] is null or class_id = any($2::text[])) and admitted_on >= (select starts_on from academic_years where current limit 1)) fresh,
           (select count(*) from students where status = 'left' and erased_at is null and ($2::text[] is null or class_id = any($2::text[]))) "left"`, [today, scope]),
      t.pool.query<{ id: string; name: string; n: string }>(
        `select c.id, c.name, (select count(*) from students s where s.class_id = c.id and s.status = 'active') n from classes c
         where ($1::text is null or c.id = $1) and ($2::text[] is null or c.id = any($2::text[])) order by c.grade, c.section limit 1`, [pinnedId, scope]),
    ]);
    const c = counts.rows[0]!;
    const p = pinned.rows[0];
    return { all: Number(c.all), pinned: p ? { classId: p.id, name: p.name, count: Number(p.n) } : null, overdue: (await this.has(t, perms)).fees ? Number(c.overdue) : 0, newThisYear: Number(c.fresh), left: Number(c.left) };
  }

  /** Refuses a student outside the person's classes as if they were not there. */
  async mayOpen(t: TenantCtx, scope: string[] | null, id: string): Promise<void> {
    if (!scope) return;
    const c = (await t.pool.query<{ class_id: string }>('select class_id from students where id = $1', [id])).rows[0];
    if (!c || !scope.includes(c.class_id)) throw notFound('That student');
  }

  async detail(t: TenantCtx, id: string, perms: readonly string[]): Promise<StudentDetail> {
    const has = await this.has(t, perms);
    const { today, days } = await this.days(t);
    const params = [today, addDays(today, FEE_HORIZON_DAYS)];
    const { rows } = await t.pool.query<ListRow & { dob: string; blood_group: string | null; house: string | null; address: string | null; admitted_on: string | null; g_phone: string | null; g_email: string | null }>(
      `${this.baseSql().replace('s.status, g.name guardian_name,', "s.status, to_char(s.dob,'YYYY-MM-DD') dob, s.blood_group, s.address, to_char(s.admitted_on,'YYYY-MM-DD') admitted_on, g.phone g_phone, g.email g_email, g.name guardian_name,")} where s.id = $3`, [...params, id]);
    const r = rows[0];
    if (!r) throw notFound('That student');
    const roll24 = await this.rollWindow(t, id, (await this.settings.openDays(t, 24)).days);
    const ticks = await this.ticks(t, [id], days);
    await this.learning.keepMissing(t);
    const [exam, hw, lib, route, acts, account] = await Promise.all([
      t.pool.query<{ exam: string; grade: string; pct: number }>('select coalesce(exam_name, exam) exam, grade, pct from exam_results where student_id = $1 order by taken_on desc nulls last limit 1', [id]),
      t.pool.query<{ on_time: string; total: string }>('select count(*) filter (where on_time) on_time, count(*) total from homework_submissions where student_id = $1', [id]),
      t.pool.query<{ n: string }>('select count(*) n from library_loans where student_id = $1 and returned_on is null', [id]),
      t.pool.query<{ route: string }>('select route from transport_assignments where student_id = $1', [id]),
      this.activity(t, id, has.fees),
      t.pool.query<{ phone: string | null; email: string | null; last_login_at: Date | null }>('select u.phone, u.email, u.last_login_at from students s join users u on u.id = s.user_id where s.id = $1', [id]),
    ]);
    const extra = (await t.pool.query<{ papers: Record<string, string>; kept: Record<string, string>; gender: StudentDetail['gender']; status: string; left_on: string | null; reason: string | null; kind: LeavingKind | null; transfer_to: string | null; custom: StudentDetail['custom']; address_parts: StudentDetail['addressParts']; given_name: string | null; family_name: string | null; name_local: string | null; fee_category: string | null }>(
      `select gender, status, left_on::text, leaving_reason reason, leaving_kind kind, transfer_to, custom, address_parts, given_name, family_name, name_local, fee_category, papers,
        (select coalesce(jsonb_object_agg(f.doc, f.day), '{}') from (select doc, ${daySql('min(created_at)')}::text as day from files where kind = 'student_document' and owner_id = $1 and doc <> '' and deleted_at is null and status not in ('uploading', 'infected') group by doc) f) kept
        from students where id = $1`, [id])).rows[0];
    const acc = account.rows[0];
    const guardians = await this.guardians(t, id);
    const [siblings, history] = await Promise.all([this.siblings(t, id),
      t.pool.query<{ from: string | null; to: string | null; on: string }>(
        `select fc.name "from", tc.name "to", m.moved_on::text "on" from class_moves m left join classes fc on fc.id = m.from_class_id left join classes tc on tc.id = m.to_class_id
         where m.student_id = $1 order by m.moved_on, m.created_at`, [id])]);
    const base = this.mask(this.row(r, ticks.get(id)!), has);
    return {
      ...base, dob: r.dob, bloodGroup: r.blood_group, house: r.house, address: has.contacts ? r.address : null, admittedOn: r.admitted_on,
      guardianPhone: has.contacts && r.g_phone ? maskPhone(r.g_phone) : null, guardianEmail: has.contacts ? r.g_email : null, routeName: has.transport ? route.rows[0]?.route ?? null : null,
      facts: {
        attendancePct: base.attendancePct, exam: has.exams && exam.rows[0] ? { name: exam.rows[0].exam, grade: exam.rows[0].grade, pct: exam.rows[0].pct } : null,
        homework: has.homework ? { onTime: Number(hw.rows[0]!.on_time), total: Number(hw.rows[0]!.total) } : { onTime: 0, total: 0 }, libraryOut: has.library ? Number(lib.rows[0]!.n) : 0,
      },
      chips: { house: r.house }, recentActivity: acts, roll24: has.attendance ? roll24 : roll24.map(() => null),
      gender: extra?.gender ?? null, custom: extra?.custom ?? {}, papers: { ...extra?.kept, ...extra?.papers }, addressParts: has.contacts ? extra?.address_parts ?? {} : {},
      guardians: has.contacts ? guardians : guardians.map((g) => ({ ...g, phone: '', email: '', custom: {} })),
      givenName: extra?.given_name ?? null, familyName: extra?.family_name ?? null, nameLocal: extra?.name_local ?? null, feeCategory: extra?.fee_category ?? null,
      left: extra?.status === 'left' && extra.left_on ? { on: extra.left_on, reason: extra.reason ?? '', kind: extra.kind ?? 'withdrawn', transferTo: extra.transfer_to } : null,
      siblings, classHistory: history.rows,
      appAccount: acc ? { phone: has.contacts && acc.phone ? maskPhone(acc.phone) : '', email: has.contacts ? acc.email ?? '' : '', lastSignIn: acc.last_login_at?.toISOString() ?? null } : null,
    };
  }

  private async rollWindow(t: TenantCtx, id: string, days: string[]): Promise<(AttendanceStatus | null)[]> {
    const m = await this.ticks(t, [id], days);
    return m.get(id)!;
  }

  private async activity(t: TenantCtx, id: string, fees: boolean): Promise<StudentDetail['recentActivity']> {
    const [pay, hw, att] = await Promise.all([
      t.pool.query<{ id: string; at: Date; title: string; method: string; receipt_no: string }>(
        `select p.id, p.created_at at, i.title, p.method, p.receipt_no from payments p join fee_invoices i on i.id = p.invoice_id where i.student_id = $1 order by p.paid_on desc, p.created_at desc limit 1`, [id]),
      t.pool.query<{ id: string; at: Date; title: string }>(
        `select h.id, hs.handed_at at, h.title from homework_submissions hs join homework h on h.id = hs.homework_id where hs.student_id = $1 and hs.handed_at is not null order by hs.handed_at desc limit 1`, [id]),
      t.pool.query<{ id: string; date: string; status: string; marker: string | null }>(
        `select s.id, to_char(s.date,'YYYY-MM-DD') date, m.status, u.name marker from attendance_marks m join attendance_sessions s on s.id = m.session_id left join users u on u.id = s.marked_by
         where m.student_id = $1 and m.status in ('late','absent') order by s.date desc limit 1`, [id]),
    ]);
    const methods = await this.settings.value<{ key: string; name: string }[]>(t, 'fees.paymentMethods', []);
    const out: StudentDetail['recentActivity'] = [];
    const p = fees ? pay.rows[0] : undefined;
    if (p) out.push({ id: p.id, at: p.at.toISOString(), label: tx('{title} paid by {method}', { title: feeTitle(p.title), method: listLabel(methods, p.method) }), sub: p.receipt_no, tone: 'g' });
    const h = hw.rows[0];
    if (h) out.push({ id: h.id, at: h.at.toISOString(), label: tx('Handed in “{title}”', { title: h.title }), sub: '', tone: 'v' });
    const a = att.rows[0];
    if (a) out.push({ id: a.id, at: schoolInstant(a.date, '08:00').toISOString(), label: a.status === 'late' ? tx('Arrived late') : tx('Absent'), sub: a.marker ? tx('marked by {name}', { name: a.marker }) : '', tone: 'a' });
    return out;
  }

  async reveal(t: TenantCtx, id: string, user: { id: string; name: string }): Promise<ContactReveal> {
    const { rows } = await t.pool.query<{ phone: string | null; email: string | null }>(
      'select g.phone, g.email from student_guardians sg join guardians g on g.id = sg.guardian_id where sg.student_id = $1 and sg.is_primary', [id]);
    if (!rows[0]?.phone) throw notFound('A phone number for this student');
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'contact.revealed', entity: 'student', entityId: id });
    return { phone: rows[0].phone, email: rows[0].email };
  }

  /** What the school's form must have filled in: what it needs, less what it leaves out (students.off wins). */
  private async needed(t: TenantCtx): Promise<string[]> {
    const off = await this.settings.value<string[]>(t, 'students.off', []);
    return (await this.settings.value<string[]>(t, 'students.required', [])).filter((k) => !off.includes(k));
  }

  /** The fields the school requires beyond the always-needed ones (students.required), checked on add and edit. */
  private async required(t: TenantCtx, body: StudentPatch): Promise<void> {
    // An address typed in the country's parts is checked and written as one line too (§3.3.5).
    if (body.addressParts) {
      const format = await this.settings.value<AddressFormat>(t, 'people.addressFormat', []);
      const bad = addressProblems(format, body.addressParts);
      if (Object.keys(bad).length) throw new ApiError('validation', 'Check the address.', { fields: Object.fromEntries(Object.entries(bad).map(([k, m]) => [`address.${k}`, m])) });
      body.address = joinAddress(format, body.addressParts);
    }
    const missing = (await this.needed(t)).filter((k) => k in body ? !String((body as Record<string, unknown>)[k] ?? '').trim() : false);
    if (missing.length) throw new ApiError('validation', 'Fill in the fields your school keeps for every student.', { fields: Object.fromEntries(missing.map((k) => [k === 'second' ? 'second.name' : k, tx('Your school needs this.')])) });
    // A fee category is one of the school's (fees.categories), kept by its key.
    if (body.feeCategory) {
      const key = listKey(await this.settings.value<ListItem[]>(t, 'fees.categories', []), body.feeCategory);
      if (!key) throw new ApiError('validation', tx('Choose one of the school’s fee categories.'), { fields: { feeCategory: tx('Choose from the list.') } });
      body.feeCategory = key;
    }
    // Gender and blood group come from the school's lists (§3.6.5): stored as the item's key, whatever was typed.
    for (const [field, list] of [['gender', 'lists.genders'], ['bloodGroup', 'lists.bloodGroups']] as const) {
      const typed = body[field];
      if (!typed) continue;
      const key = listKey(await this.settings.value<ListItem[]>(t, list, []), typed);
      if (!key) throw new ApiError('validation', 'Choose from the school’s list.', { fields: { [field]: 'Choose from the list.' } });
      body[field] = key;
    }
  }

  /**
   * Adds a student: their record, their guardians with an app account each, and the papers that came with them. `held` is what
   * their application already brought (by document, with the day), `from` whose files become theirs.
   */
  async create(t: TenantCtx, body: StudentCreate, user: { id: string; name: string; permissions: readonly string[] }, held: Record<string, string> = {}, from?: string): Promise<StudentDetail> {
    // Given and family names, when typed, make the full name; the parts are kept for the register and the second script beside it.
    if (body.givenName && body.familyName) body.name = composeName(body.givenName, body.familyName, await this.settings.value(t, 'people.nameOrder', 'given-family'));
    const name = body.name ?? '';
    const checked = { ...Object.fromEntries((await this.needed(t)).map((k) => [k, (body as Record<string, unknown>)[k === 'photo' ? 'photoId' : k] ?? ''])), gender: body.gender, bloodGroup: body.bloodGroup, addressParts: body.addressParts, feeCategory: body.feeCategory } as StudentPatch;
    await this.required(t, checked);
    body.feeCategory = checked.feeCategory;
    body.gender = checked.gender;
    body.bloodGroup = checked.bloodGroup;
    if (checked.addressParts) body.address = checked.address;
    const custom = await this.settings.custom(t, 'student', body.custom ?? {}, true);
    const list = await this.settings.value<StudentPaper[]>(t, 'students.documents', []);
    const files = (await t.pool.query<{ id: string; doc: string }>("select id, doc from files where kind = 'student_document' and deleted_at is null and status not in ('uploading', 'infected') and (owner_id = $1 or (id = any($2) and owner_id = $3))",
      [from ?? '', (body.files ?? []).map((f) => f.fileId), `new:${user.id}`])).rows.map((f) => ({ id: f.id, doc: body.files?.find((x) => x.fileId === f.id)?.doc || f.doc }));
    const papers = papersHeld(list, held, Object.fromEntries(files.filter((f) => f.doc).map((f) => [f.doc, schoolToday()])), Object.fromEntries(Object.entries(body.papers ?? {}).map(([k, on]) => [k, on ? schoolToday() : null])));
    const short = list.filter((d) => d.needed && !papers[d.key]);
    if (short.length) throw new ApiError('validation', tx('Add the documents your school needs: {names}.', { names: short.map((d) => itemName(d)).join(', ') }), { fields: Object.fromEntries(short.map((d) => [`papers.${d.key}`, tx('Your school needs this.')])) });
    if (body.admissionNo && (await t.pool.query('select 1 from students where lower(admission_no) = lower($1)', [body.admissionNo])).rowCount) {
      throw new ApiError('validation', 'Another student has that admission number.', { fields: { admissionNo: 'Already used.' } });
    }
    const cls = await t.pool.query<{ id: string; grade: number }>('select id, grade from classes where id = $1', [body.classId]);
    if (!cls.rows[0]) throw new ApiError('validation', 'Choose a class from the list.', { fields: { classId: 'Choose a class from the list.' } });
    const limit = t.info.entitlement.limits.students;
    const count = Number((await t.pool.query<{ n: string }>("select count(*) n from students where status = 'active'")).rows[0]!.n);
    if (count >= limit) throw new ApiError('locked', tx('Your plan allows {limit, plural, one {# student} other {# students}}. Ask Tangent to raise the limit.', { limit }));
    // The school's own admission numbers (People → Settings) when the office does not type one.
    const pattern = await this.settings.value<string>(t, 'people.admissionNumber', '{yyyy}/{seq:4}');
    const start = await this.settings.value<number>(t, 'people.admissionStart', 1);
    const ay = (await t.pool.query<{ label: string }>('select label from academic_years where current limit 1')).rows[0]?.label ?? '';
    const id = newId('stu');
    // Written as the class writes them: 8 after 7, 08 after 07.
    const inClass = (await t.pool.query<{ n: string; plain: boolean | null }>("select count(*) n, bool_or(roll_no ~ '^[0-9]$') plain from students where class_id = $1", [body.classId])).rows[0]!;
    const roll = body.rollNo || String(Number(inClass.n) + 1).padStart(inClass.plain ? 1 : 2, '0');
    const digits = this.settings.phone(t, body.guardianPhone, 'guardianPhone');
    // How each parent is related comes from the school's list; the first is a parent when not said.
    const rels = await this.settings.value<ListItem[]>(t, 'lists.relationships', []);
    const related = (word: string | undefined, field: string) => {
      if (!word) return 'parent';
      const key = listKey(rels, word);
      if (!key) throw new ApiError('validation', tx('Choose how each guardian is related from the list.'), { fields: { [field]: tx('Choose from the list.') } });
      return key;
    };
    // Both parents at admission: the second is a guardian of their own, told the school's messages but not sent the bills.
    const parents = [{ name: body.guardianName, phone: digits, email: body.guardianEmail || null, relation: related(body.guardianRelation, 'guardianRelation'), first: true }];
    if (body.second) {
      const phone = this.settings.phone(t, body.second.phone, 'second.phone');
      if (phone === digits) throw new ApiError('validation', tx('Two guardians have the same phone number.'), { fields: { 'second.phone': tx('Already given above.') } });
      parents.push({ name: body.second.name, phone, email: null, relation: related(body.second.relation, 'second.relation'), first: false });
    }
    const byPhone = 'phone = $1';
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      const admissionNo = body.admissionNo || (await nextNumber(client, { pattern, start, day: schoolToday(), ay, table: 'students', column: 'admission_no' }));
      await client.query(`insert into students (id, admission_no, name, class_id, roll_no, dob, blood_group, address, gender, house, admitted_on, custom, address_parts, given_name, family_name, name_local, fee_category, papers)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [id, admissionNo, name, body.classId, roll, body.dob, body.bloodGroup ?? null, body.address || null, body.gender ?? null, body.house || null, schoolToday(), JSON.stringify(custom), JSON.stringify(body.addressParts ?? {}),
          body.givenName || null, body.familyName || null, body.nameLocal || null, body.feeCategory || null, JSON.stringify(papers)]);
      // Its papers and photo become the student's.
      await claimFiles(client, 'student_document', id, user.id, files.map((f) => f.id));
      if (body.photoId) await claimFiles(client, 'student_photo', id, user.id, [body.photoId]);
      if (from) await client.query("update files set owner_id = $2 where kind = 'student_document' and owner_id = $1", [from, id]);
      for (const f of files) if (f.doc) await client.query('update files set doc = $2 where id = $1', [f.id, listKey(list, f.doc) ?? f.doc]);
      for (const parent of parents) {
        // One family, one guardian: a brother or sister joins the guardian who already has that phone number.
        let g = (await client.query<{ id: string; user_id: string | null }>(`select id, user_id from guardians where ${byPhone} limit 1`, [parent.phone])).rows[0];
        if (!g) {
          g = { id: newId('gdn'), user_id: null };
          await client.query('insert into guardians (id, name, phone, email, relation) values ($1,$2,$3,$4,$5)', [g.id, parent.name, parent.phone, parent.email, parent.relation]);
        } else if (parent.email) await client.query('update guardians set email = coalesce(email, $2) where id = $1', [g.id, parent.email]);
        await client.query('insert into student_guardians (student_id, guardian_id, is_primary, gets_messages, gets_bills) values ($1,$2,$3,true,$3)', [id, g.id, parent.first]);
        // The family's app account: signs in with a code to this phone, no password.
        if (!g.user_id) {
          let uid = (await client.query<{ id: string }>(`select id from users where ${byPhone} limit 1`, [parent.phone])).rows[0]?.id;
          if (!uid) {
            uid = newId('usr');
            await client.query("insert into users (id, kind, name, phone) values ($1,'guardian',$2,$3)", [uid, parent.name, parent.phone]);
          }
          await client.query('update guardians set user_id = $2 where id = $1', [g.id, uid]);
        }
      }
      await client.query('commit');
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'student.created', entity: 'student', entityId: id, detail: { name } });
    if ((await this.settings.effective(t)).modules.includes('fees')) await billJoiner(t, this.settings, id);
    return this.detail(t, id, user.permissions);
  }

  /** Changes a student's record. A new class keeps their history; the roll number follows if one is given. */
  async update(t: TenantCtx, id: string, { papers, ...b }: StudentPatch, user: { id: string; name: string; permissions: readonly string[] }): Promise<StudentDetail> {
    const was = (await t.pool.query<{ class_id: string }>("select class_id from students where id = $1 and status = 'active'", [id])).rows[0];
    if (!was) throw notFound('That student');
    if (b.givenName !== undefined || b.familyName !== undefined) {
      const cur = (await t.pool.query<{ given_name: string | null; family_name: string | null }>('select given_name, family_name from students where id = $1', [id])).rows[0]!;
      const given = b.givenName ?? cur.given_name ?? '', family = b.familyName ?? cur.family_name ?? '';
      if (given && family) b.name = composeName(given, family, await this.settings.value(t, 'people.nameOrder', 'given-family'));
      else if (given || family) throw new ApiError('validation', 'Enter both the given and the family name, or neither.', { fields: { [given ? 'familyName' : 'givenName']: 'Enter this too.' } });
    } else if (b.name !== undefined) { b.givenName = ''; b.familyName = ''; }
    await this.required(t, b);
    const custom = b.custom ? await this.settings.custom(t, 'student', b.custom, false) : null;
    if (b.classId && !(await t.pool.query('select 1 from classes where id = $1', [b.classId])).rowCount) throw new ApiError('validation', 'Choose a class from the list.', { fields: { classId: 'Choose a class from the list.' } });
    if (b.admissionNo && (await t.pool.query('select 1 from students where lower(admission_no) = lower($1) and id <> $2', [b.admissionNo, id])).rowCount) {
      throw new ApiError('validation', 'Another student has that admission number.', { fields: { admissionNo: 'Already used.' } });
    }
    if (papers) {
      // Ticked: the school has seen it; unticked: it has not. A paper with a file is there whatever the tick says.
      const list = await this.settings.value<StudentPaper[]>(t, 'students.documents', []);
      const odd = Object.keys(papers).find((k) => papers[k] && !list.some((d) => d.key === k));
      if (odd) throw new ApiError('validation', tx('“{name}” is not one of the documents your school asks for.', { name: odd }));
      const [on, off] = [true, false].map((want) => Object.keys(papers).filter((k) => papers[k] === want));
      await t.pool.query('update students set papers = $2::jsonb || (papers - $3::text[]) where id = $1', [id, JSON.stringify(Object.fromEntries(on!.map((k) => [k, schoolToday()]))), off]);
    }
    if (custom) await t.pool.query('update students set custom = custom || $2::jsonb where id = $1', [id, JSON.stringify(custom)]);
    if (b.addressParts) await t.pool.query('update students set address_parts = $2 where id = $1', [id, JSON.stringify(b.addressParts)]);
    const cols: Record<Exclude<keyof typeof b, 'custom' | 'addressParts'>, string> = {
      name: 'name', classId: 'class_id', rollNo: 'roll_no', dob: 'dob', gender: 'gender', house: 'house', admissionNo: 'admission_no', bloodGroup: 'blood_group', address: 'address',
      givenName: 'given_name', familyName: 'family_name', nameLocal: 'name_local', feeCategory: 'fee_category',
    };
    const set = (Object.keys(cols) as (keyof typeof cols)[]).filter((k) => b[k] !== undefined);
    if (b.classId && b.classId !== was.class_id) {
      await t.pool.query("insert into class_moves (id, student_id, from_class_id, to_class_id, moved_on, by_id) values ($1,$2,$3,$4,$5,$6)", [newId('cmv'), id, was.class_id, b.classId, schoolToday(), user.id]);
    }
    if (set.length) {
      await t.pool.query(`update students set ${set.map((k, i) => `${cols[k]} = $${i + 2}`).join(', ')} where id = $1`, [id, ...set.map((k) => (b[k] === '' ? null : b[k]))]);
    }
    // Another fee category can carry another concession: bills still to come follow it.
    if (b.feeCategory !== undefined && (await this.settings.effective(t)).features.includes('fees.concessions')) await reprice(t, this.settings, id);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: b.classId && b.classId !== was.class_id ? 'student.moved' : 'student.edited', entity: 'student', entityId: id, detail: { fields: set.join(', ') } });
    return this.detail(t, id, user.permissions);
  }

  /** Brothers and sisters on the roll: sharing a guardian, or linked by hand. The one rule billing's child order also reads (SIBLINGS_SQL). */
  async siblings(t: TenantCtx, id: string): Promise<StudentDetail['siblings']> {
    const { rows } = await t.pool.query<{ id: string; name: string; class_name: string; linked: boolean }>(
      `select o.id, o.name, c.name class_name, exists (select 1 from sibling_links l where l.student_id = $1 and l.other_id = o.id) linked
       from students o join classes c on c.id = o.class_id where o.status = 'active' and o.id in (${SIBLINGS_SQL('$1')}) order by c.grade desc, o.name`, [id]);
    return rows.map((r) => ({ id: r.id, name: r.name, className: r.class_name, linked: r.linked }));
  }

  async linkSibling(t: TenantCtx, user: { id: string; name: string }, id: string, otherId: string): Promise<StudentDetail['siblings']> {
    if (id === otherId) throw new ApiError('validation', tx('Choose another student.'), { fields: { otherId: tx('Choose another student.') } });
    const both = await t.pool.query("select id from students where id = any($1) and status = 'active'", [[id, otherId]]);
    if (both.rowCount !== 2) throw new ApiError('validation', tx('Choose a student on the roll.'), { fields: { otherId: tx('Choose a student on the roll.') } });
    await t.pool.query('insert into sibling_links (student_id, other_id) values ($1,$2), ($2,$1) on conflict do nothing', [id, otherId]);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'student.siblingLinked', entity: 'student', entityId: id, detail: { otherId } });
    const now = await this.siblings(t, id);
    await this.repriceFamily(t, [id, otherId, ...now.map((x) => x.id)]);
    return now;
  }

  async unlinkSibling(t: TenantCtx, user: { id: string; name: string }, id: string, otherId: string): Promise<StudentDetail['siblings']> {
    const before = [...(await this.siblings(t, id)), ...(await this.siblings(t, otherId))].map((x) => x.id);
    await t.pool.query('delete from sibling_links where (student_id = $1 and other_id = $2) or (student_id = $2 and other_id = $1)', [id, otherId]);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'student.siblingUnlinked', entity: 'student', entityId: id, detail: { otherId } });
    await this.repriceFamily(t, [id, otherId, ...before]);
    return this.siblings(t, id);
  }

  /** A family's child order changed: bills still to come follow the concessions it now earns. */
  private async repriceFamily(t: TenantCtx, ids: string[]): Promise<void> {
    if (!(await this.settings.effective(t)).features.includes('fees.concessions')) return;
    for (const one of new Set(ids)) await reprice(t, this.settings, one);
  }

  async guardians(t: TenantCtx, studentId: string): Promise<GuardianRow[]> {
    const { rows } = await t.pool.query<{ id: string; name: string; phone: string | null; email: string | null; relation: string | null; language: string | null; can_collect: boolean; is_primary: boolean; gets_messages: boolean; gets_bills: boolean; channels_off: ContactChannel[]; custom: CustomValues | null; user_id: string | null; login: Date | null }>(
      `select g.id, g.name, g.phone, g.email, g.relation, g.language, sg.can_collect, sg.is_primary, sg.gets_messages, sg.gets_bills, g.channels_off, g.custom, g.user_id, u.last_login_at login
       from student_guardians sg join guardians g on g.id = sg.guardian_id left join users u on u.id = g.user_id where sg.student_id = $1 order by sg.is_primary desc, g.name`, [studentId]);
    return rows.map((r) => ({
      id: r.id, name: r.name, phone: r.phone ? maskPhone(r.phone) : '', email: r.email ?? '', relation: r.relation ?? 'parent', language: r.language ?? '', canCollect: r.can_collect, isPrimary: r.is_primary, hasApp: !!r.login,
      getsMessages: r.gets_messages, getsBills: r.gets_bills, channelsOff: r.channels_off ?? [], custom: r.custom ?? {},
    }));
  }

  /**
   * Sets a student's guardians. A guardian already known by phone (a brother's or sister's) is joined, not made twice; one taken
   * off this student stays for their other children. Each guardian has the family app account of their phone.
   */
  async setGuardians(t: TenantCtx, studentId: string, b: GuardiansPut, user: { id: string; name: string }): Promise<GuardianRow[]> {
    if (!(await t.pool.query('select 1 from students where id = $1', [studentId])).rowCount) throw notFound('That student');
    // How each is related comes from the school's list; a relation typed before the list existed is kept as it was.
    const rels = await this.settings.value<ListItem[]>(t, 'lists.relationships', []);
    const was = new Set((await this.guardians(t, studentId)).map((g) => g.relation.toLowerCase()));
    b.guardians.forEach((g, i) => {
      const key = listKey(rels, g.relation);
      if (key) g.relation = key;
      else if (!was.has(g.relation.toLowerCase())) throw new ApiError('validation', 'Choose how each guardian is related from the list.', { fields: { [`guardians.${i}.relation`]: 'Choose from the list.' } });
    });
    const byPhone = 'phone = $1';
    // The same phone twice would be one guardian saved twice with different answers.
    const phones = b.guardians.map((g) => (g.id && /[^\d\s+()-]/.test(g.phone) ? `id:${g.id}` : this.settings.phone(t, g.phone)));
    const twice = phones.findIndex((p, i) => phones.indexOf(p) !== i);
    if (twice >= 0) throw new ApiError('validation', 'Two guardians have the same phone number.', { fields: { [`guardians.${twice}.phone`]: 'Already given above.' } });
    // The school's own fields on each guardian, checked as a record's are; one not sent keeps what it had.
    const defs = shownFields((await this.settings.value<CustomFieldsSetting>(t, 'fields.custom', {})).guardian);
    const custom = b.guardians.map((g, i) => {
      if (!g.custom) return null;
      const r = checkCustom(defs, g.custom, false);
      const bad = Object.entries(r.errors);
      if (bad.length) throw new ApiError('validation', tx('Check the school’s own fields.'), { fields: Object.fromEntries(bad.map(([k, m]) => [`guardians.${i}.custom.${k}`, m])) });
      return r.values;
    });
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      const keep: string[] = [];
      for (const g of b.guardians) {
        // An existing guardian keeps their (masked) phone unless a new one is typed in full.
        const known = g.id ? (await client.query<{ id: string; phone: string | null }>('select id, phone from guardians where id = $1', [g.id])).rows[0] : undefined;
        const phone = known && /[^\d\s+()-]/.test(g.phone) ? known.phone ?? '' : this.settings.phone(t, g.phone);
        const digits = phone;
        let id = known?.id ?? (await client.query<{ id: string }>(`select id from guardians where ${byPhone} limit 1`, [digits])).rows[0]?.id;
        if (id) {
          await client.query('update guardians set name = $2, phone = $3, email = $4, relation = $5, language = case when $7 then $6 else language end, channels_off = coalesce($8, channels_off), custom = custom || coalesce($9::jsonb, \'{}\') where id = $1',
            [id, g.name, phone, g.email || null, g.relation, g.language || null, g.language !== undefined, g.channelsOff ? JSON.stringify(g.channelsOff) : null, JSON.stringify(custom[b.guardians.indexOf(g)] ?? {})]);
        }
        else {
          id = newId('gdn');
          await client.query('insert into guardians (id, name, phone, email, relation, language, channels_off, custom) values ($1,$2,$3,$4,$5,$6,$7,$8)', [id, g.name, phone, g.email || null, g.relation, g.language || null, JSON.stringify(g.channelsOff ?? []), JSON.stringify(custom[b.guardians.indexOf(g)] ?? {})]);
        }
        const d = digits;
        const has = (await client.query<{ user_id: string | null }>('select user_id from guardians where id = $1', [id])).rows[0]?.user_id;
        if (!has) {
          let uid = (await client.query<{ id: string }>(`select id from users where ${byPhone} limit 1`, [d])).rows[0]?.id;
          if (!uid) { uid = newId('usr'); await client.query("insert into users (id, kind, name, phone) values ($1,'guardian',$2,$3)", [uid, g.name, phone]); }
          await client.query('update guardians set user_id = $2 where id = $1', [id, uid]);
        } else if (known && phone && phone !== known.phone) {
          // A family's new number is how it signs in to the app from now on (a staff account keeps its own sign-in).
          if ((await client.query('select 1 from users where phone = $1 and id <> $2', [phone, has])).rowCount) {
            throw new ApiError('conflict', 'Another account at the school signs in with that phone number.', { fields: { [`guardians.${b.guardians.indexOf(g)}.phone`]: 'Already in use.' } });
          }
          await client.query("update users set phone = $2 where id = $1 and kind = 'guardian'", [has, phone]);
        }
        // Left out (an older app or sheet), only the guardian contacted first gets the messages and the bills.
        await client.query(`insert into student_guardians (student_id, guardian_id, is_primary, can_collect, gets_messages, gets_bills) values ($1,$2,$3,$4,$5,$6)
          on conflict (student_id, guardian_id) do update set is_primary = excluded.is_primary, can_collect = excluded.can_collect, gets_messages = excluded.gets_messages, gets_bills = excluded.gets_bills`,
          [studentId, id, g.isPrimary, g.canCollect, g.getsMessages ?? g.isPrimary, g.getsBills ?? g.isPrimary]);
        keep.push(id);
      }
      await client.query('delete from student_guardians where student_id = $1 and guardian_id <> all($2)', [studentId, keep]);
      await client.query('commit');
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'student.guardians', entity: 'student', entityId: studentId, detail: { count: b.guardians.length } });
    return this.guardians(t, studentId);
  }

  /** Leave the office records itself: approved at once, so the roll call starts with it and the family sees it in the app. */
  async recordLeave(t: TenantCtx, studentId: string, b: StudentLeaveInput, user: { id: string; name: string }): Promise<{ id: string }> {
    const s = (await t.pool.query<{ name: string }>("select name from students where id = $1 and status = 'active'", [studentId])).rows[0];
    if (!s) throw notFound('That student');
    const to = b.halfDay ? b.from : b.to;
    if (to < b.from) throw new ApiError('validation', tx('The last day cannot be before the first day.'), { fields: { to: tx('Before the first day.') } });
    if (addDays(b.from, 366) < to) throw new ApiError('validation', tx('Leave can be at most a year. Record a longer absence as leaving the school.'), { fields: { to: tx('Too far.') } });
    await checkLeaveClash(t.pool, studentId, b.from, to, b.halfDay);
    const id = newId('apr');
    await t.pool.query(
      `insert into approvals (id, kind, title, subtitle, requester_name, requested_by, subject_ref, payload, status, decided_by, decided_at)
       values ($1,'leave',$2,$3,$4,$5,$6,$7,'approved',$5,now())`,
      [id, keep('leave', { name: s.name }), `${leaveWhen(b.from, to, b.halfDay)} · ${b.reason.slice(0, 60)}`, user.name, user.id, studentId,
        JSON.stringify({ studentLeave: true, studentId, from: b.from, to, halfDay: b.halfDay ?? null, reason: b.reason, note: '', fileIds: [], byOffice: true })]);
    await leaveOnRegister(t.pool, await this.settings.value<AttendanceMarkDef[]>(t, 'attendance.statuses', []), { studentId, from: b.from, to, halfDay: b.halfDay ?? null }, true);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'student.leave', entity: 'student', entityId: studentId, detail: { from: b.from, to } });
    return { id };
  }

  /** The school's own sheet of students, through the same engine as Migration: bad lines are reported, the rest go in as one batch. */
  async importCsv(t: TenantCtx, csv: string, user: { id: string; name: string }): Promise<ImportResult> {
    const input = { kind: 'students', csv, fileName: 'Students page' };
    const p = await previewImport(t.pool, input);
    if (p.missing.length) throw new ApiError('validation', tx('The first row must name the columns. Nothing is matched to {p0}.', { p0: p.missing.join(', ') }));
    const limit = t.info.entitlement.limits.students;
    const count = Number((await t.pool.query<{ n: string }>("select count(*) n from students where status = 'active'")).rows[0]!.n);
    if (count + p.counts.create > limit) throw new ApiError('locked', tx('Your plan allows {limit, plural, one {# student} other {# students}} and this sheet would make {p1}. Ask Tangent to raise the limit.', { limit, p1: count + p.counts.create }));
    const errors = p.rows.filter((r) => r.errors.length).map((r) => ({ line: r.line, message: r.errors.join(' ') }));
    if (p.counts.create + p.counts.update === 0) return { created: 0, updated: 0, skipped: p.counts.skip, errors };
    const batch = await commitImport(t.pool, input, user.name);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'students.imported', entity: 'student', detail: { created: batch.created, updated: batch.updated, skipped: batch.skipped } });
    return { created: batch.created, updated: batch.updated, skipped: p.counts.skip, errors };
  }

  async exportSheet(t: TenantCtx, ids: string[] | null, scope: string[] | null, perms: readonly string[]): Promise<Buffer> {
    const { rows } = await t.pool.query<{ admission_no: string; name: string; class_name: string; roll_no: string; dob: string; guardian: string | null; phone: string | null }>(
      `select s.admission_no, s.name, c.name class_name, s.roll_no, to_char(s.dob,'YYYY-MM-DD') dob, g.name guardian, g.phone
       from students s join classes c on c.id = s.class_id left join student_guardians sg on sg.student_id = s.id and sg.is_primary left join guardians g on g.id = sg.guardian_id
       where ($1::text[] is null or s.id = any($1::text[])) and ($2::text[] is null or s.class_id = any($2::text[])) order by c.grade, c.section, s.roll_no`, [ids, scope]);
    // The import sheet's own column names, so it goes back in after editing; a number only for those who see contacts.
    const contacts = perms.includes('students.contacts');
    const label = new Map(importKind('students')!.columns.map((c) => [c.key, c.label]));
    const head = ['admission_no', 'name', 'class', 'roll_no', 'dob', 'guardian_name', ...(contacts ? ['guardian_phone'] : [])].map((k) => label.get(k)!);
    const title = tx('Students');
    return xlsx([{ name: title, title, notes: [tx('{n, plural, one {# student} other {# students}} on {day}', { n: rows.length, day: fmtDate(schoolToday(), 'long') })],
      rows: [head, ...rows.map((r) => [r.admission_no, r.name, r.class_name, r.roll_no ?? '', r.dob ?? '', r.guardian ?? '', ...(contacts ? [r.phone ?? ''] : [])])] }], await this.settings.look(t));
  }

  async message(t: TenantCtx, body: MessageRequest, user: { id: string; name: string }, scope: string[] | null = null): Promise<{ sent: number }> {
    const { rows } = await t.pool.query<{ student_id: string; phone: string | null; name: string }>(
      'select sg.student_id, g.phone, s.name from student_guardians sg join guardians g on g.id = sg.guardian_id join students s on s.id = sg.student_id where sg.student_id = any($1) and sg.gets_messages and ($2::text[] is null or s.class_id = any($2::text[]))', [body.ids, scope]);
    const targets = rows.filter((r) => r.phone);
    // How it travels (the app, SMS, WhatsApp, email) is the console's rule for "A message from the office", not the sender's pick.
    const sent = await this.messenger.notify(t, 'office.message', targets.map((r) => ({ to: r.phone!, vars: { text: body.body } })));
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'message.sent', entity: 'student', detail: { count: sent } });
    return { sent };
  }

  /**
   * Gives a student their own app account (when the school uses the student role): signed in with their own phone or email by a
   * code, seeing only themselves. The student is told how to start.
   */
  async studentAccount(t: TenantCtx, user: { id: string; name: string }, studentId: string, b: { phone?: string; email?: string }): Promise<{ sent: boolean }> {
    const roles = await this.settings.value<string[]>(t, 'app.roles', []);
    if (!roles.includes('student')) throw new ApiError('conflict', 'Your school does not use the app for students. Ask Tangent to switch it on.');
    const s = (await t.pool.query<{ name: string; user_id: string | null }>("select name, user_id from students where id = $1 and status = 'active'", [studentId])).rows[0];
    if (!s) throw notFound('That student');
    const phone = b.phone?.trim() ? this.settings.phone(t, b.phone) : null;
    const email = b.email?.trim().toLowerCase() || null;
    if (!phone && !email) throw new ApiError('validation', 'Give the student’s own phone or email.', { fields: { phone: 'Phone or email is needed.' } });
    const taken = (await t.pool.query<{ id: string }>("select id from users where id <> coalesce($3, '') and ((lower(email) = $1 and $1 is not null) or (phone = $2 and $2 is not null))", [email, phone, s.user_id])).rows[0];
    if (taken) throw new ApiError('conflict', 'That phone or email already signs in to another account. Use the student’s own.');
    let id = s.user_id;
    if (id) await t.pool.query('update users set phone = $2, email = $3 where id = $1', [id, phone, email]);
    else {
      id = newId('usr');
      await t.pool.query("insert into users (id, kind, name, phone, email, status, invited_at) values ($1,'student',$2,$3,$4,'active',now())", [id, s.name, phone, email]);
      await t.pool.query('update students set user_id = $2 where id = $1', [studentId, id]);
    }
    // How the student signs in is the console's rule for students, said in their own language.
    const rule = (await this.settings.signInRules(t)).student;
    const sent = await this.messenger.notify(t, 'student.invite', [{ to: phone ?? email!, email, vars: { student: s.name.split(' ')[0]!, signIn: () => signInSteps(rule, (phone ?? '').replace(/\D/g, '').slice(-4)) } }]);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'student.account', entity: 'student', entityId: studentId });
    return { sent: sent > 0 };
  }

  /** Asks each family (once, however many children are selected) to install the app, saying how they sign in. */
  async invite(t: TenantCtx, ids: string[], user: { id: string; name: string }): Promise<{ sent: number }> {
    const { rows } = await t.pool.query<{ phone: string; name: string }>(
      `select distinct on (g.phone) g.phone, s.name from student_guardians sg join guardians g on g.id = sg.guardian_id join students s on s.id = sg.student_id
       where sg.student_id = any($1) and sg.gets_messages and g.phone is not null order by g.phone, s.name`, [ids]);
    const rule = (await this.settings.signInRules(t)).parent;
    const sent = await this.messenger.notify(t, 'family.invite', rows.map((r) => ({ to: r.phone, vars: { student: r.name, signIn: () => signInSteps(rule, r.phone.replace(/\D/g, '').slice(-4)) } })));
    await t.pool.query(`update users set invited_at = coalesce(invited_at, now()) where id in
      (select g.user_id from student_guardians sg join guardians g on g.id = sg.guardian_id where sg.student_id = any($1) and sg.gets_messages)`, [ids]);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'family.invited', entity: 'student', detail: { families: sent } });
    return { sent };
  }

  async assignFee(t: TenantCtx, body: AssignFee, user: { id: string; name: string }): Promise<{ created: number }> {
    // Only students at the school are billed: an unknown or former student is refused, never left to the database.
    const known = (await t.pool.query("select id from students where id = any($1) and status = 'active'", [body.ids])).rowCount;
    if (known !== new Set(body.ids).size) throw new ApiError('validation', 'Choose students who are at the school.', { fields: { ids: 'Some of these students are not at the school.' } });
    const amount = await this.settings.billed(t, body.head, body.amount);
    const rows = body.ids.map((id) => [newId('inv'), id, body.head, body.title, amount, body.dueOn]);
    const params: unknown[] = [];
    const tuples = rows.map((r) => `(${r.map((v) => { params.push(v); return `$${params.length}`; }).join(',')})`);
    await t.pool.query(`insert into fee_invoices (id, student_id, head, title, amount, due_on) values ${tuples.join(',')}`, params);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'fee.assigned', entity: 'student', detail: { count: rows.length, title: body.title, amount: body.amount } });
    return { created: rows.length };
  }
}
