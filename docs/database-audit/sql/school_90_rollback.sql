-- kind: contract
-- Rollback for school_10_expand.sql (and school_20_validate.sql, which only marks its constraints valid). Not applied.
-- Restores the original constraint names, the original ON DELETE CASCADE rules, the two dropped indexes and the old default.
-- school_30_backfill.sql needs no rollback: 'parent' is a valid list key and the admin shows it ('Parent' was the outlier).
set local lock_timeout = '5s';

-- Every constraint school_10 added (the five class and two money keys are put back with CASCADE below).
alter table attendance_sessions drop constraint if exists attendance_sessions_class_id_fk;
alter table period_marks drop constraint if exists period_marks_class_id_fk;
alter table exams drop constraint if exists exams_class_id_fk;
alter table homework drop constraint if exists homework_class_id_fk;
alter table diary_entries drop constraint if exists diary_entries_class_id_fk;
alter table fee_invoices drop constraint if exists fee_invoices_student_id_fk;
alter table payments drop constraint if exists payments_invoice_id_fk;
alter table gallery_tags drop constraint if exists gallery_tags_student_id_fk;
alter table gallery_reports drop constraint if exists gallery_reports_file_id_fk;
alter table gallery_reports drop constraint if exists gallery_reports_user_id_fk;
alter table gallery_albums drop constraint if exists gallery_albums_class_id_fk;
alter table gallery_albums drop constraint if exists gallery_albums_event_id_fk;
alter table notice_reads drop constraint if exists notice_reads_user_id_fk;
alter table library_reservations drop constraint if exists library_reservations_student_id_fk;
alter table library_loans drop constraint if exists library_loans_staff_user_id_fk;
alter table library_loans drop constraint if exists library_loans_fine_invoice_id_fk;
alter table payment_orders drop constraint if exists payment_orders_student_id_fk;
alter table payment_orders drop constraint if exists payment_orders_payment_id_fk;
alter table certificates drop constraint if exists certificates_approval_id_fk;
alter table certificates drop constraint if exists certificates_invoice_id_fk;
alter table gate_passes drop constraint if exists gate_passes_approval_id_fk;
alter table gate_passes drop constraint if exists gate_passes_pickup_id_fk;
alter table bus_trip_marks drop constraint if exists bus_trip_marks_student_id_fk;
alter table bus_trip_marks drop constraint if exists bus_trip_marks_stop_id_fk;
alter table bus_trips drop constraint if exists bus_trips_driver_id_fk;
alter table bus_near_sent drop constraint if exists bus_near_sent_stop_id_fk;
alter table exam_results drop constraint if exists exam_results_exam_id_fk;
alter table threads drop constraint if exists threads_student_user_id_fk;
alter table thread_messages drop constraint if exists thread_messages_sender_id_fk;
alter table pickups drop constraint if exists pickups_pickup_id_fk;
alter table pickup_people drop constraint if exists pickup_people_photo_file_id_fk;
alter table visitors drop constraint if exists visitors_photo_file_id_fk;
alter table import_uploads drop constraint if exists import_uploads_batch_id_fk;
alter table photo_imports drop constraint if exists photo_imports_file_id_fk;
alter table timetable_slots drop constraint if exists timetable_slots_cover_teacher_id_fk;
alter table timetable_slots drop constraint if exists timetable_slots_pub_teacher_id_fk;
alter table timetable_slots drop constraint if exists timetable_slots_pub_cover_id_fk;
alter table timetable_slots drop constraint if exists timetable_slots_pub_subject_id_fk;
alter table user_prefs drop constraint if exists user_prefs_user_id_fk;
alter table data_requests drop constraint if exists data_requests_user_id_fk;
alter table form_responses drop constraint if exists form_responses_user_id_fk;
alter table form_responses drop constraint if exists form_responses_student_id_fk;
alter table report_schedules drop constraint if exists report_schedules_class_id_fk;
alter table refunds drop constraint if exists refunds_requested_by_fk;
alter table refunds drop constraint if exists refunds_approved_by_fk;
alter table files drop constraint if exists files_thumb_id_fk;
alter table promotion_runs drop constraint if exists promotion_runs_from_year_fk;
alter table promotion_runs drop constraint if exists promotion_runs_to_year_fk;
alter table attendance_marks drop constraint if exists attendance_marks_status_ck;
alter table period_marks drop constraint if exists period_marks_status_ck;
alter table students drop constraint if exists students_status_ck;
alter table students drop constraint if exists students_leaving_kind_ck;
alter table users drop constraint if exists users_kind_ck;
alter table fee_invoices drop constraint if exists fee_invoices_money_ck;
alter table payments drop constraint if exists payments_money_ck;
alter table exam_marks drop constraint if exists exam_marks_score_ck;
alter table exam_subjects drop constraint if exists exam_subjects_max_ck;
alter table homework drop constraint if exists homework_max_ck;
alter table academic_years drop constraint if exists academic_years_dates_ck;
alter table terms drop constraint if exists terms_dates_ck;
alter table reporting_periods drop constraint if exists reporting_periods_dates_ck;
alter table exams drop constraint if exists exams_dates_ck;
alter table events drop constraint if exists events_times_ck;
alter table meeting_slots drop constraint if exists meeting_slots_times_ck;
alter table periods drop constraint if exists periods_hhmm_ck;
alter table period_times drop constraint if exists period_times_hhmm_ck;
alter table room_bookings drop constraint if exists room_bookings_hhmm_ck;
alter table meetings drop constraint if exists meetings_hhmm_ck;
alter table exam_subjects drop constraint if exists exam_subjects_hhmm_ck;
alter table transport_stops drop constraint if exists transport_stops_hhmm_ck;

alter table attendance_sessions add constraint attendance_sessions_class_id_classes_id_fk foreign key (class_id) references classes(id) on delete cascade;
alter table period_marks        add constraint period_marks_class_id_fkey                foreign key (class_id) references classes(id) on delete cascade;
alter table exams               add constraint exams_class_id_fkey                       foreign key (class_id) references classes(id) on delete cascade;
alter table homework            add constraint homework_class_id_classes_id_fk           foreign key (class_id) references classes(id) on delete cascade;
alter table diary_entries       add constraint diary_entries_class_id_fkey               foreign key (class_id) references classes(id) on delete cascade;
alter table fee_invoices        add constraint fee_invoices_student_id_students_id_fk    foreign key (student_id) references students(id) on delete cascade;
alter table payments            add constraint payments_invoice_id_fee_invoices_id_fk    foreign key (invoice_id) references fee_invoices(id) on delete cascade;

drop index if exists exam_marks_student_idx;
drop index if exists payments_paid_on_idx;
drop index if exists fee_invoices_due_on_idx;
drop index if exists attendance_sessions_date_idx;
create unique index if not exists substitutions_uq on substitutions (slot_id, date);
create index if not exists fee_invoices_student_idx on fee_invoices (student_id);

-- The primary key's index is the old unique index, renamed; dropping the key drops it, so it is built again under its old name.
alter table bus_near_sent drop constraint if exists bus_near_sent_pkey;
create unique index if not exists bus_near_sent_trip on bus_near_sent (stop_id, day, kind);

alter table guardians alter column relation set default 'Parent';
