-- kind: expand
-- Indexes for three foreign keys whose child grows every year and whose parent the school can delete: without one, each delete
-- scans the whole child to prove nothing points at it (docs/database-audit/stage3, C4). Plain indexes: the runner's transaction
-- rules out CONCURRENTLY, and at school size each builds in milliseconds.
set local lock_timeout = '5s';
CREATE INDEX IF NOT EXISTS "exam_marks_subject_idx" ON "exam_marks" ("subject_id");
CREATE INDEX IF NOT EXISTS "library_loans_book_idx" ON "library_loans" ("book_id");
CREATE INDEX IF NOT EXISTS "transport_assignments_route_idx" ON "transport_assignments" ("route_id");
