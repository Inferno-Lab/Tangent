-- Read-only. Run on each school database after school_20_validate.sql. Every row must say ok = true.
select 'no constraint left NOT VALID' as check_name,
       not exists (select 1 from pg_constraint where connamespace = 'public'::regnamespace and not convalidated) as ok
union all
select 'class history keys no longer cascade',
       not exists (select 1 from pg_constraint where contype = 'f' and confrelid = 'classes'::regclass and confdeltype = 'c'
                   and conrelid::regclass::text in ('attendance_sessions','period_marks','exams','homework','diary_entries'))
union all
select 'money keys no longer cascade',
       not exists (select 1 from pg_constraint where contype = 'f' and confdeltype = 'c'
                   and conname in ('fee_invoices_student_id_fk','payments_invoice_id_fk'))
union all
select 'new indexes present',
       (select count(*) from pg_indexes where schemaname = 'public' and indexname in
         ('exam_marks_student_idx','payments_paid_on_idx','fee_invoices_due_on_idx','attendance_sessions_date_idx')) = 4
union all
select 'duplicate indexes gone',
       not exists (select 1 from pg_indexes where schemaname = 'public' and indexname in ('substitutions_uq','fee_invoices_student_idx'))
union all
select 'every table has a primary key (period_times excepted: its class_id is nullable by design)',
       not exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname <> 'period_times'
                   and not exists (select 1 from pg_constraint k where k.conrelid = c.oid and k.contype = 'p'));
