-- kind: backfill
-- forms.read: seeing the school's forms and their answers, as every other module has a read. Whoever makes forms keeps seeing
-- them, and the principal's role, which reads the whole school, now sees them too (making them stays the office's).
UPDATE "roles" SET "permissions" = "permissions" || '["forms.read"]'::jsonb
WHERE NOT "permissions" ? 'forms.read' AND ("permissions" ? 'forms.manage' OR "key" = 'principal');
