-- kind: expand
-- The first time an album is shared its families are told (gallery.album); hiding it and sharing it again does not tell them twice.
ALTER TABLE "gallery_albums" ADD COLUMN IF NOT EXISTS "announced_at" timestamp with time zone;
-- Albums already shared were already seen.
UPDATE "gallery_albums" SET "announced_at" = now() WHERE "published";
-- And the first time a form opens, the families (or staff) it is for are told (form.open).
ALTER TABLE "forms" ADD COLUMN IF NOT EXISTS "announced_at" timestamp with time zone;
UPDATE "forms" SET "announced_at" = now() WHERE "status" = 'open';
