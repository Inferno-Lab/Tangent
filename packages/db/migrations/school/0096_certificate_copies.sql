-- kind: expand
-- A lost certificate's duplicate: a copy keeps the first one's number and words, so the number is unique among originals only.
ALTER TABLE "certificates" ADD COLUMN IF NOT EXISTS "copy_of" text COLLATE "C" REFERENCES "certificates"("id") ON DELETE CASCADE;
ALTER TABLE "certificates" DROP CONSTRAINT IF EXISTS "certificates_number_key";
CREATE UNIQUE INDEX IF NOT EXISTS "certificates_number" ON "certificates" ("number") WHERE "copy_of" IS NULL;
CREATE INDEX IF NOT EXISTS "certificates_copy_of" ON "certificates" ("copy_of") WHERE "copy_of" IS NOT NULL;
