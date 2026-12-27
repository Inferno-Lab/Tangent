# Move a school to another cell or region

A cell is a set of schools on one database server and one deploy target, in one region. Move a school when a cell is
full, when a server is retired, or when the school's contract keeps its data in a region.

1. **Check the target.** Console → Cells: the target accepts schools and has room. If the school's contract says its data
   stays in a region (school → Details → "The school's data stays in"), the target must be in that region; the console
   refuses a move elsewhere.
2. **Agree a time** with the school: a move between servers closes the school for a few minutes. Its admin and app say it is moving and is back in a few minutes.
3. Console → Cells → the school → **Move** → the cell. A second person approves.
4. The console takes a backup ("before moving"), copies the data to a new database on the target, checks every table's
   row count against the old one, then switches the school. Cells on the same server only change the record.
   If anything fails before the switch, the school opens again where it was and the copy is removed.
5. **After:** open the school's admin and app; the action's summary names the new database. The old database is **removed**
   once the school has switched: what was in it is in the backup the move took ([restore-a-school.md](restore-a-school.md)),
   and going back is a second move.
