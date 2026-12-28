-- kind: backfill
-- The syllabus’s permissions for the starting roles the console saved and the roles of its configuration templates, as school 0131.
UPDATE "console_settings" SET "value" = (
  SELECT jsonb_agg(CASE WHEN (r->'permissions' ? 'diary.read' OR r->'permissions' ? 'diary.write') AND NOT r->'permissions' ? 'syllabus.read' THEN jsonb_set(r, '{permissions}', (r->'permissions') || '["syllabus.read"]'::jsonb) ELSE r END ORDER BY n)
  FROM jsonb_array_elements("value") WITH ORDINALITY x(r, n))
WHERE "key" LIKE 'role\_templates%' AND jsonb_typeof("value") = 'array' AND jsonb_array_length("value") > 0;
--> statement-breakpoint
UPDATE "config_templates" SET "roles" = (
  SELECT jsonb_agg(CASE WHEN (r->'permissions' ? 'diary.read' OR r->'permissions' ? 'diary.write') AND NOT r->'permissions' ? 'syllabus.read' THEN jsonb_set(r, '{permissions}', (r->'permissions') || '["syllabus.read"]'::jsonb) ELSE r END ORDER BY n)
  FROM jsonb_array_elements("roles") WITH ORDINALITY x(r, n))
WHERE jsonb_typeof("roles") = 'array' AND jsonb_array_length("roles") > 0;
--> statement-breakpoint
UPDATE "console_settings" SET "value" = (
  SELECT jsonb_agg(CASE WHEN r->'permissions' ? 'diary.write' AND NOT r->'permissions' ? 'syllabus.mark' THEN jsonb_set(r, '{permissions}', (r->'permissions') || '["syllabus.mark"]'::jsonb) ELSE r END ORDER BY n)
  FROM jsonb_array_elements("value") WITH ORDINALITY x(r, n))
WHERE "key" LIKE 'role\_templates%' AND jsonb_typeof("value") = 'array' AND jsonb_array_length("value") > 0;
--> statement-breakpoint
UPDATE "config_templates" SET "roles" = (
  SELECT jsonb_agg(CASE WHEN r->'permissions' ? 'diary.write' AND NOT r->'permissions' ? 'syllabus.mark' THEN jsonb_set(r, '{permissions}', (r->'permissions') || '["syllabus.mark"]'::jsonb) ELSE r END ORDER BY n)
  FROM jsonb_array_elements("roles") WITH ORDINALITY x(r, n))
WHERE jsonb_typeof("roles") = 'array' AND jsonb_array_length("roles") > 0;
--> statement-breakpoint
UPDATE "console_settings" SET "value" = (
  SELECT jsonb_agg(CASE WHEN (r->'permissions' ? 'diary.write' OR r->>'key' = 'coordinator') AND NOT r->'permissions' ? 'syllabus.write' THEN jsonb_set(r, '{permissions}', (r->'permissions') || '["syllabus.write"]'::jsonb) ELSE r END ORDER BY n)
  FROM jsonb_array_elements("value") WITH ORDINALITY x(r, n))
WHERE "key" LIKE 'role\_templates%' AND jsonb_typeof("value") = 'array' AND jsonb_array_length("value") > 0;
--> statement-breakpoint
UPDATE "config_templates" SET "roles" = (
  SELECT jsonb_agg(CASE WHEN (r->'permissions' ? 'diary.write' OR r->>'key' = 'coordinator') AND NOT r->'permissions' ? 'syllabus.write' THEN jsonb_set(r, '{permissions}', (r->'permissions') || '["syllabus.write"]'::jsonb) ELSE r END ORDER BY n)
  FROM jsonb_array_elements("roles") WITH ORDINALITY x(r, n))
WHERE jsonb_typeof("roles") = 'array' AND jsonb_array_length("roles") > 0;
