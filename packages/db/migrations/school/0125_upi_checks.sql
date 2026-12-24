-- kind: expand
-- Fees paid straight to the school's own UPI ID: no company calls back to say the money came, so the family gives the
-- payment's 12-digit UPI number, the order waits as 'checking', and the office says received or not after looking in the bank.
ALTER TABLE "payment_orders" DROP CONSTRAINT IF EXISTS "payment_orders_status_check";
ALTER TABLE "payment_orders" ADD CONSTRAINT "payment_orders_status_check" CHECK ("status" IN ('created', 'checking', 'paid', 'failed', 'review', 'refunded', 'partial_refund'));
ALTER TABLE "payment_orders" ADD COLUMN IF NOT EXISTS "utr" text;
ALTER TABLE "payment_orders" ADD COLUMN IF NOT EXISTS "claimed_at" timestamp with time zone;
ALTER TABLE "payment_orders" ADD COLUMN IF NOT EXISTS "decided_by" text COLLATE "C" REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "payment_orders" ADD COLUMN IF NOT EXISTS "decided_at" timestamp with time zone;
ALTER TABLE "payment_orders" ADD COLUMN IF NOT EXISTS "decline_note" text DEFAULT '' NOT NULL;
-- One payment is claimed once, even by two phones at the same moment; a number the office did not find is free again.
CREATE UNIQUE INDEX IF NOT EXISTS "payment_orders_utr" ON "payment_orders" ("utr") WHERE "status" IN ('checking', 'paid', 'review');
CREATE INDEX IF NOT EXISTS "payment_orders_claimed" ON "payment_orders" ("claimed_at") WHERE "claimed_at" IS NOT NULL;
