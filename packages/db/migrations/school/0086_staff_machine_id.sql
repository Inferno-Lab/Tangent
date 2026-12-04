-- kind: expand
-- A member of staff's number on the school's attendance machine: the machine's punches name them by it, so no two share one.
ALTER TABLE "staff" ADD COLUMN IF NOT EXISTS "machine_id" text;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "staff_machine_id" ON "staff" (lower("machine_id")) WHERE "machine_id" IS NOT NULL;
