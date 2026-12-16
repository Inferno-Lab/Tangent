-- kind: expand
-- What each grade (or one class) is taught, the options students choose between, and the lessons of a split or joined class.
CREATE TABLE IF NOT EXISTS "class_subjects" (
  "id" text COLLATE "C" PRIMARY KEY,
  "grade" integer,
  "class_id" text COLLATE "C" REFERENCES "classes"("id") ON DELETE CASCADE,
  "subject_id" text COLLATE "C" NOT NULL REFERENCES "subjects"("id") ON DELETE CASCADE,
  "per_week" integer NOT NULL DEFAULT 5,
  "code" text NOT NULL DEFAULT '',
  "kind" text NOT NULL DEFAULT '',
  "credits" numeric(5,2),
  "examined" boolean NOT NULL DEFAULT true,
  CONSTRAINT "class_subjects_grade_or_class" CHECK (("grade" IS NULL) <> ("class_id" IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS "class_subjects_grade" ON "class_subjects" ("grade", "subject_id") WHERE "class_id" IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "class_subjects_class" ON "class_subjects" ("class_id", "subject_id") WHERE "class_id" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "class_subjects_subject" ON "class_subjects" ("subject_id");

CREATE TABLE IF NOT EXISTS "option_groups" (
  "id" text COLLATE "C" PRIMARY KEY,
  "name" text NOT NULL,
  "grades" integer[] NOT NULL DEFAULT '{}',
  "choose" integer NOT NULL DEFAULT 1,
  "chosen_by" text NOT NULL DEFAULT 'office',
  "opens_on" date,
  "closes_on" date
);
CREATE UNIQUE INDEX IF NOT EXISTS "option_groups_name" ON "option_groups" (lower("name"));
CREATE TABLE IF NOT EXISTS "option_choices" (
  "id" text COLLATE "C" PRIMARY KEY,
  "group_id" text COLLATE "C" NOT NULL REFERENCES "option_groups"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "subject_ids" text[] COLLATE "C" NOT NULL DEFAULT '{}',
  "places" integer
);
CREATE UNIQUE INDEX IF NOT EXISTS "option_choices_name" ON "option_choices" ("group_id", lower("name"));
CREATE TABLE IF NOT EXISTS "student_options" (
  "student_id" text COLLATE "C" NOT NULL REFERENCES "students"("id") ON DELETE CASCADE,
  "choice_id" text COLLATE "C" NOT NULL REFERENCES "option_choices"("id") ON DELETE CASCADE,
  "by_name" text NOT NULL DEFAULT '',
  "at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("student_id", "choice_id")
);
CREATE INDEX IF NOT EXISTS "student_options_choice" ON "student_options" ("choice_id");

-- A lesson for the students of one choice only, so a class can split between two; and lessons held together (one teacher, two sections).
ALTER TABLE "timetable_slots" ADD COLUMN IF NOT EXISTS "choice_id" text COLLATE "C" REFERENCES "option_choices"("id") ON DELETE SET NULL;
ALTER TABLE "timetable_slots" ADD COLUMN IF NOT EXISTS "together" text COLLATE "C";
CREATE INDEX IF NOT EXISTS "timetable_slots_choice" ON "timetable_slots" ("choice_id") WHERE "choice_id" IS NOT NULL;
DROP INDEX IF EXISTS "timetable_slot_uq";
CREATE UNIQUE INDEX IF NOT EXISTS "timetable_slots_one" ON "timetable_slots" ("class_id", "day", "period", coalesce("choice_id", ''));
CREATE OR REPLACE VIEW "live_slots" AS
  SELECT id, class_id, day, period, published_subject_id AS subject_id, published_teacher_id AS teacher_id, published_cover_id AS cover_teacher_id, published_room AS room, choice_id, together
  FROM timetable_slots WHERE published_subject_id IS NOT NULL AND published_teacher_id IS NOT NULL;
CREATE OR REPLACE VIEW "draft_slots" AS
  SELECT id, class_id, day, period, subject_id, teacher_id, cover_teacher_id, room, published_teacher_id, published_subject_id, published_cover_id, published_room, choice_id, together
  FROM timetable_slots WHERE NOT removed;


-- What a class is taught: its own rows over its grade's; a grade with none set takes every subject, as before there were any.
CREATE OR REPLACE VIEW "class_takes" AS
  SELECT x.class_id, x.subject_id, x.per_week, x.code, x.kind, x.credits, x.examined, true AS set
  FROM (SELECT DISTINCT ON (c.id, cs.subject_id) c.id AS class_id, cs.subject_id, cs.per_week, cs.code, cs.kind, cs.credits, cs.examined
        FROM classes c JOIN class_subjects cs ON cs.class_id = c.id OR cs.grade = c.grade ORDER BY c.id, cs.subject_id, cs.class_id NULLS LAST) x
  WHERE x.per_week > 0 OR x.examined
  UNION ALL
  SELECT c.id, s.id, s.per_week, '', '', NULL::numeric, true, false FROM classes c CROSS JOIN subjects s
  WHERE NOT EXISTS (SELECT 1 FROM class_subjects cs WHERE cs.class_id = c.id OR cs.grade = c.grade);

-- The subjects a student does not take though their class is taught them: the options of their grade they did not choose.
CREATE OR REPLACE VIEW "student_skips" AS
  SELECT DISTINCT s.id AS student_id, u.subject_id
  FROM students s JOIN classes c ON c.id = s.class_id JOIN option_groups g ON c.grade = ANY (g.grades) JOIN option_choices oc ON oc.group_id = g.id
  CROSS JOIN LATERAL unnest(oc.subject_ids) AS u(subject_id)
  WHERE NOT EXISTS (SELECT 1 FROM student_options so JOIN option_choices o ON o.id = so.choice_id JOIN option_groups og ON og.id = o.group_id
                    WHERE so.student_id = s.id AND u.subject_id = ANY (o.subject_ids) AND c.grade = ANY (og.grades));

-- What a student takes: their class's subjects but those.
CREATE OR REPLACE VIEW "student_takes" AS
  SELECT s.id AS student_id, ct.subject_id FROM students s JOIN class_takes ct ON ct.class_id = s.class_id
  WHERE NOT EXISTS (SELECT 1 FROM student_skips k WHERE k.student_id = s.id AND k.subject_id = ct.subject_id);

-- Who is in a lesson: for a split one the students of its choice (a language, a lab batch), else everyone who takes its subject.
CREATE OR REPLACE VIEW "slot_students" AS
  SELECT ts.id AS slot_id, s.id AS student_id FROM timetable_slots ts JOIN students s ON s.class_id = ts.class_id
  WHERE CASE WHEN ts.choice_id IS NOT NULL THEN EXISTS (SELECT 1 FROM student_options so WHERE so.student_id = s.id AND so.choice_id = ts.choice_id)
    ELSE NOT EXISTS (SELECT 1 FROM student_skips k WHERE k.student_id = s.id AND k.subject_id = coalesce(ts.published_subject_id, ts.subject_id)) END;
