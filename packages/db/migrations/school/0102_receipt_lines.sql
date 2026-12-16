-- kind: expand
-- One receipt for several dues (docs/module-plan.md §5.2): a receipt is every payment line under its number, one per bill;
-- a cheque's lines wait to clear and a bounced one leaves the totals; money paid beyond the bills is the student's credit.
ALTER TABLE "payments" DROP CONSTRAINT IF EXISTS "payments_receipt_no_unique";
CREATE UNIQUE INDEX IF NOT EXISTS "payments_receipt_line" ON "payments" ("receipt_no", "invoice_id");
CREATE INDEX IF NOT EXISTS "payments_receipt_no" ON "payments" ("receipt_no");
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "status" text NOT NULL DEFAULT 'cleared';
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "bank" text NOT NULL DEFAULT '';
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "cleared_on" date;
ALTER TABLE "payments" ADD CONSTRAINT "payments_status_ck" CHECK ("status" IN ('cleared', 'pending', 'bounced')) NOT VALID;
CREATE INDEX IF NOT EXISTS "payments_pending" ON "payments" ("paid_on") WHERE "status" = 'pending';

-- Each change to a student's credit: in (paid beyond the bills) or out (used on a bill, or taken back with its receipt).
CREATE TABLE IF NOT EXISTS "fee_credits" (
  "id" text COLLATE "C" PRIMARY KEY,
  "student_id" text COLLATE "C" NOT NULL REFERENCES "students"("id"),
  "amount" numeric(16,3) NOT NULL,
  "receipt_no" text NOT NULL DEFAULT '',
  "note" text NOT NULL DEFAULT '',
  "by_name" text NOT NULL DEFAULT '',
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "fee_credits_student" ON "fee_credits" ("student_id");

-- An online checkout can pay several of a family's bills at once: each with what it pays.
ALTER TABLE "payment_orders" ADD COLUMN IF NOT EXISTS "lines" jsonb;
