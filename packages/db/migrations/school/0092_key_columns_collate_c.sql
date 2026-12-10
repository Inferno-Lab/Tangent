-- kind: expand
-- Every key column compares byte by byte (COLLATE "C"), whatever locale the server was created with (docs/database-audit/stage3, C1).
-- Ids, keys, slugs and provider references are machine text: byte order changes no equality or uniqueness, but under a libc
-- locale (en_US.UTF-8 on many hosts, C.UTF-8 on dev) each comparison went through strcoll; a day's roll join measured 2-3.5x slower.
-- Names and other human text keep the database's collation. text to text is binary compatible, so no table is rewritten; the
-- indexes on these columns are rebuilt, 240 columns in 90 tables, and the 4 views that pin their columns are rebuilt unchanged.
-- packages/db/src/collation.test.ts fails the build when a key column is added without COLLATE "C".
set local lock_timeout = '5s';

-- The views, as last defined (0045, 0047, 0071); a view pins its columns' collation, so it is dropped and made again.
DROP VIEW IF EXISTS "attendance_days";
DROP VIEW IF EXISTS "slot_times";
DROP VIEW IF EXISTS "live_slots";
DROP VIEW IF EXISTS "draft_slots";

ALTER TABLE "academic_years"
  ALTER COLUMN "id" TYPE text COLLATE "C";
ALTER TABLE "approvals"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "decided_by" TYPE text COLLATE "C";
ALTER TABLE "attendance_marks"
  ALTER COLUMN "session_id" TYPE text COLLATE "C",
  ALTER COLUMN "student_id" TYPE text COLLATE "C";
ALTER TABLE "attendance_sessions"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "class_id" TYPE text COLLATE "C",
  ALTER COLUMN "marked_by" TYPE text COLLATE "C";
ALTER TABLE "audit_log"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "actor_id" TYPE text COLLATE "C",
  ALTER COLUMN "entity_id" TYPE text COLLATE "C";
ALTER TABLE "bus_near_sent"
  ALTER COLUMN "stop_id" TYPE text COLLATE "C",
  ALTER COLUMN "kind" TYPE text COLLATE "C";
ALTER TABLE "bus_positions"
  ALTER COLUMN "route_id" TYPE text COLLATE "C";
ALTER TABLE "bus_trip_marks"
  ALTER COLUMN "trip_id" TYPE text COLLATE "C",
  ALTER COLUMN "student_id" TYPE text COLLATE "C",
  ALTER COLUMN "stop_id" TYPE text COLLATE "C";
ALTER TABLE "bus_trips"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "route_id" TYPE text COLLATE "C",
  ALTER COLUMN "driver_id" TYPE text COLLATE "C";
ALTER TABLE "certificates"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "student_id" TYPE text COLLATE "C",
  ALTER COLUMN "approval_id" TYPE text COLLATE "C",
  ALTER COLUMN "invoice_id" TYPE text COLLATE "C",
  ALTER COLUMN "requested_by" TYPE text COLLATE "C",
  ALTER COLUMN "issued_by" TYPE text COLLATE "C";
ALTER TABLE "classes"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "year_id" TYPE text COLLATE "C",
  ALTER COLUMN "class_teacher_id" TYPE text COLLATE "C";
ALTER TABLE "data_requests"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "user_id" TYPE text COLLATE "C";
ALTER TABLE "devices"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "user_id" TYPE text COLLATE "C";
ALTER TABLE "diary_acks"
  ALTER COLUMN "entry_id" TYPE text COLLATE "C",
  ALTER COLUMN "student_id" TYPE text COLLATE "C",
  ALTER COLUMN "user_id" TYPE text COLLATE "C";
ALTER TABLE "diary_entries"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "class_id" TYPE text COLLATE "C",
  ALTER COLUMN "subject_id" TYPE text COLLATE "C",
  ALTER COLUMN "created_by" TYPE text COLLATE "C";
ALTER TABLE "diary_remarks"
  ALTER COLUMN "entry_id" TYPE text COLLATE "C",
  ALTER COLUMN "student_id" TYPE text COLLATE "C";
ALTER TABLE "enquiries"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "student_id" TYPE text COLLATE "C";
ALTER TABLE "event_rsvps"
  ALTER COLUMN "event_id" TYPE text COLLATE "C",
  ALTER COLUMN "student_id" TYPE text COLLATE "C";
ALTER TABLE "events"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "class_id" TYPE text COLLATE "C";
ALTER TABLE "exam_marks"
  ALTER COLUMN "exam_id" TYPE text COLLATE "C",
  ALTER COLUMN "student_id" TYPE text COLLATE "C",
  ALTER COLUMN "subject_id" TYPE text COLLATE "C";
ALTER TABLE "exam_remarks"
  ALTER COLUMN "exam_id" TYPE text COLLATE "C",
  ALTER COLUMN "student_id" TYPE text COLLATE "C",
  ALTER COLUMN "by_id" TYPE text COLLATE "C";
ALTER TABLE "exam_results"
  ALTER COLUMN "student_id" TYPE text COLLATE "C",
  ALTER COLUMN "exam" TYPE text COLLATE "C",
  ALTER COLUMN "exam_id" TYPE text COLLATE "C";
ALTER TABLE "exam_subjects"
  ALTER COLUMN "exam_id" TYPE text COLLATE "C",
  ALTER COLUMN "subject_id" TYPE text COLLATE "C",
  ALTER COLUMN "invigilator_id" TYPE text COLLATE "C";
ALTER TABLE "exams"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "class_id" TYPE text COLLATE "C";
ALTER TABLE "fee_fines"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "invoice_id" TYPE text COLLATE "C",
  ALTER COLUMN "fine_invoice_id" TYPE text COLLATE "C";
ALTER TABLE "fee_heads"
  ALTER COLUMN "key" TYPE text COLLATE "C";
ALTER TABLE "fee_invoices"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "student_id" TYPE text COLLATE "C";
ALTER TABLE "fee_reminders"
  ALTER COLUMN "invoice_id" TYPE text COLLATE "C";
ALTER TABLE "fee_structures"
  ALTER COLUMN "id" TYPE text COLLATE "C";
ALTER TABLE "files"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "owner_id" TYPE text COLLATE "C",
  ALTER COLUMN "storage_key" TYPE text COLLATE "C",
  ALTER COLUMN "thumb_key" TYPE text COLLATE "C",
  ALTER COLUMN "thumb_id" TYPE text COLLATE "C";
ALTER TABLE "form_responses"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "form_id" TYPE text COLLATE "C",
  ALTER COLUMN "user_id" TYPE text COLLATE "C",
  ALTER COLUMN "student_id" TYPE text COLLATE "C";
ALTER TABLE "forms"
  ALTER COLUMN "id" TYPE text COLLATE "C";
ALTER TABLE "gallery_albums"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "class_id" TYPE text COLLATE "C",
  ALTER COLUMN "event_id" TYPE text COLLATE "C";
ALTER TABLE "gallery_reports"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "file_id" TYPE text COLLATE "C",
  ALTER COLUMN "user_id" TYPE text COLLATE "C";
ALTER TABLE "gallery_tags"
  ALTER COLUMN "file_id" TYPE text COLLATE "C",
  ALTER COLUMN "student_id" TYPE text COLLATE "C";
ALTER TABLE "gate_passes"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "student_id" TYPE text COLLATE "C",
  ALTER COLUMN "pickup_id" TYPE text COLLATE "C",
  ALTER COLUMN "approval_id" TYPE text COLLATE "C",
  ALTER COLUMN "requested_by" TYPE text COLLATE "C",
  ALTER COLUMN "out_by" TYPE text COLLATE "C";
ALTER TABLE "guardians"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "user_id" TYPE text COLLATE "C";
ALTER TABLE "homework"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "class_id" TYPE text COLLATE "C",
  ALTER COLUMN "subject_id" TYPE text COLLATE "C";
ALTER TABLE "homework_submissions"
  ALTER COLUMN "homework_id" TYPE text COLLATE "C",
  ALTER COLUMN "student_id" TYPE text COLLATE "C";
ALTER TABLE "import_batches"
  ALTER COLUMN "id" TYPE text COLLATE "C";
ALTER TABLE "import_mappings"
  ALTER COLUMN "signature" TYPE text COLLATE "C";
ALTER TABLE "import_uploads"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "batch_id" TYPE text COLLATE "C";
ALTER TABLE "late_arrivals"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "student_id" TYPE text COLLATE "C",
  ALTER COLUMN "recorded_by" TYPE text COLLATE "C";
ALTER TABLE "library_books"
  ALTER COLUMN "id" TYPE text COLLATE "C";
ALTER TABLE "library_loans"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "student_id" TYPE text COLLATE "C",
  ALTER COLUMN "book_id" TYPE text COLLATE "C",
  ALTER COLUMN "staff_user_id" TYPE text COLLATE "C",
  ALTER COLUMN "fine_invoice_id" TYPE text COLLATE "C";
ALTER TABLE "library_reservations"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "book_id" TYPE text COLLATE "C",
  ALTER COLUMN "student_id" TYPE text COLLATE "C";
ALTER TABLE "meeting_slots"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "meeting_id" TYPE text COLLATE "C",
  ALTER COLUMN "teacher_id" TYPE text COLLATE "C",
  ALTER COLUMN "student_id" TYPE text COLLATE "C",
  ALTER COLUMN "booked_by" TYPE text COLLATE "C";
ALTER TABLE "meetings"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "created_by" TYPE text COLLATE "C";
ALTER TABLE "meta"
  ALTER COLUMN "key" TYPE text COLLATE "C";
ALTER TABLE "notice_reads"
  ALTER COLUMN "notice_id" TYPE text COLLATE "C",
  ALTER COLUMN "user_id" TYPE text COLLATE "C";
ALTER TABLE "notices"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "class_id" TYPE text COLLATE "C",
  ALTER COLUMN "author_id" TYPE text COLLATE "C";
ALTER TABLE "notification_state"
  ALTER COLUMN "user_id" TYPE text COLLATE "C",
  ALTER COLUMN "message_id" TYPE text COLLATE "C";
ALTER TABLE "otp_challenges"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "user_id" TYPE text COLLATE "C";
ALTER TABLE "payment_orders"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "invoice_id" TYPE text COLLATE "C",
  ALTER COLUMN "student_id" TYPE text COLLATE "C",
  ALTER COLUMN "provider_order_id" TYPE text COLLATE "C",
  ALTER COLUMN "provider_payment_id" TYPE text COLLATE "C",
  ALTER COLUMN "payment_id" TYPE text COLLATE "C";
ALTER TABLE "payments"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "invoice_id" TYPE text COLLATE "C",
  ALTER COLUMN "recorded_by" TYPE text COLLATE "C",
  ALTER COLUMN "provider_payment_id" TYPE text COLLATE "C";
ALTER TABLE "period_marks"
  ALTER COLUMN "class_id" TYPE text COLLATE "C",
  ALTER COLUMN "student_id" TYPE text COLLATE "C",
  ALTER COLUMN "marked_by" TYPE text COLLATE "C";
ALTER TABLE "period_times"
  ALTER COLUMN "class_id" TYPE text COLLATE "C";
ALTER TABLE "photo_imports"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "file_id" TYPE text COLLATE "C";
ALTER TABLE "pickup_codes"
  ALTER COLUMN "user_id" TYPE text COLLATE "C";
ALTER TABLE "pickup_people"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "student_id" TYPE text COLLATE "C",
  ALTER COLUMN "photo_file_id" TYPE text COLLATE "C",
  ALTER COLUMN "added_by" TYPE text COLLATE "C";
ALTER TABLE "pickups"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "student_id" TYPE text COLLATE "C",
  ALTER COLUMN "pickup_id" TYPE text COLLATE "C",
  ALTER COLUMN "recorded_by" TYPE text COLLATE "C";
ALTER TABLE "promotion_runs"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "from_year" TYPE text COLLATE "C",
  ALTER COLUMN "to_year" TYPE text COLLATE "C";
ALTER TABLE "reconciliation"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "provider_payment_id" TYPE text COLLATE "C";
ALTER TABLE "refunds"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "payment_id" TYPE text COLLATE "C",
  ALTER COLUMN "provider_refund_id" TYPE text COLLATE "C",
  ALTER COLUMN "requested_by" TYPE text COLLATE "C",
  ALTER COLUMN "approved_by" TYPE text COLLATE "C";
ALTER TABLE "report_schedules"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "report_id" TYPE text COLLATE "C",
  ALTER COLUMN "class_id" TYPE text COLLATE "C",
  ALTER COLUMN "to_ids" TYPE text[] COLLATE "C";
ALTER TABLE "reporting_periods"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "year_id" TYPE text COLLATE "C";
ALTER TABLE "roles"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "key" TYPE text COLLATE "C";
ALTER TABLE "room_bookings"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "room_id" TYPE text COLLATE "C",
  ALTER COLUMN "booked_by" TYPE text COLLATE "C";
ALTER TABLE "rooms"
  ALTER COLUMN "id" TYPE text COLLATE "C";
ALTER TABLE "sessions"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "user_id" TYPE text COLLATE "C";
ALTER TABLE "settings"
  ALTER COLUMN "key" TYPE text COLLATE "C";
ALTER TABLE "staff"
  ALTER COLUMN "user_id" TYPE text COLLATE "C",
  ALTER COLUMN "manager_id" TYPE text COLLATE "C",
  ALTER COLUMN "machine_id" TYPE text COLLATE "C";
ALTER TABLE "staff_attendance"
  ALTER COLUMN "user_id" TYPE text COLLATE "C",
  ALTER COLUMN "marked_by" TYPE text COLLATE "C";
ALTER TABLE "staff_leave_adjustments"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "user_id" TYPE text COLLATE "C",
  ALTER COLUMN "created_by" TYPE text COLLATE "C";
ALTER TABLE "staff_subjects"
  ALTER COLUMN "user_id" TYPE text COLLATE "C",
  ALTER COLUMN "subject_id" TYPE text COLLATE "C";
ALTER TABLE "student_guardians"
  ALTER COLUMN "student_id" TYPE text COLLATE "C",
  ALTER COLUMN "guardian_id" TYPE text COLLATE "C";
ALTER TABLE "students"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "user_id" TYPE text COLLATE "C",
  ALTER COLUMN "class_id" TYPE text COLLATE "C";
ALTER TABLE "subjects"
  ALTER COLUMN "id" TYPE text COLLATE "C";
ALTER TABLE "substitutions"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "slot_id" TYPE text COLLATE "C",
  ALTER COLUMN "teacher_id" TYPE text COLLATE "C",
  ALTER COLUMN "created_by" TYPE text COLLATE "C";
ALTER TABLE "terms"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "year_id" TYPE text COLLATE "C";
ALTER TABLE "thread_messages"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "thread_id" TYPE text COLLATE "C",
  ALTER COLUMN "sender_id" TYPE text COLLATE "C";
ALTER TABLE "threads"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "guardian_id" TYPE text COLLATE "C",
  ALTER COLUMN "student_id" TYPE text COLLATE "C",
  ALTER COLUMN "assigned_to" TYPE text COLLATE "C",
  ALTER COLUMN "student_user_id" TYPE text COLLATE "C";
ALTER TABLE "timetable_slots"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "class_id" TYPE text COLLATE "C",
  ALTER COLUMN "subject_id" TYPE text COLLATE "C",
  ALTER COLUMN "teacher_id" TYPE text COLLATE "C",
  ALTER COLUMN "published_teacher_id" TYPE text COLLATE "C",
  ALTER COLUMN "published_subject_id" TYPE text COLLATE "C",
  ALTER COLUMN "cover_teacher_id" TYPE text COLLATE "C",
  ALTER COLUMN "published_cover_id" TYPE text COLLATE "C";
ALTER TABLE "transport_assignments"
  ALTER COLUMN "student_id" TYPE text COLLATE "C",
  ALTER COLUMN "route_id" TYPE text COLLATE "C",
  ALTER COLUMN "stop_id" TYPE text COLLATE "C";
ALTER TABLE "transport_routes"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "driver_user_id" TYPE text COLLATE "C",
  ALTER COLUMN "tracker_id" TYPE text COLLATE "C",
  ALTER COLUMN "attendant_user_id" TYPE text COLLATE "C";
ALTER TABLE "transport_stops"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "route_id" TYPE text COLLATE "C";
ALTER TABLE "user_prefs"
  ALTER COLUMN "user_id" TYPE text COLLATE "C",
  ALTER COLUMN "key" TYPE text COLLATE "C";
ALTER TABLE "user_roles"
  ALTER COLUMN "user_id" TYPE text COLLATE "C",
  ALTER COLUMN "role_id" TYPE text COLLATE "C";
ALTER TABLE "users"
  ALTER COLUMN "id" TYPE text COLLATE "C";
ALTER TABLE "visitors"
  ALTER COLUMN "id" TYPE text COLLATE "C",
  ALTER COLUMN "host_id" TYPE text COLLATE "C",
  ALTER COLUMN "photo_file_id" TYPE text COLLATE "C",
  ALTER COLUMN "created_by" TYPE text COLLATE "C";

CREATE VIEW "attendance_days" AS
  SELECT m.student_id, s.class_id, s.date,
    CASE WHEN count(DISTINCT m.status) = 1 THEN min(m.status)
         WHEN bool_or(m.status IN ('present', 'late', 'half_day')) THEN 'half_day'
         ELSE min(m.status) END AS status,
    CASE WHEN count(DISTINCT coalesce(m.code, m.status)) = 1 THEN min(m.code) END AS code,
    max(s.submitted_at) AS submitted_at, count(*)::int AS registers
  FROM attendance_marks m JOIN attendance_sessions s ON s.id = m.session_id
  GROUP BY m.student_id, s.class_id, s.date;

CREATE VIEW "slot_times" AS
  SELECT ts.id AS slot_id, coalesce(oc.starts_at, od.starts_at, p.starts_at) AS starts_at, coalesce(oc.ends_at, od.ends_at, p.ends_at) AS ends_at
  FROM timetable_slots ts JOIN periods p ON p.idx = ts.period
  LEFT JOIN period_times oc ON oc.class_id = ts.class_id AND oc.day = ts.day AND oc.period = ts.period
  LEFT JOIN period_times od ON od.class_id IS NULL AND od.day = ts.day AND od.period = ts.period;

CREATE VIEW "live_slots" AS
  SELECT id, class_id, day, period, published_subject_id AS subject_id, published_teacher_id AS teacher_id, published_cover_id AS cover_teacher_id, published_room AS room
  FROM timetable_slots WHERE published_subject_id IS NOT NULL AND published_teacher_id IS NOT NULL;

CREATE VIEW "draft_slots" AS
  SELECT id, class_id, day, period, subject_id, teacher_id, cover_teacher_id, room, published_teacher_id, published_subject_id, published_cover_id, published_room
  FROM timetable_slots WHERE NOT removed;
