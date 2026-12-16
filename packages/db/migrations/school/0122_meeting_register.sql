-- kind: expand
-- Who came to a meeting day, child by child (feature ptm.register, docs/module-plan.md §5.12): booked or walked in, marked
-- by whoever sees the class. No row: not marked yet.
CREATE TABLE IF NOT EXISTS "meeting_attendance" (
  "meeting_id" text COLLATE "C" NOT NULL REFERENCES "meetings"("id") ON DELETE CASCADE,
  "student_id" text COLLATE "C" NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "came" boolean NOT NULL,
  "who" text NOT NULL DEFAULT '',
  "marked_by" text COLLATE "C" REFERENCES "users"("id") ON DELETE SET NULL,
  "marked_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("meeting_id", "student_id")
);
