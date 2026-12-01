-- kind: backfill
-- A teacher writes notices to the classes they teach (their families, their students or both), in the admin and the app; the
-- school's approval setting still decides whether a second person sees one before it goes out.
UPDATE "roles" SET "permissions" = "permissions" || '["notices.write"]'::jsonb
WHERE "key" = 'teacher' AND NOT "permissions" ? 'notices.write';
