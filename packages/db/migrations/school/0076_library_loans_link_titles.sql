-- kind: backfill
-- Loans moved in from a library register named only the title, so the copies they hold still looked free on the shelf. Each
-- is linked to its title when exactly one title in the catalogue has that name.
UPDATE "library_loans" l SET "book_id" = b."id" FROM "library_books" b
WHERE l."book_id" IS NULL AND lower(btrim(b."title")) = lower(btrim(l."title"))
  AND (SELECT count(*) FROM "library_books" x WHERE lower(btrim(x."title")) = lower(btrim(l."title"))) = 1;
