-- kind: expand
-- A parent's own photo, set in the app (guardian_photo, owned by their account).
ALTER TABLE "files" DROP CONSTRAINT IF EXISTS "files_kind_check";
--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_kind_check" CHECK ("kind" IN ('photo_zip', 'homework_submission', 'homework_attachment', 'notice_attachment', 'chat', 'student_photo', 'student_document', 'logo', 'gallery', 'receipt', 'report_card', 'staff_photo', 'visitor_photo', 'pickup_photo', 'diary_attachment', 'leave_attachment', 'syllabus_attachment', 'daily_photo', 'observation_photo', 'health_photo', 'centre_paper', 'committee_paper', 'guardian_photo')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "files" VALIDATE CONSTRAINT "files_kind_check";
