# Database modernization: final report

Date: 2026-12-10. Branch `refactor/db-key-collation`. Earlier steps: [stage2-audit.md](stage2-audit.md),
[stage3/proposal.md](stage3/proposal.md) (with [stage3/tables.md](stage3/tables.md)), [stage6-data.md](stage6-data.md).

## What changed and why

| Change | Where | Why |
|---|---|---|
| Every key column (333: primary and foreign keys, `*_id`, `*_ids`, `key`, `slug`, `signature`) is `text COLLATE "C"` | `school/0092`, `registry/0030` | Keys compare byte by byte on any server. Under a libc locale every key comparison went through `strcoll`. |
| Build check for the rule | `packages/db/src/collation.test.ts`, AGENTS.md | A key column added without it fails the build. Shown failing (240 columns) before the migrations and passing after. |
| Three foreign-key indexes (`exam_marks.subject_id`, `library_loans.book_id`, `transport_assignments.route_id`) | `school/0093` | Children that grow every year, whose parent the school can delete |
| A register marked through the API gets an ordinary `ses_` id | `attendance.service.ts` | The built `att_<class>_<date>` id was 29 characters in every attendance mark. `attendance_marks` measured 44% larger. |
| The runner never runs a renumbered migration twice | `packages/db/src/migrate.ts` | It knew a migration only by file name, so the dev school ran two migrations twice. A recorded name that is gone but has a current file's content now takes that file's name, or is dropped if the new name already ran. |
| A class delete says "students are still in this class" whatever key refuses it | `apps/api/src/school/setup.ts` | Found by the test suite. See below. |

**Not changed, on purpose (measured):**
- Ids stay prefixed text. Bigint and UUID were no faster than text under `C`, UUID was no smaller, and both would change the family API, all 38 app models, backups and imports.
- The architecture stays a registry plus one database per school.

**A regression the new migration caused, and its fix.** Changing a referenced column's collation makes PostgreSQL re-create the foreign keys that point at it. When a delete is blocked by several keys, PostgreSQL reports whichever fires first, and that order follows when each key was made. After `0092`, deleting a class that still had students reported the attendance key, so the admin said the class was "kept for its records".
- `moving-in.test.ts` caught it, the one failure in 246 API tests.
- `setup.ts` now asks whether students remain instead of trusting the order. It was the only code that branched on which table a foreign-key error names; `people.service.ts` matches a unique index whose name does not change.

## Databases

**Server:** 127.0.0.1:54329, PostgreSQL 18.4, dev.

| Source (only read; unchanged) | Target |
|---|---|
| `registry` | `registry_optimized`: 31 migrations, 44,389 rows |
| `school_sunrise_valley` | `school_sunrise_valley_optimized`: 94 migrations, 177,588 rows |

- **Rows:** equal to the snapshot, table by table, and byte-identical except the planned changes (listed in stage6-data.md).
- **Totals:** money and attendance totals equal the source's.
- **Constraints:** every foreign key (16 + 157) rechecked with 0 orphans; no unvalidated constraint.
- **Isolation:** the target registry's school address opens `school_sunrise_valley_optimized`, never a source database.
- **Sources:** migration history and table counts unchanged from before any work.

## Tests and checks

| Check | Result |
|---|---|
| `pnpm build`, `pnpm typecheck` (all packages) | passed |
| `pnpm test`, every package | All passed except one API test (`moving-in.test.ts`), the regression described above. Fixed, and that file then passed 9/9. |
| `packages/db` tests | 41 passed, including the new collation and renamed-migration tests (each shown failing first) |
| `attendance.test.ts` | Passed. The new register-id assertions failed without the change. |
| Rebuild from scripts alone, in empty databases on a separate throwaway server | 31 + 94 migrations; identical to both targets; a second run applies nothing; the only rows are the migrations' 6 seed rows |
| `check-roles` on the optimized stack | 11 of 12 staff roles clean. The maths teacher could not sign in: their password hash is the same in source and target, and the source already had 2 failed sign-ins for them, so the dev data had their password changed before this work. |
| `check-pages` on the optimized stack | 160 pages × 2 widths, all clean (320 loads) |
| `e2e-flows` on the optimized stack | 60 of 67 passed. The 7 failures are collisions with an earlier flow run already in the copied data (see below). |
| `check-migrations`, `check-git` | passed |

**Flows.** The 7 failures:
- the library book ("E2E Atlas" twice)
- the transport route, staff member and fee structure (each already present, so the save is refused)
- the console import (`e2e-subjects.csv` twice)
- the exams grid ("Unit test 2, Class 8 B" three times)
- go-live (the school was already reconciled)

The source snapshot already holds those rows from an earlier run: one each of the book, route, user, fee structure (and its 70 invoices) and import, and two "Unit test 2" exams. The flows need a freshly reset school (AGENTS.md: re-run dev-reset first), which is what CI gives them. None of the failures touches a key, a collation or a register id.

**The optimized stack:** server on :4100 with `.env.optimized` (git-ignored), admin on :5273 and console on :5274 (`TANGENT_API=http://localhost:4100`).

## Benchmark: source as it is vs target

- **Method:** same server and same data; the app's own queries, read-only; median of 6 rounds of 50 runs after 30 warm-ups; rounds alternate which database goes first; JIT off.
- **Parameters:** 2026-12-08, the busiest day; class `cls_8rakchzvmw`; student `stu_rjabr0apny`.
- **Buffers:** all hits, no disk reads, on both sides.

| Query (where it runs) | Source ms | Target ms | Change | Plan change |
|---|---|---|---|---|
| Dashboard: today across the school (`attendance_days` view) | 2.121 | 1.533 | −28% | Sessions now by `attendance_sessions_date_idx` (from 0090) |
| Dashboard: last week's attendance % | 0.652 | 0.563 | −14% | Same new date index |
| Attendance trend: 12 school days | 9.084 | 9.109 | 0% | Still a full read of `attendance_marks` (hash join) on both |
| Family: one child's last 120 days | 1.327 | 1.147 | −14% | Sessions by the date index instead of a full read |
| Register: one class, one day | 0.157 | 0.157 | 0% | None |
| Teacher: published lessons | 0.163 | 0.157 | −4% | None (noise) |
| Exam: one subject's marks | 0.120 | 0.123 | +3% | None (noise) |
| Family: children of a guardian user | 0.180 | 0.155 | −14% | None: same plan and buffers, so this is the collation alone |
| Fees: a class's invoices with payments | 1.363 | 1.075 | −21% | None: same plan and buffers, so this is the collation alone |
| Console: messages this month | 6.210 | 6.430 | +4% | None: still a full read. The new BRIN index is not chosen while the month covers most of the table's 21,000 rows. |

**What the numbers mean.**
- The two queries whose plan did not change but whose key comparisons did (fees and guardians) are 14–21% faster. That is the collation on dev's libc `C.UTF-8`.
- The earlier isolated measurement showed a larger effect under `en_US.UTF-8`: 1.5–3.5× on the day-roll join.
- The dashboard and family gains come mostly from `0090`'s date index, which the source had not applied.

**Sizes.**
- The target school database is 46.7 MB against 45.3 MB, and its indexes 17.2 MB against 16.9 MB: the three new indexes plus `0090`'s.
- `attendance_marks` is the same size (20.8 MB), because data loaded after its indexes were built is not compacted.
- The register-id change saves space only on registers marked from now on (measured −31% for the same rows in stage 3).

**Not improved, and why.**
- The 12-day trend still reads all of `attendance_marks`. It joins about 1,000 sessions to their marks, and at 142,000 marks a hash join over one sequential read is what PostgreSQL chooses. An index would not change that at this size.
- The console's monthly message count is the same: BRIN helps only once `message_log` spans many months.

## Reproducing the schema from the repository

From the repository root, on a machine with `pnpm install` done:

```bash
pnpm --filter @tangent/db build
pnpm --filter @tangent/db test   # builds both sets from the files in throwaway servers and checks them (collation, renames, backups)
```

To build a named empty database:

```bash
node -e "import('@tangent/db').then(async ({ migrate, pg }) => { const p = new pg.Pool({ connectionString: process.env.URL }); console.log((await migrate(p, process.env.SET)).length); await p.end(); })"
```

Run it from `packages/db` with `URL` set to the empty database's address and `SET` set to `school` or `registry`. The migration files are the whole schema: no extension beyond `plpgsql`, no function, trigger or manual step. PostgreSQL 14 or newer works (`COLLATE "C"` exists everywhere).

## Rollback and recovery

- **The dev app:** nothing to roll back. The running server (:4000) and `.env` still use the source databases.
- **The optimized stack:** stop the :4100, :5273 and :5274 processes. To remove the targets, `drop database school_sunrise_valley_optimized` and `drop database registry_optimized` as `tangent` on the dev server. Neither is referenced by the source.
- **Schema rollback for a school that ran `0092`/`0030`:** a contract migration setting `collate "default"` on the same columns, with the views dropped and made again the same way. It is metadata only and loses no data. `0093` is dropped with `drop index` on the three index names.
- **Code:** each change is its own commit and can be reverted alone. The `setup.ts` fix stands on its own and should stay even without `0092`.

## Production readiness and open risks

| Item | State |
|---|---|
| `0092` locks each table it alters until it commits | Measured 1.9 s on this school's data. A school's requests can wait that long during the release. It grows with the data and is bounded by the runner's 5 s `lock_timeout` for acquiring locks. Run it in a quiet hour on large schools. |
| The hosted deployment (Render, Neon) | Not inspected: version, locale and migration state unknown. The change works on any version. |
| Backups taken from the dev school before the runner fix | They list the two old migration names and cannot be brought forward. Backups taken after the runner has run once are clean. |
| Names' sort order (D-A), 21 nullable columns (D-B), import log retention (D-C) | Owner decisions, unchanged (proposal §9) |
| Making the optimized databases the primary dev databases | Not done. Restarting the :4000 server with `.env` pointing at `registry_optimized` was refused by the session's permission check (it stops the running server and edits `.env`). The optimized stack runs beside it instead. |
| Flutter app on the optimized stack | Not run. No app code or API contract changed. |
