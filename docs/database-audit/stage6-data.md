# Stage 6: dev data copied into the optimized databases

Date: 2026-12-10, on the local dev server (127.0.0.1:54329, PostgreSQL 18.4). The source databases were only read.

## What was copied

| Source | Snapshot taken (UTC) | Tables | Rows | Target | Loaded in |
|---|---|---|---|---|---|
| `registry` | 2026-12-10 07:01:59.710 | 43 | 44,389 | `registry_optimized` | 3.7 s, as `tangent` |
| `school_sunrise_valley` | 2026-12-10 07:02:04.456 | 91 | 177,588 | `school_sunrise_valley_optimized` | 14.8 s, as `school_sunrise_valley_app` |

**How the snapshots were taken.**
- Each snapshot is the project's `backupDatabase` (`packages/db/src/backup.ts`): one `repeatable read read only` transaction per database.
- Two databases cannot share one snapshot, so the two are 4.7 s apart. Writes to the dev databases after those times are not in the targets.

**How the targets were loaded.**
- Each target was loaded in one transaction, by the role that owns it, parents before children.
- Every row was checked against every constraint as it went in. All foreign keys and checks in the targets are already validated, so a bad row would have rolled the whole load back.

**Why not the project's `restoreDatabase`?** It refuses a backup whose migration tags differ from the target's. The dev school database lists `0087_hot_lookup_indexes` and `0088_drop_redundant_invoice_index`, the names those migrations had before a rebase renumbered them (Stage 2, D1). So the loader reads the same backup format and inserts it the same way, without the tag check.

**Existing rows replaced.** The migrations insert reference rows, which the snapshot replaced with the source's copies, the same way `restoreDatabase` truncates first:
- registry: `flags` `kill.chat` and `kill.transport.liveBus`
- school: `settings` `app.layout` and `app.roles`; `fee_heads` `tuition` and `transport`

## Transformations (every one; nothing else changed)

| Table | Change | Rows | Why |
|---|---|---|---|
| registry `schools` | `sunrise-valley`'s sealed database address `school_sunrise_valley` → `school_sunrise_valley_optimized`, resealed with the platform key; `db_name` set to match. Host, port, role and options are kept. | 1 | Without it, the target registry would open the source school database. This is the same update the console's move makes (`apps/console-api/src/move.ts`). |
| `guardians` | `relation` `'Parent'` → `'parent'` (`gdn_v5sngaag54`) | 1 | Migration `0091`'s data change, which the source has not run |
| `attendance_sessions` + `attendance_marks` | `att_cls_0wayht5cwp_2026-12-09` → `ses_s4naqyw2w4`, and the session's 35 marks follow | 1 + 35 | Proposal C2: one id form for registers. No audit row names the old id. |

No row was discarded, and none failed to map.

## Validation

| Check | registry_optimized | school_sunrise_valley_optimized |
|---|---|---|
| Rows, snapshot vs target | 44,389 = 44,389 | 177,588 = 177,588 |
| Tables whose rows are byte-identical to the snapshot (`row_to_json`, sorted) | 42 of 43 | 88 of 91 |
| Tables that differ, and by how much | `schools`: 1 row (the address) | `attendance_sessions` 1, `attendance_marks` 35, `guardians` 1: exactly the changes above |
| Constraints not validated | 0 | 0 |
| Foreign keys rechecked over every row | 16, 0 orphan rows | 157, 0 orphan rows |
| Unique and primary keys | enforced on insert | enforced on insert |

**Totals** (target = source now): invoiced 85,288,500.000; waived 2,101,550.000; paid 78,686,025.000; refunded 0.000; exam marks 356,659.00. Attendance: present 133,191, absent 5,902, late 2,237, on leave 1,247.

**The school address:** the target registry's address for `sunrise-valley` connects as `school_sunrise_valley_app` and opens `school_sunrise_valley_optimized`. No registry row points at a source database.

**Sources:** migration history and table counts are unchanged since Stage 4.

## The key-collation migration, timed on this data

On a throwaway server, a school holding this snapshot was migrated to `0091`, and then the new migrations were run:

| Migration | Time |
|---|---|
| `0092_key_columns_collate_c` | 1,911 ms |
| `0093_grow_fk_indexes` | 36 ms |

- **Locking:** `0092` holds an exclusive lock on each table it alters until it commits. A school's requests can wait up to about 2 s while it runs.
- **Growth:** the time grows with the indexes it rebuilds, roughly in step with `attendance_marks`.
- **Size:** `attendance_marks` went from 19.8 MB to 17.1 MB and the database from 44.9 MB to 42.5 MB. This is because the indexes were rebuilt compactly, not because of the collation, and it would happen after any reindex.

## Not done here

- **No app run yet:** nothing has run against the targets.
- **Two code changes for Stage 7:** the one-line id fix in `attendance.service.ts` (C2 in code; the data part is above) and the migration runner fix (C5).
- **The loader is not in the repository.** It is a one-off for these dev databases: production schools reach the new schema by the ordinary runner.
