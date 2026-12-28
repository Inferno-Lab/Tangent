-- kind: expand
-- A doctor's note sent with a leave request is a file of its own kind, which this list was never given: every one was refused.
ALTER TABLE "files" DROP CONSTRAINT IF EXISTS "files_kind_check";
--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_kind_check" CHECK ("kind" IN ('photo_zip', 'homework_submission', 'homework_attachment', 'notice_attachment', 'chat', 'student_photo', 'student_document', 'logo', 'gallery', 'receipt', 'report_card', 'staff_photo', 'visitor_photo', 'pickup_photo', 'diary_attachment', 'leave_attachment'));
