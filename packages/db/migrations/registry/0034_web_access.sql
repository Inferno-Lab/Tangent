-- kind: backfill
-- web.use (a role may use the admin on the web) for the starting roles the console saved and the roles of its configuration
-- templates: they were made when every role could.
UPDATE "console_settings" SET "value" = (
  SELECT jsonb_agg(CASE WHEN r->'permissions' ? 'web.use' THEN r ELSE jsonb_set(r, '{permissions}', (r->'permissions') || '["web.use"]'::jsonb) END ORDER BY n)
  FROM jsonb_array_elements("value") WITH ORDINALITY x(r, n))
WHERE "key" LIKE 'role\_templates%' AND jsonb_typeof("value") = 'array' AND jsonb_array_length("value") > 0;
--> statement-breakpoint
UPDATE "config_templates" SET "roles" = (
  SELECT jsonb_agg(CASE WHEN r->'permissions' ? 'web.use' THEN r ELSE jsonb_set(r, '{permissions}', (r->'permissions') || '["web.use"]'::jsonb) END ORDER BY n)
  FROM jsonb_array_elements("roles") WITH ORDINALITY x(r, n))
WHERE jsonb_typeof("roles") = 'array' AND jsonb_array_length("roles") > 0;
