-- kind: expand
-- Proposed registry migration (not applied). Run registry checks in 00_preflight's registry section first (bottom of this file).
set local lock_timeout = '5s';

-- 1. message_log is append-only and read by time across every school (cockpit.ts:453 last 9 days, integrations.ts:219 and
--    :327, ops.ts:722 last 11 months); its only time index leads with school_slug, so those reads scan the whole table.
--    BRIN suits an append-only time column: a few pages instead of a B-tree as large as the column.
create index message_log_created_brin on message_log using brin (created_at);

-- 2. A backup's size in bytes overflows integer at 2 GiB. pg returns bigint as a string, so backups.ts:143 must read
--    Number(r.bytes) in the same release. The table holds one row per backup: the rewrite is instant.
alter table school_backups alter column bytes type bigint;

-- 3. A billing invoice must not outlive its school's record. Schools are archived (deleted_at), never hard-deleted, except a
--    wizard dry run's temporary school (wizard.ts:171), which never gets an invoice. Other school_id columns stay without a
--    key on purpose: provision_runs and job_queue rows belong to that dry-run school when it is deleted, and history tables
--    (config_versions, restore_drills, support_sessions…) must survive a school that is gone.
alter table invoices add constraint invoices_school_id_fk foreign key (school_id) references schools(id) not valid;
alter table invoices validate constraint invoices_school_id_fk;

-- Preflight (read-only, must return 0 before running this file):
-- select count(*) from invoices i where not exists (select 1 from schools s where s.id = i.school_id);
