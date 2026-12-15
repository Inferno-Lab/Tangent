import { Body, Controller, Get, HttpCode, Inject, Injectable, Param, Post, Put, Query, Req, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import {
  AreasPut, CondonationAsk, HOMEWORK_MARKS, WaiverPut, areasFor, schoolToday, creditGpa, standing, fmtNumber, gradeIn, itemName, pctOfGrade, roundPct, structureFor, tx, yearResult,
  type AssessmentStructure, type AttendanceStanding, type ReportArea, type SubjectMarks, type YearResults, type YearStudent, presentSql, attendancePct, rankAmong } from '@tangent/contracts';
import { fileName, newId, xlsx } from '@tangent/db';
import { ApiError, ZodPipe, asXlsx, forbidden, notFound } from '@tangent/nest-kit';
import { CurrentUser, Require, RequireModule } from '../auth/guards.js';
import { Tenant, type AuthedUser, type TenantCtx } from '../tenancy/tenant.js';
import { ENV, type Env } from '../env.js';
import { DocumentsService } from './documents.service.js';
import type { DocLink } from './hooks.controller.js';
import { requestLanguage } from '@tangent/tenancy';
import { signLink } from '@tangent/integrations';
import { FamilyService } from './family.service.js';
import { sendPdf, type PdfLine } from './pdf.js';
import { AuditService, Messenger, SettingsService, announceApproval, mayTeach, maySee } from './support.js';
import { ApprovalsService } from './approvals.service.js';
import { keep } from './approval-text.js';

type User = { id: string; name: string };
/** A result as it went out: the student's line with the names it was made with, so a card prints the same years later. */
type Kept = YearStudent & { className: string; year: string; terms: YearResults['terms']; areaList: ReportArea[] };

import { outcomeName, outcomes } from './student-values.js';
export { outcomes };

/** The year's result by the school's own structure (assessment.ts): worked out live until it goes out, then kept as it was. */
@Injectable()
export class YearResultsService {
  constructor(private readonly settings: SettingsService, private readonly docs: DocumentsService, private readonly audit: AuditService, private readonly messenger: Messenger,
    approvals: ApprovalsService) {
    // A family's request to excuse low attendance: the yes lets the student sit the finals, as the office's own waiver does.
    approvals.effect('condonation', {
      done: 'Attendance excused',
      apply: async (client, r, decision, by) => {
        const p = r.payload as { studentId: string; yearId: string; reason: string };
        if (decision === 'approve') {
          await client.query(`insert into attendance_waivers (student_id, year_id, reason, by_name) values ($1,$2,$3,$4)
            on conflict (student_id, year_id) do update set reason = excluded.reason, by_name = excluded.by_name, created_at = now()`, [p.studentId, p.yearId, p.reason, by.name]);
        }
        if (decision === 'undo') await client.query('delete from attendance_waivers where student_id = $1 and year_id = $2', [p.studentId, p.yearId]);
      },
      tell: async (t, r, status) => {
        const p = r.payload as { studentId: string };
        const note = status === 'rejected' ? (await t.pool.query<{ n: string }>('select decision_note n from approvals where id = $1', [r.id])).rows[0]?.n ?? '' : '';
        if (status !== 'approved' && status !== 'rejected') return;
        const g = await t.pool.query<{ phone: string | null; email: string | null; name: string }>(
          `select g.phone, g.email, s.name from students s join student_guardians sg on sg.student_id = s.id and sg.gets_messages join guardians g on g.id = sg.guardian_id where s.id = $1`, [p.studentId]);
        await this.messenger.notify(t, status === 'approved' ? 'attendance.condoned' : 'attendance.notCondoned', g.rows.filter((x) => x.phone || x.email).map((x) => ({ to: x.phone ?? '', email: x.email, vars: { student: x.name, note } })));
      },
    });
  }

  /** A student's attendance this year by term, against the minimum to sit the finals, and where a family's request to excuse it stands. */
  async standing(t: TenantCtx, studentId: string): Promise<AttendanceStanding & { name: string; yearId: string }> {
    const s = (await t.pool.query<{ name: string; grade: number }>("select s.name, c.grade from students s join classes c on c.id = s.class_id where s.id = $1 and s.status = 'active'", [studentId])).rows[0];
    if (!s) throw notFound(tx('That student'));
    const y = await this.year(t);
    const counted = (from: string, to: string) => t.pool.query<{ n: string; here: string }>(
      `select count(*) n, count(*) filter (where ${presentSql('m.status')}) here from attendance_marks m join attendance_sessions x on x.id = m.session_id and x.date between $2 and $3 where m.student_id = $1`, [studentId, from, to]);
    const [terms, year, waiver, asked, list, cfg] = await Promise.all([
      t.pool.query<{ name: string; starts_on: string; ends_on: string }>('select name, starts_on::text, ends_on::text from terms where year_id = $1 order by starts_on', [y.id]),
      counted(y.starts_on, y.ends_on),
      t.pool.query('select 1 from attendance_waivers where student_id = $1 and year_id = $2', [studentId, y.id]),
      t.pool.query<{ status: 'pending' | 'approved' | 'rejected'; note: string | null }>(
        "select status, decision_note note from approvals where kind = 'condonation' and subject_ref = $1 and payload->>'studentId' = $2 and status in ('pending','approved','rejected') order by created_at desc limit 1", [y.id, studentId]),
      this.settings.value<AssessmentStructure[]>(t, 'exams.structures', []),
      this.settings.effective(t),
    ]);
    const byTerm = await Promise.all(terms.rows.map(async (x) => { const r = (await counted(x.starts_on, x.ends_on)).rows[0]!; return { name: x.name, workingDays: Number(r.n), present: Number(r.here) }; }));
    const n = Number(year.rows[0]!.n), here = Number(year.rows[0]!.here);
    const pct = n ? attendancePct(here, n) : null;
    const minPct = structureFor(list, s.grade)?.minAttendancePct ?? 0;
    const short = pct !== null && pct < minPct, excused = waiver.rows.length > 0;
    const last = asked.rows[0];
    const request = last ? { status: last.status, note: last.status === 'rejected' ? last.note ?? '' : '' } : null;
    return { name: s.name, yearId: y.id, terms: byTerm, workingDays: n, present: here, pct, minPct, short, excused, request,
      canAsk: cfg.features.includes('attendance.condonation') && short && !excused && last?.status !== 'pending' && last?.status !== 'approved' };
  }

  /** A family asks the school to excuse attendance below the minimum, with why; it goes to the school's steps in Approvals. */
  async askCondonation(t: TenantCtx, by: User, body: CondonationAsk): Promise<AttendanceStanding> {
    const st = await this.standing(t, body.studentId);
    if (!st.short) throw new ApiError('conflict', tx('{name}’s attendance is not below the school’s minimum.', { name: st.name }));
    if (st.excused) throw new ApiError('conflict', tx('The school has already excused {name}’s attendance.', { name: st.name }));
    if (st.request?.status === 'pending') throw new ApiError('conflict', tx('A request to excuse {name}’s attendance is already waiting.', { name: st.name }));
    const id = newId('apr');
    await t.pool.query("insert into approvals (id, kind, title, subtitle, requester_name, requested_by, subject_ref, payload) values ($1,'condonation',$2,$3,$4,$5,$6,$7)",
      [id, keep('condonation', { name: st.name, pct: String(st.pct) }), keep('condonationWhy', { min: String(st.minPct), reason: body.reason }), by.name, by.id, st.yearId,
        JSON.stringify({ studentId: body.studentId, yearId: st.yearId, reason: body.reason })]);
    await announceApproval(t, id);
    await this.audit.record(t, { actorId: by.id, actorName: by.name, action: 'attendance.condonation_asked', entity: 'student', entityId: body.studentId, detail: { pct: st.pct } });
    const { name: _n, yearId: _y, ...out } = await this.standing(t, body.studentId);
    return out;
  }

  private async year(t: TenantCtx): Promise<{ id: string; label: string; starts_on: string; ends_on: string }> {
    const y = (await t.pool.query<{ id: string; label: string; starts_on: string; ends_on: string }>('select id, label, starts_on::text, ends_on::text from academic_years where current limit 1')).rows[0];
    if (!y) throw new ApiError('conflict', tx('Add the school year first, in Academic year.'));
    return y;
  }

  async ofClass(t: TenantCtx, classId: string): Promise<YearResults> {
    const cls = (await t.pool.query<{ id: string; name: string; grade: number }>('select id, name, grade from classes where id = $1', [classId])).rows[0];
    if (!cls) throw notFound(tx('That class'));
    const y = await this.year(t);
    const list = await this.settings.value<AssessmentStructure[]>(t, 'exams.structures', []);
    const rules = structureFor(list, cls.grade);
    // Ranked as each exam is: within the class, or across every class of the year group.
    const wide = (await this.settings.value<string>(t, 'results.rankWithin', 'class')) === 'year';
    const ids = wide ? (await t.pool.query<{ id: string }>('select c.id from classes c where c.grade = $1 and c.year_id is not distinct from (select year_id from classes where id = $2)', [cls.grade, classId])).rows.map((r) => r.id) : [classId];
    const rows = (await Promise.all(ids.map(async (id) => (await this.work(t, id, cls.grade, y, list)).map((s) => ({ id, s }))))).flat();
    const pcts = rows.flatMap((r) => (r.s.pct === null ? [] : [r.s.pct]));
    const students = rows.filter((r) => r.id === classId).map(({ s }) => ({ ...s, rank: s.pct === null ? null : rankAmong(pcts, s.pct) }));
    const [terms, out] = await Promise.all([
      t.pool.query<{ id: string; name: string }>('select id, name from terms where year_id = $1 order by starts_on', [y.id]),
      t.pool.query<{ at: Date | null }>('select min(released_at) at from year_results where class_id = $1 and year_id = $2', [classId, y.id]),
    ]);
    return {
      classId, className: cls.name, year: y.label, structured: students.some((s) => s.subjects.length > 0), minAttendancePct: rules?.minAttendancePct ?? 0,
      terms: terms.rows, areas: (await this.settings.effective(t)).features.includes('exams.hpc') ? areasFor(await this.settings.value<ReportArea[]>(t, 'results.areas', []), cls.grade) : [], releasedAt: out.rows[0]?.at?.toISOString() ?? null, students,
    };
  }

  private async work(t: TenantCtx, classId: string, grade: number, y: { id: string; starts_on: string; ends_on: string }, list: AssessmentStructure[]): Promise<YearStudent[]> {
    const [studs, takes, marks, days, areas, waivers, grading, terms] = await Promise.all([
      t.pool.query<{ id: string; name: string; roll_no: string }>("select id, name, roll_no from students where class_id = $1 and status = 'active' order by roll_no, name", [classId]),
      t.pool.query<{ student_id: string; subject_id: string; name: string; kind: string; credits: string | null }>(
        `select st.student_id, ct.subject_id, s.name, ct.kind, ct.credits from class_takes ct join subjects s on s.id = ct.subject_id
           join student_takes st on st.subject_id = ct.subject_id join students x on x.id = st.student_id and x.class_id = ct.class_id and x.status = 'active'
         where ct.class_id = $1 and ct.examined order by s.name`, [classId]),
      // Every published mark of the year, in whichever class it was earned: a student who changed class keeps theirs.
      t.pool.query<{ student_id: string; subject_id: string; kind: string; on: string; score: string | null; absent: boolean; grade: string | null; max: number }>(
        `select m.student_id, m.subject_id, e.kind, coalesce(x.on_date, e.starts_on)::text "on", m.score, m.absent, m.grade, x.max_marks max from exam_marks m
           join exams e on e.id = m.exam_id and e.status = 'published' and e.starts_on between $2 and $3 join exam_subjects x on x.exam_id = m.exam_id and x.subject_id = m.subject_id
           join students s on s.id = m.student_id where s.class_id = $1`, [classId, y.starts_on, y.ends_on]),
      t.pool.query<{ student_id: string; n: string; here: string }>(
        `select m.student_id, count(*) n, count(*) filter (where ${presentSql('m.status')}) here from attendance_marks m join attendance_sessions x on x.id = m.session_id and x.date between $2 and $3
           join students s on s.id = m.student_id where s.class_id = $1 group by 1`, [classId, y.starts_on, y.ends_on]),
      t.pool.query<{ student_id: string; term_id: string | null; area: string; value: string }>('select a.student_id, a.term_id, a.area, a.value from student_areas a join students s on s.id = a.student_id where s.class_id = $1 and a.year_id = $2', [classId, y.id]),
      t.pool.query<{ student_id: string; reason: string }>('select w.student_id, w.reason from attendance_waivers w join students s on s.id = w.student_id where s.class_id = $1 and w.year_id = $2', [classId, y.id]),
      this.settings.grading(t, { grade }),
      t.pool.query<{ id: string; starts_on: string; ends_on: string }>('select id, starts_on::text, ends_on::text from terms where year_id = $1 order by starts_on', [y.id]),
    ]);
    // Marked homework counts where a part names it (a notebook mark): each piece as a percentage, work not handed in by its due day as nothing.
    const homework = list.some((st) => st.parts.some((p) => p.kinds.includes(HOMEWORK_MARKS))) ? (await t.pool.query<{ student_id: string; subject_id: string; on: string; score: number | null; max: number }>(
      `select sub.student_id, h.subject_id, h.due_on::text "on", sub.score, h.max_marks max from homework h join homework_submissions sub on sub.homework_id = h.id
         join students s on s.id = sub.student_id and s.class_id = $1
       where h.status = 'set' and h.graded and h.due_on between $2 and $3 and (sub.score is not null or (sub.handed_at is null and h.due_on < $4))`,
      [classId, y.starts_on, y.ends_on, schoolToday()])).rows : [];
    const mode = await this.settings.value<'nearest' | 'up' | 'down'>(t, 'results.rounding', 'nearest');
    const decimals = await this.settings.value<number>(t, 'results.decimals', 0);
    const rules = structureFor(list, grade);
    const min = rules?.minAttendancePct ?? 0;
    return studs.rows.map((s): YearStudent => {
      const subjects = takes.rows.filter((x) => x.student_id === s.id).map((x): SubjectMarks => ({
        subjectId: x.subject_id, name: x.name, kind: x.kind, credits: x.credits === null ? null : Number(x.credits),
        marks: marks.rows.filter((m) => m.student_id === s.id && m.subject_id === x.subject_id).map((m) => ({
          kind: m.kind, on: m.on, absent: m.absent, pct: m.grade ? pctOfGrade(grading.schemeOf(x.subject_id), m.grade) ?? 0 : (Number(m.score ?? 0) / m.max) * 100,
        })).concat(homework.filter((h) => h.student_id === s.id && h.subject_id === x.subject_id).map((h) => ({
          kind: HOMEWORK_MARKS, on: h.on, absent: h.score === null, pct: ((h.score ?? 0) / h.max) * 100,
        }))),
      }));
      const r = yearResult(list, grade, subjects, mode, decimals);
      // Each term from its own marks, by the same structure.
      const termPcts = Object.fromEntries(terms.rows.map((x) => [x.id, standing(list, grade, subjects.map((s) => ({ ...s, marks: s.marks.filter((m) => m.on >= x.starts_on && m.on <= x.ends_on) })), mode, decimals)]));
      const graded = r.subjects.map((x) => { const g = x.pct === null ? null : gradeIn(grading.schemeOf(x.subjectId), roundPct(((x.total! + x.grace) / x.max) * 100, mode, decimals)); return { ...x, grade: g?.grade ?? '', points: g?.points ?? null }; });
      const d = days.rows.find((x) => x.student_id === s.id);
      // To one decimal, so 74.6% is short of a 75% minimum.
      const attendance = d ? attendancePct(Number(d.here), Number(d.n)) : null;
      const own: YearStudent['areas'] = {};
      for (const a of areas.rows.filter((x) => x.student_id === s.id && x.area)) (own[a.term_id ?? ''] ??= {})[a.area] = a.value;
      return {
        studentId: s.id, name: s.name, rollNo: s.roll_no, subjects: graded, pct: r.pct, grade: r.pct === null ? '' : grading.grade(r.pct), gpa: creditGpa(graded), rank: null, outcome: r.outcome,
        termPcts, outcomeWord: (r.outcome !== 'incomplete' && rules?.words?.[r.outcome]) || '', outcomeName: outcomeName(r.outcome, r.outcome !== 'incomplete' ? rules?.words?.[r.outcome] : ''),
        attendancePct: attendance, short: attendance !== null && attendance < min, waiver: waivers.rows.find((x) => x.student_id === s.id)?.reason ?? null,
        remark: areas.rows.find((x) => x.student_id === s.id && !x.area)?.value ?? '', areas: own,
      };
    });
  }

  /** Ratings of the areas beside the marks, and the year's remark (area ''); an empty value takes one back. */
  async rate(t: TenantCtx, user: AuthedUser, body: AreasPut): Promise<YearResults> {
    await mayTeach(t, user, body.classId);
    const now = await this.ofClass(t, body.classId);
    if (now.releasedAt) throw new ApiError('locked', tx('The year’s results are out. Take them back to change them.'));
    const y = await this.year(t);
    if (body.termId && !now.terms.some((x) => x.id === body.termId)) throw new ApiError('validation', tx('Choose a term of this year.'), { fields: { termId: tx('Choose a term.') } });
    const students = new Set(now.students.map((s) => s.studentId));
    for (const r of body.ratings) {
      if (!students.has(r.studentId)) throw new ApiError('validation', tx('One of those students is not in this class.'));
      const area = now.areas.find((a) => a.key === r.area);
      if (r.area && !area) throw new ApiError('validation', tx('One of those areas is not rated in this class.'));
      if (area?.scale.length && r.value && !area.scale.includes(r.value)) throw new ApiError('validation', tx('Choose one of the ratings for {area}.', { area: itemName(area) }));
    }
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      for (const r of body.ratings) {
        // The year's remark belongs to no term.
        const term = r.area ? body.termId : null;
        await client.query("delete from student_areas where student_id = $1 and year_id = $2 and coalesce(term_id, '') = coalesce($3, '') and area = $4", [r.studentId, y.id, term, r.area]);
        if (r.value) await client.query('insert into student_areas (id, student_id, year_id, term_id, area, value, by_name) values ($1,$2,$3,$4,$5,$6,$7)', [newId('are'), r.studentId, y.id, term, r.area, r.value, user.name]);
      }
      await client.query('commit');
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'result.rated', entity: 'class', entityId: body.classId, detail: { entries: body.ratings.length } });
    return this.ofClass(t, body.classId);
  }

  /** Lets a student below the school's attendance sit the finals, with why; an empty reason takes it back. */
  async waive(t: TenantCtx, user: User, body: WaiverPut): Promise<YearResults> {
    const classId = (await t.pool.query<{ class_id: string | null }>("select class_id from students where id = $1 and status = 'active'", [body.studentId])).rows[0]?.class_id;
    if (!classId) throw notFound(tx('That student'));
    const y = await this.year(t);
    if (body.reason) {
      await t.pool.query(`insert into attendance_waivers (student_id, year_id, reason, by_name) values ($1,$2,$3,$4)
        on conflict (student_id, year_id) do update set reason = excluded.reason, by_name = excluded.by_name, created_at = now()`, [body.studentId, y.id, body.reason, user.name]);
    } else await t.pool.query('delete from attendance_waivers where student_id = $1 and year_id = $2', [body.studentId, y.id]);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'result.waived', entity: 'student', entityId: body.studentId, detail: { reason: body.reason } });
    return this.ofClass(t, classId);
  }

  /** Sends the year's results to the families of a class, kept as they are now. */
  async release(t: TenantCtx, user: User, classId: string): Promise<{ families: number; results: YearResults }> {
    const r = await this.ofClass(t, classId);
    if (!r.structured) throw new ApiError('conflict', tx('Say how the year’s result is made first, in Settings.'));
    if (!r.students.length) throw new ApiError('conflict', tx('This class has no students.'));
    const open = r.students.filter((s) => s.outcome === 'incomplete');
    if (open.length) throw new ApiError('conflict', tx('{n, plural, one {# student has} other {# students have}} subjects without all their marks: {names}. Enter and publish those exams first.', { n: open.length, names: open.slice(0, 3).map((s) => s.name).join(', ') }));
    const y = await this.year(t);
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      for (const s of r.students) {
        const kept: Kept = { ...s, className: r.className, year: r.year, terms: r.terms, areaList: r.areas };
        await client.query(`insert into year_results (student_id, year_id, class_id, result, outcome, by_name) values ($1,$2,$3,$4,$5,$6)
          on conflict (student_id, year_id) do update set class_id = excluded.class_id, result = excluded.result, outcome = excluded.outcome, released_at = now(), by_name = excluded.by_name`,
        [s.studentId, y.id, classId, JSON.stringify(kept), s.outcome, user.name]);
      }
      await client.query('commit');
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    const g = await t.pool.query<{ phone: string | null; email: string | null; name: string }>(
      `select g.phone, g.email, s.name from students s join student_guardians sg on sg.student_id = s.id and sg.gets_messages join guardians g on g.id = sg.guardian_id where s.class_id = $1 and s.status = 'active'`, [classId]);
    const families = await this.messenger.notify(t, 'exam.results', g.rows.filter((x) => x.phone || x.email).map((x) => ({ to: x.phone ?? '', email: x.email, vars: { student: x.name, exam: () => tx('The year’s result'), note: '' } })));
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'result.released', entity: 'class', entityId: classId, detail: { class: r.className } });
    return { families, results: await this.ofClass(t, classId) };
  }

  /** Takes a class's results back to correct them: families no longer see them until they go out again. */
  async takeBack(t: TenantCtx, user: User, classId: string): Promise<YearResults> {
    const y = await this.year(t);
    const gone = await t.pool.query('delete from year_results where class_id = $1 and year_id = $2', [classId, y.id]);
    if (!gone.rowCount) throw new ApiError('conflict', tx('These results are not out.'));
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'result.takenBack', entity: 'class', entityId: classId, detail: {} });
    return this.ofClass(t, classId);
  }

  /** What went out for one student, each year, newest first. */
  async released(t: TenantCtx, studentId: string): Promise<(Kept & { yearId: string })[]> {
    return (await t.pool.query<{ year_id: string; result: Kept }>('select r.year_id, r.result from year_results r join academic_years y on y.id = r.year_id where r.student_id = $1 order by y.starts_on desc', [studentId]))
      .rows.map((r) => ({ ...r.result, outcomeName: outcomeName(r.result.outcome, r.result.outcomeWord), yearId: r.year_id }));
  }

  /** Report cards of a class (or one student) in one file, each starting a page: as they went out, or as they stand for the office. */
  async cards(t: TenantCtx, classId: string, studentId?: string): Promise<{ name: string; data: Buffer }> {
    const r = await this.ofClass(t, classId);
    const out = new Map(r.releasedAt ? (await t.pool.query<{ student_id: string; result: Kept }>('select student_id, result from year_results where class_id = $1 and year_id = $2', [classId, (await this.year(t)).id])).rows.map((x) => [x.student_id, x.result]) : []);
    const some = r.students.filter((s) => !studentId || s.studentId === studentId);
    if (!some.length) throw notFound(tx('That report card'));
    return this.print(t, some.map((s) => out.get(s.studentId) ?? { ...s, className: r.className, year: r.year, terms: r.terms, areaList: r.areas }), studentId ? some[0]!.name : r.className);
  }

  /** One released year of a student, for the link the app opens. */
  async card(t: TenantCtx, studentId: string, yearId: string): Promise<{ name: string; data: Buffer }> {
    const r = (await this.released(t, studentId)).find((x) => x.yearId === yearId);
    if (!r) throw notFound(tx('That report card'));
    const rank = await this.settings.value<boolean>(t, 'results.showRank', false);
    return this.print(t, [{ ...r, rank: rank ? r.rank : null }], `${r.name}-${r.year}`);
  }

  /** The class on one sheet, as a spreadsheet: every subject, the whole, attendance and who may not sit the finals. */
  async sheet(t: TenantCtx, classId: string): Promise<{ name: string; data: Buffer }> {
    const r = await this.ofClass(t, classId);
    const subjects = [...new Map(r.students.flatMap((s) => s.subjects.map((x) => [x.subjectId, x.name] as const)))];
    const head = [tx('Roll'), tx('Student'), ...subjects.flatMap(([, name]) => [name, tx('Grade')]), ...(r.terms.length > 1 ? r.terms.map((x) => tx('{term}, %', { term: x.name })) : []), tx('Result, %'), tx('Grade'), tx('GPA'), tx('Rank'), tx('Attendance, %'), tx('What follows')];
    const rows = r.students.map((s) => [s.rollNo, s.name, ...subjects.flatMap(([id]) => { const x = s.subjects.find((y) => y.subjectId === id); return [x?.total == null ? '' : x.total + x.grace, x?.grade ?? '']; }),
      ...(r.terms.length > 1 ? r.terms.map((x) => s.termPcts?.[x.id]?.pct ?? '') : []), s.pct ?? '', s.grade, s.gpa ?? '', s.rank ?? '', s.attendancePct ?? '', [outcomeName(s.outcome, s.outcomeWord), s.short && (s.waiver ? tx('may sit the finals: {reason}', { reason: s.waiver }) : tx('attendance too low for the finals'))].filter(Boolean).join(', ')]);
    return { name: fileName(tx('The year’s result'), r.className, r.year), data: xlsx([{ name: r.className, title: `${tx('The year’s result')} · ${r.className}`, notes: [r.year], rows: [head, ...rows] }], await this.settings.look(t)) };
  }

  async print(t: TenantCtx, list: Kept[], name: string): Promise<{ name: string; data: Buffer }> {
    const show = new Set(await this.settings.value<string[]>(t, 'results.card', []));
    const info = new Map((await t.pool.query<{ id: string; admission_no: string }>('select id, admission_no from students where id = any($1)', [list.map((s) => s.studentId)])).rows.map((s) => [s.id, s.admission_no]));
    const school = String((await this.settings.doc(t)).values['school.name'] ?? t.info.name);
    const pages = list.map((s) => {
      const items: PdfLine[] = [{ as: 'th', text: tx('Subject'), right: tx('Marks · grade'), bold: true }];
      for (const x of s.subjects) {
        items.push({ as: 'row', text: x.name, right: x.total === null ? tx('Not complete yet') : `${fmtNumber(x.total + x.grace)} / ${fmtNumber(x.max)} · ${x.grade}${x.grace ? ` · ${tx('{n} added', { n: fmtNumber(x.grace) })}` : ''}${x.pass ? '' : ` · ${tx('not passed')}`}` });
        if (show.has('parts') && x.parts.length > 1) items.push({ as: 'row', size: 9, text: x.parts.map((p) => `${p.name}: ${p.got === null ? '–' : fmtNumber(p.got)} / ${fmtNumber(p.max)}`).join(' · ') });
      }
      // Term by term, a column each: each subject's standing then, and the whole.
      if (show.has('terms') && s.termPcts && s.terms.length > 1) {
        const at = (x: { pct: number | null } | number | null | undefined) => { const v = typeof x === 'object' && x !== null ? x.pct : x; return v == null ? '–' : `${fmtNumber(v)}%`; };
        items.push({ as: 'th', text: tx('Term by term'), right: s.terms.map((x) => x.name).join(' · '), bold: true });
        for (const x of s.subjects) items.push({ as: 'row', text: x.name, right: s.terms.map((y) => at(s.termPcts![y.id]?.subjects[x.subjectId])).join(' · ') });
        items.push({ as: 'row', bold: true, text: tx('The whole'), right: s.terms.map((y) => at(s.termPcts![y.id])).join(' · ') });
      }
      if (show.has('areas')) {
        for (const group of [...new Set(s.areaList.map((a) => a.group))]) {
          const terms = s.terms.filter((x) => s.areas[x.id]).length ? s.terms.filter((x) => s.areas[x.id]) : [{ id: '', name: '' }];
          const rated = s.areaList.filter((a) => a.group === group && terms.some((x) => s.areas[x.id]?.[a.key]));
          if (!rated.length) continue;
          items.push({ as: 'th', text: group || tx('Beside the marks'), right: terms.map((x) => x.name).join(' · '), bold: true });
          for (const a of rated) {
            if (a.scale.length) items.push({ as: 'row', text: itemName(a), right: terms.map((x) => s.areas[x.id]?.[a.key] ?? '–').join(' · ') });
            else for (const x of terms) if (s.areas[x.id]?.[a.key]) items.push({ as: 'row', text: `${itemName(a)}${x.name ? ` (${x.name})` : ''}: ${s.areas[x.id]![a.key]}` });
          }
        }
      }
      if (show.has('attendance') && s.attendancePct !== null) items.push({ as: 'row', text: tx('Attendance'), right: `${s.attendancePct}%` });
      const fill = {
        school, student: s.name, class: s.className, admissionNo: info.get(s.studentId) ?? '', rollNo: s.rollNo || '-', exam: s.year, percent: s.pct === null ? '–' : fmtNumber(s.pct), grade: s.grade,
        gpa: s.gpa === null ? '' : fmtNumber(s.gpa), result: show.has('outcome') ? outcomeName(s.outcome, s.outcomeWord) : s.outcome === 'passed' || s.outcome === 'grace' ? tx('Passed') : tx('Needs support'), rank: s.rank === null ? '' : String(s.rank), classSize: String(list.length),
        remark: show.has('remark') ? s.remark : '',
      };
      return { fill, items, student: s.studentId };
    });
    return { name: `${name.replace(/[^\p{L}\p{N}-]+/gu, '_')}.pdf`, ...(await this.docs.renderAll(t, 'reportCard', pages)) };
  }
}

/** A teacher rates their class's areas (co-scholastic, personal qualities) and writes each child's remark from the app. */
@Controller('v1/f/classes/:classId/report-areas')
@RequireModule('exams.reportCards')
export class TeacherAreasController {
  constructor(private readonly results: YearResultsService) {}

  @Get()
  async get(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('classId') classId: string): Promise<AreasView> {
    if (!u.permissions.includes('exams.write')) throw forbidden(tx('You are not allowed to enter marks.'));
    await mayTeach(t, u, classId);
    return areasView(await this.results.ofClass(t, classId));
  }

  @Put()
  async put(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('classId') classId: string, @Body(new ZodPipe(AreasPut.omit({ classId: true }))) b: Omit<AreasPut, 'classId'>): Promise<AreasView> {
    if (!u.permissions.includes('exams.write')) throw forbidden(tx('You are not allowed to enter marks.'));
    return areasView(await this.results.rate(t, u, { ...b, classId }));
  }
}
/** What the app needs to rate a class: its terms, the areas in the reader's language, and each child's ratings and remark. */
type AreasView = { className: string; terms: { id: string; name: string }[]; areas: { key: string; name: string; group: string; scale: string[] }[]; releasedAt: string | null;
  students: { studentId: string; name: string; rollNo: string; remark: string; areas: Record<string, Record<string, string>> }[] };
const areasView = (r: YearResults): AreasView => ({
  className: r.className, terms: r.terms, releasedAt: r.releasedAt,
  areas: r.areas.map((a) => ({ key: a.key, name: itemName(a), group: a.group, scale: a.scale })),
  students: r.students.map((s) => ({ studentId: s.studentId, name: s.name, rollNo: s.rollNo, remark: s.remark, areas: s.areas })),
});

@Controller('v1/results/year')
@RequireModule('exams.reportCards')
export class YearResultsController {
  constructor(private readonly results: YearResultsService) {}

  @Get() @Require('exams.read')
  async ofClass(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query('classId') classId: string): Promise<YearResults> {
    await maySee(t, u, classId);
    return this.results.ofClass(t, classId);
  }

  @Put('areas') @Require('exams.write')
  rate(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(AreasPut)) b: AreasPut): Promise<YearResults> {
    return this.results.rate(t, u, b);
  }

  @Put('waivers') @Require('exams.publish')
  waive(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(WaiverPut)) b: WaiverPut): Promise<YearResults> {
    return this.results.waive(t, u, b);
  }

  @Post(':classId/release') @Require('exams.publish') @HttpCode(200)
  release(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('classId') classId: string) {
    return this.results.release(t, u, classId);
  }

  @Post(':classId/take-back') @Require('exams.publish') @HttpCode(200)
  takeBack(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('classId') classId: string): Promise<YearResults> {
    return this.results.takeBack(t, u, classId);
  }

  @Get(':classId/sheet') @Require('exams.read')
  async sheet(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('classId') classId: string, @Res({ passthrough: true }) reply: FastifyReply): Promise<Buffer> {
    await maySee(t, u, classId);
    const s = await this.results.sheet(t, classId);
    asXlsx(reply, s.name);
    return s.data;
  }

  @Get(':classId/cards') @Require('exams.read')
  async cards(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('classId') classId: string, @Query('studentId') studentId: string | undefined, @Res() reply: FastifyReply): Promise<void> {
    await maySee(t, u, classId);
    sendPdf(reply, await this.results.cards(t, classId, studentId));
  }
}

/** A child's attendance against the minimum to sit the finals, and the family's request to excuse it. */
@Controller('v1/f/attendance/standing')
export class FamilyStandingController {
  constructor(private readonly results: YearResultsService, private readonly family: FamilyService) {}

  @Get() @RequireModule('attendance')
  async get(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query('studentId') studentId: string): Promise<AttendanceStanding> {
    await this.family.mayStudent(await this.family.who(t, u), studentId, t);
    const { name: _n, yearId: _y, ...out } = await this.results.standing(t, studentId);
    return out;
  }

  @Post() @RequireModule('attendance.condonation') @HttpCode(200)
  async ask(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(CondonationAsk)) b: CondonationAsk): Promise<AttendanceStanding> {
    const w = await this.family.who(t, u);
    if (w.kind !== 'guardian') throw forbidden(tx('A parent asks this from their own account.'));
    await this.family.mayStudent(w, b.studentId, t);
    return this.results.askCondonation(t, { id: w.id, name: w.name }, b);
  }
}

@Controller('v1/f/results/year')
@RequireModule('exams.reportCards')
export class FamilyYearResultsController {
  constructor(private readonly results: YearResultsService, private readonly family: FamilyService, private readonly settings: SettingsService, @Inject(ENV) private readonly env: Env) {}

  /** A child's years as they went out (the student's own, or their family's). */
  @Get()
  async mine(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query('studentId') studentId: string) {
    await this.family.mayStudent(await this.family.who(t, u), studentId, t);
    const [all, rank] = await Promise.all([this.results.released(t, studentId), this.settings.value<boolean>(t, 'results.showRank', false)]);
    // Why a student was let sit with less attendance stays with the school.
    return all.map(({ waiver: _w, short: _s, ...r }) => ({ ...r, rank: rank ? r.rank : null, outcomeName: outcomeName(r.outcome, r.outcomeWord), areaList: r.areaList.map((a) => ({ ...a, name: itemName(a) })) }));
  }

  /** A ten-minute link to a year's card, opened outside the app. */
  @Post(':yearId/link') @HttpCode(200)
  async link(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('yearId') yearId: string, @Query('studentId') studentId: string, @Req() req: { headers: Record<string, string | string[] | undefined> }): Promise<{ url: string }> {
    await this.family.mayStudent(await this.family.who(t, u), studentId, t);
    if (!(await this.results.released(t, studentId)).some((r) => r.yearId === yearId)) throw notFound(tx('That report card'));
    const token = signLink(this.env.SECRETS_KEY, { p: 'doc', slug: t.info.slug, kind: 'yearCard', id: studentId, exam: yearId, kids: [studentId], lang: requestLanguage(req.headers['accept-language']) } satisfies DocLink, 600);
    return { url: `${this.env.API_BASE_URL.replace(/\/$/, '')}/hooks/doc/${token}` };
  }
}
