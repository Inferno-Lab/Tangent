# Stage 2: database audit (read-only)

Date: 2026-12-10. Nothing in the repository or in either development database was changed.

**Source:** the local development server at 127.0.0.1:54329, PostgreSQL 18.4. It holds two databases, `registry` and `school_sunrise_valley`. Both were read in read-only transactions.

**Scripts:** `packages/db/migrations/{registry,school}` on `main` at `6b23f091`. They were applied by the project's own runner (`packages/db/dist/migrate.js`) to a throwaway embedded PostgreSQL 18.4 in the scratchpad, which was deleted when the run finished.

**Not inspected:** the Render deployment (`tangent.uno`). Its locale, applied migrations and data are unknown.

**Evidence:** the catalogues (scripts, scripts up to what dev applied, dev), the data profile and the scripts that made them were
kept in the session's scratchpad; the comparisons and figures they produced are the ones below.

## 1. Canonical schema

The canonical schema is the migration files run in filename order by `migrate.ts`. This is the only path every database takes: dev, tests, provisioning a new school and the server's start-up migration. The code has no second schema to compare against. Drizzle describes the registry tables for typing only and never generates SQL.

- **School set:** 92 files (`0000`–`0091`). They create 92 tables, 4 views (`attendance_days`, `draft_slots`, `live_slots`, `slot_times`) and 174 indexes, and use only the `plpgsql` extension.
- **Registry set:** 30 files (`0000`–`0029`). They create 44 tables (counting `schema_migrations`), 74 indexes and 1 sequence (`console_audit.seq`, a `bigserial`).
- **Not used in either set:** functions, triggers, identity columns, generated columns and explicit `COLLATE`.

## 2. Scripts vs the development database

### 2.1 Migration history

| Database | Files | Applied | Not applied | Applied under a tag that no longer exists | Edited after applying |
|---|---|---|---|---|---|
| registry | 30 | 29 | `0029_message_log_time_backup_size` | none | none |
| school_sunrise_valley | 92 | 92 | `0090_keep_records_and_receipts`, `0091_validate_records_keys` | `0087_hot_lookup_indexes`, `0088_drop_redundant_invoice_index` | none |

Dev was built on 2026-12-09 at 05:18 UTC, which is before PR #89 merged `0029`, `0090` and `0091`.

**The renamed tags (finding D1).** `hot_lookup_indexes` and `drop_redundant_invoice_index` were applied at 05:18 as `0087_*` and `0088_*`. At 05:20 they were applied again under their final names, `0088_*` and `0089_*`. The runner identifies a migration by its file name, so renumbering a file makes it run a second time. Both files happen to be idempotent (`if not exists` / `if exists`), so nothing broke. A renumbered non-idempotent migration would fail, or apply twice, on every database that ran the old name.

### 2.2 Catalogue diff

**All scripts vs dev:**

| Area | Registry | School |
|---|---|---|
| Tables / views | identical (43 / 0) | identical (95 relations, including the 4 views) |
| Columns | 1 differs | 1 differs |
| Constraints | 1 only in the scripts | 71 only in the scripts, 7 only in dev |
| Indexes | 1 only in the scripts | 4 only in the scripts, 2 only in dev |
| Sequences, extensions, functions, triggers | identical | identical |

**Scripts up to what dev has applied vs dev:** identical in every area for both databases (`cat_upto_*.json` against `cat_dev_*.json`).

Every discrepancy is therefore an **unapplied migration**. None is a manual change, a historical leftover or unexplained.

| # | Object | Scripts | Dev | Class | Comes from |
|---|---|---|---|---|---|
| 1 | `school_backups.bytes` | bigint | integer | unapplied | registry `0029` |
| 2 | `invoices.invoices_school_id_fk` | FK to `schools(id)` | none | unapplied | registry `0029` |
| 3 | `message_log_created_brin` | BRIN on `created_at` | none | unapplied | registry `0029` |
| 4 | `guardians.relation` default | `'parent'` | `'Parent'` | unapplied | school `0090` |
| 5 | 5 class-record FKs (attendance_sessions, period_marks, exams, homework, diary_entries → classes) | NO ACTION, renamed `*_class_id_fk` | ON DELETE CASCADE | unapplied (fixes the data-loss path C1) | `0090` |
| 6 | `fee_invoices → students`, `payments → fee_invoices` | NO ACTION | ON DELETE CASCADE | unapplied (keeps receipts) | `0090` |
| 7 | 44 new FKs (gallery, library, transport, timetable, refunds, files.thumb_id, promotion_runs and others) | present | none | unapplied | `0090` |
| 8 | 22 CHECK constraints (status lists, money ranges, date order, `HH:MM` times) | present | none | unapplied | `0090` |
| 9 | `bus_near_sent_pkey` | PK built from the unique index | unique index `bus_near_sent_trip` only | unapplied | `0090` |
| 10 | `substitutions_uq` | dropped (duplicate of `substitutions_slot_date_uq`) | present | unapplied | `0090` |
| 11 | `payments_paid_on_idx`, `fee_invoices_due_on_idx`, `attendance_sessions_date_idx` | present | none | unapplied | `0090` |

**Will the pending migrations apply cleanly to the dev data?** Yes. I counted the rows that would break each new FK, CHECK and primary key, read-only against dev: **0**. There are no orphan registry invoices. The largest backup is 3.9 MB, well under the 2 GiB integer limit. One guardian row still says `'Parent'`; `0091` line 79 rewrites it to `'parent'`.

### 2.3 Environment discrepancy

| | Dev server | Throwaway server built from the same `initdb` call |
|---|---|---|
| Collation / ctype | `C.UTF-8` / `C.UTF-8` (libc) | `C` / `C` (libc) |

`dev.ts` runs `initdb -E UTF8` with no `--locale`, so the locale comes from the shell that started it. The scripts set no collation either, so a hosted server keeps its provider's default, which is often `en_US.UTF-8`. **The same scripts can sort and case-fold differently on different machines (D2).** Section 3.6 covers what this means.

## 3. Audit

These figures describe the dev data. Sunrise Valley is a mid-year test school: 177,680 school rows (32 of 92 tables empty) and 44,418 registry rows. The school database is 43 MB and the registry 36 MB.

### 3.1 Sizes

| Table | Rows | Total | Indexes |
|---|---|---|---|
| attendance_marks | 142,577 | 19.8 MB | 10.5 MB |
| import_batches | 28 | 2.8 MB | — (jsonb `changes` up to 2.3 MB per row) |
| exam_marks | 10,356 | 2.0 MB | 1.1 MB |
| payments | 5,099 | 1.3 MB | 0.6 MB |
| fee_invoices | 5,202 | 1.1 MB | 0.4 MB |
| registry `message_log` | 21,252 | 10.3 MB | 2.5 MB |
| registry `sandbox_files` | 1,621 | 9.7 MB | 0.2 MB (test-only file store) |

`attendance_marks` is about half of a school's database. It grows by roughly 183,000 rows per school year (the audit's figure), so it is the table where key width counts.

### 3.2 Primary keys and ids

| | School | Registry |
|---|---|---|
| Single-column text PKs | 68 | 41 |
| Composite PKs | 22 | 3 |
| Integer PKs | 1 | 0 |
| Tables with no PK | `period_times` (its nullable `class_id` is by design) | none |
| FK type mismatches | 0 of 157 | 0 of 16 |

There are two kinds of text keys:
- **Generated ids:** `<prefix>_` plus 10 random base-32 characters from `newId`, 14 characters in total. Every row in every generated-id table has one prefix and the same length, with one exception: `attendance_sessions` has one id `att_…` of 29 characters among 4,103 `ses_…` ids (D3). It is probably a deterministic id written by another code path; Stage 3 should trace it.
- **Natural keys:** `settings.key`, `meta.key`, `fee_heads.key`, `plans.key`, `cells.key`, `console_settings.key`, `jobs.name`, `import_mappings.signature` (up to 82 characters) and `sandbox_files.key` (a storage path of up to 93 characters). These are names, not surrogate ids, and should stay text whatever is decided for generated ids.

**Size of a generated id on disk:** 15 bytes (a 1-byte header plus 14 characters), against 8 bytes for bigint and 16 for UUID. In `attendance_marks` the key is `(session_id, student_id)`, so each index entry carries two text ids. *Estimate, not measured:* with bigint keys, its primary-key and `student_id` indexes would shrink by about 30–40%, roughly 3–4 MB of the 10.5 MB. Stage 9 has to measure this on a copy before it is claimed.

**Who depends on the text form:**
- the API contracts (zod `string` ids)
- URLs and deep links
- all 38 Flutter models (`final String id`)
- backups as JSON rows
- the import engine, which matches by business keys but writes `newId` values
- the console's audit trail and the error reports

### 3.3 Foreign keys and delete behaviour

| | School (after `0090`) | Registry |
|---|---|---|
| FKs | 157 | 16 |
| CASCADE | 68 | 8 |
| SET NULL | 63 | 1 |
| NO ACTION | 26 | 7 |

`0090` already removes the two cascades that lost data: class records, and invoices and receipts.

**Unindexed FK columns:** 94 in the school database, 7 in the registry. Most belong to tables that are small or whose parent is never deleted, which is the audit's reason for leaving them (§4). These are worth looking at in Stage 3 because the child table is large and its parent can be deleted:
- `timetable_slots` (1,056 rows): `subject_id`, `cover_teacher_id`, `published_teacher_id`, `published_cover_id`, `published_subject_id`. Deleting a subject or a user scans this table five times.
- `exam_marks(subject_id)` (10,356 rows) and `exam_subjects(subject_id)`
- `payments(recorded_by)`, `attendance_sessions(marked_by)` and `files(thumb_id)`, all SET NULL on a user or file delete

### 3.4 Indexes and query patterns

- **No redundant prefix indexes** in either database once `0090` drops `substitutions_uq`.
- **39 school indexes** have not been scanned since the server started (2026-12-09 05:18). Most of them enforce uniqueness (`*_key`, `*_uq`, `*_unique`, `*_pk`) and must stay. The non-unique ones to review against real queries in Stage 3:
  - `students_name_idx`, `exams_class_idx`, `period_marks_student_idx`, `exam_marks_student_idx`
  - `enquiries_phone_idx`, `enquiries_stage_idx`, `threads_last_idx`, `audit_entity_idx`
  - `import_batches_at_idx`, `sessions_user_idx`, `students_user_idx`, `devices_user`, `payment_orders_invoice`
  - `staff_leave_adjustments_user`, `pickup_people_student`, `room_bookings_room_date`, `staff_machine_id`, `users_phone_digits_idx`

  One day of dev traffic is not proof that an index is unused.
- **Heaviest sequential scans since the server started** (dataset load plus the browser flows):

  | Table | Seq scans | Rows read | Rows | Cause |
  |---|---|---|---|---|
  | attendance_sessions | 33,295 | 136.5 M | 4,104 | Queries filter by `date` alone (`dashboard.service.ts:58`, `attendance.service.ts:261`, `kinds.ts:649`), and the only index starts with `class_id`. `0090` adds `attendance_sessions_date_idx`. |
  | attendance_marks | 952 | 106.8 M | 142,577 | Mostly joined from the sessions above; re-measure after `0090`. |
  | timetable_slots | 8,853 | 8.5 M | 1,056 | Small table; review in Stage 3. |
  | user_roles | 66,069 | 3.9 M | 59 | Small table; a seq scan is cheapest at this size. |
  | registry message_log | 1,018 | 17.2 M | 21,252 | Range queries on `created_at` (`integrations.ts:60/213/219`, `ops.ts:722`) had no index. `0029` adds the BRIN index. |

  `pg_stat_statements` is not installed, so these causes come from reading the code, not from per-query timings.

### 3.5 Data types

| Check | Result |
|---|---|
| `timestamp without time zone` | none (every instant is `timestamptz`) |
| `varchar` / `char` | none (`text` throughout, which costs nothing in PostgreSQL) |
| Text columns holding only dates | none |
| Text columns holding only numbers | `library_books.isbn`, which is an identifier with leading zeros and must stay text |
| Integers near overflow | none; the only one was `school_backups.bytes`, fixed by `0029` |
| Money | `numeric` throughout; `0090` adds range checks |
| `double precision` | `lat`/`lng` on staff_attendance, transport_stops, events and bus_positions. Approximate values are fine for map positions. |
| Clock times as `text HH:MM` | Kept by the earlier audit; `0090` adds format checks |
| Phones | text (E.164 since migration 0035) |
| jsonb | 86 columns. Only `import_batches.changes` is large (average 97 KB, largest 2.3 MB). It is a per-import change log read whole, which is a fair use of jsonb, but it is the main candidate for a retention period. The rest are settings, payloads and step lists under 1 KB. Id arrays kept in jsonb or arrays are listed in the earlier audit (P5). |
| Nullable columns with no nulls in the dev data | 15 school and 6 registry columns, such as `users.phone`, `students.admitted_on`, `staff.joined_on`, `library_loans.student_id/book_id` and `transport_assignments.route_id`. Test data alone cannot decide these; each needs the business rule (staff without a phone, for example). |

### 3.6 Collation

| | Dev | Throwaway | Hosted |
|---|---|---|---|
| Collation | `C.UTF-8` | `C` | unknown, often `en_US.UTF-8` |

The schema sets no column collation.

- **Speed:** under `C`/`C.UTF-8`, text keys already compare byte by byte, so on dev there is **no locale cost to remove**. My earlier answer assumed one was there.
- **User-facing sorting:** under `C`, `order by name` (34 queries in the API code, such as `order by u.name` and `order by s.name`) sorts by code point. Upper case sorts before lower case and accented Latin letters sort last. On the test data this changes nothing, because all 849 student names are ASCII and capitalised.
- **Case folding:** under a `C` ctype, `lower()` and `ILIKE` (20 uses) fold only ASCII. Unique emails use `lower(email)` (`users_email_uq`).
- **Decision needed:** in Stage 3, choose one explicit locale for every environment. Either set it at database creation (in `dev.ts` and the provisioning driver), or keep `C` for keys and add `COLLATE` only where text is shown or searched. That replaces whatever each machine happens to have.

### 3.7 Operations

- Each database sets `statement_timeout = 15s` and `idle_in_transaction_session_timeout = 10s` (migration 0007).
- Migrations run in one transaction with a 5 s `lock_timeout`. `CREATE INDEX CONCURRENTLY` is not possible inside the runner (noted in `0090`).
- No extension is needed beyond `plpgsql`. `pg_stat_statements` would be needed to measure queries in Stage 9.

## 4. Findings

| Id | Finding | Severity | Proposed handling |
|---|---|---|---|
| D1 | The runner keys migrations by file name, so a renumbered file runs again. | Medium: a non-idempotent migration would fail or run twice. | Stage 3: key a migration by its own stable id, or fail CI when an applied tag disappears from the folder. |
| D2 | The database locale is not pinned; it follows the shell or the hosting provider. | Medium: different sorting and case folding between environments. | Stage 3: choose one locale and pin it in `dev.ts` and the provisioning driver. |
| D3 | One `attendance_sessions.id` does not match the `ses_` pattern. | Low | Stage 3: trace which code writes it. |
| D4 | The dev databases are behind `main` by `0029`, `0090` and `0091`. | Low on dev, unknown for the hosted database | The server applies them on its next start; the dev data passes every new constraint. |
| A1 | Generated text ids cost 15 bytes against bigint's 8. Only `attendance_marks` (and later `period_marks`) is large enough to notice. | Low (estimate) | Stage 3: a table-by-table key decision with measured sizes, and the cost to the API, the app and backups. |
| A2 | 94 unindexed FKs; about 10 matter (timetable_slots, exam_marks, the SET NULL columns on payments and sessions). | Low | Stage 3: add indexes only where a delete or a query needs one. |
| A3 | `import_batches.changes` grows without a limit. | Low | Stage 3: a retention period (the owner's decision; step 5 of the earlier audit is waiting on it). |
| A4 | 15 + 6 nullable columns hold no nulls in the test data. | Needs business rules | Stage 3: ask the owner, column by column. |

## 5. Not checked

- **The Render deployment:** its migration state, locale and data.
- **Query timings:** without `pg_stat_statements` and `EXPLAIN ANALYZE` on a copy, which belongs to Stage 9. The scan figures above are cumulative counters.
- **Indexes for the import, backup and restore paths** under load.
- **The `att_` session id:** its origin is not traced (D3).
