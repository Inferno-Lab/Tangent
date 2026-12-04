-- kind: backfill
-- A copy out on loan is a copy the library has. Loans moved in from an old system could outnumber the catalogue's copies
-- (the book list read "-1 of 1 on the shelf"); each such title now has at least as many copies as are out.
update library_books b set copies = o.n
from (select book_id, count(*)::int n from library_loans where returned_on is null and book_id is not null group by book_id) o
where o.book_id = b.id and b.copies < o.n;
