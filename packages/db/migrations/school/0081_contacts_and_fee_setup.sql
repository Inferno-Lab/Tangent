-- kind: backfill
-- Two permissions that used to come with others: families' contact details came with seeing students, and the kinds of fee
-- and fee structures came with the school's setup. Every role that had them keeps them; the school can take them away.
UPDATE "roles" SET "permissions" = "permissions" || '["students.contacts"]'::jsonb
WHERE "permissions" ? 'students.read' AND NOT ("permissions" ? 'students.contacts');
UPDATE "roles" SET "permissions" = "permissions" || '["fees.setup"]'::jsonb
WHERE ("permissions" ? 'setup.write' OR "locked") AND NOT ("permissions" ? 'fees.setup');
