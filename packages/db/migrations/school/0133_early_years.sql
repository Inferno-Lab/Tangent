-- kind: expand
-- A young child's day at school and a small centre's own work (docs/preschool-plan.md §7.1): the daily report, progress cards,
-- health and safety, daycare, the menu, stock, the inspection folder, the parent committee and enquiry follow-ups.
CREATE TABLE IF NOT EXISTS "daily_reports" (
  "id" text COLLATE "C" PRIMARY KEY,
  "student_id" text COLLATE "C" NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "on_date" date NOT NULL,
  "values" jsonb NOT NULL DEFAULT '{}',
  "note" text NOT NULL DEFAULT '',
  "file_ids" jsonb NOT NULL DEFAULT '[]',
  "by_id" text COLLATE "C" REFERENCES "users"("id") ON DELETE SET NULL,
  "by_name" text NOT NULL DEFAULT '',
  "sent_at" timestamptz,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("student_id", "on_date")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "daily_reports_day" ON "daily_reports" ("on_date");
--> statement-breakpoint
-- One card a child and term ('' for the whole year where a school has no terms); `card` is what went out, kept as it was.
CREATE TABLE IF NOT EXISTS "progress_cards" (
  "id" text COLLATE "C" PRIMARY KEY,
  "student_id" text COLLATE "C" NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "year_id" text COLLATE "C" NOT NULL REFERENCES "academic_years"("id"),
  "term_id" text COLLATE "C" NOT NULL DEFAULT '',
  "ratings" jsonb NOT NULL DEFAULT '{}',
  "remark" text NOT NULL DEFAULT '',
  "child" jsonb NOT NULL DEFAULT '{}',
  "parent" jsonb NOT NULL DEFAULT '{}',
  "card" jsonb,
  "sent_at" timestamptz,
  "by_id" text COLLATE "C" REFERENCES "users"("id") ON DELETE SET NULL,
  "by_name" text NOT NULL DEFAULT '',
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("student_id", "year_id", "term_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "progress_notes" (
  "id" text COLLATE "C" PRIMARY KEY,
  "student_id" text COLLATE "C" NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "year_id" text COLLATE "C" NOT NULL REFERENCES "academic_years"("id"),
  "on_date" date NOT NULL,
  "skill" text NOT NULL DEFAULT '',
  "text" text NOT NULL,
  "file_ids" jsonb NOT NULL DEFAULT '[]',
  "on_card" boolean NOT NULL DEFAULT true,
  "by_id" text COLLATE "C" REFERENCES "users"("id") ON DELETE SET NULL,
  "by_name" text NOT NULL DEFAULT '',
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "progress_notes_student" ON "progress_notes" ("student_id", "on_date");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "health_notes" (
  "id" text COLLATE "C" PRIMARY KEY,
  "student_id" text COLLATE "C" NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "kind" text NOT NULL,
  "text" text NOT NULL,
  "action" text NOT NULL DEFAULT '',
  "by_id" text COLLATE "C" REFERENCES "users"("id") ON DELETE SET NULL,
  "by_name" text NOT NULL DEFAULT '',
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "health_notes_student" ON "health_notes" ("student_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "health_medicines" (
  "id" text COLLATE "C" PRIMARY KEY,
  "student_id" text COLLATE "C" NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "dose" text NOT NULL,
  "times" jsonb NOT NULL DEFAULT '[]',
  "from_date" date NOT NULL,
  "to_date" date NOT NULL,
  "reason" text NOT NULL DEFAULT '',
  "status" text NOT NULL,
  "note" text NOT NULL DEFAULT '',
  "consent" text NOT NULL DEFAULT '',
  "consent_at" timestamptz,
  "by_id" text COLLATE "C" REFERENCES "users"("id") ON DELETE SET NULL,
  "by_name" text NOT NULL DEFAULT '',
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "health_medicines_student" ON "health_medicines" ("student_id", "to_date");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "health_given" (
  "id" text COLLATE "C" PRIMARY KEY,
  "medicine_id" text COLLATE "C" NOT NULL REFERENCES "health_medicines"("id") ON DELETE CASCADE,
  "on_date" date NOT NULL,
  "time" text NOT NULL DEFAULT '',
  "given_at" timestamptz NOT NULL DEFAULT now(),
  "note" text NOT NULL DEFAULT '',
  "by_id" text COLLATE "C" REFERENCES "users"("id") ON DELETE SET NULL,
  "by_name" text NOT NULL DEFAULT '',
  UNIQUE ("medicine_id", "on_date", "time")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "health_accidents" (
  "id" text COLLATE "C" PRIMARY KEY,
  "student_id" text COLLATE "C" NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "at" timestamptz NOT NULL,
  "place" text NOT NULL DEFAULT '',
  "what" text NOT NULL,
  "done" text NOT NULL,
  "file_ids" jsonb NOT NULL DEFAULT '[]',
  "read_at" timestamptz,
  "by_id" text COLLATE "C" REFERENCES "users"("id") ON DELETE SET NULL,
  "by_name" text NOT NULL DEFAULT '',
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "health_accidents_student" ON "health_accidents" ("student_id", "at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "health_checkups" (
  "id" text COLLATE "C" PRIMARY KEY,
  "student_id" text COLLATE "C" NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "on_date" date NOT NULL,
  "values" jsonb NOT NULL DEFAULT '{}',
  "note" text NOT NULL DEFAULT '',
  "by_id" text COLLATE "C" REFERENCES "users"("id") ON DELETE SET NULL,
  "by_name" text NOT NULL DEFAULT '',
  UNIQUE ("student_id", "on_date")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "daycare_bookings" (
  "id" text COLLATE "C" PRIMARY KEY,
  "student_id" text COLLATE "C" NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "plan" text NOT NULL,
  "from_date" date NOT NULL,
  "to_date" date,
  "days" jsonb NOT NULL DEFAULT '[]',
  "note" text NOT NULL DEFAULT '',
  "status" text NOT NULL DEFAULT 'on',
  "by_id" text COLLATE "C" REFERENCES "users"("id") ON DELETE SET NULL,
  "by_name" text NOT NULL DEFAULT '',
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "daycare_bookings_student" ON "daycare_bookings" ("student_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "daycare_days" (
  "student_id" text COLLATE "C" NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "on_date" date NOT NULL,
  "plan" text NOT NULL,
  "in_at" text,
  "out_at" text,
  "late_minutes" integer NOT NULL DEFAULT 0,
  "late_charge" numeric(16,3) NOT NULL DEFAULT 0,
  "by_id" text COLLATE "C" REFERENCES "users"("id") ON DELETE SET NULL,
  "by_name" text NOT NULL DEFAULT '',
  PRIMARY KEY ("student_id", "on_date")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "daycare_days_day" ON "daycare_days" ("on_date");
--> statement-breakpoint
-- What a child was billed for a month, so billing again adds only what is new.
CREATE TABLE IF NOT EXISTS "daycare_bills" (
  "id" text COLLATE "C" PRIMARY KEY,
  "student_id" text COLLATE "C" NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "month" text NOT NULL,
  "amount" numeric(16,3) NOT NULL,
  "invoice_id" text COLLATE "C" REFERENCES "fee_invoices"("id") ON DELETE SET NULL,
  "by_id" text COLLATE "C" REFERENCES "users"("id") ON DELETE SET NULL,
  "by_name" text NOT NULL DEFAULT '',
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "daycare_bills_student" ON "daycare_bills" ("student_id", "month");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "daycare_bills_invoice" ON "daycare_bills" ("invoice_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "menu_days" (
  "on_date" date NOT NULL,
  "meal" text COLLATE "C" NOT NULL,
  "text" text NOT NULL,
  PRIMARY KEY ("on_date", "meal")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "stock_items" (
  "id" text COLLATE "C" PRIMARY KEY,
  "name" text NOT NULL,
  "kind" text NOT NULL DEFAULT '',
  "unit" text NOT NULL DEFAULT '',
  "price" numeric(16,3) NOT NULL DEFAULT 0,
  "low_at" integer NOT NULL DEFAULT 0,
  "active" boolean NOT NULL DEFAULT true,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "stock_items_name" ON "stock_items" (lower("name"));
--> statement-breakpoint
-- Every change to the stock: in (+) and given out (−), so what is left is always the sum.
CREATE TABLE IF NOT EXISTS "stock_moves" (
  "id" text COLLATE "C" PRIMARY KEY,
  "item_id" text COLLATE "C" NOT NULL REFERENCES "stock_items"("id"),
  "qty" integer NOT NULL,
  "student_id" text COLLATE "C" REFERENCES "students"("id") ON DELETE SET NULL,
  "invoice_id" text COLLATE "C" REFERENCES "fee_invoices"("id") ON DELETE SET NULL,
  "back_of" text COLLATE "C" REFERENCES "stock_moves"("id"),
  "note" text NOT NULL DEFAULT '',
  "by_id" text COLLATE "C" REFERENCES "users"("id") ON DELETE SET NULL,
  "by_name" text NOT NULL DEFAULT '',
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "stock_moves_item" ON "stock_moves" ("item_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "stock_moves_student" ON "stock_moves" ("student_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "stock_moves_invoice" ON "stock_moves" ("invoice_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "stock_moves_back" ON "stock_moves" ("back_of");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "centre_papers" (
  "id" text COLLATE "C" PRIMARY KEY,
  "type" text NOT NULL,
  "number" text NOT NULL DEFAULT '',
  "issued_on" date,
  "expires_on" date,
  "note" text NOT NULL DEFAULT '',
  "file_ids" jsonb NOT NULL DEFAULT '[]',
  "by_id" text COLLATE "C" REFERENCES "users"("id") ON DELETE SET NULL,
  "by_name" text NOT NULL DEFAULT '',
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
-- A concern about a child's safety: read only by who holds concerns.manage, and every reading is in the audit log.
CREATE TABLE IF NOT EXISTS "concerns" (
  "id" text COLLATE "C" PRIMARY KEY,
  "student_id" text COLLATE "C" REFERENCES "students"("id") ON DELETE SET NULL,
  "at" date NOT NULL,
  "what" text NOT NULL,
  "done" text NOT NULL DEFAULT '',
  "status" text NOT NULL DEFAULT 'open',
  "by_id" text COLLATE "C" REFERENCES "users"("id") ON DELETE SET NULL,
  "by_name" text NOT NULL DEFAULT '',
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "concerns_student" ON "concerns" ("student_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "concern_notes" (
  "id" text COLLATE "C" PRIMARY KEY,
  "concern_id" text COLLATE "C" NOT NULL REFERENCES "concerns"("id") ON DELETE CASCADE,
  "note" text NOT NULL,
  "by_id" text COLLATE "C" REFERENCES "users"("id") ON DELETE SET NULL,
  "by_name" text NOT NULL DEFAULT '',
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "concern_notes_concern" ON "concern_notes" ("concern_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "committee_members" (
  "id" text COLLATE "C" PRIMARY KEY,
  "name" text NOT NULL,
  "role" text NOT NULL DEFAULT '',
  "side" text NOT NULL DEFAULT 'parent',
  "woman" boolean NOT NULL DEFAULT false,
  "phone" text NOT NULL DEFAULT '',
  "from_date" date NOT NULL,
  "to_date" date,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "committee_meetings" (
  "id" text COLLATE "C" PRIMARY KEY,
  "on_date" date NOT NULL,
  "at" text,
  "place" text NOT NULL DEFAULT '',
  "agenda" text NOT NULL DEFAULT '',
  "minutes" text NOT NULL DEFAULT '',
  "came" jsonb NOT NULL DEFAULT '[]',
  "file_ids" jsonb NOT NULL DEFAULT '[]',
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "enquiry_followups" (
  "id" text COLLATE "C" PRIMARY KEY,
  "enquiry_id" text COLLATE "C" NOT NULL REFERENCES "enquiries"("id") ON DELETE CASCADE,
  "kind" text NOT NULL,
  "on_date" date NOT NULL,
  "at" text,
  "note" text NOT NULL DEFAULT '',
  "assigned_to" text COLLATE "C" REFERENCES "users"("id") ON DELETE SET NULL,
  "done_at" timestamptz,
  "outcome" text NOT NULL DEFAULT '',
  "by_id" text COLLATE "C" REFERENCES "users"("id") ON DELETE SET NULL,
  "by_name" text NOT NULL DEFAULT '',
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "enquiry_followups_enquiry" ON "enquiry_followups" ("enquiry_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "enquiry_followups_day" ON "enquiry_followups" ("on_date") WHERE "done_at" IS NULL;
--> statement-breakpoint
-- Why a family said no, from the school's own list (admissions.declineReasons).
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "decline_reason" text NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "progress_cards_year_id" ON "progress_cards" ("year_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "progress_notes_year_id" ON "progress_notes" ("year_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "enquiry_followups_assigned_to" ON "enquiry_followups" ("assigned_to");
