-- kind: expand
-- An application carries the school's admission form (a form built in Forms, asked with every application) and its answers;
-- the family's answer is also a response to that form, kept beside its application so the office's edits reach it.
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "form_id" text COLLATE "C" REFERENCES "forms"("id") ON DELETE SET NULL;
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "answers" jsonb DEFAULT '{}'::jsonb NOT NULL;
ALTER TABLE "form_responses" ADD COLUMN IF NOT EXISTS "enquiry_id" text COLLATE "C" REFERENCES "enquiries"("id") ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "form_responses_enquiry" ON "form_responses" ("enquiry_id") WHERE "enquiry_id" IS NOT NULL;
