# Appendix: every table, as proposed

> A snapshot of 10 December 2026. The migrations in `packages/db/migrations` are the schema; tables have been added since.

Generated from the catalogue built by running every project migration (`main` at 6b23f091), plus the proposed changes, which are marked **[new]**. Row counts are from the dev data.

Key: PK = primary key; FK on-delete actions in brackets; `C` = the column gets `COLLATE "C"` (change C1). Everything not listed under "Columns" keeps its current definition.

## School database (one per school)

### academic_years · 2 rows

Columns: `id` text · C, `label` text, `starts_on` date, `ends_on` date, `current` boolean = false, `status` text = 'current'

- PK: (id)
- Checks: `academic_years_status`, `academic_years_dates_ck`

### approvals · 11 rows

Columns: `id` text · C, `kind` text, `title` text, `subtitle` text = '', `requester_name` text, `subject_ref` text null, `payload` jsonb = '{}', `status` text = 'pending', `decided_by` text null · C, `decided_at` timestamp with time zone null, `created_at` timestamp with time zone = now(), `requested_by` text null, `decision_note` text = '', `step` integer = 0, `step_at` timestamp with time zone = now(), `steps_done` jsonb = '[]', `escalated` boolean = false

- PK: (id)
- FK: decided_by → users [set null]
- Indexes: approvals_status_idx (status); approvals_staff_leave (subject_ref) WHERE (kind = 'staff_leave'::text)

### attendance_days (view)

Rebuilt unchanged after its key columns change collation (a view pins its columns' types).

### attendance_marks · 142,577 rows

Columns: `session_id` text · C, `student_id` text · C, `status` text, `code` text null

- PK: (session_id, student_id)
- FK: session_id → attendance_sessions [cascade]; student_id → students [cascade]
- Checks: `attendance_marks_status_ck`
- Indexes: attendance_marks_session_id_student_id_pk unique btree (session_id, student_id); attendance_marks_student_idx (student_id)

### attendance_sessions · 4,104 rows

Columns: `id` text · C, `class_id` text · C, `date` date, `marked_by` text null · C, `submitted_at` timestamp with time zone null, `part` text = 'day'

- PK: (id)
- FK: marked_by → users [set null]; class_id → classes [no action]
- Indexes: attendance_sessions_part_uq unique btree (class_id, date, part); attendance_sessions_date_idx (date)

### audit_log · 253 rows

Columns: `id` text · C, `at` timestamp with time zone = now(), `actor_id` text null · C, `actor_name` text = 'System', `action` text, `entity` text, `entity_id` text null · C, `detail` jsonb = '{}'

- PK: (id)
- Indexes: audit_at_idx (at); audit_entity_idx (entity, entity_id)

### bus_near_sent · 0 rows

Columns: `stop_id` text · C, `day` date, `kind` text = 'morning' · C

- PK: (stop_id, day, kind)
- FK: stop_id → transport_stops [cascade]

### bus_positions · 0 rows

Columns: `route_id` text · C, `lat` double precision, `lng` double precision, `at` timestamp with time zone = now(), `by_user` text null

- PK: (route_id)
- FK: route_id → transport_routes [cascade]

### bus_trip_marks · 0 rows

Columns: `trip_id` text · C, `student_id` text · C, `event` text, `stop_id` text null · C, `at` timestamp with time zone = now()

- PK: (trip_id, student_id)
- FK: trip_id → bus_trips [cascade]; student_id → students [cascade]; stop_id → transport_stops [set null]

### bus_trips · 0 rows

Columns: `id` text · C, `route_id` text · C, `day` date, `kind` text, `driver_id` text null · C, `started_at` timestamp with time zone = now(), `ended_at` timestamp with time zone null, `late_minutes` integer = 0, `late_reason` text = ''

- PK: (id)
- FK: route_id → transport_routes [cascade]; driver_id → users [set null]
- Indexes: bus_trips_one unique btree (route_id, day, kind)

### certificates · 3 rows

Columns: `id` text · C, `type` text, `type_name` text, `student_id` text · C, `purpose` text = '', `number` text null, `state` text = 'pending', `approval_id` text null · C, `invoice_id` text null · C, `token` text, `body` text = '', `requested_by` text null · C, `requested_by_name` text = '', `issued_at` timestamp with time zone null, `issued_by` text null · C, `note` text = '', `created_at` timestamp with time zone = now()

- PK: (id)
- FK: student_id → students [cascade]; requested_by → users [set null]; issued_by → users [set null]; approval_id → approvals [set null]; invoice_id → fee_invoices [set null]
- Unique: (number); (token)
- Checks: `certificates_state_check`
- Indexes: certificates_number_key unique btree (number); certificates_token_key unique btree (token); certificates_student (student_id)

### classes · 24 rows

Columns: `id` text · C, `year_id` text · C, `name` text, `grade` integer, `section` text, `class_teacher_id` text null · C, `medium` text null

- PK: (id)
- FK: year_id → academic_years [no action]; class_teacher_id → users [set null]

### data_requests · 0 rows

Columns: `id` text · C, `kind` text, `subject_name` text, `requested_by` text = '', `status` text = 'open', `note` text = '', `created_at` timestamp with time zone = now(), `resolved_at` timestamp with time zone null, `resolved_by` text null, `user_id` text null · C, `answer` text = ''

- PK: (id)
- FK: user_id → users [set null]

### devices · 0 rows

Columns: `id` text · C, `user_id` text · C, `platform` text, `token` text, `app_version` text null, `last_seen` timestamp with time zone = now()

- PK: (id)
- FK: user_id → users [cascade]
- Unique: (token)
- Checks: `devices_platform_check`
- Indexes: devices_token_key unique btree (token); devices_user (user_id)

### diary_acks · 0 rows

Columns: `entry_id` text · C, `student_id` text · C, `user_id` text null · C, `at` timestamp with time zone = now()

- PK: (entry_id, student_id)
- FK: entry_id → diary_entries [cascade]; student_id → students [cascade]; user_id → users [set null]

### diary_entries · 1 rows

Columns: `id` text · C, `class_id` text · C, `date` date, `kind` text, `subject_id` text null · C, `text` text, `file_ids` jsonb = '[]', `created_by` text null · C, `by_name` text, `created_at` timestamp with time zone = now(), `updated_at` timestamp with time zone = now()

- PK: (id)
- FK: subject_id → subjects [set null]; created_by → users [set null]; class_id → classes [no action]
- Indexes: diary_entries_class_date (class_id, date)

### diary_remarks · 0 rows

Columns: `entry_id` text · C, `student_id` text · C, `text` text

- PK: (entry_id, student_id)
- FK: entry_id → diary_entries [cascade]; student_id → students [cascade]

### draft_slots (view)

Rebuilt unchanged after its key columns change collation (a view pins its columns' types).

### enquiries · 37 rows

Columns: `id` text · C, `child_name` text, `grade_sought` integer, `guardian_name` text, `phone` text = '', `email` text null, `source` text = 'walk-in', `stage` text = 'enquiry', `test_on` date null, `note` text = '', `student_id` text null · C, `created_at` timestamp with time zone = now(), `updated_at` timestamp with time zone = now(), `scores` jsonb = '{}', `docs` jsonb = '{}', `dob` date null, `from_hash` text null, `stage_at` timestamp with time zone = now()

- PK: (id)
- FK: student_id → students [set null]
- Indexes: enquiries_stage_idx (stage); enquiries_from_hash (from_hash, created_at); enquiries_phone_idx (phone, created_at)

### event_rsvps · 0 rows

Columns: `event_id` text · C, `student_id` text · C, `status` text, `adults` integer = 0

- PK: (event_id, student_id)
- FK: event_id → events [cascade]; student_id → students [cascade]

### events · 12 rows

Columns: `id` text · C, `title` text, `starts_at` timestamp with time zone, `ends_at` timestamp with time zone null, `kind` text = 'event', `note` text = '', `audience` text = 'everyone', `venue` text = '', `created_by` text null, `category` text = '', `needs_rsvp` boolean = false, `lat` double precision null, `lng` double precision null, `class_id` text null · C, `rsvp_by` date null, `max_adults` integer null, `capacity` integer null

- PK: (id)
- FK: class_id → classes [set null]
- Checks: `events_times_ck`

### exam_marks · 10,356 rows

Columns: `exam_id` text · C, `student_id` text · C, `subject_id` text · C, `score` numeric(6,2) null, `absent` boolean = false, `grade` text null, `criteria` jsonb null

- PK: (exam_id, student_id, subject_id)
- FK: exam_id → exams [cascade]; student_id → students [cascade]; subject_id → subjects [no action] **[new index]**
- Checks: `exam_marks_score_ck`
- Indexes: exam_marks_student_idx (student_id); **[new]** exam_marks_subject_id_idx (subject_id)

### exam_remarks · 0 rows

Columns: `exam_id` text · C, `student_id` text · C, `remark` text, `by_id` text null · C, `updated_at` timestamp with time zone = now()

- PK: (exam_id, student_id)
- FK: exam_id → exams [cascade]; student_id → students [cascade]; by_id → users [set null]

### exam_results · 0 rows

Columns: `student_id` text · C, `exam` text · C, `grade` text, `pct` integer, `exam_id` text null · C, `exam_name` text null, `taken_on` date null

- PK: (student_id, exam)
- FK: student_id → students [cascade]; exam_id → exams [cascade]
- Indexes: exam_results_student_id_exam_pk unique btree (student_id, exam); exam_results_exam_idx (exam_id)

### exam_subjects · 312 rows

Columns: `exam_id` text · C, `subject_id` text · C, `on_date` date null, `max_marks` integer = 100, `starts_at` text null, `ends_at` text null, `room` text = '', `invigilator_id` text null · C

- PK: (exam_id, subject_id)
- FK: exam_id → exams [cascade]; subject_id → subjects [no action]; invigilator_id → users [set null]
- Checks: `exam_subjects_max_ck`, `exam_subjects_hhmm_ck`

### exams · 60 rows

Columns: `id` text · C, `name` text, `class_id` text · C, `starts_on` date, `ends_on` date, `status` text = 'upcoming', `published_at` timestamp with time zone null, `created_by` text null, `created_at` timestamp with time zone = now(), `reopened_note` text = '', `kind` text = ''

- PK: (id)
- FK: class_id → classes [no action]
- Checks: `exams_dates_ck`
- Indexes: exams_class_idx (class_id)

### fee_fines · 0 rows

Columns: `id` text · C, `invoice_id` text · C, `fine_invoice_id` text · C, `month` text, `amount` numeric(16,3), `created_at` timestamp with time zone = now()

- PK: (id)
- FK: invoice_id → fee_invoices [cascade]; fine_invoice_id → fee_invoices [cascade]
- Unique: (invoice_id, month)
- Indexes: fee_fines_invoice_id_month_key unique btree (invoice_id, month)

### fee_heads · 4 rows

Columns: `key` text · C, `name` text, `sort` integer = 0, `concession` boolean = false, `updated_at` timestamp with time zone = now()

- PK: (key)

### fee_invoices · 5,202 rows

Columns: `id` text · C, `student_id` text · C, `head` text = 'tuition', `title` text, `amount` numeric(16,3), `due_on` date, `waived_amount` numeric(16,3) = 0, `created_at` timestamp with time zone = now()

- PK: (id)
- FK: student_id → students [no action]
- Checks: `fee_invoices_money_ck`
- Indexes: fee_invoices_student_due_idx (student_id, due_on); fee_invoices_due_on_idx (due_on)

### fee_reminders · 0 rows

Columns: `invoice_id` text · C, `day` date

- PK: (invoice_id, day)
- FK: invoice_id → fee_invoices [cascade]

### fee_structures · 51 rows

Columns: `id` text · C, `grade` integer null, `head` text = 'tuition', `title` text, `amount` numeric(16,3), `due_on` date, `category` text null

- PK: (id)
- Indexes: fee_structures_grade_cat_title_uq unique btree (COALESCE(grade, 0), COALESCE(category, ''::text), lower(title))

### files · 1,619 rows

Columns: `id` text · C, `kind` text, `owner_id` text null · C, `name` text, `mime` text, `bytes` bigint, `sha256` text null, `storage_key` text · C, `status` text = 'uploading', `width` integer null, `height` integer null, `thumb_key` text null · C, `created_by` text null, `created_at` timestamp with time zone = now(), `deleted_at` timestamp with time zone null, `thumb_id` text null · C

- PK: (id)
- FK: thumb_id → files [set null]
- Checks: `files_status_check`, `files_kind_check`
- Indexes: files_owner (kind, owner_id) WHERE (deleted_at IS NULL)

### form_responses · 0 rows

Columns: `id` text · C, `form_id` text · C, `user_id` text null · C, `student_id` text null · C, `by_name` text = '', `answers` jsonb, `from_hash` text null, `created_at` timestamp with time zone = now()

- PK: (id)
- FK: form_id → forms [cascade]; user_id → users [set null]; student_id → students [set null]
- Indexes: form_responses_one unique btree (form_id, user_id, COALESCE(student_id, ''::text)) WHERE (user_id IS NOT NULL)

### forms · 0 rows

Columns: `id` text · C, `title` text, `intro` text = '', `fields` jsonb, `conditions` jsonb = '{}', `audience` text = 'families', `per_child` boolean = false, `status` text = 'draft', `closes_on` date null, `token` text null, `created_by` text null, `created_at` timestamp with time zone = now(), `announced_at` timestamp with time zone null

- PK: (id)
- Unique: (token)
- Indexes: forms_token_key unique btree (token)

### gallery_albums · 1 rows

Columns: `id` text · C, `title` text, `class_id` text null · C, `event_id` text null · C, `published` boolean = false, `created_by` text null, `created_at` timestamp with time zone = now(), `announced_at` timestamp with time zone null

- PK: (id)
- FK: class_id → classes [set null]; event_id → events [set null]

### gallery_reports · 0 rows

Columns: `id` text · C, `file_id` text · C, `user_id` text · C, `reason` text, `created_at` timestamp with time zone = now(), `resolved_at` timestamp with time zone null, `resolution` text = ''

- PK: (id)
- FK: file_id → files [cascade]; user_id → users [cascade]

### gallery_tags · 0 rows

Columns: `file_id` text · C, `student_id` text · C

- PK: (file_id, student_id)
- FK: file_id → files [cascade]; student_id → students [cascade]

### gate_passes · 0 rows

Columns: `id` text · C, `number` text null, `student_id` text · C, `leave_at` timestamp with time zone, `reason` text, `pickup_id` text null · C, `collector` text = '', `returns` boolean = false, `state` text, `approval_id` text null · C, `requested_by` text null · C, `requested_by_name` text = '', `out_at` timestamp with time zone null, `out_by` text null · C, `created_at` timestamp with time zone = now()

- PK: (id)
- FK: student_id → students [cascade]; requested_by → users [set null]; out_by → users [set null]; approval_id → approvals [set null]; pickup_id → pickup_people [set null]
- Unique: (number)
- Checks: `gate_passes_state_check`
- Indexes: gate_passes_number_key unique btree (number); gate_passes_student (student_id, leave_at)

### guardians · 1,311 rows

Columns: `id` text · C, `user_id` text null · C, `name` text, `phone` text null, `email` text null, `relation` text = 'parent', `language` text null, `channels_off` jsonb = '[]'

- PK: (id)
- FK: user_id → users [set null]
- Indexes: guardians_user_idx (user_id); guardians_phone_idx (phone)

### homework · 13 rows

Columns: `id` text · C, `class_id` text · C, `subject_id` text · C, `title` text, `assigned_on` date, `due_on` date, `description` text = '', `max_marks` integer = 20, `created_by` text null, `status` text = 'set', `graded` boolean = true

- PK: (id)
- FK: subject_id → subjects [no action]; class_id → classes [no action]
- Checks: `homework_max_ck`
- Indexes: homework_class_due_idx (class_id, due_on)

### homework_submissions · 455 rows

Columns: `homework_id` text · C, `student_id` text · C, `handed_at` timestamp with time zone null, `on_time` boolean = false, `score` integer null, `feedback` text = '', `returned_at` timestamp with time zone null, `return_note` text = '', `graded_at` timestamp with time zone null, `answer` text = ''

- PK: (homework_id, student_id)
- FK: homework_id → homework [cascade]; student_id → students [cascade]
- Indexes: homework_submissions_homework_id_student_id_pk unique btree (homework_id, student_id); homework_sub_student_idx (student_id)

### import_batches · 28 rows

Columns: `id` text · C, `kind` text, `source` text = 'tangent', `file_name` text = '', `created` integer = 0, `updated` integer = 0, `skipped` integer = 0, `report` jsonb = '{}', `changes` jsonb = '[]', `by_name` text, `at` timestamp with time zone = now(), `undone_at` timestamp with time zone null

- PK: (id)
- Indexes: import_batches_at_idx (at)

### import_mappings · 25 rows

Columns: `signature` text · C, `mapping` jsonb, `updated_at` timestamp with time zone = now(), `value_map` jsonb = '{}'

- PK: (signature)

### import_uploads · 1 rows

Columns: `id` text · C, `file_name` text, `note` text = '', `content` text, `rows` integer = 0, `uploaded_by` text, `at` timestamp with time zone = now(), `status` text = 'new', `batch_id` text null · C, `set_aside_reason` text = ''

- PK: (id)
- FK: batch_id → import_batches [set null]

### late_arrivals · 0 rows

Columns: `id` text · C, `student_id` text · C, `at` timestamp with time zone, `reason` text = '', `recorded_by` text null · C

- PK: (id)
- FK: student_id → students [cascade]; recorded_by → users [set null]
- Indexes: late_arrivals_at (at)

### library_books · 104 rows

Columns: `id` text · C, `title` text, `author` text = '', `isbn` text = '', `category` text = 'General', `shelf` text = '', `copies` integer = 1, `created_at` timestamp with time zone = now(), `item_type` text = 'book', `barcode` text = ''

- PK: (id)
- Checks: `library_books_copies_check`
- Indexes: library_books_barcode (barcode) WHERE (barcode <> ''::text)

### library_loans · 136 rows

Columns: `id` text · C, `student_id` text null · C, `title` text, `due_on` date, `returned_on` date null, `book_id` text null · C, `issued_on` date null, `fine` numeric(16,3) = 0, `renewals` integer = 0, `staff_user_id` text null · C, `outcome` text = 'returned', `fine_note` text = '', `fine_invoice_id` text null · C

- PK: (id)
- FK: student_id → students [cascade]; book_id → library_books [no action] **[new index]**; staff_user_id → users [set null]; fine_invoice_id → fee_invoices [set null]
- Indexes: library_student_idx (student_id); **[new]** library_loans_book_id_idx (book_id)

### library_reservations · 0 rows

Columns: `id` text · C, `book_id` text · C, `student_id` text · C, `status` text = 'waiting', `created_at` timestamp with time zone = now(), `cancel_reason` text = ''

- PK: (id)
- FK: book_id → library_books [cascade]; student_id → students [cascade]
- Checks: `library_reservations_status_check`
- Indexes: library_reservations_open unique btree (book_id, student_id) WHERE (status = ANY (ARRAY['waiting'::text, 'ready'::text]))

### live_slots (view)

Rebuilt unchanged after its key columns change collation (a view pins its columns' types).

### meeting_slots · 18 rows

Columns: `id` text · C, `meeting_id` text · C, `teacher_id` text · C, `starts_at` timestamp with time zone, `ends_at` timestamp with time zone, `closed` boolean = false, `link` text = '', `student_id` text null · C, `booked_by` text null · C, `booked_mode` text null, `note` text = '', `booked_at` timestamp with time zone null

- PK: (id)
- FK: meeting_id → meetings [cascade]; teacher_id → users [cascade]; student_id → students [set null]; booked_by → users [set null]
- Unique: (meeting_id, teacher_id, starts_at)
- Checks: `meeting_slots_booked_mode_check`, `meeting_slots_times_ck`
- Indexes: meeting_slots_meeting_id_teacher_id_starts_at_key unique btree (meeting_id, teacher_id, starts_at); meeting_slots_one_booking unique btree (meeting_id, teacher_id, student_id) WHERE (student_id IS NOT NULL)

### meetings · 1 rows

Columns: `id` text · C, `title` text, `date` date, `from_time` text, `to_time` text, `slot_minutes` integer, `gap_minutes` integer = 0, `mode` text = 'inPerson', `place` text = '', `link` text = '', `class_ids` jsonb = '[]', `teacher_ids` jsonb = '[]', `closes_at` timestamp with time zone null, `status` text = 'draft', `reminded` boolean = false, `created_by` text null · C, `created_at` timestamp with time zone = now()

- PK: (id)
- FK: created_by → users [set null]
- Checks: `meetings_mode_check`, `meetings_status_check`, `meetings_hhmm_ck`

### meta · 4 rows

Columns: `key` text · C, `value` jsonb

- PK: (key)

### notice_reads · 1 rows

Columns: `notice_id` text · C, `user_id` text · C, `read_at` timestamp with time zone = now(), `acked_at` timestamp with time zone null

- PK: (notice_id, user_id)
- FK: notice_id → notices [cascade]; user_id → users [cascade]

### notices · 12 rows

Columns: `id` text · C, `title` text, `body` text, `audience` text = 'everyone', `class_id` text null · C, `status` text = 'draft', `author_id` text null · C, `published_at` timestamp with time zone null, `created_at` timestamp with time zone = now(), `category` text = 'academic', `pinned` boolean = false, `publish_at` timestamp with time zone null, `needs_ack` boolean = false, `edited_at` timestamp with time zone null, `deleted_at` timestamp with time zone null, `targets` jsonb = '{}'

- PK: (id)
- FK: class_id → classes [set null]; author_id → users [set null]
- Indexes: notices_status_pub_idx (status, published_at)

### notification_state · 0 rows

Columns: `user_id` text · C, `message_id` text · C, `state` text, `at` timestamp with time zone = now()

- PK: (user_id, message_id)
- FK: user_id → users [cascade]

### otp_challenges · 2 rows

Columns: `id` text · C, `user_id` text · C, `code_hash` text, `channel` text, `attempts` integer = 0, `expires_at` timestamp with time zone, `used_at` timestamp with time zone null, `created_at` timestamp with time zone = now(), `purpose` text = 'sign_in', `target` text null, `method` text = 'code', `pending_secret` text null

- PK: (id)
- FK: user_id → users [cascade]
- Indexes: otp_challenges_user_idx (user_id); otp_challenges_created_idx (created_at)

### payment_orders · 0 rows

Columns: `id` text · C, `invoice_id` text · C, `student_id` text · C, `amount` numeric(16,3), `provider` text, `provider_order_id` text null · C, `checkout_url` text null, `status` text = 'created', `provider_payment_id` text null · C, `method` text null, `payment_id` text null · C, `created_by` text null, `created_at` timestamp with time zone = now(), `paid_at` timestamp with time zone null

- PK: (id)
- FK: invoice_id → fee_invoices [no action]; student_id → students [no action]; payment_id → payments [set null]
- Unique: (provider_payment_id)
- Checks: `payment_orders_status_check`
- Indexes: payment_orders_provider_payment_id_key unique btree (provider_payment_id); payment_orders_invoice (invoice_id)

### payments · 5,099 rows

Columns: `id` text · C, `invoice_id` text · C, `amount` numeric(16,3), `method` text, `reference` text null, `receipt_no` text, `paid_on` date, `recorded_by` text null · C, `created_at` timestamp with time zone = now(), `refunded` numeric(16,3) = 0, `tax` jsonb null, `provider_payment_id` text null · C, `cancelled_at` timestamp with time zone null, `cancel_reason` text = ''

- PK: (id)
- FK: recorded_by → users [set null]; invoice_id → fee_invoices [no action]
- Unique: (receipt_no)
- Checks: `payments_money_ck`
- Indexes: payments_receipt_no_unique unique btree (receipt_no); payments_invoice_idx (invoice_id); payments_paid_on_idx (paid_on)

### period_marks · 0 rows

Columns: `class_id` text · C, `date` date, `period` integer, `student_id` text · C, `status` text, `marked_by` text null · C, `marked_at` timestamp with time zone = now()

- PK: (class_id, date, period, student_id)
- FK: student_id → students [cascade]; marked_by → users [set null]; class_id → classes [no action]
- Checks: `period_marks_status_ck`
- Indexes: period_marks_student_idx (student_id, date)

### period_times · 0 rows

Columns: `day` integer, `class_id` text null · C, `period` integer, `starts_at` text, `ends_at` text

- PK: — (none: `class_id` is null for the school-wide row by design)
- FK: class_id → classes [cascade]
- Checks: `period_times_hhmm_ck`
- Indexes: period_times_uq unique btree (day, COALESCE(class_id, ''::text), period)

### periods · 10 rows

Columns: `idx` integer, `label` text, `starts_at` text, `ends_at` text, `kind` text = 'period'

- PK: (idx)
- Checks: `periods_hhmm_ck`

### photo_imports · 2 rows

Columns: `id` text · C, `file_id` text · C, `status` text = 'waiting', `total` integer = 0, `done` integer = 0, `matched` integer = 0, `unmatched` jsonb = '[]', `error` text null, `by_name` text = '', `created_at` timestamp with time zone = now(), `done_at` timestamp with time zone null

- PK: (id)
- FK: file_id → files [no action]

### pickup_codes · 1 rows

Columns: `user_id` text · C, `day` date, `code` text

- PK: (user_id, day)
- FK: user_id → users [cascade]
- Indexes: pickup_codes_day_code unique btree (day, code)

### pickup_people · 145 rows

Columns: `id` text · C, `student_id` text · C, `name` text, `relation` text, `phone` text = '', `photo_file_id` text null · C, `active` boolean = true, `added_by` text null · C, `created_at` timestamp with time zone = now()

- PK: (id)
- FK: student_id → students [cascade]; added_by → users [set null]; photo_file_id → files [set null]
- Indexes: pickup_people_student (student_id)

### pickups · 0 rows

Columns: `id` text · C, `student_id` text · C, `pickup_id` text null · C, `name` text, `by_code` boolean = false, `at` timestamp with time zone = now(), `recorded_by` text null · C

- PK: (id)
- FK: student_id → students [cascade]; recorded_by → users [set null]; pickup_id → pickup_people [set null]
- Indexes: pickups_at (at)

### promotion_runs · 0 rows

Columns: `id` text · C, `from_year` text · C, `to_year` text · C, `moves` jsonb, `created_by` text null, `created_at` timestamp with time zone = now(), `undone_at` timestamp with time zone null

- PK: (id)
- FK: from_year → academic_years [no action]; to_year → academic_years [no action]

### reconciliation · 0 rows

Columns: `id` text · C, `day` date, `provider_payment_id` text · C, `provider_amount` numeric(16,3) null, `receipt_amount` numeric(16,3) null, `problem` text, `resolved_at` timestamp with time zone null, `created_at` timestamp with time zone = now(), `note` text = ''

- PK: (id)
- Unique: (day, provider_payment_id)
- Indexes: reconciliation_day_provider_payment_id_key unique btree (day, provider_payment_id)

### refunds · 0 rows

Columns: `id` text · C, `payment_id` text · C, `amount` numeric(16,3), `reason` text, `status` text = 'requested', `provider_refund_id` text null · C, `requested_by` text null · C, `approved_by` text null · C, `error` text null, `created_at` timestamp with time zone = now(), `done_at` timestamp with time zone null, `decision_note` text = ''

- PK: (id)
- FK: payment_id → payments [no action]; requested_by → users [set null]; approved_by → users [set null]
- Checks: `refunds_status_check`, `refunds_amount_check`

### report_schedules · 0 rows

Columns: `id` text · C, `report_id` text · C, `class_id` text null · C, `every` text, `day` integer, `to_ids` text[] · C, `created_by` text null, `created_at` timestamp with time zone = now(), `last_sent` date null

- PK: (id)
- FK: class_id → classes [cascade]
- Checks: `report_schedules_every_check`

### reporting_periods · 4 rows

Columns: `id` text · C, `year_id` text · C, `name` text, `starts_on` date, `ends_on` date

- PK: (id)
- FK: year_id → academic_years [cascade]
- Checks: `reporting_periods_dates_ck`
- Indexes: reporting_periods_year_name_uq unique btree (year_id, lower(name))

### roles · 11 rows

Columns: `id` text · C, `key` text · C, `name` text, `description` text = '', `permissions` jsonb, `locked` boolean = false

- PK: (id)
- Unique: (key)
- Indexes: roles_key_unique unique btree (key)

### room_bookings · 0 rows

Columns: `id` text · C, `room_id` text · C, `date` date, `starts_at` text, `ends_at` text, `purpose` text, `booked_by` text null · C, `created_at` timestamp with time zone = now()

- PK: (id)
- FK: room_id → rooms [cascade]; booked_by → users [set null]
- Checks: `room_bookings_hhmm_ck`
- Indexes: room_bookings_room_date (room_id, date)

### rooms · 0 rows

Columns: `id` text · C, `name` text, `capacity` integer null, `note` text = '', `bookable` boolean = true, `created_at` timestamp with time zone = now()

- PK: (id)
- Indexes: rooms_name_uq unique btree (lower(name))

### sessions · 92 rows

Columns: `id` text · C, `user_id` text · C, `refresh_hash` text, `user_agent` text null, `created_at` timestamp with time zone = now(), `expires_at` timestamp with time zone, `revoked_at` timestamp with time zone null, `client` text = 'web'

- PK: (id)
- FK: user_id → users [cascade]
- Indexes: sessions_user_idx (user_id); sessions_user_live_idx (user_id) WHERE (revoked_at IS NULL)

### settings · 48 rows

Columns: `key` text · C, `value` jsonb, `updated_by` text null, `updated_at` timestamp with time zone = now()

- PK: (key)

### slot_times (view)

Rebuilt unchanged after its key columns change collation (a view pins its columns' types).

### staff · 63 rows

Columns: `user_id` text · C, `designation` text = 'Teacher', `department` text null, `joined_on` date null, `max_periods_per_week` integer = 30, `custom` jsonb = '{}', `manager_id` text null · C, `looks_after` text[] = '{}'[], `machine_id` text null · C

- PK: (user_id)
- FK: user_id → users [cascade]; manager_id → users [set null]
- Indexes: staff_machine_id unique btree (lower(machine_id)) WHERE (machine_id IS NOT NULL)

### staff_attendance · 1 rows

Columns: `user_id` text · C, `date` date, `status` text null, `check_in` timestamp with time zone null, `check_out` timestamp with time zone null, `late` boolean = false, `early` boolean = false, `source` text = 'office', `lat` double precision null, `lng` double precision null, `note` text = '', `marked_by` text null · C, `updated_at` timestamp with time zone = now()

- PK: (user_id, date)
- FK: user_id → users [cascade]; marked_by → users [set null]
- Checks: `staff_attendance_source_check`
- Indexes: staff_attendance_date (date)

### staff_leave_adjustments · 122 rows

Columns: `id` text · C, `user_id` text · C, `type` text, `year_label` text, `days` numeric(6,1), `note` text = '', `created_by` text null · C, `created_at` timestamp with time zone = now()

- PK: (id)
- FK: user_id → users [cascade]; created_by → users [set null]
- Indexes: staff_leave_adjustments_user (user_id, year_label)

### staff_subjects · 48 rows

Columns: `user_id` text · C, `subject_id` text · C

- PK: (user_id, subject_id)
- FK: user_id → staff [cascade]; subject_id → subjects [cascade]
- Indexes: staff_subjects_user_id_subject_id_pk unique btree (user_id, subject_id)

### student_guardians · 1,505 rows

Columns: `student_id` text · C, `guardian_id` text · C, `is_primary` boolean = true, `can_collect` boolean = true, `gets_messages` boolean = true, `gets_bills` boolean = true

- PK: (student_id, guardian_id)
- FK: student_id → students [cascade]; guardian_id → guardians [cascade]
- Indexes: student_guardians_student_id_guardian_id_pk unique btree (student_id, guardian_id); student_guardians_guardian_idx (guardian_id)

### students · 849 rows

Columns: `id` text · C, `user_id` text null · C, `admission_no` text, `name` text, `class_id` text · C, `roll_no` text = '', `dob` date, `blood_group` text null, `house` text null, `avatar_url` text null, `address` text null, `status` text = 'active', `admitted_on` date null, `created_at` timestamp with time zone = now(), `left_on` date null, `leaving_reason` text null, `erased_at` timestamp with time zone null, `gender` text null, `custom` jsonb = '{}', `address_parts` jsonb = '{}', `given_name` text null, `family_name` text null, `name_local` text null, `leaving_kind` text null, `transfer_to` text null, `fee_category` text null

- PK: (id)
- FK: user_id → users [set null]; class_id → classes [no action]
- Unique: (admission_no)
- Checks: `students_status_ck`, `students_leaving_kind_ck`
- Indexes: students_admission_no_unique unique btree (admission_no); students_class_idx (class_id); students_name_idx (lower(name)); students_user_idx (user_id)

### subjects · 14 rows

Columns: `id` text · C, `name` text, `color` text, `per_week` integer = 5

- PK: (id)

### substitutions · 0 rows

Columns: `id` text · C, `slot_id` text · C, `date` date, `teacher_id` text · C, `created_by` text null · C, `created_at` timestamp with time zone = now()

- PK: (id)
- FK: slot_id → timetable_slots [cascade]; teacher_id → users [no action]; created_by → users [set null]
- Indexes: substitutions_date_idx (date); substitutions_slot_date_uq unique btree (slot_id, date); substitutions_teacher_idx (teacher_id, date)

### terms · 2 rows

Columns: `id` text · C, `year_id` text · C, `name` text, `starts_on` date, `ends_on` date

- PK: (id)
- FK: year_id → academic_years [cascade]
- Checks: `terms_dates_ck`
- Indexes: terms_year_name_uq unique btree (year_id, lower(name))

### thread_messages · 3 rows

Columns: `id` text · C, `thread_id` text · C, `from_kind` text, `sender_name` text, `body` text, `created_at` timestamp with time zone = now(), `read_at` timestamp with time zone null, `sender_id` text null · C, `file_ids` jsonb = '[]', `deleted_at` timestamp with time zone null, `reported_at` timestamp with time zone null, `report_reason` text = ''

- PK: (id)
- FK: thread_id → threads [cascade]; sender_id → users [set null]
- Indexes: thread_messages_thread_idx (thread_id, created_at)

### threads · 1 rows

Columns: `id` text · C, `guardian_id` text null · C, `student_id` text null · C, `subject` text, `status` text = 'open', `assigned_to` text null · C, `last_at` timestamp with time zone = now(), `created_at` timestamp with time zone = now(), `student_user_id` text null · C

- PK: (id)
- FK: guardian_id → guardians [set null]; student_id → students [set null]; assigned_to → users [set null]; student_user_id → users [set null]
- Indexes: threads_last_idx (last_at)

### timetable_slots · 1,056 rows

Columns: `id` text · C, `class_id` text · C, `day` integer, `period` integer, `subject_id` text · C, `teacher_id` text · C, `room` text null, `published_teacher_id` text null · C, `published_subject_id` text null · C, `cover_teacher_id` text null · C, `published_cover_id` text null · C, `published_room` text null, `removed` boolean = false

- PK: (id)
- FK: class_id → classes [cascade]; period → periods [no action]; subject_id → subjects [no action]; teacher_id → users [no action]; cover_teacher_id → users [set null]; published_teacher_id → users [no action]; published_cover_id → users [set null]; published_subject_id → subjects [no action]
- Indexes: timetable_slot_uq unique btree (class_id, day, period); timetable_teacher_idx (teacher_id, day, period)

### transport_assignments · 308 rows

Columns: `student_id` text · C, `route` text, `route_id` text null · C, `stop_id` text null · C

- PK: (student_id)
- FK: student_id → students [cascade]; route_id → transport_routes [no action] **[new index]**; stop_id → transport_stops [set null]
- Indexes: **[new]** transport_assignments_route_id_idx (route_id)

### transport_routes · 7 rows

Columns: `id` text · C, `name` text, `vehicle` text = '', `driver_name` text = '', `driver_phone` text = '', `fee` numeric(16,3) = 0, `created_at` timestamp with time zone = now(), `driver_user_id` text null · C, `attendant_name` text = '', `attendant_phone` text = '', `tracker_id` text = '' · C, `sessions` jsonb = '[]', `attendant_user_id` text null · C

- PK: (id)
- FK: attendant_user_id → users [set null]
- Unique: (name)
- Indexes: transport_routes_name_key unique btree (name)

### transport_stops · 25 rows

Columns: `id` text · C, `route_id` text · C, `name` text, `position` integer, `pickup` text = '', `drop_time` text = '', `lat` double precision null, `lng` double precision null

- PK: (id)
- FK: route_id → transport_routes [cascade]
- Checks: `transport_stops_hhmm_ck`

### user_prefs · 3 rows

Columns: `user_id` text · C, `key` text · C, `value` jsonb, `updated_at` timestamp with time zone = now()

- PK: (user_id, key)
- FK: user_id → users [cascade]

### user_roles · 59 rows

Columns: `user_id` text · C, `role_id` text · C

- PK: (user_id, role_id)
- FK: user_id → users [cascade]; role_id → roles [cascade]
- Indexes: user_roles_user_id_role_id_pk unique btree (user_id, role_id); user_roles_role_idx (role_id)

### users · 1,368 rows

Columns: `id` text · C, `kind` text, `name` text, `email` text null, `phone` text null, `password_hash` text null, `avatar_url` text null, `status` text = 'active', `failed_logins` integer = 0, `locked_until` timestamp with time zone null, `last_login_at` timestamp with time zone null, `created_at` timestamp with time zone = now(), `token_version` integer = 0, `invited_at` timestamp with time zone null, `consented_at` timestamp with time zone null, `photo_consent` boolean null, `totp_secret` text null, `totp_last` text null, `pin_hash` text null, `pin_failed` integer = 0

- PK: (id)
- Checks: `users_kind_ck`
- Indexes: users_email_uq unique btree (lower(email)); users_phone_uq unique btree (phone); users_phone_digits_idx ("right"(regexp_replace(COALESCE(phone, ''::text), '\D'::text, ''::text, 'g'::text), 10))

### visitors · 2 rows

Columns: `id` text · C, `name` text, `phone` text = '', `purpose` text, `host_id` text null · C, `id_type` text = '', `id_number` text = '', `photo_file_id` text null · C, `vehicle` text = '', `note` text = '', `custom` jsonb = '{}', `badge_no` text null, `code` text null, `state` text, `expected_on` date null, `in_at` timestamp with time zone null, `out_at` timestamp with time zone null, `created_by` text null · C, `created_by_name` text = '', `created_at` timestamp with time zone = now()

- PK: (id)
- FK: host_id → users [set null]; created_by → users [set null]; photo_file_id → files [set null]
- Unique: (badge_no); (code)
- Checks: `visitors_state_check`
- Indexes: visitors_badge_no_key unique btree (badge_no); visitors_code_key unique btree (code); visitors_state (state, expected_on)

## Registry database

### actions · 1 rows

Columns: `id` text · C, `action` text, `school_id` text null · C, `school_name` text null, `params` jsonb = '{}', `status` text, `requested_by` text, `approved_by` text null, `dry_run` boolean = false, `summary` text = '', `created_at` timestamp with time zone = now(), `finished_at` timestamp with time zone null, `asked` text = '', `decision_note` text = ''

- PK: (id)

### blueprints · 3 rows

Columns: `id` text · C, `key` text · C, `version` integer, `name` text, `target` text, `plan` text null, `steps` jsonb, `active` boolean = false, `created_by` text, `created_at` timestamp with time zone = now()

- PK: (id)
- Indexes: blueprints_key_version_uq unique btree (key, version)

### builds · 0 rows

Columns: `id` text · C, `school_id` text · C, `platform` text, `version` text, `status` text, `url` text null, `note` text = '', `created_at` timestamp with time zone = now(), `token_hash` text null, `store` text = ''

- PK: (id)

### cells · 1 rows

Columns: `key` text · C, `target` text, `region` text, `max_schools` integer = 50, `created_at` timestamp with time zone = now(), `accepting` boolean = true, `connection_id` text null · C

- PK: (key)

### change_requests · 1 rows

Columns: `id` text · C, `school_id` text · C, `school_slug` text · C, `school_name` text, `area` text, `message` text, `requested_by` text, `status` text = 'open', `answer` text = '', `answered_by` text null, `created_at` timestamp with time zone = now(), `closed_at` timestamp with time zone null

- PK: (id)
- Indexes: change_requests_status_idx (status, created_at)

### compliance_items · 1 rows

Columns: `id` text · C, `school_id` text · C, `kind` text, `title` text, `status` text = 'open', `note` text = '', `created_by` text, `created_at` timestamp with time zone = now(), `deadline_at` timestamp with time zone null, `closed_at` timestamp with time zone null, `signed_on` date null, `signed_by` text null, `file_name` text null, `file` bytea null

- PK: (id)
- FK: school_id → schools [cascade]
- Indexes: compliance_school_idx (school_id)

### config_templates · 0 rows

Columns: `id` text · C, `name` text, `values` jsonb, `roles` jsonb, `created_by` text, `created_at` timestamp with time zone = now()

- PK: (id)

### config_versions · 3 rows

Columns: `id` text · C, `school_id` text · C, `version` integer, `values` jsonb, `changes` jsonb, `note` text = '', `by` text, `at` timestamp with time zone = now()

- PK: (id)
- Indexes: config_versions_school_idx (school_id, at)

### console_audit · 72 rows

Columns: `id` text · C, `at` timestamp with time zone = now(), `actor` text, `action` text, `entity` text, `entity_id` text null · C, `detail` jsonb = '{}', `seq` bigint = nextval('console_audit_seq_seq'), `prev_hash` text null, `hash` text null

- PK: (id)
- Indexes: console_audit_at_idx (at); console_audit_seq_idx (seq)

### console_otp · 0 rows

Columns: `id` text · C, `user_id` text · C, `code_hash` text, `attempts` integer = 0, `expires_at` timestamp with time zone, `used_at` timestamp with time zone null, `method` text = 'email', `pending_secret` text null

- PK: (id)
- FK: user_id → console_users [cascade]
- Indexes: console_otp_user_idx (user_id)

### console_sessions · 14 rows

Columns: `id` text · C, `user_id` text · C, `refresh_hash` text, `created_at` timestamp with time zone = now(), `expires_at` timestamp with time zone, `revoked_at` timestamp with time zone null, `client` text = 'web', `ip` text null, `agent` text null, `seen_at` timestamp with time zone null

- PK: (id)
- FK: user_id → console_users [cascade]
- Indexes: console_sessions_user_idx (user_id)

### console_settings · 3 rows

Columns: `key` text · C, `value` jsonb, `updated_by` text null, `updated_at` timestamp with time zone = now()

- PK: (key)

### console_users · 2 rows

Columns: `id` text · C, `name` text, `email` text, `password_hash` text null, `roles` jsonb, `status` text = 'active', `last_seen_at` timestamp with time zone null, `created_at` timestamp with time zone = now(), `token_version` integer = 0, `totp_secret` text null, `failed_logins` integer = 0, `locked_until` timestamp with time zone null, `totp_last` text null, `dismissed_incident` text null, `invite_hash` text null, `invite_expires` timestamp with time zone null, `known_devices` jsonb = '[]'

- PK: (id)
- Indexes: console_users_email_uq unique btree (email)

### deals · 1 rows

Columns: `id` text · C, `school_name` text, `contact_name` text = '', `contact_email` text = '', `contact_phone` text = '', `country` text = '', `source` text = '', `students` integer = 0, `stage` text = 'contact', `next_step` text = '', `next_on` date null, `plan` text = '', `modules` jsonb = '[]', `discount_pct` numeric(5,2) = 0, `notes` text = '', `lost_reason` text = '', `draft_id` text null · C, `school_id` text null · C, `created_by` text, `created_at` timestamp with time zone = now(), `updated_at` timestamp with time zone = now()

- PK: (id)

### error_reports · 0 rows

Columns: `fingerprint` text · C, `source` text, `school_slug` text null · C, `message` text, `stack` text null, `url` text null, `release` text null, `count` integer = 1, `first_at` timestamp with time zone = now(), `last_at` timestamp with time zone = now(), `handled_at` timestamp with time zone null, `handled_by` text null

- PK: (fingerprint)
- Indexes: error_reports_last_idx (last_at)

### flags · 2 rows

Columns: `key` text · C, `school_id` text = '*' · C, `label` text, `enabled` boolean = false, `updated_by` text, `updated_at` timestamp with time zone = now()

- PK: (key, school_id)
- Indexes: flags_key_school_id_pk unique btree (key, school_id); flags_school_key_idx (school_id, key)

### import_runs · 4 rows

Columns: `id` text · C, `school_id` text · C, `kind` text, `file_name` text = '', `rows` integer = 0, `status` text = 'running', `batch_id` text null · C, `created` integer null, `updated` integer null, `skipped` integer null, `error` text null, `by` text, `started_at` timestamp with time zone = now(), `done_at` timestamp with time zone null

- PK: (id)

### incidents · 0 rows

Columns: `id` text · C, `title` text, `state` text, `school_id` text null · C, `started_at` timestamp with time zone = now(), `resolved_at` timestamp with time zone null

- PK: (id)

### integration_connections · 1 rows

Columns: `id` text · C, `provider` text, `name` text, `scope` text, `school_id` text null · C, `state` text = 'draft', `settings` jsonb = '{}', `secrets_sealed` text null, `secret_hints` jsonb = '{}', `secret_version` integer = 1, `hook_token` text, `health_ok` boolean null, `health_checked_at` timestamp with time zone null, `health_error` text null, `created_by` text, `created_at` timestamp with time zone = now(), `updated_by` text null, `updated_at` timestamp with time zone = now()

- PK: (id)
- FK: school_id → schools [no action]
- Checks: `integration_connections_scope_check`, `integration_connections_state_check`, `integration_connections_check`

### integration_hook_events · 0 rows

Columns: `id` text · C, `connection_id` text · C, `at` timestamp with time zone = now(), `ok` boolean, `summary` text

- PK: (id)
- FK: connection_id → integration_connections [cascade]
- Indexes: integration_hook_events_conn (connection_id, at DESC)

### integration_routes · 1 rows

Columns: `id` text · C, `capability` text, `school_id` text null · C, `connection_id` text · C, `fallback_id` text null · C, `settings` jsonb = '{}', `updated_by` text null, `updated_at` timestamp with time zone = now()

- PK: (id)
- FK: school_id → schools [no action]; connection_id → integration_connections [no action]; fallback_id → integration_connections [no action]
- Indexes: integration_routes_one unique btree (capability, COALESCE(school_id, ''::text))

### integration_templates · 0 rows

Columns: `id` text · C, `connection_id` text · C, `message_key` text · C, `language` text = 'en', `provider_template_id` text · C, `dlt_template_id` text null · C, `approved_text` text

- PK: (id)
- FK: connection_id → integration_connections [cascade]
- Unique: (connection_id, message_key, language)
- Indexes: integration_templates_connection_id_message_key_language_key unique btree (connection_id, message_key, language)

### invoice_payments · 0 rows

Columns: `id` text · C, `invoice_id` text · C, `amount` numeric(16,3), `paid_on` date, `reference` text, `created_by` text, `created_at` timestamp with time zone = now()

- PK: (id)
- FK: invoice_id → invoices [cascade]
- Indexes: invoice_payments_invoice (invoice_id)

### invoices · 1 rows

Columns: `id` text · C, `school_id` text · C, `school_name` text, `period` text, `amount` numeric(16,3), `status` text, `created_at` timestamp with time zone = now(), `lines` jsonb = '[]', `sent_at` timestamp with time zone null, `sent_to` text null, `paid_on` date null, `paid_ref` text null, `currency` text = 'INR', `cancelled_at` timestamp with time zone null, `cancel_note` text null, `dispute_note` text null, `reminders` jsonb = '[]'

- PK: (id)
- FK: school_id → schools [no action]

### job_queue · 20 rows

Columns: `id` text · C, `school_id` text null · C, `kind` text, `payload` jsonb = '{}', `run_at` timestamp with time zone = now(), `status` text = 'queued', `attempts` integer = 0, `locked_until` timestamp with time zone null, `last_error` text null, `result` text null, `created_at` timestamp with time zone = now(), `finished_at` timestamp with time zone null

- PK: (id)
- Checks: `job_queue_status_check`
- Indexes: job_queue_due (status, run_at); job_queue_once unique btree (kind, COALESCE(school_id, ''::text), ((payload ->> 'day'::text))) WHERE (payload ? 'day'::text)

### jobs · 11 rows

Columns: `name` text · C, `last_run_at` timestamp with time zone null

- PK: (name)

### message_log · 21,252 rows

Columns: `id` text · C, `school_slug` text · C, `channel` text, `to_addr` text, `message_key` text null · C, `subject` text null, `body` text, `vars` jsonb = '{}', `language` text = 'en', `connection_id` text null · C, `provider_message_id` text null · C, `status` text, `error` text null, `attempts` integer = 0, `segments` integer null, `cost_paise` integer null, `send_after` timestamp with time zone null, `created_at` timestamp with time zone = now(), `sent_at` timestamp with time zone null, `updated_at` timestamp with time zone = now()

- PK: (id)
- Checks: `message_log_status_check`
- Indexes: message_log_school (school_slug, created_at DESC); message_log_due (status, send_after) WHERE (status = ANY (ARRAY['queued'::text, 'held'::text])); message_log_provider (provider_message_id); message_log_created_brin brin (created_at)

### metrics_minute · 94 rows

Columns: `at` timestamp with time zone, `school_slug` text · C, `requests` integer = 0, `errors` integer = 0, `p95_ms` integer = 0

- PK: (at, school_slug)
- Indexes: metrics_minute_at_school_slug_pk unique btree (at, school_slug)

### migration_runs · 2 rows

Columns: `id` text · C, `tag` text, `kind` text, `school_id` text · C, `state` text, `ms` integer null, `error` text null, `at` timestamp with time zone = now()

- PK: (id)
- Indexes: migration_runs_uq unique btree (tag, school_id)

### plans · 3 rows

Columns: `key` text · C, `name` text, `per_student_year` integer, `modules` jsonb, `limits` jsonb, `features` jsonb = '{}'

- PK: (key)

### provision_runs · 1 rows

Columns: `id` text · C, `school_id` text · C, `school_name` text, `blueprint_key` text · C, `blueprint_version` integer, `target` text, `dry_run` boolean = false, `status` text = 'queued', `payload` jsonb, `steps` jsonb, `started_at` timestamp with time zone = now(), `finished_at` timestamp with time zone null

- PK: (id)
- Indexes: provision_runs_school_idx (school_id)

### releases · 1 rows

Columns: `id` text · C, `version` text, `notes` text = '', `status` text = 'draft', `waves` jsonb = '[]', `halt_reason` text null, `created_by` text, `created_at` timestamp with time zone = now()

- PK: (id)
- Unique: (version)
- Indexes: releases_version_unique unique btree (version)

### restore_drills · 1 rows

Columns: `id` text · C, `school_id` text · C, `school_name` text, `ok` boolean, `tables` integer = 0, `rows` integer = 0, `students` integer = 0, `ms` integer = 0, `error` text null, `by` text, `at` timestamp with time zone = now()

- PK: (id)

### sandbox_files · 1,621 rows

Columns: `key` text · C, `mime` text, `data` bytea, `at` timestamp with time zone = now()

- PK: (key)

### sandbox_messages · 21,266 rows

Columns: `id` text · C, `school_slug` text · C, `channel` text, `to_addr` text, `subject` text null, `body` text, `created_at` timestamp with time zone = now(), `mail` jsonb null

- PK: (id)
- Indexes: sandbox_created_idx (created_at)

### school_backups · 2 rows

Columns: `id` text · C, `school_id` text · C, `kind` text, `taken_by` text, `bytes` bigint, `data` bytea null, `taken_at` timestamp with time zone = now(), `storage_key` text null · C

- PK: (id)
- Indexes: school_backups_school_idx (school_id, taken_at)

### schools · 1 rows

Columns: `id` text · C, `slug` text · C, `name` text, `short_name` text, `color` text, `logo_text` text, `status` text = 'onboarding', `plan` text · C, `cell` text · C, `target` text, `region` text, `db_url_sealed` text null, `db_name` text null, `api_version` text = '0.0.0', `admin_version` text = '0.0.0', `app_version` text = '0.0.0', `config_version` integer = 1, `entitlement` jsonb, `contact` jsonb, `gstin` text = '', `board` text = 'Other', `address` text = '', `addressing` text = 'path', `custom_domain` text = '', `app_name` text = '', `students_count` integer = 0, `health` text = 'unknown', `health_ms` integer null, `health_at` timestamp with time zone null, `last_incident` text null, `onboarding_done` integer = 0, `onboarding_total` integer = 8, `checklist` jsonb = '{}', `ring` text = 'rest', `profile_yaml` text null, `created_by` text = 'system', `created_at` timestamp with time zone = now(), `deleted_at` timestamp with time zone null, `domain_state` jsonb = '{}', `went_live_at` timestamp with time zone null, `country` text = '', `timezone` text = 'UTC', `locale` text = 'en', `currency` text = 'USD', `contract` jsonb = '{}', `residency` text = '', `renewal_reminded` integer null

- PK: (id)
- FK: plan → plans [no action]; cell → cells [no action]
- Indexes: schools_slug_uq unique btree (slug); schools_cell_idx (cell)

### support_sessions · 1 rows

Columns: `id` text · C, `school_id` text · C, `school_name` text, `reason` text, `status` text, `expires_at` timestamp with time zone null, `started_by` text, `approved_by` text null, `created_at` timestamp with time zone = now()

- PK: (id)

### translations · 0 rows

Columns: `lang` text · C, `surface` text · C, `key` text · C, `text` text, `reviewed` boolean = false, `source` text = 'person', `updated_by` text, `updated_at` timestamp with time zone = now()

- PK: (lang, surface, key)
- Indexes: translations_lang_surface (lang, surface, updated_at)

### vault_files · 0 rows

Columns: `id` text · C, `item_id` text · C, `name` text, `mime` text, `size` integer, `sealed` text, `created_by` text, `created_at` timestamp with time zone = now()

- PK: (id)
- FK: item_id → vault_items [cascade]
- Indexes: vault_files_item (item_id)

### vault_items · 1 rows

Columns: `id` text · C, `kind` text, `folder` text = '', `sealed` text, `expires_on` date null, `rotate_days` integer null, `owner_id` text null · C, `favorite` boolean = false, `version` integer = 1, `secret_changed_at` timestamp with time zone = now(), `reminded_days` integer null, `created_by` text, `updated_by` text, `created_at` timestamp with time zone = now(), `updated_at` timestamp with time zone = now(), `deleted_at` timestamp with time zone null

- PK: (id)
- FK: owner_id → console_users [set null]

### vault_versions · 1 rows

Columns: `id` text · C, `item_id` text · C, `version` integer, `sealed` text, `changed_by` text, `at` timestamp with time zone = now()

- PK: (id)
- FK: item_id → vault_items [cascade]
- Indexes: vault_versions_item (item_id, version DESC)

### wizard_drafts · 0 rows

Columns: `id` text · C, `name` text, `step` integer = 0, `data` jsonb = '{}', `updated_by` text, `updated_at` timestamp with time zone = now()

- PK: (id)
