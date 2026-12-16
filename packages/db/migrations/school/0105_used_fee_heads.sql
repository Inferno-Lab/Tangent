-- kind: backfill
-- Late fines and bounced-cheque charges were billed to a "fine" head without adding it to the school's list, and a head that
-- invoices use but the list lacks stopped the school from editing its heads. Every head in use is on the list.
INSERT INTO "fee_heads" ("key", "name", "sort")
SELECT DISTINCT h, CASE WHEN h = 'fine' THEN 'Fines' ELSE initcap(replace(h, '_', ' ')) END, 920 FROM (
  SELECT "head" AS h FROM "fee_invoices" UNION SELECT "head" FROM "fee_structures"
) x WHERE h IS NOT NULL AND h <> ''
ON CONFLICT ("key") DO NOTHING;
