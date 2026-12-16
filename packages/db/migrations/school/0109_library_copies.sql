-- kind: expand
-- Library copies as rows (docs/module-plan.md §5.9): each copy has its accession number from the school's series, a barcode, a
-- condition, and its withdrawal; a title keeps its bibliographic details and what a new copy cost and came from. A loan is of one
-- copy. A title's count of copies stays what the catalogue, the form and the import write: library_keep_copies() adds copy rows
-- up to it (numbered on from the series, with the codes an import read for each) and takes away the newest unlent ones when it
-- falls, so every writer keeps the two in step.
ALTER TABLE "library_books" ADD COLUMN IF NOT EXISTS "publisher" text NOT NULL DEFAULT '';
ALTER TABLE "library_books" ADD COLUMN IF NOT EXISTS "edition" text NOT NULL DEFAULT '';
ALTER TABLE "library_books" ADD COLUMN IF NOT EXISTS "year" integer;
ALTER TABLE "library_books" ADD COLUMN IF NOT EXISTS "pages" integer;
ALTER TABLE "library_books" ADD COLUMN IF NOT EXISTS "language" text NOT NULL DEFAULT '';
ALTER TABLE "library_books" ADD COLUMN IF NOT EXISTS "class_no" text NOT NULL DEFAULT '';
ALTER TABLE "library_books" ADD COLUMN IF NOT EXISTS "price" numeric(16,3) NOT NULL DEFAULT 0;
ALTER TABLE "library_books" ADD COLUMN IF NOT EXISTS "source" text NOT NULL DEFAULT 'bought' CHECK ("source" IN ('bought', 'donated'));
ALTER TABLE "library_books" ADD COLUMN IF NOT EXISTS "bill_no" text NOT NULL DEFAULT '';
ALTER TABLE "library_books" ADD COLUMN IF NOT EXISTS "copy_codes" jsonb NOT NULL DEFAULT '[]';

CREATE TABLE IF NOT EXISTS "library_copies" (
  "id" text COLLATE "C" PRIMARY KEY NOT NULL,
  "book_id" text COLLATE "C" NOT NULL REFERENCES "library_books"("id") ON DELETE CASCADE,
  "accession" text NOT NULL,
  "barcode" text NOT NULL DEFAULT '',
  "condition" text NOT NULL DEFAULT 'good' CHECK ("condition" IN ('new', 'good', 'worn', 'damaged')),
  "status" text NOT NULL DEFAULT 'shelf' CHECK ("status" IN ('shelf', 'lost', 'withdrawn')),
  "added_on" date NOT NULL DEFAULT current_date,
  "price" numeric(16,3) NOT NULL DEFAULT 0,
  "source" text NOT NULL DEFAULT 'bought' CHECK ("source" IN ('bought', 'donated')),
  "bill_no" text NOT NULL DEFAULT '',
  "withdrawn_on" date,
  "withdrawn_why" text NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS "library_copies_accession" ON "library_copies" (upper("accession"));
CREATE INDEX IF NOT EXISTS "library_copies_book" ON "library_copies" ("book_id");
CREATE INDEX IF NOT EXISTS "library_copies_barcode" ON "library_copies" (upper("barcode")) WHERE "barcode" <> '';

ALTER TABLE "library_loans" ADD COLUMN IF NOT EXISTS "copy_id" text COLLATE "C" REFERENCES "library_copies"("id") ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS "library_loans_copy" ON "library_loans" ("copy_id");

CREATE OR REPLACE FUNCTION library_keep_copies() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  have int;
  prefix text;
  n bigint;
  code text;
  extra record;
BEGIN
  SELECT count(*) INTO have FROM library_copies WHERE book_id = NEW.id AND status = 'shelf';
  IF have < NEW.copies THEN
    prefix := coalesce((SELECT value #>> '{}' FROM settings WHERE key = 'library.accessionPrefix'), '');
    SELECT coalesce(max(substr(accession, length(prefix) + 1)::bigint), 0) INTO n FROM library_copies
      WHERE left(accession, length(prefix)) = prefix AND substr(accession, length(prefix) + 1) ~ '^[0-9]{1,15}$';
    FOR i IN 1 .. NEW.copies - have LOOP
      n := n + 1;
      -- The code an import read on this copy's label (Koha's 952$p), else none: its accession number is then its label.
      code := coalesce(NEW.copy_codes ->> (have + i - 1), '');
      INSERT INTO library_copies (id, book_id, accession, barcode, added_on, price, source, bill_no)
      VALUES ('cpy_' || substr(md5(random()::text || clock_timestamp()::text || i), 1, 16), NEW.id, prefix || n, left(code, 40),
        CASE WHEN have = 0 THEN least(current_date, NEW.created_at::date) ELSE current_date END, NEW.price, NEW.source, NEW.bill_no);
    END LOOP;
  ELSIF have > NEW.copies THEN
    -- Fewer copies counted: the newest copies not out on loan go, deleted if never lent, else withdrawn so their loans keep them.
    FOR extra IN SELECT c.id, EXISTS (SELECT 1 FROM library_loans l WHERE l.copy_id = c.id) lent FROM library_copies c
        WHERE c.book_id = NEW.id AND c.status = 'shelf' AND NOT EXISTS (SELECT 1 FROM library_loans l WHERE l.copy_id = c.id AND l.returned_on IS NULL)
        ORDER BY c.added_on DESC, c.accession DESC LIMIT have - NEW.copies LOOP
      IF extra.lent THEN
        UPDATE library_copies SET status = 'withdrawn', withdrawn_on = current_date, withdrawn_why = 'Fewer copies counted' WHERE id = extra.id;
      ELSE
        DELETE FROM library_copies WHERE id = extra.id;
      END IF;
    END LOOP;
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS "library_books_copies" ON "library_books";
CREATE TRIGGER "library_books_copies" AFTER INSERT OR UPDATE OF "copies", "copy_codes" ON "library_books" FOR EACH ROW EXECUTE FUNCTION library_keep_copies();
