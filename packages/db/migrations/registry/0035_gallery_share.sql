-- kind: backfill
-- gallery.publish (share albums with families) for the starting roles the console saved and the roles of its configuration
-- templates that add albums: they were made when adding was sharing.
UPDATE "console_settings" SET "value" = (
  SELECT jsonb_agg(CASE WHEN r->'permissions' ? 'gallery.write' AND NOT r->'permissions' ? 'gallery.publish' THEN jsonb_set(r, '{permissions}', (r->'permissions') || '["gallery.publish"]'::jsonb) ELSE r END ORDER BY n)
  FROM jsonb_array_elements("value") WITH ORDINALITY x(r, n))
WHERE "key" LIKE 'role\_templates%' AND jsonb_typeof("value") = 'array' AND jsonb_array_length("value") > 0;
--> statement-breakpoint
UPDATE "config_templates" SET "roles" = (
  SELECT jsonb_agg(CASE WHEN r->'permissions' ? 'gallery.write' AND NOT r->'permissions' ? 'gallery.publish' THEN jsonb_set(r, '{permissions}', (r->'permissions') || '["gallery.publish"]'::jsonb) ELSE r END ORDER BY n)
  FROM jsonb_array_elements("roles") WITH ORDINALITY x(r, n))
WHERE jsonb_typeof("roles") = 'array' AND jsonb_array_length("roles") > 0;
