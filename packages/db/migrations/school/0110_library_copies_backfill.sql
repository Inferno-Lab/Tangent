-- kind: backfill
-- Each title's copies become rows, numbered in the order the titles came into the catalogue (library_keep_copies() makes them),
-- the first copy keeping the title's barcode; then each open loan is of one of its title's copies, a different one for each.
DO $$
DECLARE b record;
BEGIN
  FOR b IN SELECT id, barcode FROM library_books WHERE NOT EXISTS (SELECT 1 FROM library_copies c WHERE c.book_id = library_books.id) ORDER BY created_at, title, id LOOP
    UPDATE library_books SET copy_codes = CASE WHEN b.barcode <> '' THEN jsonb_build_array(b.barcode) ELSE '[]'::jsonb END WHERE id = b.id;
  END LOOP;
END $$;

UPDATE library_loans l SET copy_id = x.copy_id FROM (
  SELECT o.id, c.id copy_id FROM
    (SELECT id, book_id, row_number() OVER (PARTITION BY book_id ORDER BY issued_on NULLS FIRST, id) k FROM library_loans WHERE returned_on IS NULL AND book_id IS NOT NULL AND copy_id IS NULL) o
    JOIN (SELECT id, book_id, row_number() OVER (PARTITION BY book_id ORDER BY added_on, accession) k FROM library_copies WHERE status = 'shelf') c ON c.book_id = o.book_id AND c.k = o.k
) x WHERE x.id = l.id;
