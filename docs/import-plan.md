# Import plan: bring in any school's records, whatever form they are in

Status: **proposed, nothing here is built.** Written 14 December 2026; its facts were checked again
on 23 December 2026 against `main` at `8c045981` (after PR 98). It extends
`docs/one-shot-plan.md` §3.6.8 and §4.15.

## 1. The promise, and what makes it true

No program can read every file ever made. A damaged disk or a backup with a lost password may be beyond anyone. So the promise
is not "our reader knows every format". It is these four rules, and each is something a test can check:

1. **Nothing is turned away.** Every file is accepted and kept exactly as it came. If no reader knows it, it goes to a person
   with a next step (section 5, the ladder). It never ends at "unsupported file".
2. **Nothing is lost in silence.** Every sheet, row and column of every file ends in a named place. An import cannot be
   finished while anything is unaccounted for (section 4, the ledger).
3. **Nothing is guessed in silence.** Where a value can be read two ways, a person is asked once, and the answer is remembered.
4. **Nothing needs a programmer.** A new ERP, layout, column, date style or class name is handled by saving a recipe, which
   is data. Code changes only for a new kind of file, or for a new kind of record that Tangent itself must act on.

Rule 2 needs somewhere to put information that Tangent has no feature for. That is **Old records** (section 8): searchable,
attached to the student or staff member, and exportable. It is what makes "any kind of data" possible.

## 2. Where we are: facts checked for this plan

The engine on `main` was run against a throwaway PostgreSQL database with awkward files. The probe is not kept in the repo.

| File given to the engine | What happened | Harm |
| --- | --- | --- |
| Two columns with the same heading (`Name, Mobile` for the father, then again for the mother) | The student became "Aarav Rao Anil Rao Sunita Rao" and both phones were joined into one. The screen cannot fix it, because columns are matched by heading | Wrong data |
| A fee due of `(500)`, an accountant's way of writing a credit | Read as 500 **owed** | Wrong money |
| Classes `9th B`, `10th`, `कक्षा 9 ब` | Created as "9 THB", "10 TH" and "9 A" | Wrong classes |
| Names typed in Kruti Dev (`vkjo`) | Accepted as a student called "vkjo" | Wrong names |
| A `caste` column nobody matched | Not imported, and not kept with the batch | Lost quietly |
| A row with a two-digit year (`18/04/12`) | Left out. Only its line number and the reason are kept, not its values | Lost quietly |
| Attendance with a column per day, marks with a column per subject | Cannot be matched at all | Blocked |
| Classes as `name, grade, section`; staff without an email | Blocked: "Class" and "Email" are required | Blocked |

Reading the code and running its file reader showed:

- Only the first sheet of a workbook is read. `.xls`, HTML saved as `.xls`, tab-separated text, UTF-16, Windows-1252, JSON,
  Access and DBF files come out as garbage, with no clear message.
- A day-first date and a US date look the same when the day is 12 or less, and the engine always reads day first.
- `students.dob` and `students.class_id` are `NOT NULL`, and a guardian name is required. An old register with a missing date
  of birth therefore cannot come in at all.
- A background job is leased for 5 minutes and the lease is not renewed (`packages/db/src/queue.ts`). A long import job would
  be started a second time while the first still runs. Big imports today avoid the queue and are lost if the server restarts.
- The server runs with a 256 MB heap (`render.yaml`). A year of attendance already peaked at 289 MB of memory.
- **Closed:** erasing a past student reaches every field, uploaded file and old import batch (`apps/api/src/school/erasure.ts`).
  A new table or column that holds something about a student must say there what erasing does to it; `erase.test.ts` fails until it does.

What is good and stays: one transaction per import, exact undo, checks before writing, remembered matching, totals to compare,
the country packs, custom fields, the private file store with virus scanning, and the existing Claude connection in the Hub.

**Easy to get wrong.** (a) Files a school uploads *are* kept, in `import_uploads`; files opened directly in the
console are not. (b) Aadhaar and APAAR *are* already fields for Indian schools, through the country pack; caste, religion, PEN
and the rest are there too since PR 98. (c) A student in class `कक्षा 9 ब` is refused
with a message, not put in 9 A; it is the *classes* import that creates the wrong class. (d) Money columns do read paise.

## 3. The shape of the new engine

```
 1 Receive → 2 Open → 3 Keep → 4 Understand → 5 Match → 6 Check → 7 Import → 8 Prove
 any file    reader   every     what is in    recipe    today's   today's    ledger +
 is stored   by its   cell is   each table?   (data)    checks    write +    totals
             bytes    staged                                      undo
```

Steps 6 and 7 are today's engine: `KINDS`, `check`, `commitImport` and `undoBatch` stay. Everything new sits in front of them
and hands them clean rows. That keeps the school's rules (grants, fee logic, sibling links) in one tested place.

**Why the kinds stay in code.** Formats, layouts, names and fields must be data. What a payment *does* (it settles an invoice
and needs a receipt number) is a rule, and a rule belongs in tested code. A school's unusual data never needs a new kind: it is
a custom field or an old record.

### Where things are kept

| Table | Database | Holds |
| --- | --- | --- |
| `import_files` | school | One row per file received: its name, type found, hash, storage key, who sent it, and its state. Replaces the `content` column of `import_uploads` |
| `import_tables` | school | Each sheet, table or list found in a file: its place, headings, row count, the kind it was matched to, and the recipe used |
| `import_rows` | school | Every row as it was read (`cells` as JSON), its state, its reason, and the records it became |
| `import_links` | school | The old system's id for a record, next to Tangent's. A later file can refer to the same student by either |
| `kept_records` | school | Old records (section 8) |
| `import_recipes` | registry | Recipes shared by all schools. Structure only, never a person's data |

The bytes go to the private file store under a new file kind `import_source` (up to 300 MB, as `photo_zip` has today), not into
a database column through a 26 MB request.

## 4. The ledger: how we prove nothing was missed

Every row ends in exactly one state: **added, changed, already the same, waiting** (a person must answer something), **kept as
an old record**, or **set aside** (a named person gave a reason). Every column ends as **matched, kept as an old record,** or
**set aside**. Blank rows, repeated headings and total lines are counted too, as "not a record".

- The numbers must add up: rows read = the sum of the states. The server checks this in the same transaction that writes. If
  they do not match, nothing is written.
- A column nobody matched defaults to **kept as an old record**, never to "leave out".
- A file is finished only when nothing in it is waiting. Go-live adds a line to its readiness list: "Every file is accounted
  for".
- The school gets a one-page report per file: what came in, what was kept, what was set aside, by whom and why.
- **Totals from the old system** are compared wherever they exist: students per class, dues per fee head, collections per
  month, days present. Total lines found in the file are used as checks rather than thrown away.

## 5. Opening files: the ladder

The reader is chosen by the file's first bytes and structure, never by its extension. A file goes down the ladder until a rung
takes it.

| Rung | Takes | How |
| --- | --- | --- |
| **1. Spreadsheets and text** | `.xlsx`, `.xlsm`, `.xlsb`, `.xls` from Excel 2 onward, Excel 2003 XML, HTML tables (including those named `.xls`), `.ods`, `.numbers`, `.dbf`, Lotus, Works; CSV with comma, semicolon, tab or pipe; fixed-width text; UTF-8, UTF-16 and Windows-1252 | SheetJS Community Edition 0.20.3, which lists all of these as readable ([formats](https://docs.sheetjs.com/docs/miscellany/formats)), plus our own text reader |
| **2. Databases** | Access `.mdb` and `.accdb`, with a password if there is one | `mdb-reader` (MIT): Access 97 to 2019 ([readme](https://unpkg.com/mdb-reader/README.md)) |
| | MySQL, PostgreSQL and SQL Server script dumps (`.sql`) | Our reader takes table definitions and inserted rows as text. **The script is never run** |
| **3. Structured exports** | JSON, XML (Tally, aSc and others), MARC, vCard contacts, saved web pages (`.html`, `.mhtml`) | Any repeated element becomes a table. A list inside a record becomes a second table linked to it |
| **4. Device logs** | Attendance machine exports (`attlog.dat`, text, Excel) | Read as text or a sheet, then matched by the staff machine number |
| **5. Documents** | PDF reports with real text, Word tables | Text is placed back into rows and columns by its position on the page, then checked against the page's own totals |
| **6. Paper** | Photos and scans of registers, TCs and mark sheets, including handwriting | Section 9 |
| **7. Bundles** | `.zip` with any mix of files, also nested; folders of photos or PDFs | Each file inside starts at rung 1 |
| **8. Conversion desk** | SQL Server `.bak`, Oracle dumps, raw MySQL folders, native Tally data, `.doc`, `.rar`, password-locked Excel, anything unknown | A separate, offline machine where Tangent's team restores or converts the file. The result enters at rung 1 or 2, linked to the original |
| **9. No file at all** | An ERP that gives no export; a school with only registers | Print any ERP screen or report to PDF, or save the page (rungs 3 and 5). Otherwise typing (section 9) |

Notes on the choices:

- **SheetJS must come from its own site, not npm.** The npm copy stopped at 0.18.5, and [SheetJS says the registry is out of
  date](https://docs.sheetjs.com/docs/getting-started/installation/nodejs). A denial-of-service fix came in
  [0.20.2](https://security.snyk.io/package/npm/xlsx/0.15.3). We keep a copy in `packages/vendor`, as SheetJS recommends.
- It replaces our own `readXlsx` only if it passes the same tests within the memory limit. Otherwise ours keeps `.xlsx`, and
  SheetJS takes the rest.
- A `.xls` may be a real old workbook, an HTML page or plain text. Reading the bytes settles it.
- **Password-locked files:** the password is asked for, used once, and never stored or logged.
- **Google Sheets:** the school downloads it as Excel. Fetching links can come later, limited to Google's own address.
- **No logging in to an old ERP with the school's password, and no scraping.** It may break that vendor's terms, and it puts
  the school's password in our hands.

## 6. Understanding what is in a table

### 6.1 Layout

Schools' sheets are laid out for printing. A recipe can apply these steps, in any order. It is a closed list, so a recipe can
never run code:

| Step | Example |
| --- | --- |
| Choose sheets, or all sheets with the sheet name as a column | One sheet per class |
| Find the heading row; join headings that span two or three rows | `Father` over `Name` and `Phone` becomes "Father · Name" |
| Keep repeated headings apart by position | `Name, Mobile, Name, Mobile` |
| Fill down merged or blank cells | The class is written once for 40 students |
| Take a value from a line above a block | "Class: 9 A   Class teacher: …" |
| Drop titles, page headings, signatures and totals (they are still counted) | Printed reports |
| Turn columns into rows | One column per day, per subject or per month |
| Turn a form into a row | One student per page or per card |
| Join two tables by a key | Students and Guardians tables from a database |
| Split or combine cells | "Anil / Sunita"; "98…, 97…"; first, middle and last name |
| Split one table into several kinds | One master sheet holding students, parents, bus and fees |

### 6.2 Which column is what

Each column gets a score for each field, from four signals:

1. **Heading**: today's names, labels and aliases, plus Hindi and Gujarati headings, common short forms and small misspellings.
2. **Values**: whether they look like phones, dates, Aadhaar (with its check digit), PAN, emails, class names, genders, blood
   groups, amounts or unique numbers; how many are blank; and how many already exist among the school's students.
3. **Neighbours**: "Mobile" straight after "Father's name" is the father's.
4. **Memory**: what people confirmed for the same headings in earlier files.

A clear winner is filled in and marked as suggested. A close call is left for a person, who sees real examples from the column.
**Two signals that disagree are always a question**, such as a column headed "DOB" that holds phone numbers. The table's kind is
found the same way, so nobody has to pick "Students" first.

Claude can be asked to suggest a match when the rules are unsure (decision 2 in section 14). It gets headings and *made-up
values of the same shape* (`Aaaaa Aaa`, `99/99/9999`), never a real child's data. It can only choose from the listed steps and
fields. A person confirms. With no AI connection everything still works, with a few more questions.

### 6.3 Reading the values

- **Dates are decided for the whole column.** One `18/04/2012` proves the column is day first. If no value settles it, a
  person is asked. Also read: two-digit years (the century comes from the field, so a birth date is never in the future),
  month names, times after dates, Excel day numbers, and Hindi and Gujarati digits.
- **Amounts:** `Rs. 1500/-`, `1,20,000.50`, Indian digits. `(500)`, `-500` and `500 Cr` are credits. `Dr` and `Cr` are asked
  about once per file, because schools use them in both directions. A credit becomes an advance, never a due.
- **Classes:** a school's own names are matched to its classes like any other value ("Jr KG", "KG-1", "Play Group", "Balvatika 3",
  "XI Science A", "9th B", `ધોરણ ૯ બ`). The common patterns ship as data. A name that is not fully understood is a question; it
  never becomes a new class by itself.
- **Numbers that are really labels** stay text: admission numbers, Aadhaar, phones. A long number Excel has already rounded
  (`1.23457E+11`) is flagged as damaged. Its digits are gone, and the school must send them again.
- **Phones:** several in one cell, a missing leading digit, landlines with an STD code.
- **Blanks written as words:** `NA`, `-`, `nil`, `0`, `xxx` are blanks, confirmed once per column.

### 6.4 Hindi, Gujarati and old fonts

Older records are often typed in fonts such as Kruti Dev, DevLys or LMG Arun, where the file holds English letters that only
*look* Hindi or Gujarati.

- **Finding them:** an Excel file names the font of each cell, so that is checked first. In plain text, the odd letter patterns
  give it away.
- **Converting:** one table per font, kept as data. The person sees before and after, for real cells, and confirms per column.
- A name in Hindi or Gujarati goes to the student's local-language name. The English name is taken from the file if it is there,
  otherwise suggested by spelling it out, and always confirmed.
- Each font table needs a licence we may use, and words checked by someone who reads the language. I found converters for Kruti
  Dev and [LMG Arun](https://sourceforge.net/projects/lmg2shruti/) but have not checked their licences. Terafont and Shree-Lipi
  still need a source.

## 7. Recipes: the part that makes it scale

A recipe is a saved answer to "how is this file read": the layout steps, what each column is, and what its values mean. It
replaces the hard-coded `SOURCES` list.

- **Found by fingerprint:** the headings, sheet names and table names. A near match (one column added) is offered with the
  difference shown.
- **Three levels:** this school's, shared, and built in. Fedena and Entab become two built-in recipes, marked *not checked
  against a real file* until one arrives.
- **Sharing:** when Tangent's team finishes a file from an ERP, they can share its recipe. The next school with that ERP starts
  matched. Sharing copies structure and meanings of fixed choices only (`M` = Male). The server refuses anything that looks like
  a name, phone or ID number.
- **Versioned.** Each import records the recipe version it used, so it can be repeated and explained.
- **Columns are known by position and heading together**, never by heading alone. That fixes the repeated-heading fault.

## 8. A place for everything

Three destinations, tried in this order:

1. **A Tangent field.** Names, classes, dues, marks.
2. **A field on the record.** The country pack's standard fields (caste, religion, PEN and others), or a new field the school
   adds with one press while matching: "Keep *Bus pass no.* on every student". This must work for every main record (students,
   guardians, staff, classes, books, routes, invoices and so on), not only the few that have custom fields now. The limit of 30
   fields per record goes up, with fields grouped so a profile stays readable.
3. **Old records.** Whatever is left, or has no feature in Tangent: hostel logs, canteen cards, old health notes, results from
   2009, alumni. Each keeps its own columns, its link to the person, and its source file and line. The profile shows an "Old
   records" section to people allowed to see it. They can be searched and exported, and can be **imported properly later** if
   Tangent gains that feature, with no need to ask the school again.

### Missing importers

Importers on `main` write to 39 of the school's tables. These commonly kept records still have no importer of their own:

| Records | Note |
| --- | --- |
| Period-wise and half-day attendance | The table `period_marks` exists |
| Grade-only marks, theory and practical parts, co-scholastic grades, remarks, final results of past years | Today one score out of one maximum |
| Opening credit and advance, concessions, fines, refunds, cancelled receipts | Today dues and payments only |
| Payments with no matching invoice, or one receipt for several fees | The school can now give one receipt for many bills (PR 98), but an imported payment must still match one invoice |
| Certificates already issued, with their numbers | So numbering carries on, and a duplicate TC can be given |
| Past classes of each student, year by year | Needed for TCs; the table for class moves came with PR 98 |
| Staff attendance and punches, leave taken | Only leave balances today |
| Student documents by any known number or name, not only admission number | Extends the photo zip |
| Service book, salary structure and past payslips; a bus’s papers | New in PR 98, with no importer yet |
| Visitors, gate passes, notices, events, rooms, galleries | Old records first; own importers if schools ask |

**The guard:** a test lists every table of the school's database. Each must have an importer or a written reason not to. A new
module then cannot ship without its import being decided.

### When something needed is missing

Never invent a value, and never drop the row.

- **Staff without an email** are matched by employee number, then phone. `users.email` already allows blanks.
- **Students without a date of birth or a guardian** come in marked *incomplete*, and the office gets a list to finish. This
  needs `students.dob` to allow blanks, so every place that reads it must be checked first: certificates, birthdays, reports, the
  app and sign-in. Until then, such rows wait in the ledger.
- **Students without an admission number** are matched by class and roll number, or name and date of birth. A single exact match
  is used. Anything else is a question.
- **Things a row refers to that are not there yet** (its class, subject, fee head) are offered as "Add these 4 first".
- **Two records that may be the same person** are shown side by side. The engine never merges people by itself.

## 9. Paper, scans and handwriting

1. The pages are photographed or scanned in the admin or the app, and straightened.
2. **Claude reads the page into a table** through a new Hub capability, `reading`, beside the existing `translation` one. It
   takes PDFs of [up to 600 pages a request](https://platform.claude.com/docs/en/build-with-claude/pdf-support) and sees each
   page as an image. Every cell comes back with "sure" or "not sure".
3. **A person checks** with the picture of the row beside the typed values. Names, dates of birth, ID numbers, marks and money
   are always checked. Other cells are checked when the reader is unsure. Totals on the page are compared.
4. **With no AI, or if the school does not agree to it**, the same screen is used for typing beside the picture. ID numbers and
   money are typed twice. This is the last rung, and it always works. It only takes time.

How well handwriting in Hindi and Gujarati registers is read is **unknown**. It is measured on real pages (step 0) before anyone
is promised a speed. The page picture stays attached to the record as proof.

## 10. Safety and privacy

This is children's data, and files from strangers are the most dangerous thing a server opens.

| Risk | What we do |
| --- | --- |
| A harmful file | Virus scan before opening (it exists). Readers run in a separate process with no network, a memory and time limit, and no access to keys or the database. If it crashes, that file fails and nothing else does |
| Zip bombs, XML tricks | Today's limits stay and cover nested bundles. XML entities and outside links are off |
| Formulas, macros, SQL | Never run. Only saved values are read |
| Text in a file that tries to instruct the AI | The AI can only return choices from a fixed list or cells of a table. The server checks them and a person confirms |
| A child's data leaving Tangent | Matching uses made-up values. Reading scans does send real pages, so it is **off by default** and turned on per school with the school's written agreement, and it is logged |
| Too many people seeing files | Opening or downloading a file needs its own permission and is logged. ID numbers are masked in previews and never appear in logs |
| Wrong roles given to staff | The console's import passes no grant check today. It will use the same check as the school's own import |
| Data kept too long | Staged rows go 30 days after a file is finished. Originals go 90 days after go-live, or earlier if the school asks (both are settings). `import_batches.changes` is cleared once undo has passed |
| Erasing a child | Reaches every place: `custom`, local and split names, address parts, uploaded files and undo data (done). Staged rows, old records and page pictures join the list in `erasure.ts` when they are built |

Aadhaar: UIDAI says [a child cannot be refused admission for lack of
one](https://www.uidai.gov.in/images/news/Schools-cannot-deny-admission-for-lack-of-Aadhaar-UIDAI-Beyond-Teaching.pdf), so it is
never required. Whether a private school may keep the full number is a **question for a lawyer**; I could not settle it. The
default until then: store it encrypted and show the last four digits. India's DPDP Rules were notified on 13 November 2025, and
most duties start 18 months later, about May 2027 ([summary](https://www.mondaq.com/india/data-protection/1706890/a-closer-look-at-the-dpdp-rules-2025)).

## 11. What people see

**The school (admin, Moving in):**

1. "Send us everything you have, in any form": drop files or a folder, or take photos. No templates are needed, though they stay
   for those who like them.
2. Each file shows where it is: *received, reading, 3 questions for you, checked, in*.
3. Questions are in plain words, with real examples: "In *Category*, what does **GEN** mean?" In English, Hindi or Gujarati.
4. At the end comes the report: what came in, what was kept, what was set aside.

**Tangent's team (console, the school's Data tab):** a list of all tables found, with the order to import them worked out (years,
classes, staff, students, then the rest). Each table opens with the original on the left, the result on the right and the
questions on top. One press imports everything that is ready.

**Who presses import:** Tangent's team during moving in, as now. After go-live, the school's own staff can import into the modules
they run (marks, attendance, bank statements, books) from that module's page, with the same engine, checks and undo.

**Undo** grows from "the newest import only" to any import, unless later work depends on it. It then says what does.

**Design:** these are new screens, so they need boards approved in `design/` before they are built.

## 12. Speed and size

- Reading, staging and checking run as `job_queue` jobs in small steps that can be repeated safely. The queue needs a **lease that
  is renewed** while a job works.
- Files are read in pieces where the format allows. Old binary formats must be held in memory, so they need a size limit per
  server size.
- Target: 5,000 students, three years of attendance (about 3 million marks) and five years of receipts, in under an hour, with
  the admin still quick. **The free 512 MB server will not do this.** A separate worker with about 2 GB is needed before the first
  large school. The exact size is measured in step 0.

## 13. The work, in order

Each step is its own branch and pull request, is useful by itself, and leaves today's imports working.

| Step | What is delivered | Finished when |
| --- | --- | --- |
| **0. Learn** | Collect real files from 5 to 10 schools, with permission and names removed: at least two ERPs, one desktop program, Excel-only schools, registers in Hindi and Gujarati. Try SheetJS and `mdb-reader` on them; measure memory and handwriting | We have a private set of real files and measured numbers. They are kept outside the repository |
| **1. Stop the harm** `fix/import-wrong-reads` | Repeated headings kept apart. `(500)` no longer becomes a due. `9th B` and Hindi class names are read properly or asked about. Unclear dates ask. Unreadable formats and extra sheets say so. Unmatched columns and skipped rows are shown and kept. Erasing reaches every field (done) | Every row of the table in section 2 is a test that failed before and passes after |
| **2. Keep and count** `feat/import-ledger` | The new tables, file store, worker, renewed lease, and the ledger with its report | An import whose numbers do not add up cannot finish |
| **3. Open** `feat/import-readers` | Rungs 1 to 4 and 7 of the ladder, in a separate process | One test file per format. Broken files fail cleanly |
| **4. Match** `feat/import-recipes` | Layout steps, column scoring, value reading, recipes as data, the new console screens. `SOURCES` is deleted | A sheet per class, a column per day and two-row headings import with no code |
| **5. A place for everything** `feat/import-old-records` | Fields on every record, Old records, links to old ids, incomplete students, the table guard | Any column can be kept, and the guard passes |
| **6. Languages** `feat/import-legacy-fonts` | Old fonts, Indian digits, English spellings | Real Kruti Dev and LMG files read correctly, checked by a reader of each language |
| **7. Missing importers** one branch per module | The table in section 8 | Each has an importer, an export and a test |
| **8. Paper and PDF** `feat/import-scans` | Rungs 5 and 6, the typing screen | Measured accuracy on the real pages. The typing screen works with AI off |
| **9. Conversion desk** `feat/import-conversion-desk` | Rung 8: the offline machine and its written steps | A SQL Server backup and a locked Excel file come through |
| **10. Schools do it themselves** `feat/import-self-service` | The school's questions and report, imports after go-live, wider undo | A school office moves in from Excel alone, with Tangent only watching |

**Nothing stands in the way of step 1.** PR 98, which changed the same importer files, was merged on 16 December 2026. New
migrations here start after `0124` (school) and `0032` (registry).

**A first version worth using with a real school is steps 0 to 5.** Schools with only paper can move in before step 8 by typing
into today's sheets.

### How we know it works

- **A matrix of test files:** every format × every layout × English, Hindi and Gujarati, generated by `tools/dataset`.
- **A "nothing lost" test:** hundreds of random workbooks are made, imported and counted. Every cell must be found in a record, an
  old record or the set-aside list.
- **A round trip:** export everything from Tangent, import it into an empty school, and compare.
- **Damaged and hostile files** for each reader: cut short, huge, wrong extension, nested zips.
- **The real files from step 0**, run on Tangent's own machine before each release.
- **Every new school adds one:** whatever stumped the engine becomes a recipe and a test.

Measured for each school: share of columns matched without help, questions asked, rows set aside, and hours from files to go-live.

### The files this reaches

`packages/contracts/src/import.ts` and `fields.ts`; `packages/db/src/import/*` and `queue.ts`; new migrations for the school and
the registry; `apps/console-api/src/migration.ts`; `apps/api/src/school/` (`moving-in.ts`, `students.service.ts`,
`people.service.ts`, `setup.ts`, `photo-zip.ts`, `files.service.ts`, `year.service.ts`); `packages/integrations` (the `reading`
capability); the console's `DataTab.tsx`; the admin's `MovingInPage.tsx` and profile pages; translations in English, Hindi and
Gujarati (the console stays English); `tools/dataset`; `docs/HANDOFF.md` §15.

## 14. Decisions for the owner

| # | Question | Suggested answer |
| --- | --- | --- |
| 1 | Who presses import? | Tangent during moving in; the school's own staff after go-live |
| 2 | May AI suggest matches, using made-up values only? | Yes |
| 3 | May AI read scanned pages, which holds real children's data? | Yes, but only for a school that agrees in writing |
| 4 | Pay for a separate worker server of about 2 GB? | Yes, before the first large school |
| 5 | May a student exist without a date of birth, marked incomplete? | Yes |
| 6 | How long are the original files kept? | 90 days after go-live, or less if the school asks |
| 7 | Is paper typing part of the price, or charged by the page? | Your call |

## 15. Not known yet

- No real export from Fedena, Entab or any other ERP has been seen. Step 0 is there to fix that.
- SheetJS and `mdb-reader` are chosen from their documentation. Neither has been run here.
- How well AI reads handwritten Indian registers.
- Licences and quality of the old-font tables.
- The legal position on keeping full Aadhaar numbers.
- What some files can never give back: digits Excel has rounded, a lost backup password, a damaged disk. These are recorded in the
  ledger as *cannot be read*, with the reason, and the school is asked for another copy or the paper.
