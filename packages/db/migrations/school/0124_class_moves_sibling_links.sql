-- kind: expand
-- A student's class history and siblings the school links by hand (docs/module-plan.md §5.3).
-- A move during the year is written when the class is changed; a promotion writes its moves under its run, and undoing the run
-- takes them away again.
CREATE TABLE IF NOT EXISTS "class_moves" (
  "id" text COLLATE "C" PRIMARY KEY,
  "student_id" text COLLATE "C" NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "from_class_id" text COLLATE "C" REFERENCES "classes"("id") ON DELETE SET NULL,
  "to_class_id" text COLLATE "C" REFERENCES "classes"("id") ON DELETE SET NULL,
  "moved_on" date NOT NULL DEFAULT current_date,
  "run_id" text COLLATE "C",
  "by_id" text COLLATE "C",
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "class_moves_student_idx" ON "class_moves" ("student_id", "moved_on");
CREATE INDEX IF NOT EXISTS "class_moves_run_idx" ON "class_moves" ("run_id") WHERE "run_id" IS NOT NULL;

-- Brothers and sisters whose guardians are kept apart (another phone, one parent each): one row each way.
CREATE TABLE IF NOT EXISTS "sibling_links" (
  "student_id" text COLLATE "C" NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "other_id" text COLLATE "C" NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("student_id", "other_id"),
  CHECK ("student_id" <> "other_id")
);
