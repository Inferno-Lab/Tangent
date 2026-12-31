import { Injectable, type OnModuleInit } from '@nestjs/common';
import { itemName, type AttendanceMarkDef, type RegisterPart, markMeaning, schoolInstant, schoolMinutes, addDays, dayName, schoolToday, type AttendanceDay, type AttendanceDayPut, type AttendanceWeekPoint, type PeriodMarksPut, type PeriodRoll, tx, presentSql, PRESENT_MARKS, usesMark } from '@tangent/contracts';
import { ApiError, forbidden, notFound } from '@tangent/nest-kit';
import { enqueue as enqueueJob, newId, type Job } from '@tangent/db';
import { TenantService, type TenantCtx } from '../tenancy/tenant.js';
import { healthAlerts } from './early-years.js';
import { HubService } from './hub.service.js';
import { AuditService, Messenger, SettingsService, classStaff, mayTeach } from './support.js';

type Q = { query: (q: string, p?: unknown[]) => Promise<unknown> };

/**
 * Approved leave answers for days the register already has: an absence on those days becomes the school's leave mark (so the
 * figures count it as leave, not truancy). Leave undone turns those days back to absent. A school with no leave mark keeps them.
 */
export async function leaveOnRegister(q: Q, used: AttendanceMarkDef[], p: { studentId: string; from: string; to: string; halfDay: string | null }, on: boolean): Promise<void> {
  const leave = used.find((m) => m.meaning === 'leave');
  if (!leave) return;
  const absent = used.find((m) => m.meaning === 'absent');
  const [meaning, code, was] = on ? ['leave', leave.key === 'leave' ? null : leave.key, 'absent'] : ['absent', !absent || absent.key === 'absent' ? null : absent.key, 'leave'];
  await q.query(
    `update attendance_marks m set status = $5, code = $6 from attendance_sessions s
     where s.id = m.session_id and m.student_id = $1 and s.date between $2::date and $3::date and m.status = $7 and ($4::text is null or s.part in ('day', $4))`,
    [p.studentId, p.from, p.to, p.halfDay, meaning, code, was]);
}


@Injectable()
export class AttendanceService implements OnModuleInit {
  constructor(
    private readonly audit: AuditService,
    private readonly messenger: Messenger,
    private readonly settings: SettingsService,
    private readonly hubs: HubService,
    private readonly tenants: TenantService,
  ) {}

  onModuleInit(): void {
    // Each morning (09:00): at the school's own time (attendance.remindAt), class teachers who have not marked are nudged.
    this.hubs.handle('attendance.remind', async (job: Job) => {
      const s = await this.hubs.schoolPool(job.schoolId ?? '');
      if (!s) return 'School not found.';
      const t = await this.tenants.resolve(s.slug);
      const at = await this.settings.value<string>(t, 'attendance.remindAt', '');
      if (!at) return 'off';
      if (!job.payload.now && schoolMinutes() < Number(at.slice(0, 2)) * 60 + Number(at.slice(3, 5))) {
        await enqueueAt(this.hubs, s.id, schoolInstantToday(at));
        return `later, at ${at}`;
      }
      // A closed day has no register to wait for.
      if ((await this.settings.openDays(t)).last !== schoolToday()) return 'school closed today';
      const r = await this.remind(t, { id: '', name: 'Tangent' });
      return `${r.sent} reminded`;
    });
  }

  /** The registers the school keeps a day: one, or a morning and an afternoon one. */
  async parts(t: TenantCtx): Promise<RegisterPart[]> {
    return (await this.settings.value<string>(t, 'attendance.registers', 'day')) === 'ampm' ? ['am', 'pm'] : ['day'];
  }

  /** The register asked for, or the one it is now (the afternoon's from attendance.pmFrom); one the school does not keep is refused. */
  async partOf(t: TenantCtx, asked: RegisterPart | undefined, date: string): Promise<{ part: RegisterPart; parts: RegisterPart[] }> {
    const parts = await this.parts(t);
    if (asked && !parts.includes(asked)) throw new ApiError('validation', parts.length > 1 ? tx('Your school keeps a morning and an afternoon register: choose one.') : tx('Your school keeps one register a day.'));
    if (asked) return { part: asked, parts };
    if (parts.length === 1) return { part: parts[0]!, parts };
    const pm = await this.settings.value<string>(t, 'attendance.pmFrom', '12:00');
    const afternoon = date === schoolToday() && schoolMinutes() >= Number(pm.slice(0, 2)) * 60 + Number(pm.slice(3, 5));
    return { part: afternoon ? 'pm' : 'am', parts };
  }

  async day(t: TenantCtx, classId: string, date: string, asked?: RegisterPart, who: { permissions: readonly string[] } = { permissions: [] }): Promise<AttendanceDay> {
    const cls = await t.pool.query('select 1 from classes where id = $1', [classId]);
    if (!cls.rowCount) throw notFound('That class');
    const { part, parts } = await this.partOf(t, asked, date);
    const { rows } = await t.pool.query<{ id: string; name: string; roll_no: string; status: string | null; submitted: Date | null }>(
      `select s.id, s.name, s.roll_no, coalesce(m.code, m.status) status, ses.submitted_at submitted from students s
       left join attendance_sessions ses on ses.class_id = s.class_id and ses.date = $2 and ses.part = $3
       left join attendance_marks m on m.session_id = ses.id and m.student_id = s.id
       where s.class_id = $1 and s.status = 'active' order by s.roll_no, s.name`, [classId, date, part]);
    // Leave the office approved already answers for that day: the roll call starts with it marked.
    const leave = await this.leaveOn(t, rows.map((r) => r.id), date, part);
    // Approved leave starts as the school's first mark for it: a half day, or an authorised absence (else plain absent).
    const used = await this.settings.value<AttendanceMarkDef[]>(t, 'attendance.statuses', []);
    const first = (meaning: string) => used.find((m) => m.meaning === meaning)?.key;
    const away = (half: string | null): string => (half && first('half_day')) || first('leave') || first('absent') || 'absent';
    // With two registers a half-day leave is a whole leave in its own half.
    const mark = (half: string | null) => (part === 'day' ? away(half) : first('leave') || first('absent') || 'absent');
    const submitted = rows.some((r) => r.submitted), alerts = await healthAlerts(t, this.settings, who, rows.map((r) => r.id));
    return {
      classId, date, part, parts, submitted, mayChange: await this.mayChange(t, who.permissions.includes('approvals.decide')),
      marks: rows.map((r) => {
        const l = leave.get(r.id);
        return { studentId: r.id, name: r.name, rollNo: r.roll_no, status: r.status ?? (l && !submitted ? mark(l.half) : null), onLeave: !!l, alerts: alerts.get(r.id) ?? [] };
      }),
    };
  }

  /** The students whose approved leave covers a day's register, with the half they asked for (a half day covers only its own half of two). */
  private async leaveOn(t: TenantCtx, students: string[], date: string, part: RegisterPart): Promise<Map<string, { half: string | null }>> {
    const { rows } = await t.pool.query<{ student_id: string; half: string | null }>(
      `select payload->>'studentId' student_id, payload->>'halfDay' half from approvals where kind = 'leave' and status = 'approved'
       and payload->>'studentId' = any($1) and (payload->>'from')::date <= $2 and (payload->>'to')::date >= $2`, [students, date]);
    return new Map(rows.filter((r) => part === 'day' || !r.half || r.half === part).map((r) => [r.student_id, { half: r.half }]));
  }

  /** Whether a mark already saved may be changed: always by someone who approves requests, by whoever takes the roll only where the school says so. */
  private async mayChange(t: TenantCtx, approver: boolean): Promise<boolean> {
    return approver || (await this.settings.value<string>(t, 'attendance.changeSaved', 'approver')) === 'taker';
  }

  private async approves(t: TenantCtx, userId: string): Promise<boolean> {
    const r = await t.pool.query<{ ok: boolean }>("select exists (select 1 from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = $1 and r.permissions ? 'approvals.decide') ok", [userId]);
    return !!r.rows[0]?.ok;
  }

  /** A day can be marked when it has happened, is inside the correction window (or the person approves requests), and the school was open. */
  private async markable(t: TenantCtx, userId: string, date: string): Promise<void> {
    const today = schoolToday();
    if (date > today) throw new ApiError('validation', 'You cannot mark a day that has not happened yet.', { fields: { date: 'That day is in the future.' } });
    const lockDays = await this.settings.value<number>(t, 'attendance.lockAfterDays', 2);
    // After the window only someone who may approve changes it (Attendance → Settings: can be corrected for this many days). It counts
    // from the last day the school was open, the day the page opens on, or a break would lock that day before anyone is back.
    if (lockDays > 0 && date < addDays((await this.settings.openDays(t)).last, -lockDays) && !(await this.approves(t, userId))) {
      throw new ApiError('locked', tx('Attendance older than {lockDays, plural, one {# day} other {# days}} is locked. Someone who approves requests at your school can change it.', { lockDays }));
    }
    // No roll call on a day students do not come: the week's days off, a holiday, a staff day.
    const why = (await this.settings.closedWhy(t))(date);
    if (why === '') throw new ApiError('validation', 'The school is closed every week on that day, so there is no roll call.');
    if (why !== null) throw new ApiError('validation', tx('The school is closed that day ({name}), so there is no roll call.', { name: why }));
  }

  /**
   * Who takes a class's daily roll call is the school's (Attendance → Settings): its class teacher, and whoever covers a lesson of
   * the class that day, or any of its teachers. People who work with every class can always take it.
   */
  async mayTakeRoll(t: TenantCtx, user: { id: string; permissions: readonly string[] }, classId: string): Promise<void> {
    if (!(await this.rollsOf(t, user, [classId])).length) throw forbidden(tx('The class teacher takes this class’s roll call.'));
  }

  /** Of these classes, the ones whose roll this person takes: the app offers roll call on these and no others. */
  async rollsOf(t: TenantCtx, user: { id: string; permissions: readonly string[] }, classIds: string[]): Promise<string[]> {
    if (user.permissions.includes('classes.all') || (await this.settings.value<string>(t, 'attendance.rollBy', 'classTeacher')) !== 'classTeacher') return classIds;
    return (await t.pool.query<{ id: string }>(
      `select id from classes where id = any($1) and class_teacher_id = $2
       union select x.class_id from substitutions s join live_slots x on x.id = s.slot_id where x.class_id = any($1) and s.teacher_id = $2 and s.date = $3`, [classIds, user.id, schoolToday()])).rows.map((r) => r.id);
  }

  async put(t: TenantCtx, user: { id: string; name: string; permissions: readonly string[] }, body: AttendanceDayPut): Promise<AttendanceDay> {
    await mayTeach(t, user, body.classId);
    const approver = await this.approves(t, user.id);
    const marker = user.permissions.includes('attendance.mark'), takes = marker && (await this.rollsOf(t, user, [body.classId])).length > 0;
    // Someone who approves requests corrects a saved roll without being one of those who take it.
    if (!marker && !approver) throw forbidden(tx('You are not allowed to mark attendance.'));
    if (!takes && !approver) await this.mayTakeRoll(t, user, body.classId);
    await this.markable(t, user.id, body.date);
    const used = await this.settings.value<AttendanceMarkDef[]>(t, 'attendance.statuses', []);
    const unused = body.marks.find((m) => !markMeaning(used, m.status));
    if (unused) throw new ApiError('validation', tx('The school does not use the mark “{p0}”.', { p0: unused.status.replace('_', ' ') }));
    // Each mark is kept by what it means (every count works on that) with the school's own mark beside it.
    const marks = body.marks.map((m) => ({ ...m, meaning: markMeaning(used, m.status)!, code: used.some((u) => u.key === m.status) && m.status !== markMeaning(used, m.status) ? m.status : null }));
    const roster = await t.pool.query<{ id: string; name: string }>("select id, name from students where class_id = $1 and status = 'active'", [body.classId]);
    if (!roster.rowCount) throw notFound('That class');
    const ids = new Set(roster.rows.map((r) => r.id));
    const bad = body.marks.find((m) => !ids.has(m.studentId));
    if (bad) throw new ApiError('validation', 'One of those students is not in this class.');
    const { part } = await this.partOf(t, body.part, body.date);
    // What each student was marked before this save: families hear only about a mark that changed to absent or late.
    const saved = (await t.pool.query<{ student_id: string; status: string; code: string | null }>(
      'select m.student_id, m.status, m.code from attendance_marks m join attendance_sessions x on x.id = m.session_id where x.class_id = $1 and x.date = $2 and x.part = $3', [body.classId, body.date, part])).rows;
    if (!takes && !saved.length) throw forbidden(tx('This roll has not been taken yet. The class’s teacher takes it.'));
    const before = new Map(saved.map((r) => [r.student_id, r.status]));
    // A mark already saved stays as it is; the same roll sent again (a phone that lost the answer) and a child not marked yet are taken.
    const sent = new Map(marks.map((m) => [m.studentId, m]));
    const altered = saved.some((r) => { const m = sent.get(r.student_id); return m ? m.meaning !== r.status || (m.code ?? null) !== r.code : ids.has(r.student_id); });
    if (altered && !(await this.mayChange(t, approver))) throw savedRoll();
    const client = await t.pool.connect();
    // The register is (class, date, part); its id is an ordinary one, like an imported register's (a built id doubled every mark's key).
    let sid = newId('ses');
    try {
      await client.query('begin');
      // An existing register keeps its id (and so its marks' links).
      sid = (await client.query<{ id: string }>(
        `insert into attendance_sessions (id, class_id, date, part, marked_by, submitted_at) values ($1,$2,$3,$4,$5,now())
         on conflict (class_id, date, part) do update set marked_by = excluded.marked_by, submitted_at = now() returning id`, [sid, body.classId, body.date, part, user.id])).rows[0]!.id;
      await client.query('delete from attendance_marks where session_id = $1', [sid]);
      const params: unknown[] = [];
      const tuples = marks.map((m) => `(${[sid, m.studentId, m.meaning, m.code].map((v) => { params.push(v); return `$${params.length}`; }).join(',')})`);
      await client.query(`insert into attendance_marks (session_id, student_id, status, code) values ${tuples.join(',')}`, params);
      await client.query('commit');
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'attendance.marked', entity: 'class', entityId: body.classId, detail: { date: body.date, part, marks: body.marks.length } });
    if (await this.settings.value<boolean>(t, 'attendance.notifyParents', true)) {
      // Families hear about an absence the school did not expect and about lateness, not about approved leave; a child
      // already away in the morning is not reported again in the afternoon.
      const wasAway = part === 'pm' ? new Set((await t.pool.query<{ student_id: string }>(
        "select m.student_id from attendance_marks m join attendance_sessions s on s.id = m.session_id where s.class_id = $1 and s.date = $2 and s.part = 'am' and m.status in ('absent','leave')",
        [body.classId, body.date])).rows.map((r) => r.student_id)) : new Set<string>();
      const told = (s: string | undefined) => s === 'absent' || s === 'late';
      // A school with no leave mark writes approved leave as absent: the family asked for it, so it is not news to them.
      const leave = await this.leaveOn(t, marks.map((m) => m.studentId), body.date, part);
      const away = marks.filter((m) => told(m.meaning) && !(m.meaning === 'absent' && leave.has(m.studentId)) && before.get(m.studentId) !== m.meaning && !wasAway.has(m.studentId));
      // A family told their child was absent or late hears the correction (present now, or on leave after all).
      const fixed = marks.filter((m) => !told(m.meaning) && told(before.get(m.studentId)) && !(before.get(m.studentId) === 'absent' && leave.has(m.studentId)) && !wasAway.has(m.studentId));
      // Only today's register is news: a past day put right in the register is not told as "today".
      if ((away.length || fixed.length) && body.date === schoolToday()) {
        const g = await t.pool.query<{ phone: string | null; email: string | null; name: string; student_id: string }>(
          'select g.phone, g.email, s.name, s.id student_id from students s join student_guardians sg on sg.student_id = s.id and sg.gets_messages join guardians g on g.id = sg.guardian_id where s.id = any($1)',
          [[...away, ...fixed].map((a) => a.studentId)]);
        const name = (meaning: string | undefined) => () => { const m = used.find((x) => x.meaning === meaning); return m ? itemName(m).toLowerCase() : meaning ?? ''; };
        const status = new Map(marks.map((a) => [a.studentId, a.meaning]));
        const to = (ids: Set<string>) => g.rows.filter((r) => ids.has(r.student_id) && (r.phone || r.email));
        await this.messenger.notify(t, 'attendance.absent', to(new Set(away.map((a) => a.studentId))).map((r) => ({ to: r.phone ?? '', email: r.email, vars: { student: r.name, status: name(status.get(r.student_id)) } })));
        await this.messenger.notify(t, 'attendance.corrected', to(new Set(fixed.map((a) => a.studentId))).map((r) => ({ to: r.phone ?? '', email: r.email,
          vars: { student: r.name, status: name(status.get(r.student_id)), was: name(before.get(r.student_id)) } })));
      }
    }
    return this.day(t, body.classId, body.date, part, user);
  }

  /** A class's periods on one day (from the timetable for that day of the school's cycle), each with its teacher and the marks given so far. */
  async periods(t: TenantCtx, user: { id: string; permissions: readonly string[] }, classId: string, date: string): Promise<PeriodRoll> {
    const day = await this.day(t, classId, date);
    // The timetable day the date falls on in the school's cycle (none when it is closed), with that day's own bell times.
    const slotDay = (await this.settings.slotDay(t, date)) ?? 0;
    const [slots, marks, boss] = await Promise.all([
      t.pool.query<{ id: string; students: string[]; period: number; label: string; starts_at: string; ends_at: string; subject: string; teacher_id: string; teacher_name: string }>(
        `select ts.id, array(select ss.student_id from slot_students ss where ss.slot_id = ts.id) students, ts.period, p.label, st.starts_at, st.ends_at, s.name subject, coalesce(sub.teacher_id, ts.cover_teacher_id, ts.teacher_id) teacher_id, u.name teacher_name
         from live_slots ts join periods p on p.idx = ts.period join slot_times st on st.slot_id = ts.id join subjects s on s.id = ts.subject_id
           left join substitutions sub on sub.slot_id = ts.id and sub.date = $3 join users u on u.id = coalesce(sub.teacher_id, ts.cover_teacher_id, ts.teacher_id)
         where ts.class_id = $1 and ts.day = $2 order by st.starts_at`, [classId, slotDay, date]),
      t.pool.query<{ period: number; student_id: string; status: PeriodRoll['periods'][number]['marks'][string]; marked_by: string | null }>(
        'select pm.period, pm.student_id, pm.status, u.name marked_by from period_marks pm left join users u on u.id = pm.marked_by where pm.class_id = $1 and pm.date = $2', [classId, date]),
      this.approves(t, user.id),
    ]);
    const change = await this.mayChange(t, boss);
    return {
      classId, date,
      students: day.marks.map((m) => ({ studentId: m.studentId, name: m.name, rollNo: m.rollNo, day: m.status })),
      periods: slots.rows.map((p) => {
        const mine = marks.rows.filter((m) => m.period === p.period && p.students.includes(m.student_id));
        return {
          slotId: p.id, studentIds: p.students, period: p.period, label: p.label, startsAt: p.starts_at, endsAt: p.ends_at, subject: p.subject, teacherId: p.teacher_id, teacherName: p.teacher_name,
          // An approver who does not mark attendance corrects a period once it is saved.
          mine: user.permissions.includes('attendance.mark') ? boss || p.teacher_id === user.id : boss && mine.length > 0, mayChange: change, markedBy: mine[0]?.marked_by ?? null, marks: Object.fromEntries(mine.map((m) => [m.student_id, m.status])),
        };
      }),
    };
  }

  /** Marks one period. A child missing from a period after being marked present for the day is the family's to know. */
  async putPeriod(t: TenantCtx, user: { id: string; name: string; permissions: readonly string[] }, body: PeriodMarksPut): Promise<PeriodRoll> {
    await this.markable(t, user.id, body.date);
    const roll = await this.periods(t, user, body.classId, body.date);
    // A split class has two lessons in a period: the one named, or the one these students are in.
    const inIt = (x: PeriodRoll['periods'][number]) => x.period === body.period && (body.slotId ? x.slotId === body.slotId : true);
    const p = roll.periods.find((x) => inIt(x) && body.marks.every((m) => x.studentIds.includes(m.studentId))) ?? roll.periods.find(inIt);
    if (!p) throw new ApiError('validation', 'The class has no lesson in that period that day.');
    if (!p.mine) throw forbidden(tx('{teacherName} marks this period.', { teacherName: p.teacherName }));
    if (body.marks.some((m) => !p.studentIds.includes(m.studentId))) throw new ApiError('validation', tx('One of those students is not in this lesson.'));
    const used = await this.settings.value<AttendanceMarkDef[]>(t, 'attendance.statuses', []);
    const unused = body.marks.find((m) => !usesMark(used, m.status));
    if (unused) throw new ApiError('validation', tx('The school does not use the mark “{p0}”.', { p0: unused.status }));
    if (!p.mayChange && body.marks.some((m) => p.marks[m.studentId] && p.marks[m.studentId] !== m.status)) throw savedRoll();
    const params: unknown[] = [body.classId, body.date, body.period, user.id];
    const tuples = body.marks.map((m) => { params.push(m.studentId, m.status); return `($1,$2,$3,$${params.length - 1},$${params.length},$4,now())`; });
    await t.pool.query(
      `insert into period_marks (class_id, date, period, student_id, status, marked_by, marked_at) values ${tuples.join(',')}
       on conflict (class_id, date, period, student_id) do update set status = excluded.status, marked_by = excluded.marked_by, marked_at = now()`, params);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'attendance.period', entity: 'class', entityId: body.classId, detail: { date: body.date, period: p.label, marks: body.marks.length } });
    const missing = body.marks.filter((m) => m.status === 'absent' && p.marks[m.studentId] !== 'absent'
      && PRESENT_MARKS.includes(markMeaning(used, roll.students.find((s) => s.studentId === m.studentId)?.day ?? '') ?? 'absent'));
    if (missing.length && body.date === schoolToday() && (await this.settings.value<boolean>(t, 'attendance.notifyParents', true))) {
      const g = await t.pool.query<{ phone: string | null; email: string | null; name: string }>(
        'select g.phone, g.email, s.name from students s join student_guardians sg on sg.student_id = s.id and sg.gets_messages join guardians g on g.id = sg.guardian_id where s.id = any($1)', [missing.map((m) => m.studentId)]);
      const status = () => tx('absent from {subject} ({period})', { subject: p.subject, period: p.label });
      await this.messenger.notify(t, 'attendance.absent', g.rows.filter((r) => r.phone || r.email).map((r) => ({ to: r.phone ?? '', email: r.email, vars: { student: r.name, status } })));
    }
    return this.periods(t, user, body.classId, body.date);
  }

  /** Percentage present for each of the last six school days, with the same weekday a week earlier for comparison. */
  async week(t: TenantCtx, count = 6, scope: string[] | null = null): Promise<AttendanceWeekPoint[]> {
    const { last, days } = await this.settings.openDays(t, count);
    const before = days.map((d) => addDays(d, -7));
    const { rows } = await t.pool.query<{ d: string; present: string; total: string }>(
      `select to_char(s.date,'YYYY-MM-DD') d, count(*) filter (where ${presentSql('m.status')}) present, count(*) total
       from attendance_sessions s join attendance_marks m on m.session_id = s.id where s.date = any($1::date[]) and ($2::text[] is null or s.class_id = any($2::text[])) group by s.date`, [[...days, ...before], scope]);
    const by = new Map(rows.map((r) => [r.d, { present: Number(r.present), total: Number(r.total) }]));
    const pct = (d: string) => { const x = by.get(d); return x && x.total ? Math.round((x.present / x.total) * 1000) / 10 : null; };
    return days.map((d, i) => {
      const x = by.get(d) ?? { present: 0, total: 0 };
      return { date: d, label: dayName(d, true), present: x.present, total: x.total, pct: pct(d), previousPct: pct(before[i]!), isToday: d === last };
    });
  }

  async unmarked(t: TenantCtx): Promise<{ id: string; name: string; teacherId: string | null }[]> {
    // The latest day the school was open: never a weekly off day or a holiday, when there is nothing to mark. With two
    // registers a day, the one of the moment (a class that marked the morning still owes the afternoon).
    const { last, part } = await this.owed(t);
    const { rows } = await t.pool.query<{ id: string; name: string; teacher: string | null }>(
      `select c.id, c.name, c.class_teacher_id teacher from classes c where not exists (select 1 from attendance_sessions a where a.class_id = c.id and a.date = $1 and a.part = $2)
       and exists (select 1 from students s where s.class_id = c.id and s.status = 'active') order by c.grade, c.section`, [last, part]);
    return rows.map((r) => ({ id: r.id, name: r.name, teacherId: r.teacher }));
  }

  /** The register owed now: the latest open day and, with two a day, the part of the moment. */
  private async owed(t: TenantCtx): Promise<{ last: string; part: RegisterPart }> {
    const { last } = await this.settings.openDays(t);
    return { last, part: (await this.partOf(t, undefined, last)).part };
  }

  /** When the class teachers were reminded about the register owed now (by a person or the morning job), so the dashboard keeps it done. */
  async remindedAt(t: TenantCtx): Promise<string | null> {
    const { last, part } = await this.owed(t);
    const { rows } = await t.pool.query<{ at: Date | null }>(
      "select max(at) at from audit_log where action = 'attendance.reminded' and at > now() - interval '3 days' and detail->>'date' = $1 and detail->>'part' = $2", [last, part]);
    return rows[0]?.at ? new Date(rows[0].at).toISOString() : null;
  }

  /**
   * Nudges whoever takes the roll of each class not marked yet: its class teacher, or where it has none, the teachers who may take it
   * (the ones who work with that class first; only where there are none, those who work with every class).
   */
  async remind(t: TenantCtx, user: { id: string; name: string }): Promise<{ sent: number; classes: string[] }> {
    const list = await this.unmarked(t);
    const { last, part } = await this.owed(t);
    const orphans = list.filter((c) => !c.teacherId).map((c) => c.id);
    const staff = await classStaff(t, orphans, 'attendance.mark');
    const instead = orphans.flatMap((c) => { const all = staff.filter((s) => s.class_id === c), near = all.filter((s) => !s.every); return near.length ? near : all; });
    const ids = [...new Set([...list.map((c) => c.teacherId).filter((x): x is string => !!x), ...instead.map((s) => s.id)])];
    const { rows } = await t.pool.query<{ phone: string | null; email: string | null; name: string }>("select phone, email, name from users where id = any($1) and status = 'active'", [ids]);
    await this.messenger.notify(t, 'attendance.reminder', rows.filter((r) => r.phone || r.email).map((r) => ({ to: r.phone ?? '', email: r.email, vars: { teacher: r.name.split(' ')[0]! } })));
    await this.audit.record(t, { actorId: user.id || null, actorName: user.name, action: 'attendance.reminded', entity: 'class', detail: { classes: list.map((c) => c.name).join(', '), date: last, part } });
    return { sent: rows.length, classes: list.map((c) => c.name) };
  }

}

/** Someone changing a roll that is already saved, where the school lets only an approver do that. */
const savedRoll = () => new ApiError('locked', tx('This roll is already saved. Someone who approves requests at your school can correct it.'));

/** A later run of today's reminder, at the school's own time. */
function enqueueAt(hubs: HubService, schoolId: string, at: Date): Promise<string | null> {
  return enqueueJob(hubs.hub.o.pool as never, 'attendance.remind', schoolId, { now: true }, at);
}

const schoolInstantToday = (hm: string) => schoolInstant(schoolToday(), hm);
