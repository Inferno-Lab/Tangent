import { Injectable, type OnModuleInit } from '@nestjs/common';
import { roundToCurrency, schoolToday, type LeaverInput, type LeavingDetails, type NewYearInput, type PromotionInput, type PromotionPreview, type YearView, tx } from '@tangent/contracts';
import { newId, type Job } from '@tangent/db';
import { ApiError, notFound } from '@tangent/nest-kit';
import type { TenantCtx } from '../tenancy/tenant.js';
import { returnDeposits, takeBackDeposits } from './billing.js';
import { HubService } from './hub.service.js';
import { AuditService, SettingsService } from './support.js';
import { copyTopics } from './syllabus.service.js';

type User = { id: string; name: string };
type Move = { studentId: string; fromClassId: string; toClassId: string | null; status: string; kind?: 'graduated' | 'withdrawn'; roll?: string };
// How a class is numbered anew at year-end (year.rollOrder).
const ROLL_ORDER = { name: 's.name, s.id', girlsFirst: "s.gender is distinct from 'female', s.name, s.id", boysFirst: "s.gender is distinct from 'male', s.name, s.id", admissionNo: 's.admission_no, s.id' } as const;

/**
 * Year-end. Classes are lasting sections (Grade 5 A is Grade 5 A every year): promotion moves students up to the next grade's
 * section as one batch that can be undone, the top grade leaves, detained students stay. A new year is drafted, then started:
 * classes, terms and fee due dates move to it and the old year is archived. Dues are never cleared, so they carry forward.
 */
@Injectable()
export class YearService implements OnModuleInit {
  constructor(
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly hubs: HubService,
  ) {}

  onModuleInit(): void {
    this.hubs.handle('retention.erase', (job) => this.eraseJob(job));
  }

  async view(t: TenantCtx): Promise<YearView> {
    const months = await this.settings.value<number>(t, 'privacy.retentionMonths', 36);
    const [years, runs, leavers] = await Promise.all([
      t.pool.query(`select y.*, y.starts_on::text s, y.ends_on::text e, (select count(*) from classes c where c.year_id = y.id)::int classes,
          (select count(*) from students s join classes c on c.id = s.class_id where c.year_id = y.id and s.status = 'active')::int students from academic_years y order by y.starts_on desc`),
      t.pool.query('select r.*, jsonb_array_length(r.moves) n, fy.label from_label, ty.label to_label from promotion_runs r left join academic_years fy on fy.id = r.from_year left join academic_years ty on ty.id = r.to_year order by r.created_at desc limit 20'),
      t.pool.query(`select id, name, admission_no, left_on::text left_on, coalesce(leaving_reason, '') reason, coalesce(leaving_kind, 'withdrawn') kind, transfer_to, (left_on + make_interval(months => $1))::date::text erase_after
          from students where status = 'left' and erased_at is null and left_on is not null order by left_on desc limit 500`, [months]),
    ]);
    const today = schoolToday();
    return {
      years: years.rows.map((y) => ({ id: y.id, label: y.label, startsOn: y.s, endsOn: y.e, status: y.status, classes: y.classes, students: y.students })),
      runs: runs.rows.map((r) => ({ id: r.id, fromYear: r.from_label ?? r.from_year, toYear: r.to_label ?? r.to_year, students: r.n, createdAt: r.created_at.toISOString(), undoneAt: r.undone_at?.toISOString() ?? null })),
      leavers: leavers.rows.map((l) => ({ id: l.id, name: l.name, admissionNo: l.admission_no, leftOn: l.left_on, reason: l.reason, kind: l.kind, transferTo: l.transfer_to ?? null, eraseAfter: l.erase_after, due: l.erase_after <= today })),
      retentionMonths: months,
    };
  }

  async createYear(t: TenantCtx, user: User, b: NewYearInput): Promise<void> {
    if (b.endsOn <= b.startsOn) throw new ApiError('validation', 'The year must end after it starts.', { fields: { endsOn: 'After the start.' } });
    if ((await t.pool.query("select 1 from academic_years where status = 'draft'")).rowCount) throw new ApiError('conflict', 'A new year is already drafted. Start it or change it first.');
    const cur = (await t.pool.query<{ id: string; ends_on: string }>("select id, ends_on::text from academic_years where status = 'current' limit 1")).rows[0];
    if (cur && b.startsOn <= cur.ends_on) throw new ApiError('validation', 'The new year must start after the current one ends.', { fields: { startsOn: tx('After {ends_on}.', { ends_on: cur.ends_on }) } });
    const id = newId('yr');
    await t.pool.query("insert into academic_years (id, label, starts_on, ends_on, current, status) values ($1,$2,$3,$4,false,'draft')", [id, b.label, b.startsOn, b.endsOn]);
    if (cur) await copyFees(t.pool, cur.id, id, b.raisePct);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'year.drafted', entity: 'year', entityId: id, detail: { label: b.label } });
  }

  /** Starts the drafted year: its classes move to it and its terms are copied a year on; the old year is archived and keeps its own fees. */
  async startYear(t: TenantCtx, user: User, id: string): Promise<void> {
    const y = (await t.pool.query<{ status: string; starts_on: Date }>('select status, starts_on from academic_years where id = $1', [id])).rows[0];
    if (!y) throw notFound('That year');
    if (y.status !== 'draft') throw new ApiError('conflict', 'Only a drafted year can be started.');
    // Starting archives the year students are in: they are promoted into the new one first.
    if (!(await t.pool.query('select 1 from promotion_runs where to_year = $1 and undone_at is null', [id])).rowCount) {
      throw new ApiError('conflict', 'Promote students into this year first. Starting it archives the year they are in now.');
    }
    const old = (await t.pool.query<{ id: string; starts_on: Date }>("select id, starts_on from academic_years where status = 'current' limit 1")).rows[0];
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      if (old) {
        await client.query("update academic_years set status = 'archived', current = false where id = $1", [old.id]);
        await client.query('update classes set year_id = $2 where year_id = $1', [old.id, id]);
        const shift = Math.round((y.starts_on.getTime() - old.starts_on.getTime()) / 86_400_000);
        await client.query(`insert into terms (id, year_id, name, starts_on, ends_on) select 'trm_' || substr(md5(random()::text), 1, 12), $2, name, starts_on + $3::int, ends_on + $3::int from terms where year_id = $1`, [old.id, id, shift]);
        await client.query(`insert into reporting_periods (id, year_id, name, starts_on, ends_on) select 'rpd_' || substr(md5(random()::text), 1, 12), $2, name, starts_on + $3::int, ends_on + $3::int from reporting_periods where year_id = $1`, [old.id, id, shift]);
        // Last year's syllabus is this year's plan to start from, a year on and with nothing marked.
        await copyTopics(client, { from: old.id, into: id });
        // A year drafted before its fees were set, or added as a row, gets last year's now.
        if (!(await client.query('select 1 from fee_structures where year_id = $1 limit 1', [id])).rowCount) await copyFees(client, old.id, id, 0);
      }
      await client.query('update fee_structures set year_id = $1 where year_id is null', [id]);
      await client.query("update academic_years set status = 'current', current = true where id = $1", [id]);
      await client.query('commit');
    } catch (e) {
      await client.query('rollback').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'year.started', entity: 'year', entityId: id });
  }

  async deleteDraft(t: TenantCtx, user: User, id: string): Promise<void> {
    await t.pool.query("delete from fee_structures where year_id = $1 and exists (select 1 from academic_years where id = $1 and status = 'draft') and not exists (select 1 from fee_invoices i join fee_structures f on f.id = i.structure_id where f.year_id = $1)", [id]);
    if ((await t.pool.query("select 1 from fee_structures f join academic_years y on y.id = f.year_id where y.id = $1 and y.status = 'draft' limit 1", [id])).rowCount) throw new ApiError('conflict', tx('Students are already billed for this year, so the draft stays.'));
    const r = await t.pool.query("delete from academic_years where id = $1 and status = 'draft'", [id]);
    if (!r.rowCount) throw new ApiError('conflict', 'Only a drafted year can be removed.');
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'year.draft.deleted', entity: 'year', entityId: id });
  }

  /**
   * Each class and where its students go by default: the next grade's class in the same medium (classes.mediums), with the same
   * letter where there is one; another medium only where the next grade has none in this one; else out of the school.
   */
  async preview(t: TenantCtx): Promise<PromotionPreview> {
    const { rows } = await t.pool.query<{ id: string; name: string; grade: number; section: string; medium: string | null; n: number }>(
      "select c.id, c.name, c.grade, c.section, c.medium, (select count(*) from students s where s.class_id = c.id and s.status = 'active')::int n from classes c order by c.grade, c.section");
    const outcome = async (o: 'repeat' | 'retake') => (await t.pool.query<{ id: string; name: string; className: string }>(
      `select s.id, s.name, c.name "className" from year_results r join academic_years y on y.id = r.year_id and y.status = 'current' join students s on s.id = r.student_id and s.status = 'active'
         join classes c on c.id = s.class_id where r.outcome = $1 order by c.grade, c.section, s.name`, [o])).rows;
    const dues = (await t.pool.query<{ total: string; n: string }>(
      `select coalesce(sum(owed), 0) total, count(distinct student_id) n from (select i.student_id, invoice_owed(i) owed
       from fee_invoices i join students s on s.id = i.student_id and s.status = 'active') x where owed > 0`)).rows[0]!;
    return {
      classes: rows.map((c) => {
        const next = rows.filter((x) => x.grade === c.grade + 1);
        const same = next.filter((x) => x.medium === c.medium);
        const pool = same.length ? same : next;
        const to = pool.find((x) => x.section === c.section) ?? pool[0];
        return { fromClassId: c.id, fromName: c.name, grade: c.grade, toClassId: to?.id ?? null, toName: to?.name ?? null, students: c.n };
      }),
      repeating: await outcome('repeat'),
      retaking: await outcome('retake'),
      dues: Number(dues.total), duesStudents: Number(dues.n),
    };
  }

  /** Moves every class at once (one statement, so Grade 4 can move into Grade 5 as Grade 5 moves on). */
  async promote(t: TenantCtx, user: User, b: PromotionInput): Promise<{ runId: string; moved: number; left: number }> {
    const to = (await t.pool.query<{ status: string; ends_on: Date; starts_on: string }>('select status, ends_on, starts_on::text from academic_years where id = $1', [b.toYear])).rows[0];
    if (!to) throw notFound('That year');
    if (to.status !== 'draft') throw new ApiError('conflict', 'Draft the next year first: students are promoted into it.');
    const from = (await t.pool.query<{ id: string; ends_on: string }>("select id, ends_on::text from academic_years where status = 'current' limit 1")).rows[0];
    const map = new Map(b.moves.map((m) => [m.fromClassId, m.toClassId]));
    const students = (await t.pool.query<{ id: string; class_id: string; roll_no: string }>("select id, class_id, roll_no from students where status = 'active' and class_id = any($1)", [[...map.keys()]])).rows;
    const order = await this.settings.value<'keep' | keyof typeof ROLL_ORDER>(t, 'year.rollOrder', 'keep');
    const moves: Move[] = students.map((s) => {
      const finished = !b.detained.includes(s.id) && map.get(s.class_id) === null;
      const leaving = b.leaving.includes(s.id) || finished;
      return { studentId: s.id, fromClassId: s.class_id, toClassId: b.detained.includes(s.id) || leaving ? s.class_id : map.get(s.class_id)!, status: leaving ? 'left' : 'active', ...(leaving ? { kind: finished ? 'graduated' : 'withdrawn' } : {}), roll: s.roll_no };
    });
    const leftOn = from?.ends_on ?? schoolToday();
    const runId = newId('prm');
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      await client.query(
        `update students s set class_id = m."toClassId", status = m.status, left_on = case when m.status = 'left' then $2::date else s.left_on end,
           leaving_reason = case when m.kind = 'graduated' then 'Completed the school' when m.status = 'left' then 'Left at the end of the year' else s.leaving_reason end,
           leaving_kind = case when m.status = 'left' then m.kind else s.leaving_kind end
         from jsonb_to_recordset($1::jsonb) as m("studentId" text, "toClassId" text, status text, kind text) where s.id = m."studentId"`, [JSON.stringify(moves), leftOn]);
      // Each class the students now sit in is numbered anew, where the school numbers its rolls by a rule.
      if (order !== 'keep') {
        await client.query(`update students s set roll_no = r.n::text from (select s.id, row_number() over (partition by s.class_id order by ${ROLL_ORDER[order]}) n from students s
          where s.id = any($1) and s.status = 'active') r where s.id = r.id`, [moves.filter((m) => m.status === 'active').map((m) => m.studentId)]);
      }
      await client.query('insert into promotion_runs (id, from_year, to_year, moves, created_by) values ($1,$2,$3,$4,$5)', [runId, from?.id ?? '', b.toYear, JSON.stringify(moves), user.id]);
      // Each student moved up keeps it in their class history, dated the day the new year starts.
      await client.query(`insert into class_moves (id, student_id, from_class_id, to_class_id, moved_on, run_id, by_id)
        select 'cmv_' || substr(md5(random()::text || m."studentId"), 1, 12), m."studentId", m."fromClassId", m."toClassId", $2::date, $3, $4
        from jsonb_to_recordset($1::jsonb) as m("studentId" text, "fromClassId" text, "toClassId" text, status text) where m.status = 'active' and m."toClassId" <> m."fromClassId"`,
      [JSON.stringify(moves), to.starts_on, runId, user.id]);
      await client.query('commit');
    } catch (e) {
      await client.query('rollback').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
    const left = moves.filter((m) => m.status === 'left').length;
    await letGo(t.pool, moves.filter((m) => m.status === 'left').map((m) => m.studentId));
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'year.promoted', entity: 'year', entityId: b.toYear, detail: { moved: moves.length - left, left, detained: b.detained.length } });
    return { runId, moved: moves.length - left, left };
  }

  /** Puts every student back where the run found them. Only the latest run, and only once. */
  async undo(t: TenantCtx, user: User, runId: string): Promise<void> {
    const latest = (await t.pool.query<{ id: string; moves: Move[]; undone_at: Date | null }>('select id, moves, undone_at from promotion_runs order by created_at desc limit 1')).rows[0];
    if (!latest || latest.id !== runId) throw new ApiError('conflict', 'Only the latest promotion can be undone.');
    if (latest.undone_at) throw new ApiError('conflict', 'This promotion was already undone.');
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      await client.query(
        `update students s set class_id = m."fromClassId", status = 'active', roll_no = coalesce(m.roll, s.roll_no), left_on = case when m.status = 'left' then null else s.left_on end,
           leaving_reason = case when m.status = 'left' then null else s.leaving_reason end,
           leaving_kind = case when m.status = 'left' then null else s.leaving_kind end
         from jsonb_to_recordset($1::jsonb) as m("studentId" text, "fromClassId" text, status text, roll text) where s.id = m."studentId"`, [JSON.stringify(latest.moves)]);
      await client.query('delete from class_moves where run_id = $1', [runId]);
      await takeBackDeposits(client, latest.moves.filter((m) => m.status === 'left').map((m) => m.studentId));
      await client.query('update promotion_runs set undone_at = now() where id = $1', [runId]);
      await client.query('commit');
    } catch (e) {
      await client.query('rollback').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'year.promotion.undone', entity: 'year', entityId: runId });
  }

  async leaver(t: TenantCtx, user: User, b: LeaverInput): Promise<void> {
    await markLeft(t.pool, b.studentId, b);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'student.left', entity: 'student', entityId: b.studentId, detail: { leftOn: b.leftOn, reason: b.reason, kind: b.kind } });
  }

  async rejoin(t: TenantCtx, user: User, studentId: string): Promise<void> {
    await putBack(t.pool, studentId);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'student.rejoined', entity: 'student', entityId: studentId });
  }

  /**
   * Erases leavers past the retention period (queued by the console after two people approved). Money records stay, as the law
   * asks, under "Erased student"; everything that names or pictures the child goes.
   */
  private async eraseJob(job: Job): Promise<string> {
    const s = await this.hubs.schoolPool(job.schoolId ?? '');
    if (!s) return 'School not found.';
    const months = Number((await s.pool.query<{ value: number }>("select value from settings where key = 'privacy.retentionMonths'")).rows[0]?.value ?? 36);
    const ids = (await s.pool.query<{ id: string }>("select id from students where status = 'left' and erased_at is null and left_on + make_interval(months => $1) <= $2::date", [months, schoolToday()])).rows.map((r) => r.id);
    if (!ids.length) return 'Nobody is past the retention period.';
    const files = (await s.pool.query<{ storage_key: string }>("select storage_key from files where deleted_at is null and ((kind in ('student_photo','student_document') and owner_id = any($1)) or (kind = 'homework_submission' and split_part(owner_id, ':', 2) = any($1)) or (kind in ('observation_photo','health_photo') and owner_id = any($1)) or (kind = 'daily_photo' and id in (select jsonb_array_elements_text(file_ids) from daily_reports where student_id = any($1))))", [ids])).rows;
    const store = await this.hubs.hub.resolve('storage', s.id, s.slug).catch(() => null);
    for (const f of files) await store?.adapter.storage?.remove(store.ctx, f.storage_key).catch(() => undefined);
    await s.pool.query("update files set deleted_at = now() where deleted_at is null and ((kind in ('student_photo','student_document') and owner_id = any($1)) or (kind = 'homework_submission' and split_part(owner_id, ':', 2) = any($1)) or (kind in ('observation_photo','health_photo') and owner_id = any($1)) or (kind = 'daily_photo' and id in (select jsonb_array_elements_text(file_ids) from daily_reports where student_id = any($1))))", [ids]);
    await s.pool.query('delete from gallery_tags where student_id = any($1)', [ids]);
    await s.pool.query('delete from transport_assignments where student_id = any($1)', [ids]);
    // The child's own days, health and progress go whole; a concern still open is the school's to finish first.
    for (const table of ['daily_reports', 'progress_cards', 'progress_notes', 'health_notes', 'health_medicines', 'health_accidents', 'health_checkups', 'daycare_bookings', 'daycare_days']) await s.pool.query(`delete from ${table} where student_id = any($1)`, [ids]);
    await s.pool.query("delete from concerns where student_id = any($1) and status = 'closed'", [ids]);
    // Guardians who have no other child at the school go too.
    await s.pool.query('delete from student_guardians where student_id = any($1)', [ids]);
    await s.pool.query("update files set deleted_at = now() where kind = 'guardian_photo' and deleted_at is null and owner_id in (select g.user_id from guardians g where not exists (select 1 from student_guardians sg where sg.guardian_id = g.id))");
    await s.pool.query('delete from guardians g where not exists (select 1 from student_guardians sg where sg.guardian_id = g.id)');
    await s.pool.query(
      "update students set name = 'Erased student', dob = '2000-01-01', blood_group = null, house = null, avatar_url = null, address = null, user_id = null, erased_at = now() where id = any($1)", [ids]);
    await s.pool.query("insert into audit_log (id, actor_name, action, entity, detail) values ($1, 'Tangent', 'retention.erased', 'student', $2)", [newId('aud'), JSON.stringify({ count: ids.length, months })]);
    return `Erased ${ids.length} leavers past ${months} months.`;
  }
}

type Db = { query: (sql: string, values?: unknown[]) => Promise<{ rowCount: number | null; rows: any[] }> };

/** Records that a student left: the day, why and where to; they come off the roll and give up what held a place for them. */
export async function markLeft(db: Db, studentId: string, b: LeavingDetails): Promise<void> {
  const r = await db.query("update students set status = 'left', left_on = $2, leaving_reason = $3, leaving_kind = $4, transfer_to = $5 where id = $1 and status = 'active'",
    [studentId, b.leftOn, b.reason, b.kind, b.kind === 'transferred' ? b.transferTo ?? null : null]);
  if (!r.rowCount) throw notFound('That student');
  await letGo(db, [studentId]);
}

/** Puts a student who was marked as left back on the roll. */
export async function putBack(db: Db, studentId: string): Promise<void> {
  const r = await db.query("update students set status = 'active', left_on = null, leaving_reason = null, leaving_kind = null, transfer_to = null where id = $1 and status = 'left' and erased_at is null", [studentId]);
  if (!r.rowCount) throw notFound('That student');
  await takeBackDeposits(db, [studentId]);
}

/**
 * A student who leaves gives up what holds a place for them: their seat on a bus, their places in the library's queue, their
 * meeting times still to come, and requests still waiting for leave or an early pick-up. What they owe (fees, books out) and
 * what they may still ask for (a transfer certificate) stay with the office; a deposit they paid becomes their credit.
 */
async function letGo(db: Db, ids: string[]): Promise<void> {
  if (!ids.length) return;
  await returnDeposits(db, ids);
  await db.query('delete from transport_assignments where student_id = any($1)', [ids]);
  await db.query("update library_reservations set status = 'cancelled', cancel_reason = 'Left the school' where student_id = any($1) and status in ('waiting','ready')", [ids]);
  await db.query("update meeting_slots set student_id = null, booked_by = null, booked_mode = null, note = '', booked_at = null where student_id = any($1) and starts_at > now()", [ids]);
  await db.query(`update approvals set status = 'withdrawn', decided_at = now(), decision_note = 'Left the school'
    where status = 'pending' and ((kind = 'leave' and payload->>'studentId' = any($1)) or (kind = 'gate_pass' and subject_ref = any($1)))`, [ids]);
  await db.query("update gate_passes set state = 'cancelled' where student_id = any($1) and state in ('consent','pending')", [ids]);
}

/**
 * Next year's fees, from this year's: due a year on, each title naming the new year (Tuition Q1 2026-27) as the school wrote it, and
 * raised by a percentage if asked. This year's stay as they were billed.
 */
async function copyFees(db: Db, from: string, to: string, raisePct: number): Promise<void> {
  const { rows } = (await db.query(
    `select f.head, f.title, f.amount::float8 amount, (f.due_on + (n.starts_on - y.starts_on))::text due_on, f.grade, f.category, f.plan, f.choice_id,
       extract(year from y.starts_on)::int "from", extract(year from n.starts_on)::int "to" from fee_structures f join academic_years y on y.id = f.year_id, academic_years n where f.year_id = $1 and n.id = $2`, [from, to])) as unknown as { rows: Record<string, unknown>[] };
  if (!rows.length) return;
  await db.query(
    `insert into fee_structures (id, year_id, head, title, amount, due_on, grade, category, plan, choice_id)
     select id, $2, head, title, amount, due_on, grade, category, plan, choice_id from jsonb_to_recordset($1::jsonb) as x(id text, head text, title text, amount numeric, due_on date, grade int, category text, plan text, choice_id text)`,
    [JSON.stringify(rows.map((f) => ({ ...f, id: newId('fst'), title: rollYear(f.title as string, f.from as number, f.to as number), amount: roundToCurrency((f.amount as number) * (1 + raisePct / 100)) }))), to]);
}

/** A title's year (2026-27, 2026–27, 2026/27, 2026-2027, or 2026 alone) moved from the year starting in `from` to the one starting in `to`. */
export function rollYear(title: string, from: number, to: number): string {
  const short = (n: number) => String(n % 100).padStart(2, '0');
  return title.replace(new RegExp(`\\b${from}(\\s*[-–/]\\s*)(${from + 1}|${short(from + 1)})\\b|\\b${from}\\b`, 'g'), (_m, sep?: string, end?: string) =>
    sep === undefined ? String(to) : `${to}${sep}${end!.length === 4 ? to + 1 : short(to + 1)}`);
}
