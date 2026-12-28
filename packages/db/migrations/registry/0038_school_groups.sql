-- kind: expand
-- A group of schools under one owner (a trust, a chain, a preschool with branches): its schools see each other's figures where
-- each has the Branches module on, and only what each one shares.
CREATE TABLE IF NOT EXISTS "school_groups" (
  "id" text COLLATE "C" PRIMARY KEY,
  "name" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "schools" ADD COLUMN IF NOT EXISTS "group_id" text COLLATE "C" REFERENCES "school_groups"("id") ON DELETE SET NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "schools_group" ON "schools" ("group_id");
