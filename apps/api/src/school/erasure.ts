import { schoolToday } from '@tangent/contracts';
import { enqueue, newId, UNDO_DAYS, type Job, type pg } from '@tangent/db';
import type { HubService } from './hub.service.js';

type Fate = 'keep' | 'delete' | { delete: string } | { clear: string };

const NAME = 'Erased student';

/**
 * What erasing a past student does to each table that points at one. A row that is only about the child goes. A row the school
 * still needs stays under "Erased student", with what was written about the child cleared: the money and the registers because
 * the law asks for them, results and lists because the class's own would no longer add up. erase.test.ts fails on a table, and
 * on a text in one that stays, nobody has decided on.
 */
export const STUDENT_DATA: Record<string, Fate> = {
  // The money.
  fee_invoices: 'keep', daycare_bills: 'keep', payment_orders: { clear: "decline_note = ''" }, fee_credits: { clear: "note = ''" }, stock_moves: { clear: "note = ''" },
  // The registers, and the class's results.
  attendance_marks: 'keep', period_marks: 'keep', class_moves: 'keep', exam_marks: 'keep', exam_results: 'keep', event_entries: 'keep',
  year_results: { clear: `result = result || '{"name": "${NAME}", "remark": "", "waiver": null}'` },
  // A book's loans, a meeting's times, the year's applications, and a certificate whose QR code must still say it is genuine.
  library_loans: { clear: "fine_note = ''" },
  meeting_slots: { clear: "student_id = null, booked_by = null, booked_mode = null, booked_at = null, note = ''" },
  enquiries: { clear: `child_name = '${NAME}', guardian_name = '', phone = '', email = null, second_parent = null, dob = null, note = '', scores = '{}', docs = '{}', answers = '{}', points = '[]',
    category = '', category_ref = '', decline_reason = '', from_hash = null` },
  certificates: { clear: "purpose = '', body = '', note = '', requested_by_name = ''" },
  // A concern still open is the school's to finish first.
  concerns: { delete: "status = 'closed'" },
  attendance_waivers: 'delete', bus_trip_marks: 'delete', daily_reports: 'delete', daycare_bookings: 'delete', daycare_days: 'delete', diary_acks: 'delete', diary_remarks: 'delete', event_rsvps: 'delete',
  exam_remarks: 'delete', form_responses: 'delete', gallery_tags: 'delete', gate_passes: 'delete', health_accidents: 'delete', health_checkups: 'delete', health_medicines: 'delete', health_notes: 'delete',
  homework_submissions: 'delete', late_arrivals: 'delete', library_reservations: 'delete', meeting_attendance: 'delete', pickup_people: 'delete', pickups: 'delete', progress_cards: 'delete', progress_notes: 'delete',
  sibling_links: 'delete', student_areas: 'delete', student_concessions: 'delete', student_guardians: 'delete', student_options: 'delete', threads: 'delete', transport_assignments: 'delete',
};

/** The student's own row: it stays by its admission number, which is what the receipts and the registers name. */
export const ERASED_ROW = `name = '${NAME}', dob = '2000-01-01', given_name = null, family_name = null, name_local = null, gender = null, blood_group = null, house = null, avatar_url = null, address = null,
  address_parts = '{}', custom = '{}', papers = '{}', roll_no = '', fee_category = null, leaving_reason = null, transfer_to = null, user_id = null`;

/** Requests about money: who agreed to it stays with the money, without the reason they were given. */
const MONEY = "kind in ('fee_waiver', 'receipt_cancel')";

interface Person { id: string; name: string; phone: string | null; email: string | null }

/**
 * Erases leavers past the retention period (queued by the console after two people agreed). `again` only goes over those erased
 * before, for what an older version or an import that could still be undone left behind: nobody new without the two people.
 */
export async function eraseJob(hubs: HubService, job: Job, again = false): Promise<string> {
  const s = await hubs.schoolPool(job.schoolId ?? '');
  if (!s) return 'School not found.';
  const registry = hubs.hub.o.pool as unknown as pg.Pool;
  const months = Number((await s.pool.query<{ value: number }>("select value from settings where key = 'privacy.retentionMonths'")).rows[0]?.value ?? 36);
  const students = (await s.pool.query<{ id: string; name: string; due: boolean }>(
    "select id, case when erased_at is null then name else concat_ws(' ', given_name, family_name) end name, erased_at is null due from students where status = 'left' and (erased_at is not null or (not $3 and left_on + make_interval(months => $1) <= $2::date))", [months, schoolToday(), again])).rows;
  const due = students.filter((x) => x.due).length;
  if (!due && !(again && students.length)) return 'Nobody is past the retention period.';
  // Queued first, so a job that stops half-way cannot lose it.
  if (due) await enqueue(registry, 'retention.again', s.id, {}, new Date(Date.now() + (UNDO_DAYS + 1) * 86_400_000));

  const ids = students.map((x) => x.id);
  // The family goes too, unless another child of theirs is here or they work here.
  const guardians = (await s.pool.query<Person>('select id, name, phone, email from guardians g where not exists (select 1 from student_guardians where guardian_id = g.id and not student_id = any($1))', [ids])).rows;
  const users = (await s.pool.query<Person>(
    `select id, name, phone, email from users u where kind <> 'staff' and not exists (select 1 from staff where user_id = u.id)
       and not exists (select 1 from guardians where user_id = u.id and not id = any($1)) and not exists (select 1 from students where user_id = u.id and not id = any($2))`, [guardians.map((g) => g.id), ids])).rows;
  const accounts = users.map((u) => u.id);
  const family = guardians.map((g) => g.id);
  const people = [...ids, ...family, ...accounts];
  const names = [...students, ...guardians, ...users].map((p) => p.name).filter(Boolean);
  const addresses = [...guardians, ...users].flatMap((p) => [p.phone, p.email?.toLowerCase()]).filter(Boolean);
  // What the log and the files may be kept under: the people, and the records that are theirs.
  const theirs = [...people, ...(await s.pool.query<{ id: string }>(
    `select id from certificates where student_id = any($1) union all select id from gate_passes where student_id = any($1) union all select id from enquiries where student_id = any($1)
     union all select id from threads where student_id = any($1) or guardian_id = any($2) or student_user_id = any($3)
     union all select id from approvals where subject_ref = any($1) or payload->>'studentId' = any($1)`, [ids, family, accounts])).rows.map((r) => r.id)];

  // Photos, papers and their small copies, replaced ones too; the class report cards printed while they were here; and zips of photos read long ago.
  const files = (await s.pool.query<{ id: string; storage_key: string }>(
    `with mine as (select id from files where owner_id = any($1) or split_part(owner_id, ':', 2) = any($1) or created_by = any($2)
        or id in (select jsonb_array_elements_text(file_ids) from daily_reports where student_id = any($3))
        or id in (select file_id from card_batches where created_at < now() - make_interval(months => $4)) or id in (select file_id from photo_imports where done_at < now() - make_interval(days => $5)))
     select id, storage_key from files where id in (select id from mine) or owner_id in (select 'thumb:' || id from mine)`, [theirs, accounts, ids, months, UNDO_DAYS])).rows;
  // They leave the storage first: one that cannot be reached stops the job, which is tried again, with nothing half done.
  if (files.length) {
    const store = await hubs.hub.resolve('storage', s.id, s.slug);
    for (let i = 0; i < files.length; i += 20) await Promise.all(files.slice(i, i + 20).map((f) => store.adapter.storage!.remove(store.ctx, f.storage_key)));
  }

  const c = await s.pool.connect();
  try {
    await c.query('begin');
    await c.query('set local statement_timeout = 0');
    await c.query("delete from files where id = any($1) and kind <> 'photo_zip'", [files.map((f) => f.id)]);
    await c.query('update files set deleted_at = coalesce(deleted_at, now()) where id = any($1)', [files.map((f) => f.id)]);
    await c.query('delete from card_batches where created_at < now() - make_interval(months => $1)', [months]);
    await c.query('delete from enquiry_followups where enquiry_id in (select id from enquiries where student_id = any($1))', [ids]);
    for (const [table, fate] of Object.entries(STUDENT_DATA)) {
      if (fate === 'keep') continue;
      await c.query(typeof fate === 'object' && 'clear' in fate ? `update ${table} set ${fate.clear} where student_id = any($1)` : `delete from ${table} where student_id = any($1)${fate === 'delete' ? '' : ` and ${fate.delete}`}`, [ids]);
    }
    await c.query('delete from sibling_links where other_id = any($1)', [ids]);
    await c.query('delete from threads where guardian_id = any($1) or student_user_id = any($2)', [family, accounts]);
    await c.query(`update approvals set title = '${NAME}', subtitle = '', decision_note = '', payload = payload - 'reason', steps_done = (select coalesce(jsonb_agg(x - 'note'), '[]') from jsonb_array_elements(steps_done) x)
      where ${MONEY} and subject_ref = any($1)`, [ids]);
    await c.query(`delete from approvals where not ${MONEY} and (subject_ref = any($1) or payload->>'studentId' = any($1))`, [ids]);
    // The log keeps who did what and when, not about whom. A few lines only name the child, among others' or in passing.
    await c.query(
      `update audit_log set detail = '{}' where detail <> '{}' and (entity_id = any($1) or detail->>'studentId' = any($1) or detail->>'student' = any($2) or detail->>'child' = any($2)
         or exists (select 1 from unnest($2::text[]) n where strpos(', ' || (detail->>'names') || ', ', ', ' || n || ', ') > 0))`, [theirs, names]);
    await c.query("update audit_log set actor_id = null, actor_name = 'Erased' where actor_id = any($1)", [accounts]);
    // What was brought in from files: what can no longer be undone needs none of it, and undoing a newer one must not bring them back.
    await c.query("update import_uploads set content = '' where status <> 'new' and at < now() - make_interval(days => $1)", [UNDO_DAYS]);
    await c.query(`update import_batches set changes = '[]', report = report || '{"notes": [], "skipped": []}' where at < now() - make_interval(days => $1)`, [UNDO_DAYS]);
    await c.query("update photo_imports set unmatched = '[]' where done_at < now() - make_interval(days => $1)", [UNDO_DAYS]);
    await c.query(
      `update import_batches b set changes = (select coalesce(jsonb_agg(x || jsonb_build_object('updated',
          (select coalesce(jsonb_agg(u), '[]') from jsonb_array_elements(x->'updated') u where not coalesce(u->>'student_id', u->>'id', '') = any($1)))), '[]') from jsonb_array_elements(b.changes) x)
       where changes <> '[]'`, [people]);
    await c.query('delete from guardians where id = any($1)', [family]);
    await c.query('delete from users where id = any($1)', [accounts]);
    await c.query(`update students set ${ERASED_ROW}, erased_at = coalesce(erased_at, now()) where id = any($1)`, [ids]);
    if (due) await c.query("insert into audit_log (id, actor_name, action, entity, detail) values ($1, 'Tangent', 'retention.erased', 'student', $2)", [newId('aud'), JSON.stringify({ count: due, months })]);
    // What was sent to them, and everything sent before the period began: a message to a teacher names a child too. What each cost stays.
    await registry.query(`update message_log set to_addr = 'erased', subject = null, body = '', vars = '{}' where school_slug = $1 and to_addr <> 'erased' and (created_at < now() - make_interval(months => $2) or lower(to_addr) = any($3))`, [s.slug, months, addresses]);
    await registry.query('delete from sandbox_messages where school_slug = $1 and (created_at < now() - make_interval(months => $2) or lower(to_addr) = any($3))', [s.slug, months, addresses]);
    await c.query('commit');
  } catch (e) {
    await c.query('rollback').catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
  return due ? `Erased ${due} leavers past ${months} months.` : `Nobody new. What was left of ${ids.length} erased before is gone.`;
}
