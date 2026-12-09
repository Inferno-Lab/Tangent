-- kind: contract
-- Rollback for registry_10_expand.sql (not applied). Retention deletes are not reversible: restore from a backup instead.
set local lock_timeout = '5s';

alter table invoices drop constraint if exists invoices_school_id_fk;
drop index if exists message_log_created_brin;
-- Fails if a backup above 2 GiB was recorded meanwhile; that row's size is then only representable as bigint.
alter table school_backups alter column bytes type integer;
