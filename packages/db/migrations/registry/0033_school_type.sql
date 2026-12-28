-- kind: expand
-- What kind of school each one was set up as (contracts school-types.ts): a school or a preschool. It says what a new school
-- starts with, and which starter pack its Configuration compares it with; nothing else reads it. Every school so far is a school.
ALTER TABLE "schools" ADD COLUMN "school_type" text DEFAULT 'school' NOT NULL;
