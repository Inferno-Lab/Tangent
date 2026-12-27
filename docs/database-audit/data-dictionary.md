# Data dictionary: the recommended schema

> A snapshot of 9 December 2026. The migrations in `packages/db/migrations` are the schema; tables and columns have been added since.

Generated from a database built by the repository's migrations plus the proposed `sql/school_10_expand.sql`, `school_20_validate.sql`
and `registry_10_expand.sql`, compared with the live local catalogue of 9 December 2026. **new** marks a key, check or index the
proposal adds or replaces (a class or money key that loses its ON DELETE CASCADE shows as **new**); **dropped** an index it removes. Types, nullability and defaults are unchanged unless a note says so: the audit found
them right for what each column holds (report §3). The ids are text `prefix_xxxxxxxxxx` from `packages/db/src/ids.ts` throughout.
Deferred changes (`school_40_contract_later.sql`) are noted on their columns, not applied here.

## School database (one per school)

### academic_years

_2 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| label | text | NOT NULL |  |  |  |
| starts_on | date | NOT NULL |  | **new** CHECK ((ends_on >= starts_on)) |  |
| ends_on | date | NOT NULL |  | **new** CHECK ((ends_on >= starts_on)) |  |
| current | boolean | NOT NULL | false |  |  |
| status | text | NOT NULL | 'current' | CHECK ((status = ANY (ARRAY['draft'::text, 'current'::text, 'archived'::text]))) |  |

Indexes: `academic_years_pkey` UNIQUE btree (id)

### approvals

_7 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| kind | text | NOT NULL |  |  |  |
| title | text | NOT NULL |  |  |  |
| subtitle | text | NOT NULL | '' |  |  |
| requester_name | text | NOT NULL |  |  |  |
| subject_ref | text | null |  |  | Polymorphic by kind; no FK possible. |
| payload | jsonb | NOT NULL | '{}' |  |  |
| status | text | NOT NULL | 'pending' |  |  |
| decided_by | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| decided_at | timestamptz | null |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| requested_by | text | null |  |  |  |
| decision_note | text | NOT NULL | '' |  |  |
| step | integer | NOT NULL | 0 |  |  |
| step_at | timestamptz | NOT NULL | now() |  |  |
| steps_done | jsonb | NOT NULL | '[]' |  |  |
| escalated | boolean | NOT NULL | false |  |  |

Indexes: `approvals_pkey` UNIQUE btree (id); `approvals_staff_leave` btree (subject_ref) WHERE (kind = 'staff_leave'::text); `approvals_status_idx` btree (status)

### attendance_marks

_141737 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| session_id | text | NOT NULL |  | FK → attendance_sessions(id) ON DELETE CASCADE; PK |  |
| student_id | text | NOT NULL |  | PK; FK → students(id) ON DELETE CASCADE |  |
| status | text | NOT NULL |  | **new** CHECK ((status = ANY (ARRAY['present'::text, 'absent'::text, 'late'::text, 'half_day'::text, 'leave'::text]))) |  |
| code | text | null |  |  |  |

Indexes: `attendance_marks_session_id_student_id_pk` UNIQUE btree (session_id, student_id); `attendance_marks_student_idx` btree (student_id)

### attendance_sessions

_4080 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| class_id | text | NOT NULL |  | **new** FK → classes(id) |  |
| date | date | NOT NULL |  |  |  |
| marked_by | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| submitted_at | timestamptz | null |  |  |  |
| part | text | NOT NULL | 'day' |  |  |

Indexes: **new** `attendance_sessions_date_idx` btree (date); `attendance_sessions_part_uq` UNIQUE btree (class_id, date, part); `attendance_sessions_pkey` UNIQUE btree (id)

### audit_log

_126 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| at | timestamptz | NOT NULL | now() |  |  |
| actor_id | text | null |  |  |  |
| actor_name | text | NOT NULL | 'System' |  |  |
| action | text | NOT NULL |  |  |  |
| entity | text | NOT NULL |  |  |  |
| entity_id | text | null |  |  | Polymorphic by entity; no FK possible. |
| detail | jsonb | NOT NULL | '{}' |  |  |

Indexes: `audit_at_idx` btree (at); `audit_entity_idx` btree (entity, entity_id); `audit_log_pkey` UNIQUE btree (id)

### bus_near_sent

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| stop_id | text | NOT NULL |  | **new** PK; **new** FK → transport_stops(id) ON DELETE CASCADE |  |
| day | date | NOT NULL |  | **new** PK |  |
| kind | text | NOT NULL | 'morning' | **new** PK |  |

Indexes: **new** `bus_near_sent_pkey` UNIQUE btree (stop_id, day, kind)

### bus_positions

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| route_id | text | NOT NULL |  | PK; FK → transport_routes(id) ON DELETE CASCADE |  |
| lat | double precision | NOT NULL |  |  |  |
| lng | double precision | NOT NULL |  |  |  |
| at | timestamptz | NOT NULL | now() |  |  |
| by_user | text | null |  |  |  |

Indexes: `bus_positions_pkey` UNIQUE btree (route_id)

### bus_trip_marks

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| trip_id | text | NOT NULL |  | PK; FK → bus_trips(id) ON DELETE CASCADE |  |
| student_id | text | NOT NULL |  | PK; **new** FK → students(id) ON DELETE CASCADE |  |
| event | text | NOT NULL |  |  |  |
| stop_id | text | null |  | **new** FK → transport_stops(id) ON DELETE SET NULL |  |
| at | timestamptz | NOT NULL | now() |  |  |

Indexes: `bus_trip_marks_pkey` UNIQUE btree (trip_id, student_id)

### bus_trips

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| route_id | text | NOT NULL |  | FK → transport_routes(id) ON DELETE CASCADE |  |
| day | date | NOT NULL |  |  |  |
| kind | text | NOT NULL |  |  |  |
| driver_id | text | null |  | **new** FK → users(id) ON DELETE SET NULL |  |
| started_at | timestamptz | NOT NULL | now() |  |  |
| ended_at | timestamptz | null |  |  |  |
| late_minutes | integer | NOT NULL | 0 |  |  |
| late_reason | text | NOT NULL | '' |  |  |

Indexes: `bus_trips_one` UNIQUE btree (route_id, day, kind); `bus_trips_pkey` UNIQUE btree (id)

### certificates

_2 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| type | text | NOT NULL |  |  |  |
| type_name | text | NOT NULL |  |  |  |
| student_id | text | NOT NULL |  | FK → students(id) ON DELETE CASCADE |  |
| purpose | text | NOT NULL | '' |  |  |
| number | text | null |  | UNIQUE |  |
| state | text | NOT NULL | 'pending' | CHECK ((state = ANY (ARRAY['pending'::text, 'issued'::text, 'rejected'::text, 'cancelled'::text, 'revoked'::text]))) |  |
| approval_id | text | null |  | **new** FK → approvals(id) ON DELETE SET NULL |  |
| invoice_id | text | null |  | **new** FK → fee_invoices(id) ON DELETE SET NULL |  |
| token | text | NOT NULL |  | UNIQUE |  |
| body | text | NOT NULL | '' |  |  |
| requested_by | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| requested_by_name | text | NOT NULL | '' |  |  |
| issued_at | timestamptz | null |  |  |  |
| issued_by | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| note | text | NOT NULL | '' |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `certificates_number_key` UNIQUE btree (number); `certificates_pkey` UNIQUE btree (id); `certificates_student` btree (student_id); `certificates_token_key` UNIQUE btree (token)

### classes

_24 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| year_id | text | NOT NULL |  | FK → academic_years(id) |  |
| name | text | NOT NULL |  |  |  |
| grade | integer | NOT NULL |  |  |  |
| section | text | NOT NULL |  |  |  |
| class_teacher_id | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| medium | text | null |  |  |  |

Indexes: `classes_pkey` UNIQUE btree (id)

### data_requests

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| kind | text | NOT NULL |  |  |  |
| subject_name | text | NOT NULL |  |  |  |
| requested_by | text | NOT NULL | '' |  |  |
| status | text | NOT NULL | 'open' |  |  |
| note | text | NOT NULL | '' |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| resolved_at | timestamptz | null |  |  |  |
| resolved_by | text | null |  |  |  |
| user_id | text | null |  | **new** FK → users(id) ON DELETE SET NULL |  |
| answer | text | NOT NULL | '' |  |  |

Indexes: `data_requests_pkey` UNIQUE btree (id)

### devices

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| user_id | text | NOT NULL |  | FK → users(id) ON DELETE CASCADE |  |
| platform | text | NOT NULL |  | CHECK ((platform = ANY (ARRAY['android'::text, 'ios'::text, 'web'::text]))) |  |
| token | text | NOT NULL |  | UNIQUE |  |
| app_version | text | null |  |  |  |
| last_seen | timestamptz | NOT NULL | now() |  |  |

Indexes: `devices_pkey` UNIQUE btree (id); `devices_token_key` UNIQUE btree (token); `devices_user` btree (user_id)

### diary_acks

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| entry_id | text | NOT NULL |  | FK → diary_entries(id) ON DELETE CASCADE; PK |  |
| student_id | text | NOT NULL |  | PK; FK → students(id) ON DELETE CASCADE |  |
| user_id | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| at | timestamptz | NOT NULL | now() |  |  |

Indexes: `diary_acks_pkey` UNIQUE btree (entry_id, student_id)

### diary_entries

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| class_id | text | NOT NULL |  | **new** FK → classes(id) |  |
| date | date | NOT NULL |  |  |  |
| kind | text | NOT NULL |  |  |  |
| subject_id | text | null |  | FK → subjects(id) ON DELETE SET NULL |  |
| text | text | NOT NULL |  |  |  |
| file_ids | jsonb | NOT NULL | '[]' |  |  |
| created_by | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| by_name | text | NOT NULL |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| updated_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `diary_entries_class_date` btree (class_id, date); `diary_entries_pkey` UNIQUE btree (id)

### diary_remarks

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| entry_id | text | NOT NULL |  | FK → diary_entries(id) ON DELETE CASCADE; PK |  |
| student_id | text | NOT NULL |  | PK; FK → students(id) ON DELETE CASCADE |  |
| text | text | NOT NULL |  |  |  |

Indexes: `diary_remarks_pkey` UNIQUE btree (entry_id, student_id)

### enquiries

_37 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| child_name | text | NOT NULL |  |  |  |
| grade_sought | integer | NOT NULL |  |  |  |
| guardian_name | text | NOT NULL |  |  |  |
| phone | text | NOT NULL | '' |  |  |
| email | text | null |  |  |  |
| source | text | NOT NULL | 'walk-in' |  |  |
| stage | text | NOT NULL | 'enquiry' |  |  |
| test_on | date | null |  |  |  |
| note | text | NOT NULL | '' |  |  |
| student_id | text | null |  | FK → students(id) ON DELETE SET NULL |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| updated_at | timestamptz | NOT NULL | now() |  |  |
| scores | jsonb | NOT NULL | '{}' |  |  |
| docs | jsonb | NOT NULL | '{}' |  |  |
| dob | date | null |  |  |  |
| from_hash | text | null |  |  |  |
| stage_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `enquiries_from_hash` btree (from_hash, created_at); `enquiries_pkey` UNIQUE btree (id); `enquiries_stage_idx` btree (stage)

### event_rsvps

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| event_id | text | NOT NULL |  | FK → events(id) ON DELETE CASCADE; PK |  |
| student_id | text | NOT NULL |  | PK; FK → students(id) ON DELETE CASCADE |  |
| status | text | NOT NULL |  |  |  |
| adults | integer | NOT NULL | 0 |  |  |

Indexes: `event_rsvps_pkey` UNIQUE btree (event_id, student_id)

### events

_11 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| title | text | NOT NULL |  |  |  |
| starts_at | timestamptz | NOT NULL |  | **new** CHECK ((ends_at >= starts_at)) |  |
| ends_at | timestamptz | null |  | **new** CHECK ((ends_at >= starts_at)) |  |
| kind | text | NOT NULL | 'event' |  |  |
| note | text | NOT NULL | '' |  |  |
| audience | text | NOT NULL | 'everyone' |  |  |
| venue | text | NOT NULL | '' |  |  |
| created_by | text | null |  |  |  |
| category | text | NOT NULL | '' |  |  |
| needs_rsvp | boolean | NOT NULL | false |  |  |
| lat | double precision | null |  |  |  |
| lng | double precision | null |  |  |  |
| class_id | text | null |  | FK → classes(id) ON DELETE SET NULL |  |
| rsvp_by | date | null |  |  |  |
| max_adults | integer | null |  |  |  |
| capacity | integer | null |  |  |  |

Indexes: `events_pkey` UNIQUE btree (id)

### exam_marks

_10356 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| exam_id | text | NOT NULL |  | FK → exams(id) ON DELETE CASCADE; PK |  |
| student_id | text | NOT NULL |  | PK; FK → students(id) ON DELETE CASCADE |  |
| subject_id | text | NOT NULL |  | PK; FK → subjects(id) |  |
| score | numeric(6,2) | null |  | **new** CHECK ((score >= (0)::numeric)) |  |
| absent | boolean | NOT NULL | false |  |  |
| grade | text | null |  |  |  |
| criteria | jsonb | null |  |  |  |

Indexes: `exam_marks_pkey` UNIQUE btree (exam_id, student_id, subject_id); **new** `exam_marks_student_idx` btree (student_id)

### exam_remarks

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| exam_id | text | NOT NULL |  | FK → exams(id) ON DELETE CASCADE; PK |  |
| student_id | text | NOT NULL |  | PK; FK → students(id) ON DELETE CASCADE |  |
| remark | text | NOT NULL |  |  |  |
| by_id | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| updated_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `exam_remarks_pkey` UNIQUE btree (exam_id, student_id)

### exam_results

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| student_id | text | NOT NULL |  | PK; FK → students(id) ON DELETE CASCADE |  |
| exam | text | NOT NULL |  | PK | Duplicates exam_id; drop later (school_40). |
| grade | text | NOT NULL |  |  |  |
| pct | integer | NOT NULL |  |  |  |
| exam_id | text | null |  | **new** FK → exams(id) ON DELETE CASCADE |  |
| exam_name | text | null |  |  |  |
| taken_on | date | null |  |  |  |

Indexes: `exam_results_exam_idx` btree (exam_id); `exam_results_student_id_exam_pk` UNIQUE btree (student_id, exam)

### exam_subjects

_304 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| exam_id | text | NOT NULL |  | FK → exams(id) ON DELETE CASCADE; PK |  |
| subject_id | text | NOT NULL |  | PK; FK → subjects(id) |  |
| on_date | date | null |  |  |  |
| max_marks | integer | NOT NULL | 100 | **new** CHECK ((max_marks > 0)) |  |
| starts_at | text | null |  | **new** CHECK (((starts_at ~ '^([01][0-9]\|2[0-3]):[0-5][0-9]$'::text) AND (ends_at ~ '^([01][0-9]\|2[0-3]):[0-5][0-9]$'::text))) |  |
| ends_at | text | null |  | **new** CHECK (((starts_at ~ '^([01][0-9]\|2[0-3]):[0-5][0-9]$'::text) AND (ends_at ~ '^([01][0-9]\|2[0-3]):[0-5][0-9]$'::text))) |  |
| room | text | NOT NULL | '' |  |  |
| invigilator_id | text | null |  | FK → users(id) ON DELETE SET NULL |  |

Indexes: `exam_subjects_pkey` UNIQUE btree (exam_id, subject_id)

### exams

_52 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| name | text | NOT NULL |  |  |  |
| class_id | text | NOT NULL |  | **new** FK → classes(id) |  |
| starts_on | date | NOT NULL |  | **new** CHECK ((ends_on >= starts_on)) |  |
| ends_on | date | NOT NULL |  | **new** CHECK ((ends_on >= starts_on)) |  |
| status | text | NOT NULL | 'upcoming' |  |  |
| published_at | timestamptz | null |  |  |  |
| created_by | text | null |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| reopened_note | text | NOT NULL | '' |  |  |
| kind | text | NOT NULL | '' |  |  |

Indexes: `exams_class_idx` btree (class_id); `exams_pkey` UNIQUE btree (id)

### fee_fines

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| invoice_id | text | NOT NULL |  | FK → fee_invoices(id) ON DELETE CASCADE; UNIQUE |  |
| fine_invoice_id | text | NOT NULL |  | FK → fee_invoices(id) ON DELETE CASCADE |  |
| month | text | NOT NULL |  | UNIQUE |  |
| amount | numeric(16,3) | NOT NULL |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `fee_fines_invoice_id_month_key` UNIQUE btree (invoice_id, month); `fee_fines_pkey` UNIQUE btree (id)

### fee_heads

_4 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| key | text | NOT NULL |  | PK |  |
| name | text | NOT NULL |  |  |  |
| sort | integer | NOT NULL | 0 |  |  |
| concession | boolean | NOT NULL | false |  |  |
| updated_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `fee_heads_pkey` UNIQUE btree (key)

### fee_invoices

_5188 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| student_id | text | NOT NULL |  | **new** FK → students(id) |  |
| head | text | NOT NULL | 'tuition' |  | References fee_heads.key; FK later, after two writers upsert their head (school_40). |
| title | text | NOT NULL |  |  |  |
| amount | numeric(16,3) | NOT NULL |  | **new** CHECK (((amount >= (0)::numeric) AND ((waived_amount >= (0)::numeric) AND (waived_amount <= amount)))) |  |
| due_on | date | NOT NULL |  |  |  |
| waived_amount | numeric(16,3) | NOT NULL | 0 | **new** CHECK (((amount >= (0)::numeric) AND ((waived_amount >= (0)::numeric) AND (waived_amount <= amount)))) |  |
| created_at | timestamptz | NOT NULL | now() |  |  |

Indexes: **new** `fee_invoices_due_on_idx` btree (due_on); `fee_invoices_pkey` UNIQUE btree (id); `fee_invoices_student_due_idx` btree (student_id, due_on); **dropped** `fee_invoices_student_idx`

### fee_reminders

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| invoice_id | text | NOT NULL |  | FK → fee_invoices(id) ON DELETE CASCADE; PK |  |
| day | date | NOT NULL |  | PK |  |

Indexes: `fee_reminders_pkey` UNIQUE btree (invoice_id, day)

### fee_structures

_51 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| grade | integer | null |  |  |  |
| head | text | NOT NULL | 'tuition' |  | As fee_invoices.head (school_40). |
| title | text | NOT NULL |  |  |  |
| amount | numeric(16,3) | NOT NULL |  |  |  |
| due_on | date | NOT NULL |  |  |  |
| category | text | null |  |  |  |

Indexes: `fee_structures_grade_cat_title_uq` UNIQUE btree (COALESCE(grade, 0), COALESCE(category, ''::text), lower(title)); `fee_structures_pkey` UNIQUE btree (id)

### files

_1616 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| kind | text | NOT NULL |  | CHECK ((kind = ANY (ARRAY['photo_zip'::text, 'homework_submission'::text, 'homework_attachment'::text, 'notice_attachment'::text, 'chat'::text, 'student_photo'::text, 'student_document'::text, 'logo'::text, 'gallery'::text, 'receipt'::text, 'report_card'::text, 'staff_photo'::text, 'visitor_photo'::text, 'pickup_photo'::text, 'diary_attachment'::text]))) |  |
| owner_id | text | null |  |  | Polymorphic by kind (student, homework…); no FK possible. |
| name | text | NOT NULL |  |  |  |
| mime | text | NOT NULL |  |  |  |
| bytes | bigint | NOT NULL |  |  |  |
| sha256 | text | null |  |  |  |
| storage_key | text | NOT NULL |  |  |  |
| status | text | NOT NULL | 'uploading' | CHECK ((status = ANY (ARRAY['uploading'::text, 'pending'::text, 'clean'::text, 'infected'::text]))) |  |
| width | integer | null |  |  |  |
| height | integer | null |  |  |  |
| thumb_key | text | null |  |  |  |
| created_by | text | null |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| deleted_at | timestamptz | null |  |  |  |
| thumb_id | text | null |  | **new** FK → files(id) ON DELETE SET NULL |  |

Indexes: `files_owner` btree (kind, owner_id) WHERE (deleted_at IS NULL); `files_pkey` UNIQUE btree (id)

### form_responses

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| form_id | text | NOT NULL |  | FK → forms(id) ON DELETE CASCADE |  |
| user_id | text | null |  | **new** FK → users(id) ON DELETE SET NULL |  |
| student_id | text | null |  | **new** FK → students(id) ON DELETE SET NULL |  |
| by_name | text | NOT NULL | '' |  |  |
| answers | jsonb | NOT NULL |  |  |  |
| from_hash | text | null |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `form_responses_one` UNIQUE btree (form_id, user_id, COALESCE(student_id, ''::text)) WHERE (user_id IS NOT NULL); `form_responses_pkey` UNIQUE btree (id)

### forms

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| title | text | NOT NULL |  |  |  |
| intro | text | NOT NULL | '' |  |  |
| fields | jsonb | NOT NULL |  |  |  |
| conditions | jsonb | NOT NULL | '{}' |  |  |
| audience | text | NOT NULL | 'families' |  |  |
| per_child | boolean | NOT NULL | false |  |  |
| status | text | NOT NULL | 'draft' |  |  |
| closes_on | date | null |  |  |  |
| token | text | null |  | UNIQUE |  |
| created_by | text | null |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| announced_at | timestamptz | null |  |  |  |

Indexes: `forms_pkey` UNIQUE btree (id); `forms_token_key` UNIQUE btree (token)

### gallery_albums

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| title | text | NOT NULL |  |  |  |
| class_id | text | null |  | **new** FK → classes(id) ON DELETE SET NULL |  |
| event_id | text | null |  | **new** FK → events(id) ON DELETE SET NULL |  |
| published | boolean | NOT NULL | false |  |  |
| created_by | text | null |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| announced_at | timestamptz | null |  |  |  |

Indexes: `gallery_albums_pkey` UNIQUE btree (id)

### gallery_reports

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| file_id | text | NOT NULL |  | **new** FK → files(id) ON DELETE CASCADE |  |
| user_id | text | NOT NULL |  | **new** FK → users(id) ON DELETE CASCADE |  |
| reason | text | NOT NULL |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| resolved_at | timestamptz | null |  |  |  |
| resolution | text | NOT NULL | '' |  |  |

Indexes: `gallery_reports_pkey` UNIQUE btree (id)

### gallery_tags

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| file_id | text | NOT NULL |  | FK → files(id) ON DELETE CASCADE; PK |  |
| student_id | text | NOT NULL |  | PK; **new** FK → students(id) ON DELETE CASCADE |  |

Indexes: `gallery_tags_pkey` UNIQUE btree (file_id, student_id)

### gate_passes

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| number | text | null |  | UNIQUE |  |
| student_id | text | NOT NULL |  | FK → students(id) ON DELETE CASCADE |  |
| leave_at | timestamptz | NOT NULL |  |  |  |
| reason | text | NOT NULL |  |  |  |
| pickup_id | text | null |  | **new** FK → pickup_people(id) ON DELETE SET NULL |  |
| collector | text | NOT NULL | '' |  |  |
| returns | boolean | NOT NULL | false |  |  |
| state | text | NOT NULL |  | CHECK ((state = ANY (ARRAY['consent'::text, 'pending'::text, 'approved'::text, 'rejected'::text, 'left'::text, 'cancelled'::text]))) |  |
| approval_id | text | null |  | **new** FK → approvals(id) ON DELETE SET NULL |  |
| requested_by | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| requested_by_name | text | NOT NULL | '' |  |  |
| out_at | timestamptz | null |  |  |  |
| out_by | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| created_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `gate_passes_number_key` UNIQUE btree (number); `gate_passes_pkey` UNIQUE btree (id); `gate_passes_student` btree (student_id, leave_at)

### guardians

_1311 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| user_id | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| name | text | NOT NULL |  |  |  |
| phone | text | null |  |  |  |
| email | text | null |  |  |  |
| relation | text | NOT NULL | 'parent' |  | default 'Parent' → 'parent' (school_10), data in school_30. default was 'Parent'::text |
| language | text | null |  |  |  |
| channels_off | jsonb | NOT NULL | '[]' |  |  |

Indexes: `guardians_pkey` UNIQUE btree (id); `guardians_user_idx` btree (user_id)

### homework

_6 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| class_id | text | NOT NULL |  | **new** FK → classes(id) |  |
| subject_id | text | NOT NULL |  | FK → subjects(id) |  |
| title | text | NOT NULL |  |  |  |
| assigned_on | date | NOT NULL |  |  |  |
| due_on | date | NOT NULL |  |  |  |
| description | text | NOT NULL | '' |  |  |
| max_marks | integer | NOT NULL | 20 | **new** CHECK ((max_marks >= 0)) |  |
| created_by | text | null |  |  |  |
| status | text | NOT NULL | 'set' |  |  |
| graded | boolean | NOT NULL | true |  |  |

Indexes: `homework_class_due_idx` btree (class_id, due_on); `homework_pkey` UNIQUE btree (id)

### homework_submissions

_210 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| homework_id | text | NOT NULL |  | FK → homework(id) ON DELETE CASCADE; PK |  |
| student_id | text | NOT NULL |  | PK; FK → students(id) ON DELETE CASCADE |  |
| handed_at | timestamptz | null |  |  |  |
| on_time | boolean | NOT NULL | false |  |  |
| score | integer | null |  |  |  |
| feedback | text | NOT NULL | '' |  |  |
| returned_at | timestamptz | null |  |  |  |
| return_note | text | NOT NULL | '' |  |  |
| graded_at | timestamptz | null |  |  |  |
| answer | text | NOT NULL | '' |  |  |

Indexes: `homework_sub_student_idx` btree (student_id); `homework_submissions_homework_id_student_id_pk` UNIQUE btree (homework_id, student_id)

### import_batches

_28 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| kind | text | NOT NULL |  |  |  |
| source | text | NOT NULL | 'tangent' |  |  |
| file_name | text | NOT NULL | '' |  |  |
| created | integer | NOT NULL | 0 |  |  |
| updated | integer | NOT NULL | 0 |  |  |
| skipped | integer | NOT NULL | 0 |  |  |
| report | jsonb | NOT NULL | '{}' |  |  |
| changes | jsonb | NOT NULL | '[]' |  |  |
| by_name | text | NOT NULL |  |  |  |
| at | timestamptz | NOT NULL | now() |  |  |
| undone_at | timestamptz | null |  |  |  |

Indexes: `import_batches_at_idx` btree (at); `import_batches_pkey` UNIQUE btree (id)

### import_mappings

_25 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| signature | text | NOT NULL |  | PK |  |
| mapping | jsonb | NOT NULL |  |  |  |
| updated_at | timestamptz | NOT NULL | now() |  |  |
| value_map | jsonb | NOT NULL | '{}' |  |  |

Indexes: `import_mappings_pkey` UNIQUE btree (signature)

### import_uploads

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| file_name | text | NOT NULL |  |  |  |
| note | text | NOT NULL | '' |  |  |
| content | text | NOT NULL |  |  |  |
| rows | integer | NOT NULL | 0 |  |  |
| uploaded_by | text | NOT NULL |  |  |  |
| at | timestamptz | NOT NULL | now() |  |  |
| status | text | NOT NULL | 'new' |  |  |
| batch_id | text | null |  | **new** FK → import_batches(id) ON DELETE SET NULL |  |
| set_aside_reason | text | NOT NULL | '' |  |  |

Indexes: `import_uploads_pkey` UNIQUE btree (id)

### late_arrivals

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| student_id | text | NOT NULL |  | FK → students(id) ON DELETE CASCADE |  |
| at | timestamptz | NOT NULL |  |  |  |
| reason | text | NOT NULL | '' |  |  |
| recorded_by | text | null |  | FK → users(id) ON DELETE SET NULL |  |

Indexes: `late_arrivals_at` btree (at); `late_arrivals_pkey` UNIQUE btree (id)

### library_books

_104 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| title | text | NOT NULL |  |  |  |
| author | text | NOT NULL | '' |  |  |
| isbn | text | NOT NULL | '' |  |  |
| category | text | NOT NULL | 'General' |  |  |
| shelf | text | NOT NULL | '' |  |  |
| copies | integer | NOT NULL | 1 | CHECK ((copies >= 0)) |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| item_type | text | NOT NULL | 'book' |  |  |
| barcode | text | NOT NULL | '' |  |  |

Indexes: `library_books_barcode` btree (barcode) WHERE (barcode <> ''::text); `library_books_pkey` UNIQUE btree (id)

### library_loans

_152 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| student_id | text | null |  | FK → students(id) ON DELETE CASCADE |  |
| title | text | NOT NULL |  |  |  |
| due_on | date | NOT NULL |  |  |  |
| returned_on | date | null |  |  |  |
| book_id | text | null |  | FK → library_books(id) |  |
| issued_on | date | null |  |  |  |
| fine | numeric(16,3) | NOT NULL | 0 |  |  |
| renewals | integer | NOT NULL | 0 |  |  |
| staff_user_id | text | null |  | **new** FK → users(id) ON DELETE SET NULL |  |
| outcome | text | NOT NULL | 'returned' |  |  |
| fine_note | text | NOT NULL | '' |  |  |
| fine_invoice_id | text | null |  | **new** FK → fee_invoices(id) ON DELETE SET NULL |  |

Indexes: `library_loans_pkey` UNIQUE btree (id); `library_student_idx` btree (student_id)

### library_reservations

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| book_id | text | NOT NULL |  | FK → library_books(id) ON DELETE CASCADE |  |
| student_id | text | NOT NULL |  | **new** FK → students(id) ON DELETE CASCADE |  |
| status | text | NOT NULL | 'waiting' | CHECK ((status = ANY (ARRAY['waiting'::text, 'ready'::text, 'done'::text, 'cancelled'::text]))) |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| cancel_reason | text | NOT NULL | '' |  |  |

Indexes: `library_reservations_open` UNIQUE btree (book_id, student_id) WHERE (status = ANY (ARRAY['waiting'::text, 'ready'::text])); `library_reservations_pkey` UNIQUE btree (id)

### meeting_slots

_18 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| meeting_id | text | NOT NULL |  | FK → meetings(id) ON DELETE CASCADE; UNIQUE |  |
| teacher_id | text | NOT NULL |  | UNIQUE; FK → users(id) ON DELETE CASCADE |  |
| starts_at | timestamptz | NOT NULL |  | UNIQUE; **new** CHECK ((ends_at > starts_at)) |  |
| ends_at | timestamptz | NOT NULL |  | **new** CHECK ((ends_at > starts_at)) |  |
| closed | boolean | NOT NULL | false |  |  |
| link | text | NOT NULL | '' |  |  |
| student_id | text | null |  | FK → students(id) ON DELETE SET NULL |  |
| booked_by | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| booked_mode | text | null |  | CHECK ((booked_mode = ANY (ARRAY['inPerson'::text, 'online'::text]))) |  |
| note | text | NOT NULL | '' |  |  |
| booked_at | timestamptz | null |  |  |  |

Indexes: `meeting_slots_meeting_id_teacher_id_starts_at_key` UNIQUE btree (meeting_id, teacher_id, starts_at); `meeting_slots_one_booking` UNIQUE btree (meeting_id, teacher_id, student_id) WHERE (student_id IS NOT NULL); `meeting_slots_pkey` UNIQUE btree (id)

### meetings

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| title | text | NOT NULL |  |  |  |
| date | date | NOT NULL |  |  |  |
| from_time | text | NOT NULL |  | **new** CHECK (((from_time ~ '^([01][0-9]\|2[0-3]):[0-5][0-9]$'::text) AND (to_time ~ '^([01][0-9]\|2[0-3]):[0-5][0-9]$'::text))) |  |
| to_time | text | NOT NULL |  | **new** CHECK (((from_time ~ '^([01][0-9]\|2[0-3]):[0-5][0-9]$'::text) AND (to_time ~ '^([01][0-9]\|2[0-3]):[0-5][0-9]$'::text))) |  |
| slot_minutes | integer | NOT NULL |  |  |  |
| gap_minutes | integer | NOT NULL | 0 |  |  |
| mode | text | NOT NULL | 'inPerson' | CHECK ((mode = ANY (ARRAY['inPerson'::text, 'online'::text, 'either'::text]))) |  |
| place | text | NOT NULL | '' |  |  |
| link | text | NOT NULL | '' |  |  |
| class_ids | jsonb | NOT NULL | '[]' |  |  |
| teacher_ids | jsonb | NOT NULL | '[]' |  |  |
| closes_at | timestamptz | null |  |  |  |
| status | text | NOT NULL | 'draft' | CHECK ((status = ANY (ARRAY['draft'::text, 'open'::text, 'closed'::text]))) |  |
| reminded | boolean | NOT NULL | false |  |  |
| created_by | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| created_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `meetings_pkey` UNIQUE btree (id)

### meta

_4 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| key | text | NOT NULL |  | PK |  |
| value | jsonb | NOT NULL |  |  |  |

Indexes: `meta_pkey` UNIQUE btree (key)

### notice_reads

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| notice_id | text | NOT NULL |  | FK → notices(id) ON DELETE CASCADE; PK |  |
| user_id | text | NOT NULL |  | PK; **new** FK → users(id) ON DELETE CASCADE |  |
| read_at | timestamptz | NOT NULL | now() |  |  |
| acked_at | timestamptz | null |  |  |  |

Indexes: `notice_reads_pkey` UNIQUE btree (notice_id, user_id)

### notices

_5 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| title | text | NOT NULL |  |  |  |
| body | text | NOT NULL |  |  |  |
| audience | text | NOT NULL | 'everyone' |  |  |
| class_id | text | null |  | FK → classes(id) ON DELETE SET NULL |  |
| status | text | NOT NULL | 'draft' |  |  |
| author_id | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| published_at | timestamptz | null |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| category | text | NOT NULL | 'academic' |  |  |
| pinned | boolean | NOT NULL | false |  |  |
| publish_at | timestamptz | null |  |  |  |
| needs_ack | boolean | NOT NULL | false |  |  |
| edited_at | timestamptz | null |  |  |  |
| deleted_at | timestamptz | null |  |  |  |
| targets | jsonb | NOT NULL | '{}' |  |  |

Indexes: `notices_pkey` UNIQUE btree (id); `notices_status_pub_idx` btree (status, published_at)

### notification_state

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| user_id | text | NOT NULL |  | PK; FK → users(id) ON DELETE CASCADE |  |
| message_id | text | NOT NULL |  | PK |  |
| state | text | NOT NULL |  |  |  |
| at | timestamptz | NOT NULL | now() |  |  |

Indexes: `notification_state_pkey` UNIQUE btree (user_id, message_id)

### otp_challenges

_26 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| user_id | text | NOT NULL |  | FK → users(id) ON DELETE CASCADE |  |
| code_hash | text | NOT NULL |  |  |  |
| channel | text | NOT NULL |  |  |  |
| attempts | integer | NOT NULL | 0 |  |  |
| expires_at | timestamptz | NOT NULL |  |  |  |
| used_at | timestamptz | null |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| purpose | text | NOT NULL | 'sign_in' |  |  |
| target | text | null |  |  |  |
| method | text | NOT NULL | 'code' |  |  |
| pending_secret | text | null |  |  |  |

Indexes: `otp_challenges_created_idx` btree (created_at); `otp_challenges_pkey` UNIQUE btree (id); `otp_challenges_user_idx` btree (user_id)

### payment_orders

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| invoice_id | text | NOT NULL |  | FK → fee_invoices(id) |  |
| student_id | text | NOT NULL |  | **new** FK → students(id) |  |
| amount | numeric(16,3) | NOT NULL |  |  |  |
| provider | text | NOT NULL |  |  |  |
| provider_order_id | text | null |  |  |  |
| checkout_url | text | null |  |  |  |
| status | text | NOT NULL | 'created' | CHECK ((status = ANY (ARRAY['created'::text, 'paid'::text, 'failed'::text, 'refunded'::text, 'partial_refund'::text]))) |  |
| provider_payment_id | text | null |  | UNIQUE |  |
| method | text | null |  |  |  |
| payment_id | text | null |  | **new** FK → payments(id) ON DELETE SET NULL |  |
| created_by | text | null |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| paid_at | timestamptz | null |  |  |  |

Indexes: `payment_orders_invoice` btree (invoice_id); `payment_orders_pkey` UNIQUE btree (id); `payment_orders_provider_payment_id_key` UNIQUE btree (provider_payment_id)

### payments

_5100 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| invoice_id | text | NOT NULL |  | **new** FK → fee_invoices(id) |  |
| amount | numeric(16,3) | NOT NULL |  | **new** CHECK (((amount > (0)::numeric) AND ((refunded >= (0)::numeric) AND (refunded <= amount)))) |  |
| method | text | NOT NULL |  |  |  |
| reference | text | null |  |  |  |
| receipt_no | text | NOT NULL |  | UNIQUE |  |
| paid_on | date | NOT NULL |  |  |  |
| recorded_by | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| refunded | numeric(16,3) | NOT NULL | 0 | **new** CHECK (((amount > (0)::numeric) AND ((refunded >= (0)::numeric) AND (refunded <= amount)))) |  |
| tax | jsonb | null |  |  |  |
| provider_payment_id | text | null |  |  |  |
| cancelled_at | timestamptz | null |  |  |  |
| cancel_reason | text | NOT NULL | '' |  |  |

Indexes: `payments_invoice_idx` btree (invoice_id); **new** `payments_paid_on_idx` btree (paid_on); `payments_pkey` UNIQUE btree (id); `payments_receipt_no_unique` UNIQUE btree (receipt_no)

### period_marks

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| class_id | text | NOT NULL |  | **new** FK → classes(id); PK |  |
| date | date | NOT NULL |  | PK |  |
| period | integer | NOT NULL |  | PK |  |
| student_id | text | NOT NULL |  | PK; FK → students(id) ON DELETE CASCADE |  |
| status | text | NOT NULL |  | **new** CHECK ((status = ANY (ARRAY['present'::text, 'absent'::text, 'late'::text, 'half_day'::text, 'leave'::text]))) |  |
| marked_by | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| marked_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `period_marks_pkey` UNIQUE btree (class_id, date, period, student_id); `period_marks_student_idx` btree (student_id, date)

### period_times

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| day | integer | NOT NULL |  |  |  |
| class_id | text | null |  | FK → classes(id) ON DELETE CASCADE |  |
| period | integer | NOT NULL |  |  |  |
| starts_at | text | NOT NULL |  | **new** CHECK (((starts_at ~ '^([01][0-9]\|2[0-3]):[0-5][0-9]$'::text) AND (ends_at ~ '^([01][0-9]\|2[0-3]):[0-5][0-9]$'::text))) |  |
| ends_at | text | NOT NULL |  | **new** CHECK (((starts_at ~ '^([01][0-9]\|2[0-3]):[0-5][0-9]$'::text) AND (ends_at ~ '^([01][0-9]\|2[0-3]):[0-5][0-9]$'::text))) |  |

Indexes: `period_times_uq` UNIQUE btree (day, COALESCE(class_id, ''::text), period)

### periods

_10 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| idx | integer | NOT NULL |  | PK |  |
| label | text | NOT NULL |  |  |  |
| starts_at | text | NOT NULL |  | **new** CHECK (((starts_at ~ '^([01][0-9]\|2[0-3]):[0-5][0-9]$'::text) AND (ends_at ~ '^([01][0-9]\|2[0-3]):[0-5][0-9]$'::text))) | Text HH:MM, now checked (school_10). |
| ends_at | text | NOT NULL |  | **new** CHECK (((starts_at ~ '^([01][0-9]\|2[0-3]):[0-5][0-9]$'::text) AND (ends_at ~ '^([01][0-9]\|2[0-3]):[0-5][0-9]$'::text))) |  |
| kind | text | NOT NULL | 'period' |  |  |

Indexes: `periods_pkey` UNIQUE btree (idx)

### photo_imports

_2 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| file_id | text | NOT NULL |  | **new** FK → files(id) |  |
| status | text | NOT NULL | 'waiting' |  |  |
| total | integer | NOT NULL | 0 |  |  |
| done | integer | NOT NULL | 0 |  |  |
| matched | integer | NOT NULL | 0 |  |  |
| unmatched | jsonb | NOT NULL | '[]' |  |  |
| error | text | null |  |  |  |
| by_name | text | NOT NULL | '' |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| done_at | timestamptz | null |  |  |  |

Indexes: `photo_imports_pkey` UNIQUE btree (id)

### pickup_codes

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| user_id | text | NOT NULL |  | PK; FK → users(id) ON DELETE CASCADE |  |
| day | date | NOT NULL |  | PK |  |
| code | text | NOT NULL |  |  |  |

Indexes: `pickup_codes_day_code` UNIQUE btree (day, code); `pickup_codes_pkey` UNIQUE btree (user_id, day)

### pickup_people

_171 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| student_id | text | NOT NULL |  | FK → students(id) ON DELETE CASCADE |  |
| name | text | NOT NULL |  |  |  |
| relation | text | NOT NULL |  |  |  |
| phone | text | NOT NULL | '' |  |  |
| photo_file_id | text | null |  | **new** FK → files(id) ON DELETE SET NULL |  |
| active | boolean | NOT NULL | true |  |  |
| added_by | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| created_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `pickup_people_pkey` UNIQUE btree (id); `pickup_people_student` btree (student_id)

### pickups

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| student_id | text | NOT NULL |  | FK → students(id) ON DELETE CASCADE |  |
| pickup_id | text | null |  | **new** FK → pickup_people(id) ON DELETE SET NULL |  |
| name | text | NOT NULL |  |  |  |
| by_code | boolean | NOT NULL | false |  |  |
| at | timestamptz | NOT NULL | now() |  |  |
| recorded_by | text | null |  | FK → users(id) ON DELETE SET NULL |  |

Indexes: `pickups_at` btree (at); `pickups_pkey` UNIQUE btree (id)

### promotion_runs

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| from_year | text | NOT NULL |  | **new** FK → academic_years(id) |  |
| to_year | text | NOT NULL |  | **new** FK → academic_years(id) |  |
| moves | jsonb | NOT NULL |  |  |  |
| created_by | text | null |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| undone_at | timestamptz | null |  |  |  |

Indexes: `promotion_runs_pkey` UNIQUE btree (id)

### reconciliation

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| day | date | NOT NULL |  | UNIQUE |  |
| provider_payment_id | text | NOT NULL |  | UNIQUE |  |
| provider_amount | numeric(16,3) | null |  |  |  |
| receipt_amount | numeric(16,3) | null |  |  |  |
| problem | text | NOT NULL |  |  |  |
| resolved_at | timestamptz | null |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| note | text | NOT NULL | '' |  |  |

Indexes: `reconciliation_day_provider_payment_id_key` UNIQUE btree (day, provider_payment_id); `reconciliation_pkey` UNIQUE btree (id)

### refunds

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| payment_id | text | NOT NULL |  | FK → payments(id) |  |
| amount | numeric(16,3) | NOT NULL |  | CHECK ((amount > (0)::numeric)) |  |
| reason | text | NOT NULL |  |  |  |
| status | text | NOT NULL | 'requested' | CHECK ((status = ANY (ARRAY['requested'::text, 'sent'::text, 'done'::text, 'failed'::text, 'rejected'::text]))) |  |
| provider_refund_id | text | null |  |  |  |
| requested_by | text | null |  | **new** FK → users(id) ON DELETE SET NULL |  |
| approved_by | text | null |  | **new** FK → users(id) ON DELETE SET NULL |  |
| error | text | null |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| done_at | timestamptz | null |  |  |  |
| decision_note | text | NOT NULL | '' |  |  |

Indexes: `refunds_pkey` UNIQUE btree (id)

### report_schedules

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| report_id | text | NOT NULL |  |  |  |
| class_id | text | null |  | **new** FK → classes(id) ON DELETE CASCADE |  |
| every | text | NOT NULL |  | CHECK ((every = ANY (ARRAY['week'::text, 'month'::text]))) |  |
| day | integer | NOT NULL |  |  |  |
| to_ids | text[] | NOT NULL |  |  |  |
| created_by | text | null |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| last_sent | date | null |  |  |  |

Indexes: `report_schedules_pkey` UNIQUE btree (id)

### reporting_periods

_4 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| year_id | text | NOT NULL |  | FK → academic_years(id) ON DELETE CASCADE |  |
| name | text | NOT NULL |  |  |  |
| starts_on | date | NOT NULL |  | **new** CHECK ((ends_on >= starts_on)) |  |
| ends_on | date | NOT NULL |  | **new** CHECK ((ends_on >= starts_on)) |  |

Indexes: `reporting_periods_pkey` UNIQUE btree (id); `reporting_periods_year_name_uq` UNIQUE btree (year_id, lower(name))

### roles

_11 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| key | text | NOT NULL |  | UNIQUE |  |
| name | text | NOT NULL |  |  |  |
| description | text | NOT NULL | '' |  |  |
| permissions | jsonb | NOT NULL |  |  |  |
| locked | boolean | NOT NULL | false |  |  |

Indexes: `roles_key_unique` UNIQUE btree (key); `roles_pkey` UNIQUE btree (id)

### room_bookings

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| room_id | text | NOT NULL |  | FK → rooms(id) ON DELETE CASCADE |  |
| date | date | NOT NULL |  |  |  |
| starts_at | text | NOT NULL |  | **new** CHECK (((starts_at ~ '^([01][0-9]\|2[0-3]):[0-5][0-9]$'::text) AND (ends_at ~ '^([01][0-9]\|2[0-3]):[0-5][0-9]$'::text) AND (ends_at > starts_at))) |  |
| ends_at | text | NOT NULL |  | **new** CHECK (((starts_at ~ '^([01][0-9]\|2[0-3]):[0-5][0-9]$'::text) AND (ends_at ~ '^([01][0-9]\|2[0-3]):[0-5][0-9]$'::text) AND (ends_at > starts_at))) |  |
| purpose | text | NOT NULL |  |  |  |
| booked_by | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| created_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `room_bookings_pkey` UNIQUE btree (id); `room_bookings_room_date` btree (room_id, date)

### rooms

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| name | text | NOT NULL |  |  |  |
| capacity | integer | null |  |  |  |
| note | text | NOT NULL | '' |  |  |
| bookable | boolean | NOT NULL | true |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `rooms_name_uq` UNIQUE btree (lower(name)); `rooms_pkey` UNIQUE btree (id)

### sessions

_33 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| user_id | text | NOT NULL |  | FK → users(id) ON DELETE CASCADE |  |
| refresh_hash | text | NOT NULL |  |  |  |
| user_agent | text | null |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| expires_at | timestamptz | NOT NULL |  |  |  |
| revoked_at | timestamptz | null |  |  |  |
| client | text | NOT NULL | 'web' |  |  |

Indexes: `sessions_pkey` UNIQUE btree (id); `sessions_user_idx` btree (user_id); `sessions_user_live_idx` btree (user_id) WHERE (revoked_at IS NULL)

### settings

_48 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| key | text | NOT NULL |  | PK |  |
| value | jsonb | NOT NULL |  |  |  |
| updated_by | text | null |  |  |  |
| updated_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `settings_pkey` UNIQUE btree (key)

### staff

_63 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| user_id | text | NOT NULL |  | PK; FK → users(id) ON DELETE CASCADE |  |
| designation | text | NOT NULL | 'Teacher' |  |  |
| department | text | null |  |  |  |
| joined_on | date | null |  |  |  |
| max_periods_per_week | integer | NOT NULL | 30 |  |  |
| custom | jsonb | NOT NULL | '{}' |  |  |
| manager_id | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| looks_after | text[] | NOT NULL | '{}'[] |  |  |
| machine_id | text | null |  |  |  |

Indexes: `staff_machine_id` UNIQUE btree (lower(machine_id)) WHERE (machine_id IS NOT NULL); `staff_pkey` UNIQUE btree (user_id)

### staff_attendance

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| user_id | text | NOT NULL |  | PK; FK → users(id) ON DELETE CASCADE |  |
| date | date | NOT NULL |  | PK |  |
| status | text | null |  |  |  |
| check_in | timestamptz | null |  |  |  |
| check_out | timestamptz | null |  |  |  |
| late | boolean | NOT NULL | false |  |  |
| early | boolean | NOT NULL | false |  |  |
| source | text | NOT NULL | 'office' | CHECK ((source = ANY (ARRAY['office'::text, 'app'::text, 'device'::text]))) |  |
| lat | double precision | null |  |  |  |
| lng | double precision | null |  |  |  |
| note | text | NOT NULL | '' |  |  |
| marked_by | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| updated_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `staff_attendance_date` btree (date); `staff_attendance_pkey` UNIQUE btree (user_id, date)

### staff_leave_adjustments

_122 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| user_id | text | NOT NULL |  | FK → users(id) ON DELETE CASCADE |  |
| type | text | NOT NULL |  |  |  |
| year_label | text | NOT NULL |  |  | Joins academic_years.label, which is not unique; see report §3 P4. |
| days | numeric(6,1) | NOT NULL |  |  |  |
| note | text | NOT NULL | '' |  |  |
| created_by | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| created_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `staff_leave_adjustments_pkey` UNIQUE btree (id); `staff_leave_adjustments_user` btree (user_id, year_label)

### staff_subjects

_48 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| user_id | text | NOT NULL |  | FK → staff(user_id) ON DELETE CASCADE; PK |  |
| subject_id | text | NOT NULL |  | FK → subjects(id) ON DELETE CASCADE; PK |  |

Indexes: `staff_subjects_user_id_subject_id_pk` UNIQUE btree (user_id, subject_id)

### student_guardians

_1505 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| student_id | text | NOT NULL |  | PK; FK → students(id) ON DELETE CASCADE |  |
| guardian_id | text | NOT NULL |  | FK → guardians(id) ON DELETE CASCADE; PK |  |
| is_primary | boolean | NOT NULL | true |  |  |
| can_collect | boolean | NOT NULL | true |  |  |
| gets_messages | boolean | NOT NULL | true |  |  |
| gets_bills | boolean | NOT NULL | true |  |  |

Indexes: `student_guardians_guardian_idx` btree (guardian_id); `student_guardians_student_id_guardian_id_pk` UNIQUE btree (student_id, guardian_id)

### students

_849 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| user_id | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| admission_no | text | NOT NULL |  | UNIQUE |  |
| name | text | NOT NULL |  |  |  |
| class_id | text | NOT NULL |  | FK → classes(id) |  |
| roll_no | text | NOT NULL | '' |  |  |
| dob | date | NOT NULL |  |  |  |
| blood_group | text | null |  |  |  |
| house | text | null |  |  |  |
| avatar_url | text | null |  |  |  |
| address | text | null |  |  |  |
| status | text | NOT NULL | 'active' | **new** CHECK ((status = ANY (ARRAY['active'::text, 'left'::text]))) |  |
| admitted_on | date | null |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| left_on | date | null |  |  |  |
| leaving_reason | text | null |  |  |  |
| erased_at | timestamptz | null |  |  |  |
| gender | text | null |  |  |  |
| custom | jsonb | NOT NULL | '{}' |  |  |
| address_parts | jsonb | NOT NULL | '{}' |  |  |
| given_name | text | null |  |  |  |
| family_name | text | null |  |  |  |
| name_local | text | null |  |  |  |
| leaving_kind | text | null |  | **new** CHECK ((leaving_kind = ANY (ARRAY['withdrawn'::text, 'transferred'::text, 'graduated'::text, 'other'::text]))) |  |
| transfer_to | text | null |  |  |  |
| fee_category | text | null |  |  |  |

Indexes: `students_admission_no_unique` UNIQUE btree (admission_no); `students_class_idx` btree (class_id); `students_name_idx` btree (lower(name)); `students_pkey` UNIQUE btree (id); `students_user_idx` btree (user_id)

### subjects

_14 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| name | text | NOT NULL |  |  |  |
| color | text | NOT NULL |  |  |  |
| per_week | integer | NOT NULL | 5 |  |  |

Indexes: `subjects_pkey` UNIQUE btree (id)

### substitutions

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| slot_id | text | NOT NULL |  | FK → timetable_slots(id) ON DELETE CASCADE |  |
| date | date | NOT NULL |  |  |  |
| teacher_id | text | NOT NULL |  | FK → users(id) |  |
| created_by | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| created_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `substitutions_date_idx` btree (date); `substitutions_pkey` UNIQUE btree (id); `substitutions_slot_date_uq` UNIQUE btree (slot_id, date); `substitutions_teacher_idx` btree (teacher_id, date); **dropped** `substitutions_uq`

### terms

_2 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| year_id | text | NOT NULL |  | FK → academic_years(id) ON DELETE CASCADE |  |
| name | text | NOT NULL |  |  |  |
| starts_on | date | NOT NULL |  | **new** CHECK ((ends_on >= starts_on)) |  |
| ends_on | date | NOT NULL |  | **new** CHECK ((ends_on >= starts_on)) |  |

Indexes: `terms_pkey` UNIQUE btree (id); `terms_year_name_uq` UNIQUE btree (year_id, lower(name))

### thread_messages

_3 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| thread_id | text | NOT NULL |  | FK → threads(id) ON DELETE CASCADE |  |
| from_kind | text | NOT NULL |  |  |  |
| sender_name | text | NOT NULL |  |  |  |
| body | text | NOT NULL |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| read_at | timestamptz | null |  |  |  |
| sender_id | text | null |  | **new** FK → users(id) ON DELETE SET NULL |  |
| file_ids | jsonb | NOT NULL | '[]' |  |  |
| deleted_at | timestamptz | null |  |  |  |
| reported_at | timestamptz | null |  |  |  |
| report_reason | text | NOT NULL | '' |  |  |

Indexes: `thread_messages_pkey` UNIQUE btree (id); `thread_messages_thread_idx` btree (thread_id, created_at)

### threads

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| guardian_id | text | null |  | FK → guardians(id) ON DELETE SET NULL |  |
| student_id | text | null |  | FK → students(id) ON DELETE SET NULL |  |
| subject | text | NOT NULL |  |  |  |
| status | text | NOT NULL | 'open' |  |  |
| assigned_to | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| last_at | timestamptz | NOT NULL | now() |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| student_user_id | text | null |  | **new** FK → users(id) ON DELETE SET NULL |  |

Indexes: `threads_last_idx` btree (last_at); `threads_pkey` UNIQUE btree (id)

### timetable_slots

_1056 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| class_id | text | NOT NULL |  | FK → classes(id) ON DELETE CASCADE |  |
| day | integer | NOT NULL |  |  |  |
| period | integer | NOT NULL |  | FK → periods(idx) |  |
| subject_id | text | NOT NULL |  | FK → subjects(id) |  |
| teacher_id | text | NOT NULL |  | FK → users(id) |  |
| room | text | null |  |  |  |
| published_teacher_id | text | null |  | **new** FK → users(id) |  |
| published_subject_id | text | null |  | **new** FK → subjects(id) |  |
| cover_teacher_id | text | null |  | **new** FK → users(id) ON DELETE SET NULL |  |
| published_cover_id | text | null |  | **new** FK → users(id) ON DELETE SET NULL |  |
| published_room | text | null |  |  |  |
| removed | boolean | NOT NULL | false |  |  |

Indexes: `timetable_slot_uq` UNIQUE btree (class_id, day, period); `timetable_slots_pkey` UNIQUE btree (id); `timetable_teacher_idx` btree (teacher_id, day, period)

### transport_assignments

_308 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| student_id | text | NOT NULL |  | PK; FK → students(id) ON DELETE CASCADE |  |
| route | text | NOT NULL |  |  | Copy of transport_routes.name; drop later (school_40). |
| route_id | text | null |  | FK → transport_routes(id) |  |
| stop_id | text | null |  | FK → transport_stops(id) ON DELETE SET NULL |  |

Indexes: `transport_assignments_pkey` UNIQUE btree (student_id)

### transport_routes

_7 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| name | text | NOT NULL |  | UNIQUE |  |
| vehicle | text | NOT NULL | '' |  |  |
| driver_name | text | NOT NULL | '' |  |  |
| driver_phone | text | NOT NULL | '' |  |  |
| fee | numeric(16,3) | NOT NULL | 0 |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| driver_user_id | text | null |  |  |  |
| attendant_name | text | NOT NULL | '' |  |  |
| attendant_phone | text | NOT NULL | '' |  |  |
| tracker_id | text | NOT NULL | '' |  |  |
| sessions | jsonb | NOT NULL | '[]' |  |  |
| attendant_user_id | text | null |  | FK → users(id) ON DELETE SET NULL |  |

Indexes: `transport_routes_name_key` UNIQUE btree (name); `transport_routes_pkey` UNIQUE btree (id)

### transport_stops

_25 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| route_id | text | NOT NULL |  | FK → transport_routes(id) ON DELETE CASCADE |  |
| name | text | NOT NULL |  |  |  |
| position | integer | NOT NULL |  |  |  |
| pickup | text | NOT NULL | '' | **new** CHECK (((pickup ~ '^(([01][0-9]\|2[0-3]):[0-5][0-9])?$'::text) AND (drop_time ~ '^(([01][0-9]\|2[0-3]):[0-5][0-9])?$'::text))) |  |
| drop_time | text | NOT NULL | '' | **new** CHECK (((pickup ~ '^(([01][0-9]\|2[0-3]):[0-5][0-9])?$'::text) AND (drop_time ~ '^(([01][0-9]\|2[0-3]):[0-5][0-9])?$'::text))) |  |
| lat | double precision | null |  |  |  |
| lng | double precision | null |  |  |  |

Indexes: `transport_stops_pkey` UNIQUE btree (id)

### user_prefs

_3 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| user_id | text | NOT NULL |  | PK; **new** FK → users(id) ON DELETE CASCADE |  |
| key | text | NOT NULL |  | PK |  |
| value | jsonb | NOT NULL |  |  |  |
| updated_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `user_prefs_pkey` UNIQUE btree (user_id, key)

### user_roles

_59 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| user_id | text | NOT NULL |  | PK; FK → users(id) ON DELETE CASCADE |  |
| role_id | text | NOT NULL |  | FK → roles(id) ON DELETE CASCADE; PK |  |

Indexes: `user_roles_role_idx` btree (role_id); `user_roles_user_id_role_id_pk` UNIQUE btree (user_id, role_id)

### users

_1368 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| kind | text | NOT NULL |  | **new** CHECK ((kind = ANY (ARRAY['staff'::text, 'guardian'::text, 'student'::text]))) |  |
| name | text | NOT NULL |  |  |  |
| email | text | null |  |  |  |
| phone | text | null |  |  |  |
| password_hash | text | null |  |  |  |
| avatar_url | text | null |  |  |  |
| status | text | NOT NULL | 'active' |  |  |
| failed_logins | integer | NOT NULL | 0 |  |  |
| locked_until | timestamptz | null |  |  |  |
| last_login_at | timestamptz | null |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| token_version | integer | NOT NULL | 0 |  |  |
| invited_at | timestamptz | null |  |  |  |
| consented_at | timestamptz | null |  |  |  |
| photo_consent | boolean | null |  |  |  |
| totp_secret | text | null |  |  |  |
| totp_last | text | null |  |  |  |
| pin_hash | text | null |  |  |  |
| pin_failed | integer | NOT NULL | 0 |  |  |

Indexes: `users_email_uq` UNIQUE btree (lower(email)); `users_phone_digits_idx` btree ("right"(regexp_replace(COALESCE(phone, ''::text), '\D'::text, ''::text, 'g'::text), 10)); `users_phone_uq` UNIQUE btree (phone); `users_pkey` UNIQUE btree (id)

### visitors

_2 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| name | text | NOT NULL |  |  |  |
| phone | text | NOT NULL | '' |  |  |
| purpose | text | NOT NULL |  |  |  |
| host_id | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| id_type | text | NOT NULL | '' |  |  |
| id_number | text | NOT NULL | '' |  |  |
| photo_file_id | text | null |  | **new** FK → files(id) ON DELETE SET NULL |  |
| vehicle | text | NOT NULL | '' |  |  |
| note | text | NOT NULL | '' |  |  |
| custom | jsonb | NOT NULL | '{}' |  |  |
| badge_no | text | null |  | UNIQUE |  |
| code | text | null |  | UNIQUE |  |
| state | text | NOT NULL |  | CHECK ((state = ANY (ARRAY['pending'::text, 'invited'::text, 'in'::text, 'out'::text, 'cancelled'::text, 'declined'::text]))) |  |
| expected_on | date | null |  |  |  |
| in_at | timestamptz | null |  |  |  |
| out_at | timestamptz | null |  |  |  |
| created_by | text | null |  | FK → users(id) ON DELETE SET NULL |  |
| created_by_name | text | NOT NULL | '' |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `visitors_badge_no_key` UNIQUE btree (badge_no); `visitors_code_key` UNIQUE btree (code); `visitors_pkey` UNIQUE btree (id); `visitors_state` btree (state, expected_on)

## Registry database (one for the platform)

### actions

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| action | text | NOT NULL |  |  |  |
| school_id | text | null |  |  |  |
| school_name | text | null |  |  |  |
| params | jsonb | NOT NULL | '{}' |  |  |
| status | text | NOT NULL |  |  |  |
| requested_by | text | NOT NULL |  |  |  |
| approved_by | text | null |  |  |  |
| dry_run | boolean | NOT NULL | false |  |  |
| summary | text | NOT NULL | '' |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| finished_at | timestamptz | null |  |  |  |
| asked | text | NOT NULL | '' |  |  |
| decision_note | text | NOT NULL | '' |  |  |

Indexes: `actions_pkey` UNIQUE btree (id)

### blueprints

_3 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| key | text | NOT NULL |  |  |  |
| version | integer | NOT NULL |  |  |  |
| name | text | NOT NULL |  |  |  |
| target | text | NOT NULL |  |  |  |
| plan | text | null |  |  |  |
| steps | jsonb | NOT NULL |  |  |  |
| active | boolean | NOT NULL | false |  |  |
| created_by | text | NOT NULL |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `blueprints_key_version_uq` UNIQUE btree (key, version); `blueprints_pkey` UNIQUE btree (id)

### builds

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| school_id | text | NOT NULL |  |  |  |
| platform | text | NOT NULL |  |  |  |
| version | text | NOT NULL |  |  |  |
| status | text | NOT NULL |  |  |  |
| url | text | null |  |  |  |
| note | text | NOT NULL | '' |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| token_hash | text | null |  |  |  |
| store | text | NOT NULL | '' |  |  |

Indexes: `builds_pkey` UNIQUE btree (id)

### cells

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| key | text | NOT NULL |  | PK |  |
| target | text | NOT NULL |  |  |  |
| region | text | NOT NULL |  |  |  |
| max_schools | integer | NOT NULL | 50 |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| accepting | boolean | NOT NULL | true |  |  |
| connection_id | text | null |  |  |  |

Indexes: `cells_pkey` UNIQUE btree (key)

### change_requests

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| school_id | text | NOT NULL |  |  |  |
| school_slug | text | NOT NULL |  |  |  |
| school_name | text | NOT NULL |  |  |  |
| area | text | NOT NULL |  |  |  |
| message | text | NOT NULL |  |  |  |
| requested_by | text | NOT NULL |  |  |  |
| status | text | NOT NULL | 'open' |  |  |
| answer | text | NOT NULL | '' |  |  |
| answered_by | text | null |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| closed_at | timestamptz | null |  |  |  |

Indexes: `change_requests_pkey` UNIQUE btree (id); `change_requests_status_idx` btree (status, created_at)

### compliance_items

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| school_id | text | NOT NULL |  | FK → schools(id) ON DELETE CASCADE |  |
| kind | text | NOT NULL |  |  |  |
| title | text | NOT NULL |  |  |  |
| status | text | NOT NULL | 'open' |  |  |
| note | text | NOT NULL | '' |  |  |
| created_by | text | NOT NULL |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| deadline_at | timestamptz | null |  |  |  |
| closed_at | timestamptz | null |  |  |  |
| signed_on | date | null |  |  |  |
| signed_by | text | null |  |  |  |
| file_name | text | null |  |  |  |
| file | bytea | null |  |  |  |

Indexes: `compliance_items_pkey` UNIQUE btree (id); `compliance_school_idx` btree (school_id)

### config_templates

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| name | text | NOT NULL |  |  |  |
| values | jsonb | NOT NULL |  |  |  |
| roles | jsonb | NOT NULL |  |  |  |
| created_by | text | NOT NULL |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `config_templates_pkey` UNIQUE btree (id)

### config_versions

_3 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| school_id | text | NOT NULL |  |  |  |
| version | integer | NOT NULL |  |  |  |
| values | jsonb | NOT NULL |  |  |  |
| changes | jsonb | NOT NULL |  |  |  |
| note | text | NOT NULL | '' |  |  |
| by | text | NOT NULL |  |  |  |
| at | timestamptz | NOT NULL | now() |  |  |

Indexes: `config_versions_pkey` UNIQUE btree (id); `config_versions_school_idx` btree (school_id, at)

### console_audit

_72 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| at | timestamptz | NOT NULL | now() |  |  |
| actor | text | NOT NULL |  |  |  |
| action | text | NOT NULL |  |  |  |
| entity | text | NOT NULL |  |  |  |
| entity_id | text | null |  |  |  |
| detail | jsonb | NOT NULL | '{}' |  |  |
| seq | bigint | NOT NULL | nextval('console_audit_seq_seq') |  |  |
| prev_hash | text | null |  |  |  |
| hash | text | null |  |  |  |

Indexes: `console_audit_at_idx` btree (at); `console_audit_pkey` UNIQUE btree (id); `console_audit_seq_idx` btree (seq)

### console_otp

_4 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| user_id | text | NOT NULL |  | FK → console_users(id) ON DELETE CASCADE |  |
| code_hash | text | NOT NULL |  |  |  |
| attempts | integer | NOT NULL | 0 |  |  |
| expires_at | timestamptz | NOT NULL |  |  |  |
| used_at | timestamptz | null |  |  |  |
| method | text | NOT NULL | 'email' |  |  |
| pending_secret | text | null |  |  |  |

Indexes: `console_otp_pkey` UNIQUE btree (id); `console_otp_user_idx` btree (user_id)

### console_sessions

_4 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| user_id | text | NOT NULL |  | FK → console_users(id) ON DELETE CASCADE |  |
| refresh_hash | text | NOT NULL |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| expires_at | timestamptz | NOT NULL |  |  |  |
| revoked_at | timestamptz | null |  |  |  |
| client | text | NOT NULL | 'web' |  |  |
| ip | text | null |  |  |  |
| agent | text | null |  |  |  |
| seen_at | timestamptz | null |  |  |  |

Indexes: `console_sessions_pkey` UNIQUE btree (id); `console_sessions_user_idx` btree (user_id)

### console_settings

_3 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| key | text | NOT NULL |  | PK |  |
| value | jsonb | NOT NULL |  |  |  |
| updated_by | text | null |  |  |  |
| updated_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `console_settings_pkey` UNIQUE btree (key)

### console_users

_2 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| name | text | NOT NULL |  |  |  |
| email | text | NOT NULL |  |  |  |
| password_hash | text | null |  |  |  |
| roles | jsonb | NOT NULL |  |  |  |
| status | text | NOT NULL | 'active' |  |  |
| last_seen_at | timestamptz | null |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| token_version | integer | NOT NULL | 0 |  |  |
| totp_secret | text | null |  |  |  |
| failed_logins | integer | NOT NULL | 0 |  |  |
| locked_until | timestamptz | null |  |  |  |
| totp_last | text | null |  |  |  |
| dismissed_incident | text | null |  |  |  |
| invite_hash | text | null |  |  |  |
| invite_expires | timestamptz | null |  |  |  |
| known_devices | jsonb | NOT NULL | '[]' |  |  |

Indexes: `console_users_email_uq` UNIQUE btree (email); `console_users_pkey` UNIQUE btree (id)

### deals

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| school_name | text | NOT NULL |  |  |  |
| contact_name | text | NOT NULL | '' |  |  |
| contact_email | text | NOT NULL | '' |  |  |
| contact_phone | text | NOT NULL | '' |  |  |
| country | text | NOT NULL | '' |  |  |
| source | text | NOT NULL | '' |  |  |
| students | integer | NOT NULL | 0 |  |  |
| stage | text | NOT NULL | 'contact' |  |  |
| next_step | text | NOT NULL | '' |  |  |
| next_on | date | null |  |  |  |
| plan | text | NOT NULL | '' |  |  |
| modules | jsonb | NOT NULL | '[]' |  |  |
| discount_pct | numeric(5,2) | NOT NULL | 0 |  |  |
| notes | text | NOT NULL | '' |  |  |
| lost_reason | text | NOT NULL | '' |  |  |
| draft_id | text | null |  |  |  |
| school_id | text | null |  |  |  |
| created_by | text | NOT NULL |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| updated_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `deals_pkey` UNIQUE btree (id)

### error_reports

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| fingerprint | text | NOT NULL |  | PK |  |
| source | text | NOT NULL |  |  |  |
| school_slug | text | null |  |  |  |
| message | text | NOT NULL |  |  |  |
| stack | text | null |  |  |  |
| url | text | null |  |  |  |
| release | text | null |  |  |  |
| count | integer | NOT NULL | 1 |  |  |
| first_at | timestamptz | NOT NULL | now() |  |  |
| last_at | timestamptz | NOT NULL | now() |  |  |
| handled_at | timestamptz | null |  |  |  |
| handled_by | text | null |  |  |  |

Indexes: `error_reports_last_idx` btree (last_at); `error_reports_pkey` UNIQUE btree (fingerprint)

### flags

_2 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| key | text | NOT NULL |  | PK |  |
| school_id | text | NOT NULL | '*' | PK |  |
| label | text | NOT NULL |  |  |  |
| enabled | boolean | NOT NULL | false |  |  |
| updated_by | text | NOT NULL |  |  |  |
| updated_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `flags_key_school_id_pk` UNIQUE btree (key, school_id); `flags_school_key_idx` btree (school_id, key)

### import_runs

_4 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| school_id | text | NOT NULL |  |  |  |
| kind | text | NOT NULL |  |  |  |
| file_name | text | NOT NULL | '' |  |  |
| rows | integer | NOT NULL | 0 |  |  |
| status | text | NOT NULL | 'running' |  |  |
| batch_id | text | null |  |  |  |
| created | integer | null |  |  |  |
| updated | integer | null |  |  |  |
| skipped | integer | null |  |  |  |
| error | text | null |  |  |  |
| by | text | NOT NULL |  |  |  |
| started_at | timestamptz | NOT NULL | now() |  |  |
| done_at | timestamptz | null |  |  |  |

Indexes: `import_runs_pkey` UNIQUE btree (id)

### incidents

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| title | text | NOT NULL |  |  |  |
| state | text | NOT NULL |  |  |  |
| school_id | text | null |  |  |  |
| started_at | timestamptz | NOT NULL | now() |  |  |
| resolved_at | timestamptz | null |  |  |  |

Indexes: `incidents_pkey` UNIQUE btree (id)

### integration_connections

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| provider | text | NOT NULL |  |  |  |
| name | text | NOT NULL |  |  |  |
| scope | text | NOT NULL |  | CHECK (((scope = 'school'::text) = (school_id IS NOT NULL))); CHECK ((scope = ANY (ARRAY['platform'::text, 'school'::text]))) |  |
| school_id | text | null |  | CHECK (((scope = 'school'::text) = (school_id IS NOT NULL))); FK → schools(id) |  |
| state | text | NOT NULL | 'draft' | CHECK ((state = ANY (ARRAY['draft'::text, 'test'::text, 'live'::text, 'paused'::text]))) |  |
| settings | jsonb | NOT NULL | '{}' |  |  |
| secrets_sealed | text | null |  |  |  |
| secret_hints | jsonb | NOT NULL | '{}' |  |  |
| secret_version | integer | NOT NULL | 1 |  |  |
| hook_token | text | NOT NULL |  |  |  |
| health_ok | boolean | null |  |  |  |
| health_checked_at | timestamptz | null |  |  |  |
| health_error | text | null |  |  |  |
| created_by | text | NOT NULL |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| updated_by | text | null |  |  |  |
| updated_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `integration_connections_pkey` UNIQUE btree (id)

### integration_hook_events

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| connection_id | text | NOT NULL |  | FK → integration_connections(id) ON DELETE CASCADE |  |
| at | timestamptz | NOT NULL | now() |  |  |
| ok | boolean | NOT NULL |  |  |  |
| summary | text | NOT NULL |  |  |  |

Indexes: `integration_hook_events_conn` btree (connection_id, at DESC); `integration_hook_events_pkey` UNIQUE btree (id)

### integration_routes

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| capability | text | NOT NULL |  |  |  |
| school_id | text | null |  | FK → schools(id) |  |
| connection_id | text | NOT NULL |  | FK → integration_connections(id) |  |
| fallback_id | text | null |  | FK → integration_connections(id) |  |
| settings | jsonb | NOT NULL | '{}' |  |  |
| updated_by | text | null |  |  |  |
| updated_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `integration_routes_one` UNIQUE btree (capability, COALESCE(school_id, ''::text)); `integration_routes_pkey` UNIQUE btree (id)

### integration_templates

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| connection_id | text | NOT NULL |  | FK → integration_connections(id) ON DELETE CASCADE; UNIQUE |  |
| message_key | text | NOT NULL |  | UNIQUE |  |
| language | text | NOT NULL | 'en' | UNIQUE |  |
| provider_template_id | text | NOT NULL |  |  |  |
| dlt_template_id | text | null |  |  |  |
| approved_text | text | NOT NULL |  |  |  |

Indexes: `integration_templates_connection_id_message_key_language_key` UNIQUE btree (connection_id, message_key, language); `integration_templates_pkey` UNIQUE btree (id)

### invoice_payments

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| invoice_id | text | NOT NULL |  | FK → invoices(id) ON DELETE CASCADE |  |
| amount | numeric(16,3) | NOT NULL |  |  |  |
| paid_on | date | NOT NULL |  |  |  |
| reference | text | NOT NULL |  |  |  |
| created_by | text | NOT NULL |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `invoice_payments_invoice` btree (invoice_id); `invoice_payments_pkey` UNIQUE btree (id)

### invoices

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| school_id | text | NOT NULL |  | **new** FK → schools(id) |  |
| school_name | text | NOT NULL |  |  |  |
| period | text | NOT NULL |  |  |  |
| amount | numeric(16,3) | NOT NULL |  |  |  |
| status | text | NOT NULL |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| lines | jsonb | NOT NULL | '[]' |  |  |
| sent_at | timestamptz | null |  |  |  |
| sent_to | text | null |  |  |  |
| paid_on | date | null |  |  |  |
| paid_ref | text | null |  |  |  |
| currency | text | NOT NULL | 'INR' |  |  |
| cancelled_at | timestamptz | null |  |  |  |
| cancel_note | text | null |  |  |  |
| dispute_note | text | null |  |  |  |
| reminders | jsonb | NOT NULL | '[]' |  |  |

Indexes: `invoices_pkey` UNIQUE btree (id)

### job_queue

_11 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| school_id | text | null |  |  |  |
| kind | text | NOT NULL |  |  |  |
| payload | jsonb | NOT NULL | '{}' |  |  |
| run_at | timestamptz | NOT NULL | now() |  |  |
| status | text | NOT NULL | 'queued' | CHECK ((status = ANY (ARRAY['queued'::text, 'running'::text, 'done'::text, 'failed'::text]))) |  |
| attempts | integer | NOT NULL | 0 |  |  |
| locked_until | timestamptz | null |  |  |  |
| last_error | text | null |  |  |  |
| result | text | null |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| finished_at | timestamptz | null |  |  |  |

Indexes: `job_queue_due` btree (status, run_at); `job_queue_once` UNIQUE btree (kind, COALESCE(school_id, ''::text), ((payload ->> 'day'::text))) WHERE (payload ? 'day'::text); `job_queue_pkey` UNIQUE btree (id)

### jobs

_11 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| name | text | NOT NULL |  | PK |  |
| last_run_at | timestamptz | null |  |  |  |

Indexes: `jobs_pkey` UNIQUE btree (name)

### message_log

_12526 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| school_slug | text | NOT NULL |  |  | Holds 'console' for console mail; no FK to schools possible. |
| channel | text | NOT NULL |  |  |  |
| to_addr | text | NOT NULL |  |  |  |
| message_key | text | null |  |  |  |
| subject | text | null |  |  |  |
| body | text | NOT NULL |  |  |  |
| vars | jsonb | NOT NULL | '{}' |  |  |
| language | text | NOT NULL | 'en' |  |  |
| connection_id | text | null |  |  | Holds 'sandbox', a connection that lives only in code (hub.ts:59); no FK possible. |
| provider_message_id | text | null |  |  |  |
| status | text | NOT NULL |  | CHECK ((status = ANY (ARRAY['queued'::text, 'held'::text, 'sent'::text, 'delivered'::text, 'read'::text, 'failed'::text, 'refused'::text]))) |  |
| error | text | null |  |  |  |
| attempts | integer | NOT NULL | 0 |  |  |
| segments | integer | null |  |  |  |
| cost_paise | integer | null |  |  |  |
| send_after | timestamptz | null |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| sent_at | timestamptz | null |  |  |  |
| updated_at | timestamptz | NOT NULL | now() |  |  |

Indexes: **new** `message_log_created_brin` brin (created_at); `message_log_due` btree (status, send_after) WHERE (status = ANY (ARRAY['queued'::text, 'held'::text])); `message_log_pkey` UNIQUE btree (id); `message_log_provider` btree (provider_message_id); `message_log_school` btree (school_slug, created_at DESC)

### metrics_minute

_25 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| at | timestamptz | NOT NULL |  | PK |  |
| school_slug | text | NOT NULL |  | PK |  |
| requests | integer | NOT NULL | 0 |  |  |
| errors | integer | NOT NULL | 0 |  |  |
| p95_ms | integer | NOT NULL | 0 |  |  |

Indexes: `metrics_minute_at_school_slug_pk` UNIQUE btree (at, school_slug)

### migration_runs

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| tag | text | NOT NULL |  |  |  |
| kind | text | NOT NULL |  |  |  |
| school_id | text | NOT NULL |  |  |  |
| state | text | NOT NULL |  |  |  |
| ms | integer | null |  |  |  |
| error | text | null |  |  |  |
| at | timestamptz | NOT NULL | now() |  |  |

Indexes: `migration_runs_pkey` UNIQUE btree (id); `migration_runs_uq` UNIQUE btree (tag, school_id)

### plans

_3 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| key | text | NOT NULL |  | PK |  |
| name | text | NOT NULL |  |  |  |
| per_student_year | integer | NOT NULL |  |  |  |
| modules | jsonb | NOT NULL |  |  |  |
| limits | jsonb | NOT NULL |  |  |  |
| features | jsonb | NOT NULL | '{}' |  |  |

Indexes: `plans_pkey` UNIQUE btree (key)

### provision_runs

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| school_id | text | NOT NULL |  |  |  |
| school_name | text | NOT NULL |  |  |  |
| blueprint_key | text | NOT NULL |  |  |  |
| blueprint_version | integer | NOT NULL |  |  |  |
| target | text | NOT NULL |  |  |  |
| dry_run | boolean | NOT NULL | false |  |  |
| status | text | NOT NULL | 'queued' |  |  |
| payload | jsonb | NOT NULL |  |  |  |
| steps | jsonb | NOT NULL |  |  |  |
| started_at | timestamptz | NOT NULL | now() |  |  |
| finished_at | timestamptz | null |  |  |  |

Indexes: `provision_runs_pkey` UNIQUE btree (id); `provision_runs_school_idx` btree (school_id)

### releases

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| version | text | NOT NULL |  | UNIQUE |  |
| notes | text | NOT NULL | '' |  |  |
| status | text | NOT NULL | 'draft' |  |  |
| waves | jsonb | NOT NULL | '[]' |  |  |
| halt_reason | text | null |  |  |  |
| created_by | text | NOT NULL |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `releases_pkey` UNIQUE btree (id); `releases_version_unique` UNIQUE btree (version)

### restore_drills

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| school_id | text | NOT NULL |  |  |  |
| school_name | text | NOT NULL |  |  |  |
| ok | boolean | NOT NULL |  |  |  |
| tables | integer | NOT NULL | 0 |  |  |
| rows | integer | NOT NULL | 0 |  |  |
| students | integer | NOT NULL | 0 |  |  |
| ms | integer | NOT NULL | 0 |  |  |
| error | text | null |  |  |  |
| by | text | NOT NULL |  |  |  |
| at | timestamptz | NOT NULL | now() |  |  |

Indexes: `restore_drills_pkey` UNIQUE btree (id)

### sandbox_files

_1617 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| key | text | NOT NULL |  | PK |  |
| mime | text | NOT NULL |  |  |  |
| data | bytea | NOT NULL |  |  |  |
| at | timestamptz | NOT NULL | now() |  |  |

Indexes: `sandbox_files_pkey` UNIQUE btree (key)

### sandbox_messages

_30 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| school_slug | text | NOT NULL |  |  |  |
| channel | text | NOT NULL |  |  |  |
| to_addr | text | NOT NULL |  |  |  |
| subject | text | null |  |  |  |
| body | text | NOT NULL |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| mail | jsonb | null |  |  |  |

Indexes: `sandbox_created_idx` btree (created_at); `sandbox_messages_pkey` UNIQUE btree (id)

### school_backups

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| school_id | text | NOT NULL |  |  |  |
| kind | text | NOT NULL |  |  |  |
| taken_by | text | NOT NULL |  |  |  |
| bytes | bigint | NOT NULL |  |  | integer → bigint (registry_10). |
| data | bytea | null |  |  |  |
| taken_at | timestamptz | NOT NULL | now() |  |  |
| storage_key | text | null |  |  |  |

Indexes: `school_backups_pkey` UNIQUE btree (id); `school_backups_school_idx` btree (school_id, taken_at)

### schools

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| slug | text | NOT NULL |  |  |  |
| name | text | NOT NULL |  |  |  |
| short_name | text | NOT NULL |  |  |  |
| color | text | NOT NULL |  |  |  |
| logo_text | text | NOT NULL |  |  |  |
| status | text | NOT NULL | 'onboarding' |  |  |
| plan | text | NOT NULL |  | FK → plans(key) |  |
| cell | text | NOT NULL |  | FK → cells(key) |  |
| target | text | NOT NULL |  |  |  |
| region | text | NOT NULL |  |  |  |
| db_url_sealed | text | null |  |  |  |
| db_name | text | null |  |  |  |
| api_version | text | NOT NULL | '0.0.0' |  |  |
| admin_version | text | NOT NULL | '0.0.0' |  |  |
| app_version | text | NOT NULL | '0.0.0' |  |  |
| config_version | integer | NOT NULL | 1 |  |  |
| entitlement | jsonb | NOT NULL |  |  |  |
| contact | jsonb | NOT NULL |  |  |  |
| gstin | text | NOT NULL | '' |  |  |
| board | text | NOT NULL | 'Other' |  |  |
| address | text | NOT NULL | '' |  |  |
| addressing | text | NOT NULL | 'path' |  |  |
| custom_domain | text | NOT NULL | '' |  |  |
| app_name | text | NOT NULL | '' |  |  |
| students_count | integer | NOT NULL | 0 |  |  |
| health | text | NOT NULL | 'unknown' |  |  |
| health_ms | integer | null |  |  |  |
| health_at | timestamptz | null |  |  |  |
| last_incident | text | null |  |  |  |
| onboarding_done | integer | NOT NULL | 0 |  |  |
| onboarding_total | integer | NOT NULL | 8 |  |  |
| checklist | jsonb | NOT NULL | '{}' |  |  |
| ring | text | NOT NULL | 'rest' |  |  |
| profile_yaml | text | null |  |  |  |
| created_by | text | NOT NULL | 'system' |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| deleted_at | timestamptz | null |  |  |  |
| domain_state | jsonb | NOT NULL | '{}' |  |  |
| went_live_at | timestamptz | null |  |  |  |
| country | text | NOT NULL | '' |  |  |
| timezone | text | NOT NULL | 'UTC' |  |  |
| locale | text | NOT NULL | 'en' |  |  |
| currency | text | NOT NULL | 'USD' |  |  |
| contract | jsonb | NOT NULL | '{}' |  |  |
| residency | text | NOT NULL | '' |  |  |
| renewal_reminded | integer | null |  |  |  |

Indexes: `schools_cell_idx` btree (cell); `schools_pkey` UNIQUE btree (id); `schools_slug_uq` UNIQUE btree (slug)

### support_sessions

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| school_id | text | NOT NULL |  |  |  |
| school_name | text | NOT NULL |  |  |  |
| reason | text | NOT NULL |  |  |  |
| status | text | NOT NULL |  |  |  |
| expires_at | timestamptz | null |  |  |  |
| started_by | text | NOT NULL |  |  |  |
| approved_by | text | null |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `support_sessions_pkey` UNIQUE btree (id)

### translations

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| lang | text | NOT NULL |  | PK |  |
| surface | text | NOT NULL |  | PK |  |
| key | text | NOT NULL |  | PK |  |
| text | text | NOT NULL |  |  |  |
| reviewed | boolean | NOT NULL | false |  |  |
| source | text | NOT NULL | 'person' |  |  |
| updated_by | text | NOT NULL |  |  |  |
| updated_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `translations_lang_surface` btree (lang, surface, updated_at); `translations_pkey` UNIQUE btree (lang, surface, key)

### vault_files

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| item_id | text | NOT NULL |  | FK → vault_items(id) ON DELETE CASCADE |  |
| name | text | NOT NULL |  |  |  |
| mime | text | NOT NULL |  |  |  |
| size | integer | NOT NULL |  |  |  |
| sealed | text | NOT NULL |  |  |  |
| created_by | text | NOT NULL |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `vault_files_item` btree (item_id); `vault_files_pkey` UNIQUE btree (id)

### vault_items

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| kind | text | NOT NULL |  |  |  |
| folder | text | NOT NULL | '' |  |  |
| sealed | text | NOT NULL |  |  |  |
| expires_on | date | null |  |  |  |
| rotate_days | integer | null |  |  |  |
| owner_id | text | null |  | FK → console_users(id) ON DELETE SET NULL |  |
| favorite | boolean | NOT NULL | false |  |  |
| version | integer | NOT NULL | 1 |  |  |
| secret_changed_at | timestamptz | NOT NULL | now() |  |  |
| reminded_days | integer | null |  |  |  |
| created_by | text | NOT NULL |  |  |  |
| updated_by | text | NOT NULL |  |  |  |
| created_at | timestamptz | NOT NULL | now() |  |  |
| updated_at | timestamptz | NOT NULL | now() |  |  |
| deleted_at | timestamptz | null |  |  |  |

Indexes: `vault_items_pkey` UNIQUE btree (id)

### vault_versions

_1 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| item_id | text | NOT NULL |  | FK → vault_items(id) ON DELETE CASCADE |  |
| version | integer | NOT NULL |  |  |  |
| sealed | text | NOT NULL |  |  |  |
| changed_by | text | NOT NULL |  |  |  |
| at | timestamptz | NOT NULL | now() |  |  |

Indexes: `vault_versions_item` btree (item_id, version DESC); `vault_versions_pkey` UNIQUE btree (id)

### wizard_drafts

_0 rows on the test school._

| Column | Type | Null | Default | Keys and checks | Note |
|---|---|---|---|---|---|
| id | text | NOT NULL |  | PK |  |
| name | text | NOT NULL |  |  |  |
| step | integer | NOT NULL | 0 |  |  |
| data | jsonb | NOT NULL | '{}' |  |  |
| updated_by | text | NOT NULL |  |  |  |
| updated_at | timestamptz | NOT NULL | now() |  |  |

Indexes: `wizard_drafts_pkey` UNIQUE btree (id)
