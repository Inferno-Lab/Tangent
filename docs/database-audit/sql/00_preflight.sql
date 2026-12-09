-- Read-only. Run against EACH school database before school_10_expand.sql (and registry_10 against the registry).
-- Every row must come back with bad = 0; a non-zero row names the rule its data breaks, fix that data first.
-- Run in a read-only session:  psql "$URL" -v ON_ERROR_STOP=1 -c 'set default_transaction_read_only = on' -f 00_preflight.sql

with checks(rule, bad) as (
  -- New foreign keys: every non-null value must exist in its parent.
  select 'gallery_tags.student_id', count(*) from gallery_tags x where not exists (select 1 from students p where p.id = x.student_id)
  union all select 'gallery_reports.file_id', count(*) from gallery_reports x where not exists (select 1 from files p where p.id = x.file_id)
  union all select 'gallery_reports.user_id', count(*) from gallery_reports x where not exists (select 1 from users p where p.id = x.user_id)
  union all select 'gallery_albums.class_id', count(*) from gallery_albums x where x.class_id is not null and not exists (select 1 from classes p where p.id = x.class_id)
  union all select 'gallery_albums.event_id', count(*) from gallery_albums x where x.event_id is not null and not exists (select 1 from events p where p.id = x.event_id)
  union all select 'notice_reads.user_id', count(*) from notice_reads x where not exists (select 1 from users p where p.id = x.user_id)
  union all select 'library_reservations.student_id', count(*) from library_reservations x where not exists (select 1 from students p where p.id = x.student_id)
  union all select 'library_loans.staff_user_id', count(*) from library_loans x where x.staff_user_id is not null and not exists (select 1 from users p where p.id = x.staff_user_id)
  union all select 'library_loans.fine_invoice_id', count(*) from library_loans x where x.fine_invoice_id is not null and not exists (select 1 from fee_invoices p where p.id = x.fine_invoice_id)
  union all select 'payment_orders.student_id', count(*) from payment_orders x where not exists (select 1 from students p where p.id = x.student_id)
  union all select 'payment_orders.payment_id', count(*) from payment_orders x where x.payment_id is not null and not exists (select 1 from payments p where p.id = x.payment_id)
  union all select 'certificates.approval_id', count(*) from certificates x where x.approval_id is not null and not exists (select 1 from approvals p where p.id = x.approval_id)
  union all select 'certificates.invoice_id', count(*) from certificates x where x.invoice_id is not null and not exists (select 1 from fee_invoices p where p.id = x.invoice_id)
  union all select 'gate_passes.approval_id', count(*) from gate_passes x where x.approval_id is not null and not exists (select 1 from approvals p where p.id = x.approval_id)
  union all select 'gate_passes.pickup_id', count(*) from gate_passes x where x.pickup_id is not null and not exists (select 1 from pickup_people p where p.id = x.pickup_id)
  union all select 'bus_trip_marks.student_id', count(*) from bus_trip_marks x where not exists (select 1 from students p where p.id = x.student_id)
  union all select 'bus_trip_marks.stop_id', count(*) from bus_trip_marks x where x.stop_id is not null and not exists (select 1 from transport_stops p where p.id = x.stop_id)
  union all select 'bus_trips.driver_id', count(*) from bus_trips x where x.driver_id is not null and not exists (select 1 from users p where p.id = x.driver_id)
  union all select 'bus_near_sent.stop_id', count(*) from bus_near_sent x where not exists (select 1 from transport_stops p where p.id = x.stop_id)
  union all select 'exam_results.exam_id', count(*) from exam_results x where x.exam_id is not null and not exists (select 1 from exams p where p.id = x.exam_id)
  union all select 'threads.student_user_id', count(*) from threads x where x.student_user_id is not null and not exists (select 1 from users p where p.id = x.student_user_id)
  union all select 'thread_messages.sender_id', count(*) from thread_messages x where x.sender_id is not null and not exists (select 1 from users p where p.id = x.sender_id)
  union all select 'pickups.pickup_id', count(*) from pickups x where x.pickup_id is not null and not exists (select 1 from pickup_people p where p.id = x.pickup_id)
  union all select 'pickup_people.photo_file_id', count(*) from pickup_people x where x.photo_file_id is not null and not exists (select 1 from files p where p.id = x.photo_file_id)
  union all select 'visitors.photo_file_id', count(*) from visitors x where x.photo_file_id is not null and not exists (select 1 from files p where p.id = x.photo_file_id)
  union all select 'import_uploads.batch_id', count(*) from import_uploads x where x.batch_id is not null and not exists (select 1 from import_batches p where p.id = x.batch_id)
  union all select 'photo_imports.file_id', count(*) from photo_imports x where not exists (select 1 from files p where p.id = x.file_id)
  union all select 'timetable_slots.cover_teacher_id', count(*) from timetable_slots x where x.cover_teacher_id is not null and not exists (select 1 from users p where p.id = x.cover_teacher_id)
  union all select 'timetable_slots.published_teacher_id', count(*) from timetable_slots x where x.published_teacher_id is not null and not exists (select 1 from users p where p.id = x.published_teacher_id)
  union all select 'timetable_slots.published_cover_id', count(*) from timetable_slots x where x.published_cover_id is not null and not exists (select 1 from users p where p.id = x.published_cover_id)
  union all select 'timetable_slots.published_subject_id', count(*) from timetable_slots x where x.published_subject_id is not null and not exists (select 1 from subjects p where p.id = x.published_subject_id)
  union all select 'user_prefs.user_id', count(*) from user_prefs x where not exists (select 1 from users p where p.id = x.user_id)
  union all select 'data_requests.user_id', count(*) from data_requests x where x.user_id is not null and not exists (select 1 from users p where p.id = x.user_id)
  union all select 'form_responses.user_id', count(*) from form_responses x where x.user_id is not null and not exists (select 1 from users p where p.id = x.user_id)
  union all select 'form_responses.student_id', count(*) from form_responses x where x.student_id is not null and not exists (select 1 from students p where p.id = x.student_id)
  union all select 'report_schedules.class_id', count(*) from report_schedules x where x.class_id is not null and not exists (select 1 from classes p where p.id = x.class_id)
  union all select 'refunds.requested_by', count(*) from refunds x where x.requested_by is not null and not exists (select 1 from users p where p.id = x.requested_by)
  union all select 'refunds.approved_by', count(*) from refunds x where x.approved_by is not null and not exists (select 1 from users p where p.id = x.approved_by)
  union all select 'files.thumb_id', count(*) from files x where x.thumb_id is not null and not exists (select 1 from files p where p.id = x.thumb_id)
  union all select 'promotion_runs.from_year', count(*) from promotion_runs x where not exists (select 1 from academic_years p where p.id = x.from_year)
  union all select 'promotion_runs.to_year', count(*) from promotion_runs x where not exists (select 1 from academic_years p where p.id = x.to_year)
  -- New check constraints: no row may break them.
  union all select 'attendance_marks.status in ATTENDANCE_MARKS', count(*) from attendance_marks where status not in ('present','absent','late','half_day','leave')
  union all select 'period_marks.status in ATTENDANCE_MARKS', count(*) from period_marks where status not in ('present','absent','late','half_day','leave')
  union all select 'students.status', count(*) from students where status not in ('active','left')
  union all select 'students.leaving_kind in LEAVING_KINDS', count(*) from students where leaving_kind is not null and leaving_kind not in ('withdrawn','transferred','graduated','other')
  union all select 'users.kind', count(*) from users where kind not in ('staff','guardian','student')
  union all select 'fee_invoices money', count(*) from fee_invoices where amount < 0 or waived_amount < 0 or waived_amount > amount
  union all select 'payments money', count(*) from payments where amount <= 0 or refunded < 0 or refunded > amount
  union all select 'exam_marks.score >= 0', count(*) from exam_marks where score < 0
  union all select 'exam_subjects.max_marks > 0', count(*) from exam_subjects where max_marks <= 0
  union all select 'homework.max_marks >= 0', count(*) from homework where max_marks < 0
  union all select 'academic_years dates', count(*) from academic_years where ends_on < starts_on
  union all select 'terms dates', count(*) from terms where ends_on < starts_on
  union all select 'reporting_periods dates', count(*) from reporting_periods where ends_on < starts_on
  union all select 'exams dates', count(*) from exams where ends_on < starts_on
  union all select 'events times', count(*) from events where ends_at < starts_at
  union all select 'meeting_slots times', count(*) from meeting_slots where ends_at <= starts_at
  union all select 'periods HH:MM', count(*) from periods where starts_at !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or ends_at !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  union all select 'period_times HH:MM', count(*) from period_times where starts_at !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or ends_at !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  union all select 'room_bookings HH:MM', count(*) from room_bookings where starts_at !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or ends_at !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  union all select 'meetings HH:MM', count(*) from meetings where from_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or to_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  union all select 'exam_subjects HH:MM', count(*) from exam_subjects where starts_at !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or ends_at !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  union all select 'transport_stops HH:MM or empty', count(*) from transport_stops where pickup !~ '^(([01][0-9]|2[0-3]):[0-5][0-9])?$' or drop_time !~ '^(([01][0-9]|2[0-3]):[0-5][0-9])?$'
  -- Primary key to be promoted from its unique index (all its columns are already NOT NULL).
  union all select 'bus_near_sent duplicates', count(*) from (select 1 from bus_near_sent group by stop_id, day, kind having count(*) > 1) d
)
select rule, bad from checks order by bad desc, rule;
