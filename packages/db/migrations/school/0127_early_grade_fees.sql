-- kind: expand
-- UKG is grade 0 on the ladder, and its fee was taken for every grade's: a school could not charge both under one name.
DROP INDEX IF EXISTS "fee_structures_one";
CREATE UNIQUE INDEX IF NOT EXISTS "fee_structures_one" ON "fee_structures" (coalesce("year_id", ''), coalesce("grade", -99), coalesce("category", ''), coalesce("choice_id", ''), lower("title"));
