# Database architecture audit

9 December 2026. Read-only audit of Tangent's PostgreSQL schema, done on the local Sunrise Valley database (`.tangent-data/pg`,
PostgreSQL 18). Nothing was changed on it: every session ran with `default_transaction_read_only = on`. The proposed scripts
were tried on a throwaway copy on a separate server, then thrown away (§8).

| File | What it is |
|---|---|
| this file | Report: the schema as it is, problems (confirmed apart from possible), the recommended design, performance, migration plan |
| [data-dictionary.md](data-dictionary.md) | Every table and column of the recommended schema: type, null, default, keys, checks, indexes; changes marked |
| [sql/00_preflight.sql](sql/00_preflight.sql) | Read-only: 64 rules the data must meet before the change; each must report 0 |
| [sql/school_10_expand.sql](sql/school_10_expand.sql) | The school change: 70 constraints (NOT VALID), 4 indexes added, 2 duplicates dropped, 1 primary key, 1 default |
| [sql/school_20_validate.sql](sql/school_20_validate.sql) | Validates the 70 constraints against old rows without blocking writes |
| [sql/school_30_backfill.sql](sql/school_30_backfill.sql) | Data fix: guardian relation `Parent` → `parent` (after its code fix) |
| [sql/school_40_contract_later.sql](sql/school_40_contract_later.sql) | Later, each after its code change: drop two duplicate columns, fee-head keys |
| [sql/registry_10_expand.sql](sql/registry_10_expand.sql) | Registry: BRIN on `message_log`, backup size to bigint, invoice → school key |
| [sql/registry_20_retention.sql](sql/registry_20_retention.sql) | Batched retention for `message_log` and `metrics_minute` (for a daily job) |
| [sql/school_90_rollback.sql](sql/school_90_rollback.sql), [sql/registry_90_rollback.sql](sql/registry_90_rollback.sql) | Exact reverse of the expand scripts |
| [sql/99_postcheck.sql](sql/99_postcheck.sql) | Read-only: confirms the result |

**Status.** Steps 1–4 of the plan (§7) ship as migrations: school `0090_keep_records_and_receipts` (school_10 without the
`exam_marks (student_id)` index and the `fee_invoices_student_idx` drop, which `0088` and `0089` on main already made) and
`0091_validate_records_keys` (school_20 and school_30), and registry `0029_message_log_time_backup_size` (registry_10), with the code
changes of step 1. `packages/db/src/migrate.test.ts` fails the build if a class or money key cascades again, a key is left unvalidated,
or a table loses its primary key. Steps 5 (retention, waiting for the owner's periods) and 6 (school_40) are still to do.

The scripts use the repository's migration format (`-- kind:` header, no `BEGIN`): `packages/db/src/migrate.ts` wraps each file in
one transaction. They live here, not in `packages/db/migrations/`, because a file there would run on every school at the next deploy.

**Verdict.** The schema is in good shape for production and does not need a redesign. Every table but one has a primary key,
money is exact `numeric(16,3)`, every time is `timestamptz`, keys are consistent, and the data holds 0 orphans on every reference
checked. What it needs is narrow: one confirmed data-loss path (deleting a past year's class erases its attendance and marks),
cascades that could delete receipts, 42 references the database does not enforce, missing checks on values the code treats as
closed lists, two duplicate indexes, four missing ones, and two platform tables that grow for ever.

---

## 1. The database as it is

### Shape

Two kinds of database, both created by forward-only SQL migrations (`packages/db/migrations/{registry,school}`, expand →
backfill → contract, a 15 s statement limit set by migration 0007):

| | Registry (one for the platform) | School (one per school) |
|---|---|---|
| Migrations applied | 29 | 88 |
| Tables | 44 | 92 |
| Views | 0 | 4 (`attendance_days`, `slot_times`, `live_slots`, `draft_slots`) |
| Functions, triggers, enum types | none | none |
| Foreign keys | 15 | 116 |
| Size on the test school | 22.6 MB | 45.0 MB |

Conventions the whole schema follows, and which the audit keeps:

- **Ids** are text: a readable prefix and 10 random base-32 characters (`stu_7k3m9q2x4d`, `packages/db/src/ids.ts`), 14 bytes.
- **Money** is `numeric(16,3)` (exact; three decimals for currencies like the Omani rial, migration 0030); pg returns it as a JS number (`packages/db/src/index.ts:8`).
- **Times** are `timestamptz`, days are `date`; **clock times** of the timetable, exams, meetings and bus stops are text `HH:MM`.
- **Statuses** are text, a few with CHECK lists; school-editable lists (relationships, enquiry stages, fee categories) live in `settings`.
- **Snapshots on purpose**: `requester_name`, `by_name`, `school_name`… keep the name as it was when the row was written (audit, receipts).
- **JSONB** holds documents read whole: settings values, form fields and answers, approval payloads, import reports, provisioning steps.
- **Isolation is by database**: a school's data never shares a table with another school's, so no table needs a `school_id`.

### Size and data patterns (test school: 849 students, 1,311 guardians, 63 staff, 24 classes, 171 school days)

| Table | Rows | Total size | Pattern |
|---|---:|---:|---|
| attendance_marks | 141,737 | 20.2 MB | 62 bytes a row; ~830 rows a school day; 93% `present` |
| exam_marks | 10,356 | 1.8 MB | 52 exams × subjects × students |
| fee_invoices | 5,188 | 1.2 MB | 4 heads (tuition 50%, transport, annual, activity) |
| payments | 5,100 | 1.3 MB | upi 38%, netbanking 25%, cheque 13%, card 12%, cash 12% |
| attendance_sessions | 4,080 | 0.8 MB | one register per class per day (`part = 'day'` throughout) |
| import_batches | 28 | 2.9 MB | the move-in; its `changes` JSONB is what undo replays |
| registry `message_log` | 12,526 | 5.3 MB | all written in 27 minutes of the move-in; 328 bytes a row |
| registry `sandbox_files` | 1,617 | 6.0 MB | the test inbox's stored files (bytea), test mode only |

Other observations: one academic year is current; every student has exactly one primary guardian; no duplicate guardian phones,
roll numbers or class sections; no invoice is overpaid; no exam mark exceeds its maximum. `pg_stat_user_tables` scan counters were
zero (the server had just started), so index usage was judged from the code's queries and `EXPLAIN`, not from production statistics.

### Entity relationships

The core of the school database (dashed lines: references the proposal turns into foreign keys; the full list is in §2 C5).

```mermaid
erDiagram
  academic_years ||--o{ classes : "year_id"
  academic_years ||--o{ terms : "year_id"
  academic_years ||--o{ reporting_periods : "year_id"
  classes ||--o{ students : "class_id"
  classes ||--o{ attendance_sessions : "class_id (no longer cascades)"
  classes ||--o{ exams : "class_id (no longer cascades)"
  classes ||--o{ homework : "class_id (no longer cascades)"
  classes ||--o{ diary_entries : "class_id (no longer cascades)"
  classes ||--o{ period_marks : "class_id (no longer cascades)"
  classes ||--o{ timetable_slots : "class_id"
  users ||--o| staff : "user_id"
  users ||--o{ user_roles : "user_id"
  roles ||--o{ user_roles : "role_id"
  users ||--o| guardians : "user_id"
  users ||--o| students : "user_id"
  students ||--o{ student_guardians : "student_id"
  guardians ||--o{ student_guardians : "guardian_id"
  attendance_sessions ||--o{ attendance_marks : "session_id"
  students ||--o{ attendance_marks : "student_id"
  exams ||--o{ exam_subjects : "exam_id"
  subjects ||--o{ exam_subjects : "subject_id"
  exams ||--o{ exam_marks : "exam_id"
  students ||--o{ exam_marks : "student_id"
  exams ||..o{ exam_results : "exam_id (new FK)"
  students ||--o{ fee_invoices : "student_id (no longer cascades)"
  fee_invoices ||--o{ payments : "invoice_id (no longer cascades)"
  payments ||--o{ refunds : "payment_id"
  fee_invoices ||--o{ payment_orders : "invoice_id"
  students ||..o{ payment_orders : "student_id (new FK)"
  payments ||..o{ payment_orders : "payment_id (new FK)"
  fee_heads ||..o{ fee_invoices : "head (FK later, school_40)"
  homework ||--o{ homework_submissions : "homework_id"
  transport_routes ||--o{ transport_stops : "route_id"
  transport_routes ||--o{ transport_assignments : "route_id"
  students ||--o| transport_assignments : "student_id"
  transport_routes ||--o{ bus_trips : "route_id"
  bus_trips ||--o{ bus_trip_marks : "trip_id"
  students ||..o{ bus_trip_marks : "student_id (new FK)"
  library_books ||--o{ library_loans : "book_id"
  students ||--o{ library_loans : "student_id"
  students ||..o{ library_reservations : "student_id (new FK)"
  notices ||--o{ notice_reads : "notice_id"
  users ||..o{ notice_reads : "user_id (new FK)"
  threads ||--o{ thread_messages : "thread_id"
  files ||..o{ gallery_tags : "file_id"
  students ||..o{ gallery_tags : "student_id (new FK)"
  students ||--o{ certificates : "student_id"
  approvals ||..o{ certificates : "approval_id (new FK)"
```

The registry, in brief:

```mermaid
erDiagram
  cells ||--o{ schools : "cell"
  plans ||--o{ schools : "plan"
  schools ||--o{ compliance_items : "school_id"
  schools ||--o{ integration_routes : "school_id"
  integration_connections ||--o{ integration_routes : "connection_id"
  integration_connections ||--o{ integration_templates : "connection_id"
  integration_connections ||--o{ integration_hook_events : "connection_id"
  schools ||..o{ invoices : "school_id (new FK)"
  invoices ||--o{ invoice_payments : "invoice_id"
  console_users ||--o{ console_sessions : "user_id"
  console_users ||--o{ console_otp : "user_id"
  vault_items ||--o{ vault_versions : "item_id"
  vault_items ||--o{ vault_files : "item_id"
  schools ||..o{ message_log : "school_slug (by slug, no key: holds 'console')"
```

---

## 2. Confirmed problems

Each one is shown by the data, by the code, or by running it on the copy (§8).

**C1. Deleting a past year's class erases that year's records.** *Data loss.* `attendance_sessions`, `period_marks`, `exams`,
`homework` and `diary_entries` reference `classes` with `ON DELETE CASCADE`. Promotion (`year.service.ts:136`) moves every student
to the new year's classes, so last year's classes have no students left, and Setup (`setup.ts:15`) deletes a class whenever no row
blocks it. On the copy, emptying one class the way promotion does and deleting it as Setup does removed **171 attendance
registers, 5,980 attendance marks and 491 exam marks** (cascading on to `attendance_marks`, `exam_marks`, `homework_submissions`,
`diary_acks`). Fix: those five keys become `NO ACTION`; `setup.ts:99` already turns the refusal (`23503`) into its "still in use"
message. `timetable_slots` and `period_times` keep their cascade: they are configuration, not records.

**C2. A cascade could delete receipts.** `fee_invoices.student_id` and `payments.invoice_id` are `ON DELETE CASCADE`. No code deletes
a student today (erasure, `year.service.ts:197`, anonymises), and the one invoice delete (`certificates.service.ts:188`) skips
invoices with payments. On the copy, deleting a student with paid fees *succeeded* and took their receipts with it. Fix: `NO ACTION`,
so the rule the code keeps by care becomes the database's.

**C3. Cancelling a certificate can stop half-way.** `certificates.service.ts:181-188` runs three statements without a transaction:
marks the certificate cancelled, withdraws its approval, then deletes its unpaid invoice. `payment_orders.invoice_id` has no
`ON DELETE` rule, so when a family had opened an online checkout for that fee the delete fails after the first two steps took
effect. Found by reading the code, not reproduced. Fix in code: one transaction, and keep the invoice when a payment order exists.

**C4. Two duplicate indexes.** `substitutions_uq` and `substitutions_slot_date_uq` are the same unique index on `(slot_id, date)`;
`fee_invoices_student_idx (student_id)` is the leading column of `fee_invoices_student_due_idx (student_id, due_on)`. Each costs
every insert and update a second index write and buys nothing.

**C5. 42 references the database does not enforce.** Columns that hold only ids of another table (0 orphans in each, checked) but
have no foreign key, so a bug or a manual fix can leave a dangling id: `gallery_tags.student_id`, `gallery_reports.file_id/user_id`,
`gallery_albums.class_id/event_id`, `notice_reads.user_id`, `library_reservations.student_id`, `library_loans.staff_user_id/fine_invoice_id`,
`payment_orders.student_id/payment_id`, `certificates.approval_id/invoice_id`, `gate_passes.approval_id/pickup_id`,
`bus_trip_marks.student_id/stop_id`, `bus_trips.driver_id`, `bus_near_sent.stop_id`, `exam_results.exam_id`, `threads.student_user_id`,
`thread_messages.sender_id`, `pickups.pickup_id`, `pickup_people.photo_file_id`, `visitors.photo_file_id`, `import_uploads.batch_id`,
`photo_imports.file_id`, `timetable_slots.cover_teacher_id/published_teacher_id/published_cover_id/published_subject_id`,
`user_prefs.user_id`, `data_requests.user_id`, `form_responses.user_id/student_id`, `report_schedules.class_id`,
`refunds.requested_by/approved_by`, `files.thumb_id`, `promotion_runs.from_year/to_year`; and in the registry `invoices.school_id`.
Each gets the `ON DELETE` rule that matches what the row means without its parent (a read receipt goes with its user; a loan keeps
its record and forgets the staff member). References **not** turned into keys, on evidence:
`files.owner_id`, `approvals.subject_ref`, `audit_log.entity_id` (point at different tables by kind); `message_log.connection_id`
(holds `sandbox`, a connection that exists only in code, `hub.ts:59`); `message_log.school_slug` (holds `console`); the registry's
other `school_id` columns (a wizard dry run creates and then hard-deletes a school with provisioning rows, `wizard.ts:171`, and
history must outlive a school); `fee_invoices.head` (see P1).

**C6. Values the code treats as closed lists are not checked.** `attendance_marks.status` and `period_marks.status` (`ATTENDANCE_MARKS`
in `packages/contracts/src/config.ts:24`), `students.leaving_kind` (`LEAVING_KINDS`), `students.status` (the code writes only
`active` and `left`), `users.kind` (`staff`, `guardian`, `student`). The data matches every list today.

**C7. Money, ranges and clock times are not checked.** Nothing stops a refund larger than its payment, a waiver larger than its
invoice, a negative mark, a year ending before it starts, or a period at `25:00`. The data breaks none of these (preflight), so they
are checks of what the application already assumes. Clock times stay text, with a format check (see "Not recommended").

**C8. A list key is written as its label.** The school's relationship list is keyed `mother`, `father`, `parent`…
(`packages/contracts/src/lists.ts:45`), but `students.service.ts:353` writes `'Parent'` and the column default is `'Parent'`: one
guardian on the test school has a relation no list item matches, so it cannot be shown in Hindi or Gujarati. Fix: the code writes
`parent`, the default becomes `parent`, the row is corrected (`school_30`).

**C9. Two platform tables grow for ever.** Nothing deletes from `message_log` (every message sent, with its body and recipient)
or `metrics_minute` (one row per school per minute). Their readers look back 11 months and 2 days at most. See §6 for the growth.

**C10. A table without a primary key.** `bus_near_sent` has a unique index on all its columns but no primary key (a table without
one cannot publish updates or deletes through logical replication). Its unique index is promoted in place.
`period_times` stays as it is: its `class_id` is null for the school-wide row by design, which a primary key cannot hold.

**C11. A backup's size overflows at 2 GiB.** `school_backups.bytes` is `integer`. Becomes `bigint`, with `Number(r.bytes)` in
`backups.ts:143` (pg returns bigint as a string; only numeric has a parser here).

## 3. Possible improvements (not defects today)

**P1. Fee heads as a foreign key.** `fee_invoices.head` and `fee_structures.head` hold `fee_heads.key`, and `fees.service.ts:145`
refuses to remove a head in use, but check-then-delete is not atomic and two writers insert a head that may not exist:
late fines (`fees.service.ts:309`, `'fine'`) and transport (`transport.service.ts:193`, `'transport'`), while library and
certificates upsert theirs first (`library.service.ts:202`, `certificates.service.ts:160`). Today a fine invoice shows no head name
(`fees.service.ts:82` left-joins). Upsert the two heads, then add the key (`school_40`).

**P2. `transport_assignments.route` copies `transport_routes.name`.** Kept in step by hand on rename (`transport.service.ts:119`);
0 of 308 rows differ. Four readers to move to a join first, then drop (`school_40`).

**P3. `exam_results.exam` duplicates `exam_id`.** A published-results snapshot (`learning.service.ts:538`) whose primary key uses
the duplicate. Keep the table (three screens read it without recomputing); drop the duplicate once the legacy fallback goes (`school_40`).

**P4. `staff_leave_adjustments.year_label` joins `academic_years.label`**, which is not unique. A `year_id` key would be firmer; it
touches the leave-balance code and its import, so it waits for that area's next change.

**P5. ID arrays in JSONB and arrays** (`meetings.class_ids/teacher_ids`, `diary_entries.file_ids`, `thread_messages.file_ids`,
`staff.looks_after`, `report_schedules.to_ids`) are not enforced. Each is read whole with its row and holds a handful of ids;
a join table would add writes and code for no query that needs it. Revisit if one is ever searched by member.

**P6. Text values that differ only in case.** `enquiries.source` holds `walk-in` (9) and `Walk-in` (1). It is a free list
(no CHECK possible); the import could normalise it.

## 4. Not recommended, and why

- **UUIDs or bigint ids.** The prefixed text ids are 14 bytes (a UUID is 16), readable in logs, URLs and support, and used by every
  table, import, backup and the app. Changing them is a rewrite of every key for no measured gain.
- **`time` columns for clock times.** pg returns `time` as `HH:MM:SS`; every reader compares and prints `HH:MM` text. A CHECK gives
  the integrity without touching the API, the admin and the app.
- **PostgreSQL enum types.** Adding a value to an enum is a migration that cannot run inside the runner's transaction on older
  servers and cannot remove one; CHECK lists change with an ordinary migration.
- **Partitioning `attendance_marks`** (or any school table). At ~183,000 rows (~26 MB with indexes) a school year, ten years is a few
  hundred MB per school: B-tree lookups stay in memory and partitioning would only add planning cost and primary-key constraints.
- **Indexing every unindexed foreign key** (57 in the school database). An FK index matters when parent rows are deleted or the
  child is searched by that column. Students and users are never deleted, and the children that are searched get one in §5.
- **Removing name snapshots** (`by_name`, `requester_name`, `school_name`…). They record who and what at the time, and survive
  renames and erasure; that is their job.

## 5. Recommended architecture

The architecture stays: registry plus a database per school, text ids, exact money, expand/contract migrations. The changes are
the ones in §2 and the indexes below; [data-dictionary.md](data-dictionary.md) lists every table and column of the result, with each
type, null rule, default, key, check and index, and marks what changed.

Indexes added, each for a query the code runs with no index that starts with its filter:

| Index | Query it serves | Before → after (test school) |
|---|---|---|
| `exam_marks (student_id)` | marks of given students: `office.service.ts:486`, `family.service.ts:302` | full scan of the primary-key index, 10.2 ms → index lookup, 0.17 ms |
| `payments (paid_on)` | the month's collections: `fees.service.ts:45,52` | sequential scan → bitmap index scan; 0.77 → 0.21 ms |
| `fee_invoices (due_on)` | school-wide dues: `fees.service.ts:42`, `students.service.ts:147,191` | sequential scan → index once the table outgrows a few pages |
| `attendance_sessions (date)` | the whole school's day: `dashboard.service.ts:56,58`, `attendance.service.ts:261` | registers for one date without a class |

Each is on a table written a few hundred times a day at most; the extra write per row is negligible. The two duplicates dropped
(C4) save more write work than these add to `fee_invoices`.

## 6. Performance and growth

**Access patterns.** School reads are narrow: one student, one class, one day or one month. The busiest tables
(`attendance_marks`, `exam_marks`) are keyed by their parent and read through it. The `attendance_days` view groups marks per
student per day; PostgreSQL pushes `student_id` and `date` filters into it, so it reads only the rows asked for (checked with
`EXPLAIN`). Writes are small transactions from staff (a register, a receipt); imports are the only bulk writes and run in one
transaction each.

**Growth per school** (from 171 days of the test school): `attendance_marks` ~183,000 rows a year; with period attendance on,
`period_marks` ~8 times that (~1.5 million rows, ~150 MB a year). Comfortable for B-tree indexes; revisit at about 50 million rows.

**Growth in the registry** is where the volume is. `cells.max_schools` is 50. Assuming two messages a family a school day (attendance,
notices, fees): ~570,000 `message_log` rows a school a year, ~28 million and ~10 GB a year for 50 schools; `metrics_minute` 525,600
rows a school a year, ~26 million for 50. Hence:

1. **Retention now** (`registry_20_retention.sql`): 13 months of messages (the longest reader is 11 months), 35 days of minute
   metrics, deleted in batches of 5,000 by a daily job. The periods are a policy choice for the owner.
2. **BRIN on `message_log.created_at` now.** The time reads across all schools scan the table; a BRIN index is a few pages on an
   append-only column. (On the test copy every message is from the same 27 minutes, so the planner rightly still scans; the index
   pays once the table spans months.)
3. **Monthly partitions of `message_log` later**, when it passes about 10 million rows or more than ~10 schools are live: retention
   then drops a month instead of deleting millions of rows. It is not proposed as a script now: partitioning changes the primary key
   to `(id, created_at)`, so the delivery-callback update by `provider_message_id` must be checked first (`hub.ts`).

**JSONB.** Used for documents read and written whole, which is what it is for. None is filtered inside a WHERE except
`job_queue.payload ->> 'day'` (has its expression index) and `approvals.payload ->> 'studentId'` (`year.service.ts:228`, on pending
approvals only, a small set). No GIN index is warranted.

## 7. Migration plan

**Order and dependencies.**

| Step | What | Needs first | Rollback |
|---|---|---|---|
| 0 | `00_preflight.sql` on every school (and the registry query in `registry_10`) | — | read-only |
| 1 | Code: `certificates.service.ts` cancel in one transaction and keeping invoices with payment orders (C3); `setup.ts` wording for a class that has records (hi, gu too); `students.service.ts:353` writes `parent`; `backups.ts:143` `Number(r.bytes)` | — | revert the commit |
| 2 | `school_10_expand.sql` then `school_20_validate.sql` on each school | 0, and 1 for the wording | `school_90_rollback.sql` |
| 3 | `registry_10_expand.sql` | 1 (`Number(r.bytes)`) | `registry_90_rollback.sql` |
| 4 | `school_30_backfill.sql` | 1 (`parent`) | none needed |
| 5 | Retention job using `registry_20_retention.sql` | the owner's retention periods | restore from backup |
| 6 | `school_40_contract_later.sql`, each part after its code change is live | P1, P2, P3 code changes | restore the column from backup |

To ship steps 2–4 through the normal path, copy the files into `packages/db/migrations/{school,registry}/` with the next numbers;
the runner applies them to every school at deploy, each school in its own transaction under an advisory lock.

**Lock budget.** On the full copy (176,307 rows) the expand ran in 46 ms and the validation in 48 ms. Adding a NOT VALID foreign
key takes a brief `SHARE ROW EXCLUSIVE` lock on both tables; adding a NOT VALID check, or dropping a key, a brief `ACCESS EXCLUSIVE`
on its table (no rows are read, so it lasts milliseconds); validation takes only `SHARE UPDATE EXCLUSIVE`, so reads and writes continue. Each script sets `lock_timeout = '5s'`, so a
busy table makes the migration fail and roll back cleanly instead of queueing every request behind it. Index builds are plain
(the runner's transaction rules out `CONCURRENTLY`); the largest, on `attendance_sessions`, takes milliseconds at a school's size.

**Validation.** `00_preflight.sql` before (every rule 0); `99_postcheck.sql` after (every check `ok`); the behaviour tests of §8.

## 8. Trial on a throwaway copy

A separate PostgreSQL 18 server was started in a temporary folder, the repository's migrations built both schemas, and the local
school and registry were copied in through the repository's own backup and restore (`backupDatabase` read the source in read-only
sessions). Results:

- Preflight: 64 rules, 0 failing. Expand 46 ms, validate 48 ms; registry expand 12 ms.
- Postcheck: all 6 checks ok.
- Before the change, deleting an emptied class removed 171 registers, 5,980 attendance marks and 491 exam marks, and deleting a
  student with paid fees succeeded. After: both refused (`23503`).
- After: an attendance mark `bogus`, a period at `25:00`, a refund above its payment and a gallery tag for a missing student are all
  refused; Setup deleting a new, empty class and the certificate path deleting an unpaid invoice still work.
- `school_30` left 0 `Parent` rows; `school_40` runs (rolled back); `registry_20` runs (rolled back).
- Rollback: `school_90` and `registry_90` restored every constraint and index definition exactly; re-applying after rollback works.

**Not checked.** The production databases on Render (only the local test school was read; their sizes and data may differ, which
is what the preflight is for); real query statistics (counters were reset); the API and app test suites against the changed schema
(the scripts were not put into the migrations folder); the C3 failure itself (found by reading code).
