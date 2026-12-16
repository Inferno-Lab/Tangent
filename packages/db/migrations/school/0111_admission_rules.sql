-- kind: expand
-- An application's category (with the reference it asks for), the points it earns, its place in a draw of lots, and its offer's dates.
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "category" text COLLATE "C" DEFAULT '' NOT NULL;
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "category_ref" text DEFAULT '' NOT NULL;
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "points" jsonb DEFAULT '[]'::jsonb NOT NULL;
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "draw_no" integer;
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "drawn_at" timestamp with time zone;
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "offered_on" date;
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "accept_by" date;
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "accepted_on" date;
CREATE INDEX IF NOT EXISTS "enquiries_grade_idx" ON "enquiries" ("grade_sought", "stage");
