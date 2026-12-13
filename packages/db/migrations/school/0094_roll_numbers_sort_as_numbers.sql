-- kind: expand
-- Roll numbers are text (a school may write 12A or K-07) but every list sorts them: under the database's collation 10 came before 2.
-- An ICU collation with numeric ordering sorts the digits in them as numbers (1, 2, 10, 12A) for every "order by roll_no" at once.
-- No index or view uses the column, and text to text keeps the stored bytes, so no table is rewritten.
set local lock_timeout = '5s';
CREATE COLLATION IF NOT EXISTS "numeric" (provider = icu, locale = 'und-u-kn-true');
ALTER TABLE "students" ALTER COLUMN "roll_no" TYPE text COLLATE "numeric";
