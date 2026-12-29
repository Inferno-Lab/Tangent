-- kind: expand
-- The name a school is opened by (/s/<name>), when it is not its first one. The slug stays what the database, the files, sign-in and
-- the app are kept under, and still opens the school; empty: the slug is the only one.
ALTER TABLE "schools" ADD COLUMN IF NOT EXISTS "web_address" text NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "schools_web_address_uq" ON "schools" ("web_address") WHERE "web_address" <> '' AND "deleted_at" IS NULL;
