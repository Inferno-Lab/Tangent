-- kind: backfill
-- Using the admin on the web is a permission of its own (web.use), so a school can keep a role to the app. Everyone who could
-- sign in to the web keeps it: every role a school has today gets it. The token version moves so nobody carries on with a
-- sign-in from before it (they are renewed, not signed out).
UPDATE "roles" SET "permissions" = "permissions" || '["web.use"]'::jsonb WHERE NOT "permissions" ? 'web.use';
--> statement-breakpoint
UPDATE "users" SET "token_version" = "token_version" + 1 WHERE "kind" = 'staff';
