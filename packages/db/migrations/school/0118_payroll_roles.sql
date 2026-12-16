-- kind: backfill
-- Payroll's permissions reach the roles made from the starting roles before it: the head reads it, the accountant runs it.
UPDATE "roles" SET "permissions" = "permissions" || '["payroll.read"]'::jsonb WHERE "key" = 'principal' AND NOT "permissions" ? 'payroll.read';
--> statement-breakpoint
UPDATE "roles" SET "permissions" = "permissions" || (
  SELECT coalesce(jsonb_agg(p), '[]'::jsonb) FROM jsonb_array_elements_text('["payroll.read","payroll.manage"]'::jsonb) p
  WHERE NOT "roles"."permissions" ? p)
WHERE "key" = 'accountant';
