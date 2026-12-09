-- kind: expand
-- Lookups the API makes on every family, report and enquiry that had no index of their own, so each read the whole table.
-- guardians.phone: a family is found by the number they sign in with, and by the numbers a message is going to.
-- exam_marks.student_id: a report card and an export read one student's marks. The primary key leads with the exam, so it cannot.
-- enquiries (phone, created_at): a new enquiry is refused when the same number asked about a child in the last 30 days.
CREATE INDEX IF NOT EXISTS "guardians_phone_idx" ON "guardians" ("phone");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "exam_marks_student_idx" ON "exam_marks" ("student_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "enquiries_phone_idx" ON "enquiries" ("phone", "created_at");
