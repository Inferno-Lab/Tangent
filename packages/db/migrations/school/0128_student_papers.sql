-- kind: expand
-- The papers a school asks for each child (students.documents): which one a file is, and the day one shown on paper was seen.
ALTER TABLE "files" ADD COLUMN IF NOT EXISTS "doc" text DEFAULT '' NOT NULL;
ALTER TABLE "students" ADD COLUMN IF NOT EXISTS "papers" jsonb DEFAULT '{}'::jsonb NOT NULL;
