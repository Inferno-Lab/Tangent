-- kind: expand
-- Who took part in an event and who won (feature events.results, docs/module-plan.md §5.12): one row per child per item
-- ("100 m race"), a place 1 to 3 for the winners, and the certificate asked for them.
CREATE TABLE IF NOT EXISTS "event_entries" (
  "id" text COLLATE "C" PRIMARY KEY,
  "event_id" text COLLATE "C" NOT NULL REFERENCES "events"("id") ON DELETE CASCADE,
  "student_id" text COLLATE "C" NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "item" text NOT NULL DEFAULT '',
  "place" smallint CHECK ("place" BETWEEN 1 AND 3),
  "certificate_id" text COLLATE "C" REFERENCES "certificates"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("event_id", "student_id", "item")
);
