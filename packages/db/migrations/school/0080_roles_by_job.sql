-- kind: expand
-- Roles by job (2026-12-01): a coordinator looks after some classes (their timetable, exams, homework and notices) without
-- teaching all of them, so the classes a member of staff looks after are kept on their record.
ALTER TABLE "staff" ADD COLUMN IF NOT EXISTS "looks_after" text[] NOT NULL DEFAULT '{}';
