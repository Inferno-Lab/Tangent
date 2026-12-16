-- kind: expand
-- Holiday homework: work set for a break on the school's calendar (a holiday event), due once the school is open again.
-- A class's homework for one break reads, and prints, as one set. Losing the holiday leaves the homework as ordinary work.
ALTER TABLE "homework" ADD COLUMN IF NOT EXISTS "break_id" text COLLATE "C" REFERENCES "events"("id") ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS "homework_break" ON "homework" ("break_id") WHERE "break_id" IS NOT NULL;
