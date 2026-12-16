-- kind: expand
-- Fees by the year (docs/module-plan.md §5.2): each year keeps its own amounts; a fee may be paid in parts by a plan
-- (fees.plans) and asked only of those who chose something; and a bill says what a concession (fees.concessions) took off.
ALTER TABLE "fee_structures" ADD COLUMN IF NOT EXISTS "year_id" text COLLATE "C" REFERENCES "academic_years"("id") ON DELETE RESTRICT;
ALTER TABLE "fee_structures" ADD COLUMN IF NOT EXISTS "plan" text COLLATE "C";
ALTER TABLE "fee_structures" ADD COLUMN IF NOT EXISTS "choice_id" text COLLATE "C" REFERENCES "option_choices"("id") ON DELETE RESTRICT;
UPDATE "fee_structures" SET "year_id" = (SELECT "id" FROM "academic_years" WHERE "current" LIMIT 1) WHERE "year_id" IS NULL;
DROP INDEX IF EXISTS "fee_structures_grade_cat_title_uq";
CREATE UNIQUE INDEX IF NOT EXISTS "fee_structures_one" ON "fee_structures" (coalesce("year_id", ''), coalesce("grade", 0), coalesce("category", ''), coalesce("choice_id", ''), lower("title"));
CREATE INDEX IF NOT EXISTS "fee_structures_choice" ON "fee_structures" ("choice_id") WHERE "choice_id" IS NOT NULL;

ALTER TABLE "fee_invoices" ADD COLUMN IF NOT EXISTS "structure_id" text COLLATE "C" REFERENCES "fee_structures"("id") ON DELETE SET NULL;
ALTER TABLE "fee_invoices" ADD COLUMN IF NOT EXISTS "full_amount" numeric(16,3);
ALTER TABLE "fee_invoices" ADD COLUMN IF NOT EXISTS "concession" text NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS "fee_invoices_structure" ON "fee_invoices" ("structure_id") WHERE "structure_id" IS NOT NULL;

-- The concessions the school gives a student by hand (a scholarship, a board's decision); the rest follow from who they are.
CREATE TABLE IF NOT EXISTS "student_concessions" (
  "student_id" text COLLATE "C" NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "concession" text COLLATE "C" NOT NULL,
  "reason" text NOT NULL DEFAULT '',
  "by_name" text NOT NULL DEFAULT '',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("student_id", "concession")
);
