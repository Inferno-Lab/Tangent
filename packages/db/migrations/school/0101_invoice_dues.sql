-- kind: expand
-- One home for what an invoice has been paid and still owes (every list, total, reminder and certificate check reads these):
-- paid is its receipts less what went back (a refund, a cancelled receipt); owed is what is left, never below nothing.
CREATE OR REPLACE FUNCTION invoice_paid(inv fee_invoices) RETURNS numeric LANGUAGE sql STABLE AS $$
  select coalesce(sum(p.amount - p.refunded), 0)::numeric from payments p where p.invoice_id = inv.id
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION invoice_owed(inv fee_invoices) RETURNS numeric LANGUAGE sql STABLE AS $$
  select greatest(inv.amount - inv.waived_amount - invoice_paid(inv), 0)::numeric
$$;
