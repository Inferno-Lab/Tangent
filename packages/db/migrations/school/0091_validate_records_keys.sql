-- kind: backfill
-- Checks the rows that existed before 0090 against its NOT VALID constraints.
-- VALIDATE takes SHARE UPDATE EXCLUSIVE on the table (reads and writes go on) and ROW SHARE on a foreign key's parent.
-- If one fails, the error names the constraint; docs/database-audit/sql/00_preflight.sql names the rows.
set local lock_timeout = '5s';

alter table attendance_sessions validate constraint attendance_sessions_class_id_fk;
alter table period_marks validate constraint period_marks_class_id_fk;
alter table exams validate constraint exams_class_id_fk;
alter table homework validate constraint homework_class_id_fk;
alter table diary_entries validate constraint diary_entries_class_id_fk;
alter table fee_invoices validate constraint fee_invoices_student_id_fk;
alter table payments validate constraint payments_invoice_id_fk;
alter table gallery_tags validate constraint gallery_tags_student_id_fk;
alter table gallery_reports validate constraint gallery_reports_file_id_fk;
alter table gallery_reports validate constraint gallery_reports_user_id_fk;
alter table gallery_albums validate constraint gallery_albums_class_id_fk;
alter table gallery_albums validate constraint gallery_albums_event_id_fk;
alter table notice_reads validate constraint notice_reads_user_id_fk;
alter table library_reservations validate constraint library_reservations_student_id_fk;
alter table library_loans validate constraint library_loans_staff_user_id_fk;
alter table library_loans validate constraint library_loans_fine_invoice_id_fk;
alter table payment_orders validate constraint payment_orders_student_id_fk;
alter table payment_orders validate constraint payment_orders_payment_id_fk;
alter table certificates validate constraint certificates_approval_id_fk;
alter table certificates validate constraint certificates_invoice_id_fk;
alter table gate_passes validate constraint gate_passes_approval_id_fk;
alter table gate_passes validate constraint gate_passes_pickup_id_fk;
alter table bus_trip_marks validate constraint bus_trip_marks_student_id_fk;
alter table bus_trip_marks validate constraint bus_trip_marks_stop_id_fk;
alter table bus_trips validate constraint bus_trips_driver_id_fk;
alter table bus_near_sent validate constraint bus_near_sent_stop_id_fk;
alter table exam_results validate constraint exam_results_exam_id_fk;
alter table threads validate constraint threads_student_user_id_fk;
alter table thread_messages validate constraint thread_messages_sender_id_fk;
alter table pickups validate constraint pickups_pickup_id_fk;
alter table pickup_people validate constraint pickup_people_photo_file_id_fk;
alter table visitors validate constraint visitors_photo_file_id_fk;
alter table import_uploads validate constraint import_uploads_batch_id_fk;
alter table photo_imports validate constraint photo_imports_file_id_fk;
alter table timetable_slots validate constraint timetable_slots_cover_teacher_id_fk;
alter table timetable_slots validate constraint timetable_slots_pub_teacher_id_fk;
alter table timetable_slots validate constraint timetable_slots_pub_cover_id_fk;
alter table timetable_slots validate constraint timetable_slots_pub_subject_id_fk;
alter table user_prefs validate constraint user_prefs_user_id_fk;
alter table data_requests validate constraint data_requests_user_id_fk;
alter table form_responses validate constraint form_responses_user_id_fk;
alter table form_responses validate constraint form_responses_student_id_fk;
alter table report_schedules validate constraint report_schedules_class_id_fk;
alter table refunds validate constraint refunds_requested_by_fk;
alter table refunds validate constraint refunds_approved_by_fk;
alter table files validate constraint files_thumb_id_fk;
alter table promotion_runs validate constraint promotion_runs_from_year_fk;
alter table promotion_runs validate constraint promotion_runs_to_year_fk;
alter table attendance_marks validate constraint attendance_marks_status_ck;
alter table period_marks validate constraint period_marks_status_ck;
alter table students validate constraint students_status_ck;
alter table students validate constraint students_leaving_kind_ck;
alter table users validate constraint users_kind_ck;
alter table fee_invoices validate constraint fee_invoices_money_ck;
alter table payments validate constraint payments_money_ck;
alter table exam_marks validate constraint exam_marks_score_ck;
alter table exam_subjects validate constraint exam_subjects_max_ck;
alter table homework validate constraint homework_max_ck;
alter table academic_years validate constraint academic_years_dates_ck;
alter table terms validate constraint terms_dates_ck;
alter table reporting_periods validate constraint reporting_periods_dates_ck;
alter table exams validate constraint exams_dates_ck;
alter table events validate constraint events_times_ck;
alter table meeting_slots validate constraint meeting_slots_times_ck;
alter table periods validate constraint periods_hhmm_ck;
alter table period_times validate constraint period_times_hhmm_ck;
alter table room_bookings validate constraint room_bookings_hhmm_ck;
alter table meetings validate constraint meetings_hhmm_ck;
alter table exam_subjects validate constraint exam_subjects_hhmm_ck;
alter table transport_stops validate constraint transport_stops_hhmm_ck;

-- The relationship list keys its items in lower case; the admin's quick add wrote the label 'Parent' (fixed with this).
update guardians set relation = 'parent' where relation = 'Parent';
