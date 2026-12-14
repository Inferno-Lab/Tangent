-- kind: expand
-- Payroll (docs/module-plan.md §5.10): each member of staff's pay (an amount a month for each of the school's heads, the
-- deductions that are not theirs, where it is paid), a month's run, and the payslip each person gets from it, kept as worked
-- out so a payslip reads the same years later whatever the rates become.
CREATE TABLE IF NOT EXISTS "staff_pay" (
  "user_id" text COLLATE "C" PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
  "amounts" jsonb NOT NULL DEFAULT '{}',
  "skip" jsonb NOT NULL DEFAULT '[]',
  "account" text NOT NULL DEFAULT '',
  "bank_code" text NOT NULL DEFAULT '',
  "bank" text NOT NULL DEFAULT '',
  "by_name" text NOT NULL DEFAULT '',
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "pay_runs" (
  "id" text COLLATE "C" PRIMARY KEY,
  "month" text NOT NULL UNIQUE CHECK ("month" ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  "status" text NOT NULL DEFAULT 'draft' CHECK ("status" IN ('draft', 'waiting', 'approved', 'paid')),
  "made_by_id" text COLLATE "C",
  "made_by_name" text NOT NULL DEFAULT '',
  "approved_by_name" text,
  "paid_on" date,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "payslips" (
  "id" text COLLATE "C" PRIMARY KEY,
  "run_id" text COLLATE "C" NOT NULL REFERENCES "pay_runs"("id") ON DELETE CASCADE,
  "user_id" text COLLATE "C" NOT NULL REFERENCES "users"("id"),
  "name" text NOT NULL,
  "designation" text NOT NULL DEFAULT '',
  "days" jsonb NOT NULL,
  "lines" jsonb NOT NULL,
  "gross" numeric(16,2) NOT NULL,
  "deductions" numeric(16,2) NOT NULL,
  "net" numeric(16,2) NOT NULL,
  "employer" numeric(16,2) NOT NULL DEFAULT 0,
  "account" text NOT NULL DEFAULT '',
  "bank_code" text NOT NULL DEFAULT '',
  "bank" text NOT NULL DEFAULT '',
  UNIQUE ("run_id", "user_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payslips_user" ON "payslips" ("user_id");
