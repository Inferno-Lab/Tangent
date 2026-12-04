-- kind: expand
-- When an application entered the stage it is in: the admissions board says how long an offer has waited and when a child
-- was enrolled. Rows from before take their last change, the nearest day known.
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "stage_at" timestamp with time zone;
UPDATE "enquiries" SET "stage_at" = "updated_at" WHERE "stage_at" IS NULL;
ALTER TABLE "enquiries" ALTER COLUMN "stage_at" SET DEFAULT now();
ALTER TABLE "enquiries" ALTER COLUMN "stage_at" SET NOT NULL;
