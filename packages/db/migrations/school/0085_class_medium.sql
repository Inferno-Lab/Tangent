-- kind: expand
-- The language a class is taught in (a key of the school's classes.mediums), for schools with more than one medium. Null: the
-- school's one medium.
ALTER TABLE "classes" ADD COLUMN IF NOT EXISTS "medium" text;
