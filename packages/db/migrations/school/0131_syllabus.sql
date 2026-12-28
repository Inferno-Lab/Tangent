-- kind: expand
-- The syllabus: what each class learns in each subject (or learning area) this year, when it is planned and how far it is. Classes
-- last from year to year, so a topic says which year it is for.
CREATE TABLE IF NOT EXISTS "syllabus_topics" (
  "id" text COLLATE "C" PRIMARY KEY,
  "year_id" text COLLATE "C" NOT NULL REFERENCES "academic_years"("id"),
  "class_id" text COLLATE "C" NOT NULL REFERENCES "classes"("id"),
  "subject_id" text COLLATE "C" NOT NULL REFERENCES "subjects"("id"),
  "unit" text NOT NULL DEFAULT '',
  "title" text NOT NULL,
  "detail" text NOT NULL DEFAULT '',
  "goals" jsonb NOT NULL DEFAULT '[]',
  "planned_from" date,
  "planned_to" date,
  "position" integer NOT NULL DEFAULT 0,
  -- Null: not started, whatever the school calls that state.
  "state" text,
  "done_on" date,
  "note" text NOT NULL DEFAULT '',
  "file_ids" jsonb NOT NULL DEFAULT '[]',
  "marked_by" text COLLATE "C" REFERENCES "users"("id") ON DELETE SET NULL,
  "marked_by_name" text NOT NULL DEFAULT '',
  "marked_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "syllabus_topics_once" ON "syllabus_topics" ("year_id", "class_id", "subject_id", lower("unit"), lower("title"));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "syllabus_topics_subject" ON "syllabus_topics" ("subject_id");
--> statement-breakpoint
-- A class's plan for one subject, where the school approves plans first (syllabus.approval); no row: a draft.
CREATE TABLE IF NOT EXISTS "syllabus_plans" (
  "year_id" text COLLATE "C" NOT NULL REFERENCES "academic_years"("id"),
  "class_id" text COLLATE "C" NOT NULL REFERENCES "classes"("id"),
  "subject_id" text COLLATE "C" NOT NULL REFERENCES "subjects"("id"),
  "state" text NOT NULL DEFAULT 'draft',
  "note" text NOT NULL DEFAULT '',
  PRIMARY KEY ("year_id", "class_id", "subject_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "syllabus_plans_class" ON "syllabus_plans" ("class_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "syllabus_plans_subject" ON "syllabus_plans" ("subject_id");
--> statement-breakpoint
-- What a topic's state means (none, started or done), by the school's own states; a school that never changed them has Tangent's.
CREATE OR REPLACE FUNCTION "syllabus_means"("state" text) RETURNS text LANGUAGE sql STABLE AS $$
  select coalesce((select s->>'means' from settings, jsonb_array_elements(settings.value) s where settings.key = 'syllabus.states' and s->>'key' = $1),
    case $1 when 'started' then 'started' when 'done' then 'done' else 'none' end)
$$;
