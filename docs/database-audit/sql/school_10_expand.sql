-- kind: expand
-- Proposed school migration (not applied). Runs in one transaction, as packages/db/src/migrate.ts runs every migration.
-- Every new constraint is added NOT VALID: it guards new writes at once and takes only a brief lock; school_20_validate.sql
-- then checks the old rows without blocking writes. Run 00_preflight.sql first: every rule must report 0.
-- Index builds are plain (not CONCURRENTLY: the runner wraps each file in a transaction). At a school's size the largest,
-- attendance_sessions(date), builds in milliseconds; see the report's "Lock budget" before running on a much larger school.
set local lock_timeout = '5s';

-- 1. History must outlive the class it was taken in (confirmed data-loss path, report §2 C1).
--    Promotion moves students to the new year's classes, so last year's classes are empty and Setup lets them be deleted;
--    these cascades then erased that year's attendance, period marks, exams (and their marks), homework and diary.
--    NO ACTION makes the delete fail, and setup.ts already turns that failure into its "still in use" message.
--    timetable_slots and period_times keep CASCADE: they are the class's configuration, not its record.
alter table attendance_sessions drop constraint attendance_sessions_class_id_classes_id_fk,
  add constraint attendance_sessions_class_id_fk foreign key (class_id) references classes(id) not valid;
alter table period_marks drop constraint period_marks_class_id_fkey,
  add constraint period_marks_class_id_fk foreign key (class_id) references classes(id) not valid;
alter table exams drop constraint exams_class_id_fkey,
  add constraint exams_class_id_fk foreign key (class_id) references classes(id) not valid;
alter table homework drop constraint homework_class_id_classes_id_fk,
  add constraint homework_class_id_fk foreign key (class_id) references classes(id) not valid;
alter table diary_entries drop constraint diary_entries_class_id_fkey,
  add constraint diary_entries_class_id_fk foreign key (class_id) references classes(id) not valid;

-- 2. Money is never deleted by a cascade (report §2 C2). Nothing deletes a student today (erasure anonymises), and the one
--    invoice delete (certificates.service.ts cancel) already skips invoices that have payments; this makes both rules the
--    database's, so a future delete fails loudly instead of silently removing receipts.
alter table fee_invoices drop constraint fee_invoices_student_id_students_id_fk,
  add constraint fee_invoices_student_id_fk foreign key (student_id) references students(id) not valid;
alter table payments drop constraint payments_invoice_id_fee_invoices_id_fk,
  add constraint payments_invoice_id_fk foreign key (invoice_id) references fee_invoices(id) not valid;

-- 3. Missing foreign keys (report §2 C5). Each column holds only ids of its parent (0 orphans on the test school);
--    the ON DELETE rule follows what the row means once its parent is gone.
alter table gallery_tags          add constraint gallery_tags_student_id_fk          foreign key (student_id)           references students(id)        on delete cascade  not valid;
alter table gallery_reports       add constraint gallery_reports_file_id_fk          foreign key (file_id)              references files(id)           on delete cascade  not valid;
alter table gallery_reports       add constraint gallery_reports_user_id_fk          foreign key (user_id)              references users(id)           on delete cascade  not valid;
alter table gallery_albums        add constraint gallery_albums_class_id_fk          foreign key (class_id)             references classes(id)         on delete set null not valid;
alter table gallery_albums        add constraint gallery_albums_event_id_fk          foreign key (event_id)             references events(id)          on delete set null not valid;
alter table notice_reads          add constraint notice_reads_user_id_fk             foreign key (user_id)              references users(id)           on delete cascade  not valid;
alter table library_reservations  add constraint library_reservations_student_id_fk  foreign key (student_id)           references students(id)        on delete cascade  not valid;
alter table library_loans         add constraint library_loans_staff_user_id_fk      foreign key (staff_user_id)        references users(id)           on delete set null not valid;
alter table library_loans         add constraint library_loans_fine_invoice_id_fk    foreign key (fine_invoice_id)      references fee_invoices(id)    on delete set null not valid;
alter table payment_orders        add constraint payment_orders_student_id_fk        foreign key (student_id)           references students(id)                           not valid;
alter table payment_orders        add constraint payment_orders_payment_id_fk        foreign key (payment_id)           references payments(id)        on delete set null not valid;
alter table certificates          add constraint certificates_approval_id_fk         foreign key (approval_id)          references approvals(id)       on delete set null not valid;
alter table certificates          add constraint certificates_invoice_id_fk          foreign key (invoice_id)           references fee_invoices(id)    on delete set null not valid;
alter table gate_passes           add constraint gate_passes_approval_id_fk          foreign key (approval_id)          references approvals(id)       on delete set null not valid;
alter table gate_passes           add constraint gate_passes_pickup_id_fk            foreign key (pickup_id)            references pickup_people(id)   on delete set null not valid;
alter table bus_trip_marks        add constraint bus_trip_marks_student_id_fk        foreign key (student_id)           references students(id)        on delete cascade  not valid;
alter table bus_trip_marks        add constraint bus_trip_marks_stop_id_fk           foreign key (stop_id)              references transport_stops(id) on delete set null not valid;
alter table bus_trips             add constraint bus_trips_driver_id_fk              foreign key (driver_id)            references users(id)           on delete set null not valid;
alter table bus_near_sent         add constraint bus_near_sent_stop_id_fk            foreign key (stop_id)              references transport_stops(id) on delete cascade  not valid;
alter table exam_results          add constraint exam_results_exam_id_fk             foreign key (exam_id)              references exams(id)           on delete cascade  not valid;
alter table threads               add constraint threads_student_user_id_fk          foreign key (student_user_id)      references users(id)           on delete set null not valid;
alter table thread_messages       add constraint thread_messages_sender_id_fk        foreign key (sender_id)            references users(id)           on delete set null not valid;
alter table pickups               add constraint pickups_pickup_id_fk                foreign key (pickup_id)            references pickup_people(id)   on delete set null not valid;
alter table pickup_people         add constraint pickup_people_photo_file_id_fk      foreign key (photo_file_id)        references files(id)           on delete set null not valid;
alter table visitors              add constraint visitors_photo_file_id_fk           foreign key (photo_file_id)        references files(id)           on delete set null not valid;
alter table import_uploads        add constraint import_uploads_batch_id_fk          foreign key (batch_id)             references import_batches(id)  on delete set null not valid;
alter table photo_imports         add constraint photo_imports_file_id_fk            foreign key (file_id)              references files(id)                              not valid;
alter table timetable_slots       add constraint timetable_slots_cover_teacher_id_fk foreign key (cover_teacher_id)     references users(id)           on delete set null not valid;
alter table timetable_slots       add constraint timetable_slots_pub_teacher_id_fk   foreign key (published_teacher_id) references users(id)                              not valid;
alter table timetable_slots       add constraint timetable_slots_pub_cover_id_fk     foreign key (published_cover_id)   references users(id)           on delete set null not valid;
alter table timetable_slots       add constraint timetable_slots_pub_subject_id_fk   foreign key (published_subject_id) references subjects(id)                           not valid;
alter table user_prefs            add constraint user_prefs_user_id_fk               foreign key (user_id)              references users(id)           on delete cascade  not valid;
alter table data_requests         add constraint data_requests_user_id_fk            foreign key (user_id)              references users(id)           on delete set null not valid;
alter table form_responses        add constraint form_responses_user_id_fk           foreign key (user_id)              references users(id)           on delete set null not valid;
alter table form_responses        add constraint form_responses_student_id_fk        foreign key (student_id)           references students(id)        on delete set null not valid;
alter table report_schedules      add constraint report_schedules_class_id_fk        foreign key (class_id)             references classes(id)         on delete cascade  not valid;
alter table refunds               add constraint refunds_requested_by_fk             foreign key (requested_by)         references users(id)           on delete set null not valid;
alter table refunds               add constraint refunds_approved_by_fk              foreign key (approved_by)          references users(id)           on delete set null not valid;
alter table files                 add constraint files_thumb_id_fk                   foreign key (thumb_id)             references files(id)           on delete set null not valid;
alter table promotion_runs        add constraint promotion_runs_from_year_fk         foreign key (from_year)            references academic_years(id)                     not valid;
alter table promotion_runs        add constraint promotion_runs_to_year_fk           foreign key (to_year)              references academic_years(id)                     not valid;

-- 4. Closed value lists the code defines (report §2 C6). Lists the school edits (relationships, enquiry stages and sources,
--    fee categories) get no CHECK: the school's own setting is their source of truth.
alter table attendance_marks add constraint attendance_marks_status_ck check (status in ('present','absent','late','half_day','leave')) not valid; -- ATTENDANCE_MARKS
alter table period_marks     add constraint period_marks_status_ck     check (status in ('present','absent','late','half_day','leave')) not valid;
alter table students         add constraint students_status_ck         check (status in ('active','left')) not valid;
alter table students         add constraint students_leaving_kind_ck   check (leaving_kind in ('withdrawn','transferred','graduated','other')) not valid; -- LEAVING_KINDS
alter table users            add constraint users_kind_ck              check (kind in ('staff','guardian','student')) not valid;

-- 5. Money and ranges the application already assumes (report §3 C7). numeric(16,3) stays: it is exact and fits 3-decimal currencies.
alter table fee_invoices      add constraint fee_invoices_money_ck      check (amount >= 0 and waived_amount between 0 and amount) not valid;
alter table payments          add constraint payments_money_ck          check (amount > 0 and refunded between 0 and amount) not valid;
alter table exam_marks        add constraint exam_marks_score_ck        check (score >= 0) not valid;
alter table exam_subjects     add constraint exam_subjects_max_ck       check (max_marks > 0) not valid;
alter table homework          add constraint homework_max_ck            check (max_marks >= 0) not valid;
alter table academic_years    add constraint academic_years_dates_ck    check (ends_on >= starts_on) not valid;
alter table terms             add constraint terms_dates_ck             check (ends_on >= starts_on) not valid;
alter table reporting_periods add constraint reporting_periods_dates_ck check (ends_on >= starts_on) not valid;
alter table exams             add constraint exams_dates_ck             check (ends_on >= starts_on) not valid;
alter table events            add constraint events_times_ck            check (ends_at >= starts_at) not valid;
alter table meeting_slots     add constraint meeting_slots_times_ck     check (ends_at > starts_at) not valid;

-- 6. Clock times stay text "HH:MM" (the API and both apps compare and print them as text; a time column would come back
--    as "HH:MM:SS" and change every reader), but the database now refuses anything else.
alter table periods         add constraint periods_hhmm_ck         check (starts_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and ends_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') not valid;
alter table period_times    add constraint period_times_hhmm_ck    check (starts_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and ends_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') not valid;
alter table room_bookings   add constraint room_bookings_hhmm_ck   check (starts_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and ends_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and ends_at > starts_at) not valid;
alter table meetings        add constraint meetings_hhmm_ck        check (from_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and to_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') not valid;
alter table exam_subjects   add constraint exam_subjects_hhmm_ck   check (starts_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and ends_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') not valid;
alter table transport_stops add constraint transport_stops_hhmm_ck check (pickup ~ '^(([01][0-9]|2[0-3]):[0-5][0-9])?$' and drop_time ~ '^(([01][0-9]|2[0-3]):[0-5][0-9])?$') not valid;

-- 7. Indexes (report §5). Two are exact duplicates; four serve filters the code runs with no index that starts with them.
drop index substitutions_uq;            -- same columns and uniqueness as substitutions_slot_date_uq
drop index fee_invoices_student_idx;    -- (student_id) is the leading column of fee_invoices_student_due_idx
create index exam_marks_student_idx on exam_marks (student_id);             -- office.service.ts:486, family.service.ts:302 (PK leads with exam_id)
create index payments_paid_on_idx on payments (paid_on);                     -- fees.service.ts:45,52 month collections
create index fee_invoices_due_on_idx on fee_invoices (due_on);               -- fees.service.ts:42, students.service.ts:147,191 school-wide dues
create index attendance_sessions_date_idx on attendance_sessions (date);     -- dashboard.service.ts:56,58 and attendance.service.ts:261 (whole school, one day)

-- 8. The one table with a natural key but no primary key gets it from its existing unique index (no rebuild).
alter table bus_near_sent add constraint bus_near_sent_pkey primary key using index bus_near_sent_trip;

-- 9. The column default matches the list key, not its English label (report §2 C8); the code fix is in students.service.ts:353.
alter table guardians alter column relation set default 'parent';
