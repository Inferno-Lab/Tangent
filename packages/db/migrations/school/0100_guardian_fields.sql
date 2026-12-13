-- kind: expand
-- The school's own fields on a guardian (an occupation, a qualification, an income, parental responsibility), as on a student.
ALTER TABLE "guardians" ADD COLUMN IF NOT EXISTS "custom" jsonb NOT NULL DEFAULT '{}'::jsonb;
-- The other parent an application gives, carried to the student's guardians at enrolment.
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "second_parent" jsonb;
