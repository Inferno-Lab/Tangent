# Stage 3: proposed database architecture

Date: 2026-12-10. **Implemented since** (school migrations `0092` and `0093`, registry `0030`); [`final-report.md`](../final-report.md) says what shipped and how it was checked. The text below is the proposal as it was written, before anything had changed.

Every number marked *measured* comes from a throwaway PostgreSQL 18.4 in the scratchpad, loaded with a read-only copy of the dev data. These are local measurements, not production ones.

**Companion files:**
- `tables.md` (next to this file): every table (95 school, 43 registry) with its columns, types, null rules, defaults, primary key, foreign keys and their on-delete actions, unique constraints, checks and indexes, as proposed, with each change marked.
- The measurement scripts (key types, collations, session ids, migration feasibility) ran in a session scratchpad; their method and results are recorded here.

## 1. The proposal in one screen

The architecture stays as it is: a registry database plus one database per school, text ids, exact money and expand/contract migrations through the project's own runner. The evidence did not support a key-type rewrite. It did support four targeted changes and one runner fix.

| # | Change | Why | Measured / evidence | App impact |
|---|---|---|---|---|
| **C1** | Every key column gets `COLLATE "C"`: 333 columns, namely primary keys, foreign keys, `*_id`/`*_ids`, `key`, `slug`, `signature`. | Key comparisons become byte comparisons on every server, whatever locale the server was created with. | Under the hosted-style `en_US.UTF-8` collation, the day-roll join took 0.59–1.06 ms; under `C` it took 0.30 ms. The libc `C.UTF-8` collation dev uses took 0.42–0.47 ms. | None: equality is unchanged and ids are lower-case ASCII. |
| **C2** | Registers marked through the API get a `newId('ses')` id instead of `att_<classId>_<date>[_part]`. | That id was 29 characters against 14 and is repeated in every attendance mark. | `attendance_marks` drops from 28.2 MB to 19.6 MB for the same 142,577 rows (**−31%**); its indexes drop from 16.7 MB to 10.3 MB. | One line in `attendance.service.ts`. No code parses `att_` ids. |
| **C3** | Generated ids stay text. Natural keys stay text. No table moves to bigint or UUID. | Bigint saves size but not time. UUID saves neither. Both change the API contract, the app and backups. | §3 | None |
| **C4** | Three foreign-key indexes, on child tables that grow every year and whose parent the code deletes. | Deleting a parent no longer scans the whole child table. | The rows each delete would scan: §5 | None |
| **C5** | The migration runner treats a renumbered migration with unchanged content as already applied. | On dev, two migrations ran twice after a rebase renumbered them (Stage 2, D1). | Root cause traced (§6) | None (runner only) |
| **C6** | Apply the pending `0029`, `0090` and `0091` to the target. | They are already canonical: keys that keep records and receipts, 22 checks, the date and created-at indexes. | Dev data violates none of them (Stage 2) | Already in `main` |

**Decisions that need you** (§9): how names should sort (D-A), 21 nullable columns (D-B), and how long import change logs are kept (D-C).

## 2. C1: key columns compare in `C`

**The problem.**
- The schema sets no collation, so every text column takes its database's default, which comes from whatever made the database.
- Dev has libc `C.UTF-8`. A throwaway built by the same code came out as `C`. The hosted Neon server and a school's own "PostgreSQL server" connection have the provider's default, often `en_US.UTF-8`.
- Under a libc locale, every comparison of a text key goes through `strcoll`.

**Measured** on 142,577 marks and 4,104 sessions. Each query was run 500 times after 50 warm-up runs, and each variant was run twice in opposite orders.

| Key type and collation | Marks size (heap + indexes) | One student's history | One day's roll (join) |
|---|---|---|---|
| bigint | 7.1 + 7.0 MB | 0.20–0.22 ms | 0.24–0.28 ms |
| uuid | 9.3 + 10.3 MB | 0.19–0.20 ms | 0.25 ms |
| text `C` | 9.3 + 10.3 MB | 0.20–0.21 ms | 0.30–0.31 ms |
| text builtin `pg_c_utf8` | 9.3 + 10.3 MB | 0.21 ms | 0.29 ms |
| text ICU `und-x-icu` | 9.3 + 10.3 MB | 0.21 ms | 0.31–0.37 ms |
| text libc `C.UTF-8` (dev today) | 9.3 + 10.3 MB | 0.24–0.51 ms | 0.42–0.47 ms |
| text libc `en_US.UTF-8` (typical hosted) | 9.3 + 10.3 MB | 0.21–0.31 ms | **0.59–1.06 ms** |

**How.** One new migration, `school/0092_key_columns_collate_c.sql` and `registry/0030_key_columns_collate_c.sql`, an *expand* migration. It drops the 4 views, runs `alter column … type text collate "C"` on each key column (one `alter table` per table), and creates the 4 views again unchanged.
- *Measured* on the scripts' schema: 240 school columns in 90 tables and 93 registry columns in 43 tables, in one transaction. All 157 + 16 foreign keys stayed valid and no foreign key had mismatched collations afterwards.
- On the scripts' schema with no rows it took 255 ms and 90 ms. Stage 5 measures it with the data.
- PostgreSQL rewrites no table for this change, because `text` to `text` is binary compatible. It does rebuild the indexes on those columns, under an `ACCESS EXCLUSIVE` lock for the length of the migration, which is milliseconds at school size.

**Why columns, not the database locale.**
- PostgreSQL 17+ could create each database with `LOCALE_PROVIDER builtin`, but that needs PostgreSQL 17 or later on every server a school may use. It would also need edits at all six places that create a database (`dev.ts` ×3, the provisioning driver, `platform.ts`, `backups.ts`), and it would leave existing schools as they are.
- A column collation lives in the schema, so the migration runner carries it to every existing and future school.

**What does not change.**
- Names, titles, notes, addresses and every other human text keep the database default. Whether to pin that is decision D-A.
- Equality, uniqueness and joins give identical results: all collations here are deterministic and the ids are lower-case ASCII.
- A side benefit: `like 'prefix%'` on a key column can now use its B-tree index.

**Risk.** Ordering by id changes only on `en_US` servers, where `_` is ignored when sorting. No query uses id order for meaning; they use `created_at` or names.

**Rollback.** A contract migration that sets `collate "default"` the same way. It is a metadata change and loses no data.

## 3. C3: why the ids stay text, table by table

**Size** (*measured*). Bigint keys would shrink `attendance_marks` from 19.6 MB to 14.1 MB (−28%) for one school year. Over ten years that is about 55 MB per school. UUID is the same size as today's text ids, because it is 16 bytes against 15 for text.

**Speed** (*measured*). Point lookups and joins on bigint, UUID and text under `C` are within 0.05 ms of each other (the §2 table).

**Cost of bigint or UUID.** Each of these would have to change:
- **The family API contract.** It exposes subject ids without their `sub_` prefix and adds the prefix back (`family.service.ts:20,576,586,647,657,672`; `auth.controller.ts:165`).
- **All 38 Flutter models** (`final String id`).
- **The zod contracts**, the URLs and the deep links.
- **Backups.** Restoring an old backup would need an id map.
- **The import engine**, which writes ids before inserting (`kinds.ts`).
- **The deterministic ids** (`role_<key>`, `res_<student>_<exam>`).
- **The console audit trail and the error reports.**

That is several weeks of work and a data migration for every school, to save about 5 MB a year in the largest table. Under C2 the same table saves 8.6 MB a year with a one-line change.

| Group | Tables | Key today | Proposed | Reason |
|---|---|---|---|---|
| Generated surrogate ids (`newId`) | 66 school, 35 registry (students, users, classes, attendance_sessions, fee_invoices, payments, …) | `text` `<prefix>_<10 chars>` | **Keep text**, plus `COLLATE "C"` (C1) | Exposed in the API, the app, URLs and backups. Same speed as bigint under `C`. Readable in support and logs. |
| Natural keys | settings, meta, fee_heads, plans, cells, console_settings, jobs, flags, translations (composite), import_mappings.signature, sandbox_files.key | `text` | **Keep text**, plus `C` | They are names. A surrogate would add a join and a unique index for nothing. |
| Association tables | 22 school and 3 registry composite keys (attendance_marks, student_guardians, user_roles, exam_marks, …) | composite of text ids | **Keep composite.** Column order checked against each table's main query (appendix). | No surrogate is needed. The composite key is the natural uniqueness rule. |
| `period_times` | no primary key | — | **Keep without one** | Its `class_id` is null for the school-wide row by design. The unique index `period_times_uq` on `(day, COALESCE(class_id, ''), period)` already enforces it. |
| `schema_migrations` | `tag text` | — | Keep | Runner's own table |
| `console_audit.seq` | `bigserial` | — | Keep | An ordering sequence for the hash chain, not a key |

**Bigint for `attendance_marks` alone?** That would need bigint ids on `attendance_sessions` and `students`, and so on every table that refers to them. A mixed scheme gives the cost without most of the gain. Not proposed.

## 4. C2: one id form for attendance registers

- **Today:**
  - The import engine writes `ses_<10>` (`kinds.ts:667`).
  - The marking endpoint writes `att_<classId>_<date>[_part]` (`attendance.service.ts:155`).
  - The register's real identity is already the unique key `(class_id, date, part)`, and the endpoint's `on conflict … returning id` keeps an existing id. So the built id carries no meaning.
  - In production almost every register is marked through the API, so almost every attendance mark would carry the 29-character form.
- **Change:** in `attendance.service.ts:155`, `let sid = newId('ses')`.
- **Everything that touches these ids:** `attendance.service.ts`, `dashboard.service.ts:58`, `visitors.service.ts:492/519`, `kinds.ts:649/667` and the test `moving-in.test.ts:47`. A literal `att_kept` stays valid, because any text id is accepted. Nothing parses `att_`: searched in apps, packages and `lib/`. The admin's `att_reminder` is an unrelated dashboard key.
- **Target data:** the one existing `att_` register gets a new `ses_` id, and its marks follow in the same transaction (§7).
- **Side note:** `newId('ses')` is also the prefix for sign-in sessions (`auth.service.ts:569`). They are in different tables, so it is only cosmetic, and no rename is proposed.

## 5. C4: foreign-key indexes, only where a delete or query needs one

There are 94 school foreign-key columns without an index. Most stay as they are: the child table is small, or the parent is never deleted (students and users are never hard-deleted in normal use, per the earlier audit §4).

I listed every table the code deletes from (`delete from …` in apps/api, console-api and packages/db, excluding tests), and then every unindexed child of those tables. These three grow every year:

| New index | Child grows by | Parent deleted by | Why |
|---|---|---|---|
| `exam_marks (subject_id)` | about 10,000 rows a year (10,356 now) | Setup → delete subject (refused while in use: NO ACTION) | Every subject delete scans all marks to prove there are none. |
| `library_loans (book_id)` | every loan (136 now) | Library → delete book (NO ACTION) | Same; also supports a book's loan history. |
| `transport_assignments (route_id)` | every rider each year (308 now) | Transport → delete route (NO ACTION) | Same |

- **Cost:** each index is roughly 2–3 MB for 100,000 rows, written once per insert.
- **Not added:**
  - `timetable_slots`' five unindexed foreign keys: the table is about 1,000 rows and rebuilt each year.
  - `payments.recorded_by` and `attendance_sessions.marked_by`: they point to users, who are not deleted.
  - `bus_trip_marks (student_id)`: only a test deletes students, and the app's one read (`transport.service.ts:387`, `student_id = $1 and trip_id = any($2)`) is served by the primary key `(trip_id, student_id)`.
- **Unused indexes:** none are dropped. A non-unique index unscanned since 9 December is not evidence enough after one day of dev traffic. Stage 9 rechecks them with `pg_stat_statements` on.

## 6. C5: a renumbered migration must not run twice

- **What happened:** `hot_lookup_indexes` ran as `0087_*` and then again as `0088_*`, after a rebase renumbered it.
- **Why:** the runner identifies a migration only by its file name (`migrate.ts`, `schema_migrations.tag`).
- **What already guards it:** CI's `tools/check-migrations.mjs` forbids renaming a migration once it is on `main`. Renumbering happens on branches before merge, and a developer's dev database has usually run the branch version by then.
- **Fix, in `migrate.ts`:** before running a pending migration, look for an applied row with the same `checksum`. If one exists, record the new tag (with `kind`, `checksum`, `ms = 0`) and skip running it. This makes a pure renumber safe everywhere.
  - A renumber that also changed the file still runs, which is correct, because it is a different migration.
  - **Test:** extend `packages/db/src/migrate.test.ts` with "a renamed, unchanged migration is not run again". The test fails today and passes with the fix, as AGENTS.md asks.
- **Rejected alternative:** keying migrations by content instead of name. That would rerun every migration ever edited under `renamed.json`.

## 7. Target databases and data migration (for Stages 4 to 6)

**Names.** On the same dev server, 127.0.0.1:54329:

| Target | Copied from |
|---|---|
| `registry_optimized` | `registry` |
| `school_sunrise_valley_optimized` | `school_sunrise_valley` |

If a target name already exists I stop and ask.

**Isolation trap, handled.** The registry stores each school's database address sealed (`schools.db_url_sealed`).
- A straight copy of the registry would point the target registry at the source school database, so a server running against the target would write into the source.
- The target registry's row is therefore resealed to point at `school_sunrise_valley_optimized`, using the platform key from `.env`, which is never printed.
- A check fails the stage if any target row still points at a source database.

**Build.** Each target is built by the project runner from the files, all of them plus C1 and C5. It is not cloned from the source, which would copy the pending gaps.

**Data.** The project's own backup and restore (`packages/db/src/backup.ts`):
- `backupDatabase` reads every table in one `repeatable read read only` snapshot, and its time is recorded.
- `restoreDatabase` loads the rows into the target.
- Then, in one transaction: C2's regeneration of the one `att_` id and its marks, and `0091`'s `'Parent'` → `'parent'`.
- An old→new id map is written for the one regenerated id.

**Validation.**
- Row counts per table.
- Totals: invoices, payments, refunds, marks.
- Every foreign key, unique and check constraint validated.
- No table loses rows. Anything that does not map is reported, not dropped.

**App test instance.** A second `.env`, `.env.optimized`, ignored by git, pointing `REGISTRY_DATABASE_URL` at `registry_optimized`. The server runs on another port (`PORT=4100`) so it does not touch the running app. The running app and `.env` are left untouched.

## 8. Application changes, all on one branch `refactor/db-key-collation`

| File | Change |
|---|---|
| `packages/db/migrations/school/0092_key_columns_collate_c.sql` | C1 (expand) |
| `packages/db/migrations/registry/0030_key_columns_collate_c.sql` | C1 (expand) |
| `packages/db/migrations/school/0093_grow_fk_indexes.sql` | C4 (expand, 3 indexes) |
| `apps/api/src/school/attendance.service.ts:155` | C2 |
| `packages/db/src/migrate.ts` + `migrate.test.ts` | C5, with a test that fails first |
| `packages/db/src/migrate.test.ts` or a new `keys.test.ts` | A test that fails the build if a new key column is added without `COLLATE "C"`, so the class cannot come back (AGENTS.md: "add a check that fails the build") |
| `docs/database-audit/` | The decisions and measured results, added |

No change to the API contracts, the admin, the console or the Flutter app.

**Commits:** C1, C2, C4 and C5 each go in their own atomic commit. `pnpm check` runs before the push, and the pull request describes what the change reaches and what was not checked.

## 9. Decisions only you can make

**D-A. How should names sort?** Today it depends on the server: byte order on dev, locale order where it is hosted.
1. **Keep the server's default** (no change). Proposed as the starting point.
2. Put an ICU collation (`und-x-icu`, Unicode order for every script) on human name columns only (`students.name`, `users.name`, `guardians.name`, `classes.name`, `subjects.name`, about 12 columns). Then `order by name` is the same everywhere and Gujarati and Hindi names sort properly. This needs ICU on every server: present on the embedded server and on Neon, unknown for a school's own server connection.

**D-B. 21 nullable columns that hold no nulls in the test data.** Examples: `users.phone`, `guardians.phone`, `students.admitted_on`, `staff.joined_on`, `library_loans.student_id`/`book_id`, `transport_assignments.route_id`/`stop_id`, `timetable_slots.room`. Each needs your business rule. Can a staff member have no phone? Can a loan be to staff rather than a student? Nothing is changed until you answer; the full list is in the Stage 2 report §3.5.

**D-C. How long are `import_batches.changes` kept?** It is the change log of each import, averaging 97 KB and up to 2.3 MB per import. Options are forever (today) or a period you choose. This is the earlier audit's step 5, which is waiting on the same answer.

## 10. Risks

| Risk | Level | Mitigation |
|---|---|---|
| C1's index rebuild holds an exclusive lock on each table | Low (milliseconds at school size) | The migration keeps a 5 s `lock_timeout` and rolls back rather than queueing. Stage 5 measures it on the copied data. |
| A future key column added without `COLLATE "C"` | Medium | The build check in §8 |
| C2 changes the id of future registers only | Low | Old ids stay valid. Nothing parses them. |
| The hosted database's state is unknown (migrations applied, locale, version) | Unknown | It was not inspected. All work stays on the dev server. |
| Measurements are local, one machine, embedded PostgreSQL 18.4 | — | Stage 9 repeats them on the targets. |

## 11. Not checked

- The Render/Neon deployment: its version, locale and migration state.
- C1's migration time with data. Only the empty schema was measured.
- Speed at more than one school year of data. One run used 10× the data, but only for size.
- Whether each of the 21 nullable columns can ever be null in real use.
