-- kind: backfill
-- The syllabus's permissions reach the roles that already do this kind of work, so a school that turns the module on finds it
-- working: who reads or writes the diary sees it, a teacher (who writes the diary) plans and marks it, a coordinator plans it.
UPDATE "roles" SET "permissions" = "permissions" || '["syllabus.read"]'::jsonb WHERE ("permissions" ? 'diary.read' OR "permissions" ? 'diary.write') AND NOT "permissions" ? 'syllabus.read';
--> statement-breakpoint
UPDATE "roles" SET "permissions" = "permissions" || '["syllabus.mark"]'::jsonb WHERE "permissions" ? 'diary.write' AND NOT "permissions" ? 'syllabus.mark';
--> statement-breakpoint
UPDATE "roles" SET "permissions" = "permissions" || '["syllabus.write"]'::jsonb WHERE ("permissions" ? 'diary.write' OR "key" = 'coordinator') AND NOT "permissions" ? 'syllabus.write';
