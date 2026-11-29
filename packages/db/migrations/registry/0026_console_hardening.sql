-- kind: expand
-- Where each console sign-in came from (the person's own list of signed-in devices), the devices each person has used (a sign-in
-- from any other is told to the team), and the console's history as a chain: each entry carries the fingerprint of the one
-- before it, so an entry changed or taken out afterwards shows (entries before this migration stay outside the chain).
ALTER TABLE "console_sessions" ADD COLUMN IF NOT EXISTS "ip" text;
ALTER TABLE "console_sessions" ADD COLUMN IF NOT EXISTS "agent" text;
ALTER TABLE "console_sessions" ADD COLUMN IF NOT EXISTS "seen_at" timestamp with time zone;
ALTER TABLE "console_users" ADD COLUMN IF NOT EXISTS "known_devices" jsonb DEFAULT '[]'::jsonb NOT NULL;
ALTER TABLE "console_audit" ADD COLUMN IF NOT EXISTS "seq" bigserial;
ALTER TABLE "console_audit" ADD COLUMN IF NOT EXISTS "prev_hash" text;
ALTER TABLE "console_audit" ADD COLUMN IF NOT EXISTS "hash" text;
CREATE INDEX IF NOT EXISTS "console_audit_seq_idx" ON "console_audit" ("seq");
