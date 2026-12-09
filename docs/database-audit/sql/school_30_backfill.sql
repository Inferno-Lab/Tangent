-- kind: backfill
-- Proposed (not applied). Run only after students.service.ts:353 writes 'parent' (the list key) instead of 'Parent' (its English
-- label); until then new guardians added from the admin's quick add bring the label back.
-- The school's relationship list (setting lists.relationships) keys its items in lower case; 'Parent' matches no key, so the
-- admin cannot show it in the school's language.
set local lock_timeout = '5s';

update guardians set relation = 'parent' where relation = 'Parent';

-- Validation: must return 0.
-- select count(*) from guardians where relation = 'Parent';
