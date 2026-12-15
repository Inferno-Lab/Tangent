import { Injectable, type OnModuleInit } from '@nestjs/common';
import { newId } from '@tangent/db';
import {
  schoolToday, schoolZone, gpaOf, roundPct, gradeIn, gradesOf, pctOfGrade, type ExamRemarksPut,
  type ExamCreate, type ExamMarksPut, type ExamMarksView, type ExamResults, type ExamRow, type HomeworkBreak, type HomeworkDayLoad, type HomeworkCreate, type HomeworkDetail, type HomeworkMarks, type HomeworkRow, fmtDate, fmtMoney, tx, rankAmong } from '@tangent/contracts';
import { ApiError, forbidden, notFound } from '@tangent/nest-kit';
import type { TenantCtx } from '../tenancy/tenant.js';
import { AuditService, Messenger, SettingsService, announceApproval, mayTeach, mustTake, ownSubjects } from './support.js';
import { ownHead } from './billing.js';
import { ApprovalsService } from './approvals.service.js';
import { keep } from './approval-text.js';
import { claimFiles } from './files.service.js';

type User = { id: string; name: string; permissions: readonly string[] };
/** The papers of these exams a student of the class does not sit: an option they did not choose (a mark already given counts as sat). */
const SKIPS = `select x.exam_id, k.student_id, k.subject_id from exam_subjects x join exams e on e.id = x.exam_id join students s on s.class_id = e.class_id and s.status = 'active'
  join student_skips k on k.student_id = s.id and k.subject_id = x.subject_id
  where x.exam_id = any($1) and not exists (select 1 from exam_marks m where m.exam_id = x.exam_id and m.student_id = s.id and m.subject_id = x.subject_id)`;
/** Homework and exams: setting them, recording hand-ins and marks, and turning marks into results. */
@Injectable()
export class LearningService implements OnModuleInit {
  constructor(
    private readonly audit: AuditService,
    private readonly messenger: Messenger,
    private readonly settings: SettingsService,
    private readonly approvals: ApprovalsService,
  ) {}

  onModuleInit(): void {
    // Results the school checks before they go out (approvals.results): the last step's yes sends them.
    this.approvals.effect('results', {
      done: 'Results sent to families',
      check: async (t, r, decision) => {
        // Families were told; results that went out are reopened from Exams, with a reason.
        if (decision === 'undo' && (r as { status?: string }).status === 'approved') throw new ApiError('conflict', tx('These results went out to families. Reopen them under Exams, saying why.'));
        if (decision === 'approve') await this.publishable(t, String(r.payload.examId ?? ''));
      },
      apply: async (client, r, decision, _by, t) => { if (decision === 'approve') await this.publishIn(client, await this.results(t, String(r.payload.examId ?? ''))); },
      tell: async (t, r, status) => { if (status === 'approved') await this.tellPublished(t, await this.results(t, String(r.payload.examId ?? ''))); },
    });
    // A family's recheck of one subject: its fee paid first where the school charges one; the yes opens that one mark.
    this.approvals.effect('recheck', {
      done: 'Recheck accepted',
      check: async (t, r, decision) => {
        const p = r.payload as unknown as Recheck;
        if (decision === 'undo' && p.done) throw new ApiError('conflict', tx('This recheck is done: the family has the corrected mark.'));
        if (decision !== 'approve' || !p.invoiceId) return;
        const due = Number((await t.pool.query<{ n: string }>('select invoice_owed(i) n from fee_invoices i where i.id = $1', [p.invoiceId])).rows[0]?.n ?? 0);
        if (due > 0) throw new ApiError('conflict', tx('The fee for this recheck ({amount}) is not paid yet.', { amount: fmtMoney(due) }));
      },
      apply: async (client, r, decision) => {
        const p = r.payload as unknown as Recheck;
        // Declined: its fee goes while nothing was paid on it, nor begun online.
        if (decision === 'reject' && p.invoiceId) await client.query(UNPAID_GOES, [p.invoiceId]);
      },
      tell: async (t, r, status) => {
        const p = r.payload as unknown as Recheck;
        if (status === 'approved') await this.tellRecheck(t, p, 'exam.recheck', {});
        // Declined: told with the reason the decider gave.
        if (status === 'rejected') await this.tellRecheck(t, p, 'exam.recheckDeclined', { note: (await t.pool.query<{ n: string }>('select decision_note n from approvals where id = $1', [r.id])).rows[0]?.n ?? '' });
      },
    });
  }

  /**
   * A family asks for one subject's marks to be checked again, within the days the school allows after the results went out
   * (exams.recheckDays), once for each subject, and billed where the school charges for it (exams.recheckFee).
   */
  async askRecheck(t: TenantCtx, by: { id: string; name: string }, examId: string, studentId: string, subjectId: string, reason: string, kind: 'verify' | 'reevaluate' = 'verify'): Promise<{ status: 'pending' }> {
    const days = await this.settings.value<number>(t, 'exams.recheckDays', 0);
    if (!days) throw forbidden(tx('The school does not take rechecks in the app.'));
    const again = kind === 'reevaluate';
    if (again && !(await this.settings.value<boolean>(t, 'exams.reevaluation', false))) throw forbidden(tx('The school does not mark papers again on request.'));
    const e = (await t.pool.query<{ name: string; open: boolean }>("select name, status = 'published' and published_at > now() - make_interval(days => $2) open from exams where id = $1", [examId, days])).rows[0];
    if (!e) throw notFound('That exam');
    if (!e.open) throw new ApiError('conflict', tx('Rechecks close {days, plural, one {# day} other {# days}} after the results go out.', { days }));
    const m = (await t.pool.query<{ student: string; subject: string; score: string | null; max: number; grade: string | null; absent: boolean }>(
      `select s.name student, j.name subject, m.score, x.max_marks max, m.grade, m.absent from exam_marks m join students s on s.id = m.student_id join subjects j on j.id = m.subject_id
       join exam_subjects x on x.exam_id = m.exam_id and x.subject_id = m.subject_id where m.exam_id = $1 and m.student_id = $2 and m.subject_id = $3`, [examId, studentId, subjectId])).rows[0];
    if (!m) throw notFound('That mark');
    if (m.absent) throw new ApiError('conflict', tx('{name} missed this paper, so there is nothing to recheck.', { name: m.student }));
    if ((await t.pool.query("select 1 from approvals where kind = 'recheck' and subject_ref = $1 and payload->>'studentId' = $2 and payload->>'subjectId' = $3 and coalesce(payload->>'kind', 'verify') = $4 and status in ('pending','approved')", [examId, studentId, subjectId, kind])).rowCount) {
      throw new ApiError('conflict', again ? tx('{subject} is already asked to be marked again.', { subject: m.subject }) : tx('A recheck of {subject} is already asked for.', { subject: m.subject }));
    }
    const fee = await this.settings.value<number>(t, again ? 'exams.reevaluationFee' : 'exams.recheckFee', 0);
    const bill = fee > 0 && (await this.settings.effective(t)).modules.includes('fees');
    const marks = m.grade ?? `${Number(m.score)} / ${m.max}`;
    const aid = newId('apr');
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      let invoiceId: string | null = null;
      if (bill) {
        invoiceId = newId('inv');
        await ownHead(client, 'exams');
        await client.query('insert into fee_invoices (id, student_id, head, title, amount, due_on) values ($1,$2,$3,$4,$5,$6)',
          [invoiceId, studentId, 'exams', `${e.name} · ${m.subject}`.slice(0, 80), await this.settings.billed(t, 'exams', fee), schoolToday()]);
      }
      await client.query("insert into approvals (id, kind, title, subtitle, requester_name, requested_by, subject_ref, payload) values ($1,'recheck',$2,$3,$4,$5,$6,$7)",
        [aid, keep(again ? 'reevaluate' : 'recheck', { subject: m.subject, name: m.student }), reason ? keep('recheckWhy', { exam: e.name, marks, reason }) : keep('recheckOf', { exam: e.name, marks }),
          by.name, by.id, examId, JSON.stringify({ examId, studentId, subjectId, invoiceId, kind, ...(again ? { process: 'reevaluation' } : {}) } satisfies Recheck & { process?: string })]);
      await client.query('commit');
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    await announceApproval(t, aid);
    await this.audit.record(t, { actorId: by.id, actorName: by.name, action: 'exam.recheck_asked', entity: 'exam', entityId: examId, detail: { student: m.student, subject: m.subject, kind } });
    return { status: 'pending' };
  }

  /** Rechecks accepted and not done: on results that are out, these marks alone may change. */
  private async openRechecks(t: TenantCtx, examId: string): Promise<(Recheck & { id: string })[]> {
    return (await t.pool.query<{ id: string; payload: Recheck }>("select id, payload from approvals where kind = 'recheck' and subject_ref = $1 and status = 'approved' and not coalesce((payload->>'done')::boolean, false)", [examId]))
      .rows.map((r) => ({ ...r.payload, id: r.id }));
  }

  private async tellRecheck(t: TenantCtx, p: Recheck, event: 'exam.recheck' | 'exam.recheckDeclined' | 'exam.rechecked', vars: Record<string, string | (() => string)>): Promise<void> {
    const g = await t.pool.query<{ phone: string | null; email: string | null; name: string; subject: string }>(
      `select g.phone, g.email, s.name, (select name from subjects where id = $2) subject from students s join student_guardians sg on sg.student_id = s.id and sg.gets_messages
       join guardians g on g.id = sg.guardian_id where s.id = $1`, [p.studentId, p.subjectId]);
    await this.messenger.notify(t, event, g.rows.filter((r) => r.phone || r.email).map((r) => ({ to: r.phone ?? '', email: r.email, vars: { student: r.name, subject: r.subject, ...vars } })));
  }

  // Homework

  async homework(t: TenantCtx, q: { classId?: string; subjectId?: string; draftsOf?: string; id?: string; breakId?: string }, scope: string[] | null = null): Promise<HomeworkRow[]> {
    const { rows } = await t.pool.query<{
      id: string; class_id: string; class_name: string; subject_id: string; subject_name: string; title: string; description: string; assigned_on: string; due_on: string; max_marks: number;
      graded: boolean; handed: string; on_time: string; total: string; created_by: string | null; teacher_name: string | null; break_id: string | null; break_name: string | null;
    }>(
      `select h.id, h.class_id, c.name class_name, h.subject_id, s.name subject_name, h.title, h.description, h.assigned_on::text, h.due_on::text, h.max_marks, h.graded, h.created_by, tu.name teacher_name, h.break_id, b.title break_name,
         count(*) filter (where sub.handed_at is not null) handed, count(*) filter (where sub.on_time) on_time, count(sub.student_id) total
       from homework h join classes c on c.id = h.class_id join subjects s on s.id = h.subject_id left join users tu on tu.id = h.created_by left join events b on b.id = h.break_id left join homework_submissions sub on sub.homework_id = h.id
       where ($1::text is null or h.class_id = $1) and ($2::text is null or h.subject_id = $2) and ($4::text is null or h.id = $4) and (h.status = 'set' or h.created_by = $3 or $4::text is not null)
         and ($5::text[] is null or h.class_id = any($5::text[])) and ($6::text is null or h.break_id = $6)
       group by h.id, c.id, s.id, tu.name, b.title order by h.assigned_on desc, c.grade, c.section, h.id limit 120`, [q.classId ?? null, q.subjectId ?? null, q.draftsOf ?? '', q.id ?? null, scope, q.breakId ?? null]);
    return rows.map((r) => ({
      id: r.id, classId: r.class_id, className: r.class_name, subjectId: r.subject_id, subjectName: r.subject_name, title: r.title, description: r.description,
      assignedOn: r.assigned_on, dueOn: r.due_on, maxMarks: r.max_marks, graded: r.graded, handedIn: Number(r.handed), onTime: Number(r.on_time), total: Number(r.total),
      teacherId: r.created_by, teacherName: r.teacher_name ?? '', breakId: r.break_id, breakName: r.break_name,
    }));
  }

  /** What a class has on a day, for whoever sets homework due then: the homework already due and the exam papers it sits. */
  async dayLoad(t: TenantCtx, classId: string, day: string): Promise<HomeworkDayLoad> {
    const [hw, papers, most] = await Promise.all([
      t.pool.query<{ subjectId: string; subjectName: string; title: string }>(
        `select h.subject_id "subjectId", s.name "subjectName", h.title from homework h join subjects s on s.id = h.subject_id
         where h.class_id = $1 and h.due_on = $2 and h.status = 'set' order by s.name, h.id`, [classId, day]),
      // A paper on its own date, or a one-day exam whose papers have none.
      t.pool.query<{ examName: string; subjectId: string; subjectName: string }>(
        `select e.name "examName", x.subject_id "subjectId", s.name "subjectName" from exam_subjects x join exams e on e.id = x.exam_id join subjects s on s.id = x.subject_id
         where e.class_id = $1 and coalesce(x.on_date, case when e.starts_on = e.ends_on then e.starts_on end) = $2 order by s.name`, [classId, day]),
      this.settings.value<number>(t, 'homework.busyDay', 3),
    ]);
    return { homework: hw.rows, papers: papers.rows, busy: papers.rowCount! > 0 || (most > 0 && hw.rowCount! >= most) };
  }

  async homeworkBreaks(t: TenantCtx): Promise<HomeworkBreak[]> {
    const today = schoolToday();
    return (await t.pool.query<HomeworkBreak>(
      `select id, title name, (starts_at at time zone $1)::date::text "startsOn", (coalesce(ends_at, starts_at) at time zone $1)::date::text "endsOn" from events
       where kind = 'holiday' and (coalesce(ends_at, starts_at) at time zone $1)::date between $2::date - 90 and $2::date + 365 order by starts_at, id`, [schoolZone(), today])).rows;
  }

  async homeworkDetail(t: TenantCtx, id: string): Promise<HomeworkDetail> {
    const row = await this.homeworkRow(t, id);
    const { rows } = await t.pool.query<{ student_id: string; name: string; roll_no: string; handed_at: Date | null; on_time: boolean; score: number | null; feedback: string; answer: string }>(
      `select s.id student_id, s.name, s.roll_no, sub.handed_at, coalesce(sub.on_time, false) on_time, sub.score, coalesce(sub.feedback, '') feedback, coalesce(sub.answer, '') answer
       from students s left join homework_submissions sub on sub.student_id = s.id and sub.homework_id = $1
       where s.class_id = $2 and s.status = 'active' and (sub.student_id is not null or not exists (select 1 from student_skips k where k.student_id = s.id and k.subject_id = $3)) order by s.roll_no, s.name`, [id, row.classId, row.subjectId]);
    // What the teacher attached, and what each student handed in from the app (files that passed their check only).
    const files = (await t.pool.query<{ id: string; name: string; mime: string; kind: string; owner_id: string }>(
      `select id, name, mime, kind, owner_id from files where status = 'clean' and deleted_at is null
       and ((kind = 'homework_attachment' and owner_id = $1) or (kind = 'homework_submission' and owner_id like $1 || ':%')) order by created_at`, [id])).rows;
    const f = (x: { id: string; name: string; mime: string }) => ({ id: x.id, name: x.name, mime: x.mime });
    return {
      ...row, files: files.filter((x) => x.kind === 'homework_attachment').map(f),
      students: rows.map((r) => ({
        studentId: r.student_id, name: r.name, rollNo: r.roll_no, handedAt: r.handed_at?.toISOString() ?? null, onTime: r.on_time, score: r.score, feedback: r.feedback, answer: r.answer,
        files: files.filter((x) => x.kind === 'homework_submission' && x.owner_id === `${id}:${r.student_id}`).map(f),
      })),
    };
  }

  private async homeworkRow(t: TenantCtx, id: string): Promise<HomeworkRow> {
    // Looked up by its id, however much newer homework the class has had since.
    const [hit] = await this.homework(t, { id });
    if (!hit) throw notFound('That homework');
    return hit;
  }

  async createHomework(t: TenantCtx, user: User, body: HomeworkCreate): Promise<HomeworkDetail> {
    const id = newId('hw');
    await this.writeHomework(t, user, id, body, true);
    return this.homeworkDetail(t, id);
  }

  /** Changes homework already set (or still a draft); setting a draft tells the families. */
  async updateHomework(t: TenantCtx, user: User, id: string, body: HomeworkCreate): Promise<HomeworkDetail> {
    const h = (await t.pool.query<{ created_by: string | null; status: string; class_id: string; subject_id: string; due_on: string }>('select created_by, status, class_id, subject_id, due_on::text from homework where id = $1', [id])).rows[0];
    if (!h) throw notFound('That homework');
    if (h.class_id !== body.classId) throw new ApiError('validation', 'Homework stays with its class. Delete it and set it for the other class instead.');
    await this.writeHomework(t, user, id, body, false, h);
    return this.homeworkDetail(t, id);
  }

  private async writeHomework(t: TenantCtx, user: User, id: string, body: HomeworkCreate, isNew: boolean, h?: { status: string; due_on: string; subject_id: string }): Promise<void> {
    const was = h?.status ?? 'draft', wasDue = h?.due_on;
    await mayTeach(t, user, body.classId);
    const [cls, sub] = await Promise.all([
      t.pool.query<{ name: string }>('select name from classes where id = $1', [body.classId]),
      t.pool.query<{ name: string }>('select name from subjects where id = $1', [body.subjectId]),
    ]);
    if (!cls.rows[0]) throw new ApiError('validation', 'Choose a class from the list.', { fields: { classId: 'Choose a class from the list.' } });
    if (!sub.rows[0]) throw new ApiError('validation', 'Choose a subject from the list.', { fields: { subjectId: 'Choose a subject from the list.' } });
    await mustTake(t, body.classId, body.subjectId, h?.subject_id);
    const mine = await this.homeworkSubjects(t, user, body.classId);
    if (mine && !mine.includes(body.subjectId)) throw new ApiError('forbidden', tx('You set homework only for the subjects you take this class.'), { fields: { subjectId: tx('Choose one of your subjects.') } });
    const today = schoolToday();
    // A due date already past stays as it was when other things are corrected; a new or moved one cannot be in the past.
    if (body.dueOn < today && body.dueOn !== wasDue) throw new ApiError('validation', 'The due date cannot be in the past.', { fields: { dueOn: 'Pick today or a later day.' } });
    // Holiday homework names a holiday on the calendar and is due once the school is open again; left out, a correction keeps it.
    if (body.breakId) {
      if (!(await this.settings.effective(t)).features.includes('homework.holiday')) throw new ApiError('validation', tx('Your school does not set holiday homework.'), { fields: { breakId: tx('Your school does not set holiday homework.') } });
      const b = (await t.pool.query<{ ends: string }>("select (coalesce(ends_at, starts_at) at time zone $2)::date::text ends from events where id = $1 and kind = 'holiday'", [body.breakId, schoolZone()])).rows[0];
      if (!b) throw new ApiError('validation', tx('Choose a holiday from the calendar.'), { fields: { breakId: tx('Choose a holiday from the calendar.') } });
      if (body.dueOn <= b.ends) throw new ApiError('validation', tx('Holiday homework is due after the holiday.'), { fields: { dueOn: tx('Pick a day after {day}.', { day: fmtDate(b.ends) }) } });
    }
    const status = body.draft ? 'draft' : 'set';
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      if (isNew) {
        await client.query('insert into homework (id, class_id, subject_id, title, description, assigned_on, due_on, max_marks, created_by, status, graded, break_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
          [id, body.classId, body.subjectId, body.title, body.description, today, body.dueOn, body.maxMarks, user.id, status, body.graded, body.breakId ?? null]);
        await client.query("insert into homework_submissions (homework_id, student_id) select $1, s.id from students s where s.class_id = $2 and s.status = 'active' and not exists (select 1 from student_skips k where k.student_id = s.id and k.subject_id = $3)", [id, body.classId, body.subjectId]);
      } else {
        await client.query('update homework set subject_id = $2, title = $3, description = $4, due_on = $5, max_marks = $6, status = $7, graded = $8, assigned_on = case when status = $9 then $10 else assigned_on end, break_id = case when $11 then $12 else break_id end where id = $1',
          [id, body.subjectId, body.title, body.description, body.dueOn, body.maxMarks, status, body.graded, 'draft', today, body.breakId !== undefined, body.breakId ?? null]);
      }
      await claimFiles(client, 'homework_attachment', id, user.id, body.fileIds);
      await client.query('commit');
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    // Families hear about homework when it is set, not while it is a draft, and not again for a correction.
    if (status === 'set' && was === 'draft') {
      const g = await t.pool.query<{ phone: string | null; email: string | null; name: string }>(
        `select g.phone, g.email, s.name from students s join student_guardians sg on sg.student_id = s.id and sg.gets_messages join guardians g on g.id = sg.guardian_id where s.class_id = $1 and s.status = 'active'`, [body.classId]);
      await this.messenger.notify(t, 'homework.new', g.rows.filter((r) => r.phone || r.email).map((r) => ({ to: r.phone ?? '', email: r.email, vars: { student: r.name, subject: sub.rows[0]!.name, title: body.title, due: () => fmtDate(body.dueOn) } })));
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: isNew ? `homework.${status === 'draft' ? 'drafted' : 'set'}` : 'homework.changed', entity: 'homework', entityId: id, detail: { class: cls.rows[0].name, title: body.title } });
  }

  /** Sends handed-in work back for a redo, saying why: the family hands it in again. */
  async returnHomework(t: TenantCtx, user: User, id: string, studentId: string, note: string): Promise<void> {
    await this.mayTeachHomework(t, user, id);
    const r = await t.pool.query('update homework_submissions set returned_at = now(), return_note = $3, score = null, graded_at = null where homework_id = $1 and student_id = $2 and handed_at is not null', [id, studentId, note]);
    if (!r.rowCount) throw new ApiError('conflict', 'Only work that was handed in can be sent back.');
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'homework.returned', entity: 'homework', entityId: id, detail: { studentId, note } });
    // The family is told why, so the child knows to hand it in again.
    const fam = (await t.pool.query<{ phone: string | null; email: string | null; name: string; title: string; subject: string }>(
      `select g.phone, g.email, st.name, h.title, s.name subject from homework h join subjects s on s.id = h.subject_id join students st on st.id = $2
       join student_guardians sg on sg.student_id = st.id and sg.gets_messages join guardians g on g.id = sg.guardian_id where h.id = $1`, [id, studentId])).rows;
    await this.messenger.notify(t, 'homework.returned', fam.filter((f) => f.phone || f.email).map((f) => ({ to: f.phone ?? '', email: f.email, vars: { student: f.name, subject: f.subject, title: f.title, note } })));
  }

  async markHomework(t: TenantCtx, user: User, id: string, body: HomeworkMarks): Promise<HomeworkDetail> {
    const hw = (await t.pool.query<{ due_on: string; max_marks: number; class_id: string; graded: boolean }>('select due_on::text, max_marks, class_id, graded from homework where id = $1', [id])).rows[0];
    if (!hw) throw notFound('That homework');
    await this.mayTeachHomework(t, user, id);
    // Homework without marks is checked, not scored: a score sent for it is dropped, and saving it handed in is the check.
    if (!hw.graded) for (const m of body.marks) m.score = null;
    for (const m of body.marks) {
      if (m.score != null && m.score > hw.max_marks) throw new ApiError('validation', tx('Marks cannot be more than {max_marks}.', { max_marks: hw.max_marks }), { fields: { score: tx('The most is {max_marks}.', { max_marks: hw.max_marks }) } });
    }
    const today = schoolToday();
    // What each was before: a family hears about a grade that is new or changed, never about the same one saved again.
    const before = new Map((await t.pool.query<{ student_id: string; score: number | null; feedback: string; graded_at: Date | null }>(
      'select student_id, score, feedback, graded_at from homework_submissions where homework_id = $1', [id])).rows.map((r) => [r.student_id, r]));
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      const inClass = new Set((await client.query<{ id: string }>('select id from students where class_id = $1', [hw.class_id])).rows.map((r) => r.id));
      for (const m of body.marks) {
        if (!inClass.has(m.studentId)) throw new ApiError('validation', 'One of those students is not in this class.');
        await client.query(
          `insert into homework_submissions (homework_id, student_id, handed_at, on_time, score, feedback) values ($1,$2,$3,$4,$5,$6)
           on conflict (homework_id, student_id) do update set handed_at = case when $7 then coalesce(homework_submissions.handed_at, excluded.handed_at) else null end,
             on_time = case when $7 then (case when homework_submissions.handed_at is not null then homework_submissions.on_time else excluded.on_time end) else false end,
             score = case when $7 then excluded.score else null end, feedback = excluded.feedback,
             graded_at = case when $7 and (excluded.score is not null or $8) then coalesce(homework_submissions.graded_at, now()) else homework_submissions.graded_at end,
             returned_at = case when $7 and (excluded.score is not null or $8) then null else homework_submissions.returned_at end`,
          [id, m.studentId, m.handed ? new Date() : null, m.handed && today <= hw.due_on, m.handed ? (m.score ?? null) : null, m.feedback ?? '', m.handed, !hw.graded]);
      }
      await client.query('commit');
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'homework.marked', entity: 'homework', entityId: id, detail: { students: body.marks.length } });
    // A family hears once their child's work is checked (unmarked homework) or a mark is new or changed.
    const graded = body.marks.filter((m) => m.handed && (m.score != null || !hw.graded || (m.feedback ?? '').trim()) && (() => {
      const b = before.get(m.studentId);
      if (!hw.graded) return !b?.graded_at || (m.feedback ?? '') !== b.feedback;
      return !b || b.score !== (m.score ?? null) || (m.score == null && !b.graded_at && (m.feedback ?? '') !== b.feedback);
    })());
    if (graded.length) await this.tellGraded(t, id, graded);
    return this.homeworkDetail(t, id);
  }

  /** Families hear a child's grade (or that the work was checked, where it is not marked). */
  private async tellGraded(t: TenantCtx, id: string, marks: { studentId: string; score?: number | null }[]): Promise<void> {
    const h = (await t.pool.query<{ title: string; subject: string; subject_id: string; yr: number | null; max_marks: number }>(
      'select h.title, s.name subject, h.subject_id, c.grade yr, h.max_marks from homework h join subjects s on s.id = h.subject_id left join classes c on c.id = h.class_id where h.id = $1', [id])).rows[0];
    if (!h) return;
    const scale = await this.settings.grading(t, { grade: h.yr, subject: h.subject_id });
    const fam = (await t.pool.query<{ phone: string | null; email: string | null; name: string; student_id: string }>(
      'select g.phone, g.email, st.name, st.id student_id from students st join student_guardians sg on sg.student_id = st.id and sg.gets_messages join guardians g on g.id = sg.guardian_id where st.id = any($1)',
      [marks.map((m) => m.studentId)])).rows;
    const gradeOf = (score: number | null | undefined) => score == null ? tx('checked') : scale.grade(Math.round((score / h.max_marks) * 100)) || `${score}/${h.max_marks}`;
    await this.messenger.notify(t, 'homework.graded', fam.filter((f) => f.phone || f.email).map((f) => ({
      to: f.phone ?? '', email: f.email, vars: { student: f.name, subject: h.subject, title: h.title, grade: () => gradeOf(marks.find((m) => m.studentId === f.student_id)?.score) },
    })));
  }

  /** Homework is changed, graded or sent back only by someone who teaches its class (or acts on every class). */
  private async mayTeachHomework(t: TenantCtx, user: User, id: string): Promise<void> {
    const h = (await t.pool.query<{ class_id: string; subject_id: string }>('select class_id, subject_id from homework where id = $1', [id])).rows[0];
    if (!h) throw notFound('That homework');
    await mayTeach(t, user, h.class_id);
    const mine = await this.homeworkSubjects(t, user, h.class_id);
    if (mine && !mine.includes(h.subject_id)) throw forbidden(tx('You set homework only for the subjects you take this class.'));
  }

  async deleteHomework(t: TenantCtx, user: User, id: string): Promise<void> {
    await this.mayTeachHomework(t, user, id);
    const r = await t.pool.query('delete from homework where id = $1', [id]);
    if (!r.rowCount) throw notFound('That homework');
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'homework.removed', entity: 'homework', entityId: id });
  }

  // Exams

  async exams(t: TenantCtx, classId?: string, id?: string, scope: string[] | null = null): Promise<ExamRow[]> {
    // An exam that has begun is being marked, whether or not a mark is in yet (it is never "coming up" once written).
    const today = schoolToday();
    const { rows } = await t.pool.query<{ id: string; name: string; kind: string; class_id: string; class_name: string; grade: number; starts_on: string; ends_on: string; status: ExamRow['status']; students: string; reopened_note: string; checking: boolean }>(
      `select e.id, e.name, e.kind, e.class_id, c.name class_name, c.grade, e.starts_on::text, e.ends_on::text, e.status, e.reopened_note,
         (select count(*) from students s where s.class_id = e.class_id and s.status = 'active') students,
         exists (select 1 from approvals a where a.kind = 'results' and a.subject_ref = e.id and a.status = 'pending') checking
       from exams e join classes c on c.id = e.class_id where ($1::text is null or e.class_id = $1) and ($2::text is null or e.id = $2) and ($3::text[] is null or e.class_id = any($3::text[]))
       order by e.starts_on desc, c.grade, c.section limit 100`, [classId ?? null, id ?? null, scope]);
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const [subs, entered, skipped] = await Promise.all([
      t.pool.query<{ exam_id: string; subject_id: string; name: string; on_date: string | null; max_marks: number; starts_at: string | null; ends_at: string | null; room: string; invigilator_id: string | null; invigilator: string | null }>(
        `select x.exam_id, x.subject_id, s.name, x.on_date::text, x.max_marks, x.starts_at, x.ends_at, x.room, x.invigilator_id, u.name invigilator
         from exam_subjects x join subjects s on s.id = x.subject_id left join users u on u.id = x.invigilator_id where x.exam_id = any($1) order by x.on_date nulls last, x.starts_at nulls last, s.name`, [ids]),
      t.pool.query<{ exam_id: string; n: string }>('select exam_id, count(*) n from exam_marks where exam_id = any($1) and (score is not null or grade is not null or absent) group by exam_id', [ids]),
      t.pool.query<{ exam_id: string; n: string }>(`select exam_id, count(*) n from (${SKIPS}) x group by exam_id`, [ids]),
    ]);
    const skips = new Map(skipped.rows.map((e) => [e.exam_id, Number(e.n)]));
    const enteredBy = new Map(entered.rows.map((e) => [e.exam_id, Number(e.n)]));
    // A subject the school grades straight away (its scheme's entry is "grade") lists the grades to pick from.
    const gradings = new Map<number, Awaited<ReturnType<SettingsService['grading']>>>();
    for (const g of new Set(rows.map((r) => r.grade))) gradings.set(g, await this.settings.grading(t, { grade: g }));
    return rows.map((r) => {
      const grading = gradings.get(r.grade)!;
      const subjects = subs.rows.filter((s) => s.exam_id === r.id).map((s) => {
        const scheme = grading.schemeOf(s.subject_id);
        return { subjectId: s.subject_id, name: s.name, onDate: s.on_date, maxMarks: s.max_marks, startsAt: s.starts_at, endsAt: s.ends_at, room: s.room, invigilatorId: s.invigilator_id, invigilatorName: s.invigilator, grades: scheme.entry === 'grade' ? gradesOf(scheme) : [],
          criteria: scheme.kind === 'rubric' ? scheme.criteria ?? [] : [] };
      });
      return { checking: r.checking, id: r.id, name: r.name, kind: r.kind, classId: r.class_id, className: r.class_name, startsOn: r.starts_on, endsOn: r.ends_on, status: r.status === 'upcoming' && r.starts_on <= today ? 'marking' : r.status, subjects, entered: enteredBy.get(r.id) ?? 0, expected: Number(r.students) * subjects.length - (skips.get(r.id) ?? 0), reopenedNote: r.reopened_note };
    });
  }

  /** An exam's papers, with the grades a subject graded without marks takes. */
  async examSubjects(t: TenantCtx, id: string): Promise<ExamRow['subjects']> {
    return (await this.exam(t, id)).subjects;
  }

  private async exam(t: TenantCtx, id: string): Promise<ExamRow> {
    // Looked up by its id, however many exams the class has had since.
    const [e] = await this.exams(t, undefined, id);
    if (!e) throw notFound('That exam');
    return e;
  }

  /**
   * An exam's kind is one of the school's (exams.types); each invigilator is active staff, and is not in two rooms at once:
   * not two of these papers at the same time, nor a paper of another exam then.
   */
  private async checkPapers(t: TenantCtx, body: ExamCreate, exclude: string[]): Promise<void> {
    if (body.kind) {
      const types = await this.settings.value<{ key: string }[]>(t, 'exams.types', []);
      if (!types.some((x) => x.key === body.kind)) throw new ApiError('validation', tx('Choose one of the school’s kinds of exam.'), { fields: { kind: tx('Choose from the list.') } });
    }
    const people = [...new Set(body.subjects.map((s) => s.invigilatorId).filter((x): x is string => !!x))];
    if (!people.length) return;
    const active = new Set((await t.pool.query<{ id: string }>("select id from users where id = any($1) and kind = 'staff' and status = 'active'", [people])).rows.map((r) => r.id));
    const gone = people.find((p) => !active.has(p));
    if (gone) throw new ApiError('validation', tx('Choose invigilators from the staff list.'), { fields: { subjects: tx('Choose from the staff list.') } });
    const timed = body.subjects.filter((s) => s.invigilatorId && s.onDate && s.startsAt && s.endsAt);
    const over = (a: { startsAt?: string | null; endsAt?: string | null }, b: { starts_at: string | null; ends_at: string | null }) => !!(a.startsAt && a.endsAt && b.starts_at && b.ends_at && a.startsAt < b.ends_at && b.starts_at < a.endsAt);
    for (const [i, a] of timed.entries()) {
      const twice = timed.slice(i + 1).find((b) => b.invigilatorId === a.invigilatorId && b.onDate === a.onDate && over(a, { starts_at: b.startsAt ?? null, ends_at: b.endsAt ?? null }));
      if (twice) throw new ApiError('conflict', tx('The same person invigilates two papers at once on {date}.', { date: a.onDate! }), { fields: { subjects: tx('Two papers at once.') } });
      const elsewhere = (await t.pool.query<{ starts_at: string | null; ends_at: string | null; name: string }>(
        'select x.starts_at, x.ends_at, e.name from exam_subjects x join exams e on e.id = x.exam_id where x.invigilator_id = $1 and x.on_date = $2 and not (x.exam_id = any($3))', [a.invigilatorId, a.onDate, exclude])).rows;
      const clash = elsewhere.find((b) => over(a, b));
      if (clash) throw new ApiError('conflict', tx('That invigilator is already watching {exam} then.', { exam: clash.name }), { fields: { subjects: tx('Busy then.') } });
    }
  }

  async createExam(t: TenantCtx, user: User, body: ExamCreate): Promise<ExamRow> {
    for (const c of new Set([body.classId, ...body.alsoClassIds])) await mayTeach(t, user, c);
    if (body.endsOn < body.startsOn) throw new ApiError('validation', 'The last day cannot be before the first day.', { fields: { endsOn: 'Pick a day on or after the first day.' } });
    await this.checkPapers(t, body, []);
    const classIds = [...new Set([body.classId, ...body.alsoClassIds])];
    const cls = await t.pool.query('select id from classes where id = any($1)', [classIds]);
    if (cls.rowCount !== classIds.length) throw new ApiError('validation', 'Choose classes from the list.', { fields: { classId: 'Choose a class from the list.' } });
    const known = await t.pool.query<{ id: string }>('select id from subjects where id = any($1)', [body.subjects.map((s) => s.subjectId)]);
    if (known.rowCount !== new Set(body.subjects.map((s) => s.subjectId)).size) throw new ApiError('validation', 'One of those subjects does not exist.', { fields: { subjects: 'Pick subjects from the list.' } });
    // Each class sits only what it is taught: a class of another grade is given the papers of its own subjects.
    const papers = await this.papers(t, classIds, body.subjects);
    // Every class gets its own exam (marks and results are per class), made together: all of them or none.
    const ids = classIds.map(() => newId('exm'));
    const id = ids[0]!;
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      for (const [i, classId] of classIds.entries()) {
        await client.query('insert into exams (id, name, kind, class_id, starts_on, ends_on, created_by) values ($1,$2,$3,$4,$5,$6,$7)', [ids[i], body.name, body.kind, classId, body.startsOn, body.endsOn, user.id]);
        for (const s of papers.get(classId)!) {
          await client.query('insert into exam_subjects (exam_id, subject_id, on_date, max_marks, starts_at, ends_at, room, invigilator_id) values ($1,$2,$3,$4,$5,$6,$7,$8)',
            [ids[i], s.subjectId, s.onDate ?? null, s.maxMarks, s.startsAt ?? null, s.endsAt ?? null, s.room, s.invigilatorId ?? null]);
        }
      }
      await client.query('commit');
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'exam.created', entity: 'exam', entityId: id, detail: { name: body.name, classes: classIds.length } });
    await this.tellTimetable(t, classIds, body.name, body.startsOn);
    return this.exam(t, id);
  }

  /** The papers each class sits, refusing a subject none of them is taught (where the school said what each grade is taught). */
  private async papers(t: TenantCtx, classIds: string[], subjects: ExamCreate['subjects']): Promise<Map<string, ExamCreate['subjects']>> {
    const { rows } = await t.pool.query<{ id: string; name: string; taught: string[] }>(
      'select c.id, c.name, array_agg(ct.subject_id) taught from classes c join class_takes ct on ct.class_id = c.id and ct.examined where c.id = any($1) group by c.id, c.name', [classIds]);
    const out = new Map(classIds.map((id) => [id, subjects.filter((s) => rows.find((r) => r.id === id)?.taught.includes(s.subjectId))]));
    const none = subjects.find((s) => ![...out.values()].some((l) => l.includes(s)));
    if (none) {
      const name = (await t.pool.query<{ name: string }>('select name from subjects where id = $1', [none.subjectId])).rows[0]?.name ?? '';
      throw new ApiError('validation', tx('{subject} is not an exam subject of this class. Set what each grade is taught in Academic year → Subjects.', { subject: name }), { fields: { subjects: tx('Not taught in this class.') } });
    }
    const empty = rows.find((r) => !out.get(r.id)!.length);
    if (empty) throw new ApiError('validation', tx('{class} is taught none of these subjects.', { class: empty.name }), { fields: { classId: tx('Choose another class.') } });
    return out;
  }

  /** The families of the classes sitting an exam hear when it starts (on its making, and when its days or papers move). */
  private async tellTimetable(t: TenantCtx, classIds: string[], exam: string, startsOn: string): Promise<void> {
    const g = await t.pool.query<{ phone: string | null; email: string | null; name: string }>(
      `select g.phone, g.email, s.name from students s join student_guardians sg on sg.student_id = s.id and sg.gets_messages join guardians g on g.id = sg.guardian_id where s.class_id = any($1) and s.status = 'active'`, [classIds]);
    await this.messenger.notify(t, 'exam.timetable', g.rows.filter((r) => r.phone || r.email).map((r) => ({ to: r.phone ?? '', email: r.email, vars: { student: r.name, exam, date: () => fmtDate(startsOn, 'day') } })));
  }

  /** An exam's marks; with `user`, which subjects they may enter (`markable`). */
  async marksView(t: TenantCtx, id: string, user?: User): Promise<ExamMarksView> {
    const exam = await this.exam(t, id);
    const [stu, marks, remarks, skipped] = await Promise.all([
      t.pool.query<{ id: string; name: string; roll_no: string }>("select id, name, roll_no from students where class_id = $1 and status = 'active' order by roll_no, name", [exam.classId]),
      t.pool.query<{ student_id: string; subject_id: string; score: string | null; absent: boolean; grade: string | null; criteria: Record<string, number> | null }>('select student_id, subject_id, score, absent, grade, criteria from exam_marks where exam_id = $1', [id]),
      t.pool.query<{ student_id: string; remark: string }>('select student_id, remark from exam_remarks where exam_id = $1', [id]),
      t.pool.query<{ student_id: string; subject_id: string }>(SKIPS, [[id]]),
    ]);
    const by = new Map<string, Record<string, { score: number | null; absent: boolean; grade: string | null; criteria: Record<string, number> | null }>>();
    for (const m of marks.rows) {
      const cur = by.get(m.student_id) ?? {};
      cur[m.subject_id] = { score: m.score == null ? null : Number(m.score), absent: m.absent, grade: m.grade, criteria: m.criteria };
      by.set(m.student_id, cur);
    }
    const said = new Map(remarks.rows.map((r) => [r.student_id, r.remark]));
    return { exam, markable: user ? await this.markable(t, user, exam.classId) : null, rechecks: (await this.openRechecks(t, id)).map((r) => ({ studentId: r.studentId, subjectId: r.subjectId })), students: stu.rows.map((s) => ({ studentId: s.id, name: s.name, rollNo: s.roll_no, marks: by.get(s.id) ?? {}, remark: said.get(s.id) ?? '', skips: skipped.rows.filter((x) => x.student_id === s.id).map((x) => x.subject_id) })) };
  }

  /**
   * Changes an exam's name, days and papers (time, room, maximum marks) while its results are not out. A paper that already has
   * marks keeps its maximum, so marks never end up above it.
   */
  async updateExam(t: TenantCtx, user: User, id: string, body: ExamCreate): Promise<ExamRow> {
    const e = await this.exam(t, id);
    await mayTeach(t, user, e.classId);
    if (e.status === 'published') throw new ApiError('conflict', 'The results are out. Reopen them first to change the exam.');
    if (body.endsOn < body.startsOn) throw new ApiError('validation', 'The last day cannot be before the first day.', { fields: { endsOn: 'Pick a day on or after the first day.' } });
    const marked = new Set((await t.pool.query<{ subject_id: string }>('select distinct subject_id from exam_marks where exam_id = $1', [id])).rows.map((r) => r.subject_id));
    const gone = [...marked].filter((s) => !body.subjects.some((x) => x.subjectId === s));
    if (gone.length) throw new ApiError('conflict', 'A subject that already has marks cannot be taken out of the exam.');
    await this.checkPapers(t, body, [id]);
    // A paper already in the exam stays; a new one is a subject the class is taught.
    const fresh = body.subjects.filter((s) => !e.subjects.some((x) => x.subjectId === s.subjectId));
    if (fresh.length) await this.papers(t, [e.classId], fresh);
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      await client.query('update exams set name = $2, starts_on = $3, ends_on = $4, kind = $5 where id = $1', [id, body.name, body.startsOn, body.endsOn, body.kind]);
      await client.query('delete from exam_subjects where exam_id = $1 and not (subject_id = any($2))', [id, body.subjects.map((s) => s.subjectId)]);
      for (const s of body.subjects) {
        const was = e.subjects.find((x) => x.subjectId === s.subjectId);
        await client.query(
          `insert into exam_subjects (exam_id, subject_id, on_date, max_marks, starts_at, ends_at, room, invigilator_id) values ($1,$2,$3,$4,$5,$6,$7,$8)
           on conflict (exam_id, subject_id) do update set on_date = excluded.on_date, max_marks = excluded.max_marks, starts_at = excluded.starts_at, ends_at = excluded.ends_at, room = excluded.room, invigilator_id = excluded.invigilator_id`,
          [id, s.subjectId, s.onDate ?? null, marked.has(s.subjectId) && was ? was.maxMarks : s.maxMarks, s.startsAt ?? null, s.endsAt ?? null, s.room, s.invigilatorId ?? null]);
      }
      await client.query('commit');
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'exam.changed', entity: 'exam', entityId: id, detail: { name: body.name } });
    // A paper moved to another day or time (or the exam's days moved) is the family's to know; a new room or invigilator is not.
    const when = (x: { subjectId: string; onDate?: string | null; startsAt?: string | null }) => `${x.subjectId}|${x.onDate ?? ''}|${x.startsAt ?? ''}`;
    const moved = e.startsOn !== body.startsOn || e.endsOn !== body.endsOn
      || JSON.stringify(e.subjects.map(when).sort()) !== JSON.stringify(body.subjects.map(when).sort());
    if (moved && body.endsOn >= schoolToday()) await this.tellTimetable(t, [e.classId], body.name, body.startsOn);
    return this.exam(t, id);
  }

  /** Published results are locked; reopening them (with why) lets marks be corrected, and families are told why when they go out again. */
  async reopenExam(t: TenantCtx, user: User, id: string, note: string): Promise<ExamRow> {
    const e = await this.exam(t, id);
    await mayTeach(t, user, e.classId);
    if (e.status !== 'published') throw new ApiError('conflict', 'These results are not out yet, so there is nothing to reopen.');
    await t.pool.query("update exams set status = 'marking', reopened_note = $2 where id = $1", [id, note]);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'exam.reopened', entity: 'exam', entityId: id, detail: { name: e.name, note } });
    return this.exam(t, id);
  }

  /**
   * The subjects of a class this person may enter marks for: every one, unless the school has a subject's own teacher enter its
   * marks (exams.marksBy); then the subjects they take or cover in that class, and all of them for its class teacher.
   */
  async markable(t: TenantCtx, user: User, classId: string): Promise<string[] | null> {
    if ((await this.settings.value<string>(t, 'exams.marksBy', 'teachers')) !== 'subject') return null;
    return ownSubjects(t, user, classId);
  }

  /** The subjects of a class this person may set homework for: every one, unless the school keeps a subject's homework to its teacher (homework.setBy). */
  async homeworkSubjects(t: TenantCtx, user: User, classId: string): Promise<string[] | null> {
    if ((await this.settings.value<string>(t, 'homework.setBy', 'teachers')) !== 'subject') return null;
    return ownSubjects(t, user, classId);
  }

  async putMarks(t: TenantCtx, user: User, id: string, body: ExamMarksPut): Promise<ExamMarksView> {
    const exam = await this.exam(t, id);
    await mayTeach(t, user, exam.classId);
    const mine = await this.markable(t, user, exam.classId);
    if (mine && body.marks.some((m) => !mine.includes(m.subjectId))) throw forbidden(tx('You enter marks only for the subjects you take this class.'));
    // Results that are out change only by a recheck the school accepted, one mark at a time; the rest stay locked.
    const rechecks = exam.status === 'published' ? await this.openRechecks(t, id) : [];
    const rechecked = rechecks.filter((r) => body.marks.some((m) => m.studentId === r.studentId && m.subjectId === r.subjectId));
    if (exam.status === 'published' && (!rechecked.length || body.marks.some((m) => !rechecks.some((r) => m.studentId === r.studentId && m.subjectId === r.subjectId)))) {
      throw new ApiError('locked', 'The results are out, so the marks are locked. Someone allowed to publish results can reopen them, saying why.');
    }
    const before = new Map((await t.pool.query<{ student_id: string; subject_id: string; score: string | null; grade: string | null }>(
      'select student_id, subject_id, score, grade from exam_marks where exam_id = $1', [id])).rows.map((r) => [`${r.student_id}|${r.subject_id}`, r.grade ?? (r.score === null ? '' : String(Number(r.score)))]));
    const max = new Map(exam.subjects.map((s) => [s.subjectId, s.maxMarks]));
    const students = new Set((await t.pool.query<{ id: string }>('select id from students where class_id = $1', [exam.classId])).rows.map((r) => r.id));
    const byGrade = new Map(exam.subjects.filter((s) => s.grades.length).map((s) => [s.subjectId, s.grades]));
    const skips = new Set((await t.pool.query<{ student_id: string; subject_id: string }>(SKIPS, [[id]])).rows.map((x) => `${x.student_id}|${x.subject_id}`));
    const rubric = new Map(exam.subjects.filter((s) => s.criteria.length).map((s) => [s.subjectId, s.criteria]));
    for (const m of body.marks) {
      // A rubric subject: a level for every criterion within its top, and the score is their share of the paper's maximum.
      const crit = rubric.get(m.subjectId);
      if (m.criteria && !crit) throw new ApiError('validation', tx('This subject is not marked on criteria.'));
      if (crit && m.criteria && !m.absent) {
        const missing = crit.filter((c) => m.criteria![c.key] === undefined);
        if (missing.length) throw new ApiError('validation', tx('Give a level for every criterion: {names}.', { names: missing.map((c) => c.name).join(', ') }));
        const over = crit.find((c) => m.criteria![c.key]! > c.max);
        if (over) throw new ApiError('validation', tx('{name} goes up to {max}.', { name: over.name, max: over.max }));
        const extra = Object.keys(m.criteria).find((k) => !crit.some((c) => c.key === k));
        if (extra) throw new ApiError('validation', tx('There is no criterion “{key}”.', { key: extra }));
        const sum = crit.reduce((a, c) => a + m.criteria![c.key]!, 0);
        const most = crit.reduce((a, c) => a + c.max, 0);
        m.score = Math.round((sum / most) * max.get(m.subjectId)! * 100) / 100;
      } else if (!crit || m.absent) m.criteria = undefined;
      if (skips.has(`${m.studentId}|${m.subjectId}`) && (m.score != null || m.grade || m.absent)) throw new ApiError('validation', tx('One of those students does not take this subject.'));
      const cap = max.get(m.subjectId);
      if (cap === undefined) throw new ApiError('validation', 'That subject is not part of this exam.');
      if (!students.has(m.studentId)) throw new ApiError('validation', 'One of those students is not in this class.');
      const grades = byGrade.get(m.subjectId);
      if (grades) {
        // Graded without marks: a grade of the subject's scheme (or absent), never a score.
        if (m.score != null) throw new ApiError('validation', tx('This subject is graded, not marked: choose a grade.'), { fields: { score: tx('Choose a grade.') } });
        if (m.grade && !grades.some((g) => g.toLowerCase() === m.grade!.toLowerCase())) throw new ApiError('validation', tx('Choose one of the grades: {grades}.', { grades: grades.join(', ') }), { fields: { grade: tx('Choose from the list.') } });
        m.grade = m.grade ? grades.find((g) => g.toLowerCase() === m.grade!.toLowerCase()) : undefined;
      } else {
        if (m.grade) throw new ApiError('validation', tx('This subject takes marks, not a grade.'), { fields: { grade: tx('Enter marks.') } });
        if (m.score != null && m.score > cap) throw new ApiError('validation', tx('Marks cannot be more than {cap}.', { cap }), { fields: { score: tx('The most is {cap}.', { cap }) } });
        // Kept to two decimals: a third would be rounded away without a word.
        if (m.score != null && Math.abs(m.score * 100 - Math.round(m.score * 100)) > 1e-6) throw new ApiError('validation', tx('Marks go to two decimals at most.'), { fields: { score: tx('Two decimals at most.') } });
      }
    }
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      for (const m of body.marks) {
        if (m.score == null && !m.grade && !m.absent) await client.query('delete from exam_marks where exam_id = $1 and student_id = $2 and subject_id = $3', [id, m.studentId, m.subjectId]);
        else await client.query(
          `insert into exam_marks (exam_id, student_id, subject_id, score, absent, grade, criteria) values ($1,$2,$3,$4,$5,$6,$7)
           on conflict (exam_id, student_id, subject_id) do update set score = excluded.score, absent = excluded.absent, grade = excluded.grade, criteria = excluded.criteria`,
          [id, m.studentId, m.subjectId, m.absent ? null : m.score, m.absent, m.absent ? null : m.grade ?? null, m.criteria ? JSON.stringify(m.criteria) : null]);
      }
      // Marks that change while the results wait to be checked are not what was asked about: the request is called off.
      await client.query("update approvals set status = 'withdrawn', decided_at = now() where kind = 'results' and subject_ref = $1 and status = 'pending'", [id]);
      // Marks entered once it has begun: it is being marked.
      await client.query("update exams set status = 'marking' where id = $1 and status = 'upcoming'", [id]);
      for (const r of rechecked) await client.query("update approvals set payload = payload || '{\"done\":true}'::jsonb where id = $1", [r.id]);
      await client.query('commit');
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'exam.marked', entity: 'exam', entityId: id, detail: { entries: body.marks.length } });
    if (rechecked.length) {
      // The results families see, kept again with the corrected marks, and each family told what the recheck found.
      await keepResults(t.pool, await this.results(t, id));
      const cap = new Map(exam.subjects.map((s) => [s.subjectId, s.maxMarks]));
      for (const r of rechecked) {
        const m = body.marks.find((x) => x.studentId === r.studentId && x.subjectId === r.subjectId)!;
        const now = m.grade ?? (m.score == null ? '' : String(m.score));
        const shown = m.grade ? now : `${now} / ${cap.get(r.subjectId)}`;
        await this.tellRecheck(t, r, 'exam.rechecked', { marks: () => (before.get(`${r.studentId}|${r.subjectId}`) === now ? tx('unchanged at {marks}', { marks: shown }) : tx('now {marks}', { marks: shown })) });
      }
    }
    return this.marksView(t, id, user);
  }

  /** Each student's total, percentage, grade and GPA in one exam; a grade given straight away counts as the bottom of its band. */
  private async scoreExam(t: TenantCtx, id: string) {
    const { exam, students } = await this.marksView(t, id);
    const year = (await t.pool.query<{ grade: number }>('select grade from classes where id = $1', [exam.classId])).rows[0]?.grade ?? null;
    const grading = await this.settings.grading(t, { grade: year });
    const mode = await this.settings.value<'nearest' | 'up' | 'down'>(t, 'results.rounding', 'nearest');
    const max = new Map(exam.subjects.map((s) => [s.subjectId, s.maxMarks]));
    const rows = students.filter((s) => Object.keys(s.marks).length).map((s) => {
      let total = 0;
      let outOf = 0;
      const points: (number | null)[] = [];
      for (const sub of exam.subjects) {
        const m = s.marks[sub.subjectId];
        if (!m) continue;
        const cap = max.get(sub.subjectId)!;
        const scheme = grading.schemeOf(sub.subjectId);
        const asPct = m.grade ? pctOfGrade(scheme, m.grade) ?? 0 : null;
        outOf += cap;
        total += asPct !== null ? (asPct / 100) * cap : m.score ?? 0;
        if (!m.absent) points.push(gradeIn(scheme, asPct ?? Math.round(((m.score ?? 0) / cap) * 100)).points);
      }
      const pct = outOf ? roundPct((total / outOf) * 100, mode) : 0;
      return { studentId: s.studentId, name: s.name, rollNo: s.rollNo, total: Math.round(total * 100) / 100, max: outOf, pct, grade: grading.grade(pct), rank: 0, gpa: gpaOf(points) };
    });
    return { exam, grading, rows };
  }

  async results(t: TenantCtx, id: string): Promise<ExamResults> {
    const { exam, grading, rows } = await this.scoreExam(t, id);
    const scored = rows.sort((a, b) => b.total / Math.max(b.max, 1) - a.total / Math.max(a.max, 1) || a.name.localeCompare(b.name));
    // Ranked within the class, or among every class of the year group sitting an exam of the same name (results.rankWithin).
    const within = await this.settings.value<string>(t, 'results.rankWithin', 'class');
    const pool = within === 'year' ? await this.yearRows(t, exam, scored) : scored;
    const pcts = pool.map((r) => r.pct);
    scored.forEach((r) => { r.rank = rankAmong(pcts, r.pct); });
    return {
      exam,
      average: scored.length ? Math.round(scored.reduce((a, r) => a + r.pct, 0) / scored.length) : 0,
      passPct: scored.length ? Math.round((scored.filter((r) => r.pct >= grading.pass).length / scored.length) * 100) : 0,
      rows: scored,
    };
  }

  /** Every student's result in the exams of the same name for the same year group (for a rank across the year). */
  private async yearRows(t: TenantCtx, exam: ExamRow, own: { pct: number }[]): Promise<{ pct: number }[]> {
    const others = (await t.pool.query<{ id: string }>(
      // Only this year's sitting: the same name in another year was another year group's.
      `select e.id from exams e join classes c on c.id = e.class_id where e.name = $1 and e.id <> $2 and c.grade = (select grade from classes where id = $3)
         and e.starts_on between coalesce((select starts_on from academic_years where starts_on <= $4 and ends_on >= $4 order by starts_on desc limit 1), $4::date - 182)
                             and coalesce((select ends_on from academic_years where starts_on <= $4 and ends_on >= $4 order by starts_on desc limit 1), $4::date + 182)`, [exam.name, exam.id, exam.classId, exam.startsOn])).rows;
    const out = [...own];
    for (const o of others) out.push(...(await this.scoreExam(t, o.id)).rows);
    return out;
  }

  /** Remarks on students' reports for this exam, written or picked from the school's (exams.remarks); empty removes one. */
  async putRemarks(t: TenantCtx, user: User, id: string, body: ExamRemarksPut): Promise<ExamMarksView> {
    const exam = await this.exam(t, id);
    await mayTeach(t, user, exam.classId);
    if (exam.status === 'published') throw new ApiError('locked', tx('The results are out, so the remarks are locked. Reopen the results to change them.'));
    const students = new Set((await t.pool.query<{ id: string }>('select id from students where class_id = $1', [exam.classId])).rows.map((r) => r.id));
    if (body.remarks.some((r) => !students.has(r.studentId))) throw new ApiError('validation', 'One of those students is not in this class.');
    for (const r of body.remarks) {
      if (!r.remark) await t.pool.query('delete from exam_remarks where exam_id = $1 and student_id = $2', [id, r.studentId]);
      else await t.pool.query(`insert into exam_remarks (exam_id, student_id, remark, by_id) values ($1,$2,$3,$4)
        on conflict (exam_id, student_id) do update set remark = excluded.remark, by_id = excluded.by_id, updated_at = now()`, [id, r.studentId, r.remark, user.id]);
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'exam.remarks', entity: 'exam', entityId: id, detail: { remarks: body.remarks.length } });
    return this.marksView(t, id, user);
  }

  /** Keeps the results of published exams that have marks but none kept: an import brings past exams in already published. */
  async keepMissing(t: TenantCtx): Promise<void> {
    const { rows } = await t.pool.query<{ id: string }>(
      `select e.id from exams e where e.status = 'published' and exists (select 1 from exam_marks m where m.exam_id = e.id)
         and not exists (select 1 from exam_results r where r.exam_id = e.id)`);
    for (const r of rows) await keepResults(t.pool, await this.results(t, r.id));
  }

  /** Results ready to go out: every mark in, and not out already. */
  private async publishable(t: TenantCtx, id: string): Promise<ExamResults> {
    const res = await this.results(t, id);
    if (res.exam.status === 'published') throw new ApiError('conflict', tx('These results are out already.'));
    const missing = res.exam.expected - res.exam.entered;
    if (missing > 0) throw new ApiError('conflict', tx('{missing, plural, one {# mark is} other {# marks are}} still missing. Enter every mark, or mark the student absent, before publishing.', { missing }));
    return res;
  }

  /**
   * Sends the results to families. Where the school checks them first (approvals.results), whoever enters the marks and may not
   * publish sends them to the people in its results steps instead, once: asking again finds the request already waiting.
   */
  async publishExam(t: TenantCtx, user: User, id: string): Promise<{ families: number; exam: ExamRow }> {
    const res = await this.publishable(t, id);
    await mayTeach(t, user, res.exam.classId);
    if (!user.permissions.includes('exams.publish')) {
      if (!user.permissions.includes('exams.write') || (await this.settings.value<string>(t, 'approvals.results', 'off')) !== 'required') throw forbidden(tx('You are not allowed to publish results.'));
      if (!res.exam.checking) {
        const aid = newId('apr');
        await t.pool.query("insert into approvals (id, kind, title, subtitle, requester_name, requested_by, subject_ref, payload) values ($1,'results',$2,$3,$4,$5,$6,$7)",
          [aid, keep('results', { exam: res.exam.name, class: res.exam.className }), keep('publishedBy', { name: user.name }), user.name, user.id, id, JSON.stringify({ examId: id })]);
        await announceApproval(t, aid);
        await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'exam.sent_to_check', entity: 'exam', entityId: id, detail: { name: res.exam.name, class: res.exam.className } });
      }
      return { families: 0, exam: await this.exam(t, id) };
    }
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      await this.publishIn(client, res);
      // Sent out by someone allowed to: a request to check them has nothing left to decide.
      await client.query("update approvals set status = 'withdrawn', decided_at = now() where kind = 'results' and subject_ref = $1 and status = 'pending'", [id]);
      await client.query('commit');
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    const families = await this.tellPublished(t, res);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'exam.published', entity: 'exam', entityId: id, detail: { name: res.exam.name, class: res.exam.className } });
    return { families, exam: await this.exam(t, id) };
  }

  private async publishIn(client: { query: (q: string, p?: unknown[]) => Promise<unknown> }, res: ExamResults): Promise<void> {
    await client.query("update exams set status = 'published', published_at = now() where id = $1", [res.exam.id]);
    await keepResults(client as Parameters<typeof keepResults>[0], res);
  }

  /** Tells each family their child's results are out (what changed, when they went out again after a correction). */
  private async tellPublished(t: TenantCtx, res: ExamResults): Promise<number> {
    const g = await t.pool.query<{ phone: string | null; email: string | null; name: string }>(
      `select g.phone, g.email, s.name from students s join student_guardians sg on sg.student_id = s.id and sg.gets_messages join guardians g on g.id = sg.guardian_id where s.class_id = $1 and s.status = 'active'`, [res.exam.classId]);
    // Results going out again after a correction say what changed.
    const again = !!res.exam.reopenedNote;
    const families = await this.messenger.notify(t, again ? 'exam.reopened' : 'exam.results', g.rows.filter((r) => r.phone || r.email).map((r) => ({ to: r.phone ?? '', email: r.email, vars: { student: r.name, exam: res.exam.name, note: res.exam.reopenedNote } })));
    return families;
  }

  async deleteExam(t: TenantCtx, user: User, id: string): Promise<void> {
    const e = await this.exam(t, id);
    await mayTeach(t, user, e.classId);
    if (e.status === 'published') throw new ApiError('conflict', 'Published results cannot be deleted. Ask Tangent if this exam was created by mistake.');
    await t.pool.query('delete from exams where id = $1', [id]);
    await t.pool.query("update approvals set status = 'withdrawn', decided_at = now() where kind = 'results' and subject_ref = $1 and status = 'pending'", [id]);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'exam.removed', entity: 'exam', entityId: id, detail: { name: e.name } });
  }
}

/** Each student's result, kept by the exam itself (its name comes back every year), with its name and first day for the trend and the record. */
/** A family's recheck of one subject, as its request keeps it. */
interface Recheck { examId: string; studentId: string; subjectId: string; invoiceId?: string | null; done?: boolean; kind?: 'verify' | 'reevaluate' }

/** A bill goes only while nothing was paid on it, nor begun online (the payment order keeps its invoice). */
const UNPAID_GOES = `delete from fee_invoices i where i.id = $1 and not exists (select 1 from payments p where p.invoice_id = i.id)
  and not exists (select 1 from payment_orders o where o.invoice_id = i.id or o.lines @> jsonb_build_array(jsonb_build_object('invoiceId', i.id)))`;

async function keepResults(db: { query: (sql: string, values: unknown[]) => Promise<unknown> }, res: ExamResults): Promise<void> {
  for (const r of res.rows) {
    await db.query(`insert into exam_results (student_id, exam, grade, pct, exam_id, exam_name, taken_on) values ($1,$2,$3,$4,$2,$5,$6)
      on conflict (student_id, exam) do update set grade = excluded.grade, pct = excluded.pct, exam_name = excluded.exam_name, taken_on = excluded.taken_on`, [r.studentId, res.exam.id, r.grade, r.pct, res.exam.name, res.exam.startsOn]);
  }
}
