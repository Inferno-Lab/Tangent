-- kind: backfill
-- 0016 gave every school four fee heads of its own; two of them (Activities, Lab) are not every school's, and a school that
-- brings its own (an "Activity" head) then had both. A school's kinds of fee are its data: the two are taken away wherever
-- they are unused and still as 0016 made them. A school that uses or renamed one keeps it.
DELETE FROM "fee_heads" h
WHERE (h."key", h."name", h."sort") IN (('activities', 'Activities', 3), ('lab', 'Lab', 4))
  AND NOT EXISTS (SELECT 1 FROM "fee_invoices" i WHERE i."head" = h."key")
  AND NOT EXISTS (SELECT 1 FROM "fee_structures" s WHERE s."head" = h."key");
