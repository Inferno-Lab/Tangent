-- kind: backfill
-- Sharing an album with families is a permission of its own (gallery.publish), so a school can let teachers add photos and videos
-- that the office shares. Everyone who added them could share them: every role that adds keeps both.
UPDATE "roles" SET "permissions" = "permissions" || '["gallery.publish"]'::jsonb WHERE "permissions" ? 'gallery.write' AND NOT "permissions" ? 'gallery.publish';
