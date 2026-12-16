-- kind: expand
-- Money that arrived for a bill already settled is held for the office ('review'); the status rule never allowed it, so the
-- payment failed to record and its reconciliation line was lost.
ALTER TABLE "payment_orders" DROP CONSTRAINT IF EXISTS "payment_orders_status_check";
ALTER TABLE "payment_orders" ADD CONSTRAINT "payment_orders_status_check" CHECK ("status" IN ('created', 'paid', 'failed', 'review', 'refunded', 'partial_refund'));
