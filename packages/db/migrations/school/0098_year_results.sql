-- kind: expand
-- The year's result (docs/module-plan.md §4 F). The areas a report rates beside the marks, once a term (area '' is the year's
-- remark, with no term); the results as they went out, so a card reads the same after the rules or the marks change; and the
-- students let sit their finals with less attendance than the school asks.
CREATE TABLE IF NOT EXISTS "student_areas" (
  "id" text COLLATE "C" PRIMARY KEY,
  "student_id" text COLLATE "C" NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "year_id" text COLLATE "C" NOT NULL REFERENCES "academic_years"("id") ON DELETE RESTRICT,
  "term_id" text COLLATE "C" REFERENCES "terms"("id") ON DELETE RESTRICT,
  "area" text COLLATE "C" NOT NULL,
  "value" text NOT NULL,
  "by_name" text NOT NULL DEFAULT '',
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "student_areas_once" ON "student_areas" ("student_id", "year_id", coalesce("term_id", ''), "area");

CREATE TABLE IF NOT EXISTS "year_results" (
  "student_id" text COLLATE "C" NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "year_id" text COLLATE "C" NOT NULL REFERENCES "academic_years"("id") ON DELETE RESTRICT,
  "class_id" text COLLATE "C" REFERENCES "classes"("id") ON DELETE SET NULL,
  "result" jsonb NOT NULL,
  "outcome" text NOT NULL,
  "released_at" timestamptz NOT NULL DEFAULT now(),
  "by_name" text NOT NULL DEFAULT '',
  PRIMARY KEY ("student_id", "year_id")
);
CREATE INDEX IF NOT EXISTS "year_results_class" ON "year_results" ("class_id", "year_id");

CREATE TABLE IF NOT EXISTS "attendance_waivers" (
  "student_id" text COLLATE "C" NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "year_id" text COLLATE "C" NOT NULL REFERENCES "academic_years"("id") ON DELETE RESTRICT,
  "reason" text NOT NULL,
  "by_name" text NOT NULL DEFAULT '',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("student_id", "year_id")
);
