-- kind: contract
-- fee_invoices_student_idx (student_id) repeats the leading column of fee_invoices_student_due_idx (student_id, due_on),
-- which already answers a lookup by student and keeps the due date beside it. The narrower index only slowed every invoice write.
DROP INDEX IF EXISTS "fee_invoices_student_idx";
