-- kind: expand
-- An application's fee, paid online by the family (an order for the application, with no bill or student yet) or at the office.
ALTER TABLE "payment_orders" ALTER COLUMN "invoice_id" DROP NOT NULL;
ALTER TABLE "payment_orders" ALTER COLUMN "student_id" DROP NOT NULL;
ALTER TABLE "payment_orders" ADD COLUMN IF NOT EXISTS "enquiry_id" text COLLATE "C" REFERENCES "enquiries"("id") ON DELETE SET NULL;
ALTER TABLE "payment_orders" ADD CONSTRAINT "payment_orders_for_something" CHECK ("invoice_id" IS NOT NULL OR "enquiry_id" IS NOT NULL) NOT VALID;
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "fee_paid" numeric(16,3);
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "fee_paid_on" date;
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "fee_ref" text DEFAULT '' NOT NULL;
