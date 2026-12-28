# Tangent modules: audit findings and plan (India as the first country pack)

What three passes over the admin, the console and the app found, and the plan that makes every module do what a school
does, India first, without hard-coding India or any school. The plan was written on 13 December 2026, after the third pass.

**Status (27 December 2026): most of it is built and on `main`** (pull requests
[97](https://github.com/Inferno-Lab/Tangent/pull/97), [98](https://github.com/Inferno-Lab/tangent/pull/98) and
[101](https://github.com/Inferno-Lab/Tangent/pull/101)). The next section says what is built and what is left. Everything after
it is the plan as it was written: "Before" is the module as it stood on 13 December, "the branch" is
`fix/rolls-results-fee-rules` (merged), and the "Engine" and "India pack" lists are what was asked for, not what is missing.

## Where it stands

| Part | Built | Left |
| --- | --- | --- |
| §1 Packs | IN, GB, US and AE fill lists, fields, steps, certificates, registers, payroll rules and starting roles, not only values; what a school was given is recorded with its version, previewed and re-applied part by part; the guard covers `gstin`, `sac` and `udise`; `packs.test.ts` fails a feature only one country uses, unless it is on its `NATIONAL` list | One "State" board pack instead of one per state board |
| §3 Open defects | All ten fixed | |
| §4 A. Academic structure | Subjects per class with code, kind and credits; option groups with places and a window; split and combined lessons; wings | Board subject codes are typed by the school, not supplied by the pack |
| B. Standard fields | Pack fields under fixed keys, both parents, ID documents with issuer and expiry, the school's identity numbers | |
| C. Printed documents | One list of placeholders for every template; a missing value prints a blank line | Countersignature lines |
| D. Reports | The report engine, the registers, the school's own reports, and Government: UDISE+ student profile, board registration (IX/XI), list of candidates (X/XII), the GB census, US enrolment and attendance days | |
| E. One copy of each rule | `apps/api/test/one-home.test.ts` fails on a second copy (present marks, attendance %, what an invoice has paid and owes, rank, siblings) | |
| F. Board packs | Structures with parts, best of N, grace, re-exam, promotion words, areas, minimum attendance and condonation for CBSE, CISCE and State | Structures for British, Cambridge, IB and American (they set grading only) |
| G. Calendar | Weeks of the month off, half days, kinds of day without students, public holidays through the Hub (Nager.Date, Calendarific) | No holidays provider is connected by default |
| §5.1 Exams | Parts, results check, recheck and re-evaluation, report cards in bulk and per wing, admit cards, seating plans, date sheet, invigilation | |
| 2 Fees | Plans per year with a % raise, concession rules, one receipt for many bills, cheques, credit, deposits, rates per head, optional extras, stop slabs, the tax certificate, a school's own UPI ID and any amount | The planned Tally export (`fees.tally`) |
| 3 Students | Roll rules and renumbering, class history, siblings by hand, rejoining, corrections asked by families (`people.corrections`, off until Tangent turns it on) | |
| 4 Admissions | The school's own form with papers, age rules, seats by category, points and a draw, test slots, the application fee | |
| 5 Certificates | The withdrawal steps, duplicates, prepare and sign apart, starter types for IN, GB and US | |
| 6 Attendance | Registers, terms, minimum attendance and condonation | Biometric and RFID attendance (`attendance.biometric`; a check-in machine for staff is built) |
| 7 Timetable | Generation, the load limit, the arrangement register, today's cover in the app | |
| 8 Transport | Papers with expiry, the ways a child rides, the attendant and their gender | |
| 9 Library | A row per copy with its accession number, classification, lost-book charges | |
| 10 Staff | The service book, payroll with payslips, the bank file and the year's tax form | |
| 11 Homework, diary | Holiday homework, the busy-day warning, homework marks in a result part, printed diary pages | |
| 12 Notices, events, meetings | Numbered circulars (`notices.numbered`, off until Tangent turns it on), the meeting register, event results and houses | |
| 13 Visitors | What the gate must ask for, and its registers | |
| 14 Approvals, roles | Every step listed, and the starting roles each country names (IN, GB, US) | |
| 16 The app | Everything listed there; Marathi is whole | Tamil, Telugu, Kannada, Bengali, Malayalam and Punjabi |
| 17 Syllabus, progress cards, daily report, health, daycare, menu, stock, inspection folder, branches | New since this plan: [`preschool-plan.md`](preschool-plan.md) | Lesson plans, immunisation schedules, purchase orders |
| §7 Checks | Every check except the next column's | A school outside India opening every page as every role |

The planned modules and what is built only when a school asks are in [`one-shot-status.md`](one-shot-status.md); the import
engine's redesign is in [`import-plan.md`](import-plan.md).

**How to read it.** Each module section says what the module does today, what the engine must do for a school in any
country, and what the India pack and its boards supply on top. Everything in an "India pack" line is data: settings, lists,
fields, templates, reports and steps that a school gets only when its country is India (`school.country = IN`) or its board
is an Indian one. A school in another country never sees it. A school in India can change all of it.

## 1. The rule this plan keeps: engine, packs, school

Tangent is international (`docs/one-shot-plan.md` §1.7, decision D1). Every need an Indian school has is built in two
halves:

| Layer | What it holds | Who sets it | Example |
| --- | --- | --- | --- |
| **Engine** (code) | A capability every country can use, with no country, board or school in it | Tangent's code | "A subject has components, each with its own maximum and its own pass mark" |
| **Country pack** | The country's laws, IDs, tax, money, registers, government returns, holidays, starting roles and words | `COUNTRY_PACKS` (`packages/contracts/src/packs.ts`), previewed and applied in the console | India: Aadhaar and APAAR fields, GST, UPI, the TC, the UDISE+ return, the 80C fee certificate |
| **Board pack** (curriculum) | How a board assesses: components, pass rules, grading, report-card layouts, subject codes, registration files | `CURRICULA`, in the same file | CBSE 9–10: 80 theory + 20 internal, 33% in each |
| **School** | Its own changes on top of both packs | The school in the admin; Tangent in the console for its own settings | Sunrise Valley renames "Section" to "Division", adds a 6th-period Sanskrit group |

The checks that keep it that way:
- **India in code fails the build.** `tools/guard-international.mjs`, run by `packages/web-ui/src/rules.test.ts`, fails on
  ₹, INR, en-IN, Asia/Kolkata, IST, +91, GST, UPI, CBSE, UDISE or DLT anywhere outside the India pack, the Indian
  providers, the importers of Indian exports and the seed.
- **No code branches on the country.** `school.country` is read only to check phone numbers, tax numbers and
  formats against the country's own patterns. The pack decides what a country gets.
- **Every engine feature is used by at least two packs.** A feature only India's pack uses is India written as code, so
  `packages/contracts/src/packs.test.ts` fails on it; what only one country has by law is named on its `NATIONAL` list.
- **India's identifiers count too:** `gstin`, `sac` and `udise` as field names. The code uses the tax model's general names
  (`tax.numberLabel`, `tax.codeLabel`), and the India words are labels in the pack.

**What packs were on 13 December, and what they had to become.** A pack is a map of setting values in
`packages/contracts/src/packs.ts`.
- **Country packs:** IN, GB, US and AE. They set payment methods, the week, leave reasons, visitor ID types, tax, the
  address format, ID fields and the privacy notice.
- **Board packs:** CBSE, CISCE, "State", British, Cambridge, IB and American. They set only the grading scale and the
  pass mark.
- **How a pack reaches a school:** it is applied when the school is made, and the console can preview and re-apply it
  (`schools/:id/packs/preview|apply`).

Most of the plan below needs more than setting values: lists (subjects per grade, leave types, document types, concession
rules), templates (TC, report cards, fee certificate), reports (registers and returns) and steps (TC withdrawal,
condonation). So the pack becomes the versioned bundle that one-shot plan §3.2.1 already describes:
- it is applied with a preview and recorded as applied, and the school owns its copy from then on;
- re-applying a newer version shows what changes and never overwrites what the school changed.

The "State" board pack becomes one pack per state board: GSEB, MSBSHSE, KSEAB, TN, UP and the others, as each is written.

## 2. What the three passes covered

| Pass | Admin | Console | App |
| --- | --- | --- | --- |
| 1 | All 84 pages as the principal; every page of 10 staff roles; 808 popups and actions opened | Not crawled | Headless shots: parent, teacher |
| 2 | A crawler pressing every control on every page as every starting role | Not crawled | Parent, teacher, student, driver; light, dark, Hindi, Gujarati |
| 3 | No depth limit: every press followed into what it opens, popups in popups, replayed from a fresh load, as 11 roles | 51 of 74 pages the same way | By the semantics tree: six parts × student, parent, teacher, driver |

**What came back on the last run:**
- **Clean:** every admin page as every role, every app part as every role, and the console's Messaging, Technical, Data
  and Audit.
- **The rest are refusals that explain themselves:**
  - a transport route that has riders, a staff leave or a timetable slot already taken (409);
  - a translation draft with no translation provider connected (400);
  - console validation on the vault, sales, billing and integrations (400).
- **Server errors under load:** 500s from reports and console change requests seen while the machine was saturated
  answered 200 when called directly as each role.

**Not covered:**
- a real phone, and payments with a live provider;
- the admin crawled in Hindi and Gujarati (the page checks read any language: `--lang`);
- the console's 23 filtered Configuration views (the unfiltered page pressed the same controls);
- the last 12 of 113 lines of the teacher's fourth app part (the test session expired);
- presses whose effect the crawler cannot see: picking a choice, focusing a field.

## 3. The ten open defects (all fixed)

As they were found on 13 December. Everything else the passes found was fixed on the branch (§8).

1. **New exam offers every subject for any class** (Biology for Class 1): subjects are school-wide, not tied to grades.
   It is fixed by the engine's curriculum per grade (gap A), not by a filter on the dialog.
2. **Issuing a TC does not mark the student left.** The certificate can be issued only after leaving, so the office
   marks the student left first and then issues it. These are two steps, and they can disagree on the date and the
   reason. The withdrawal step (Certificates below) should do both.
3. **No "Duplicate" copy of a once-only certificate.** A TC can be issued again only after the first is revoked, which
   loses the first TC's number. The engine needs a duplicate that keeps the original number and prints "Duplicate".
4. **Fee structures have no year.** A new year's amounts overwrite last year's. The titles now move to the new year;
   the amounts do not keep their history.
5. **Placing a lesson on an overloaded teacher says nothing.** Change teacher shows "32 / 30" against the teacher's
   `max_periods_per_week` and gives the lesson anyway. A school setting should say whether the limit warns, needs a second person, or refuses.
6. **Help has no questions for teachers or drivers** (`settings_view.dart` `_faqFor` lists only parents and students).
   Teachers need marking attendance, homework and cover; drivers need the route and the riders.
7. **Marathi is offered but half done:** 1,007 of 1,812 app texts, so a Marathi family reads nearly half the app in
   English. The console lets Tangent offer a language that is not whole; it should mark one as partly translated and
   warn before offering it.
8. **The staff form hides two kept fields:** `joined_on` and `machine_id` (the attendance machine's id) are in the
   database, but no form shows them.
9. **The test school has almost no homework or diary:** 6 rows, all made by tests on one day. Every school day needs its
   share in the test school's files, like attendance, or those screens are never checked on real data.
10. **India named in the code's own words:** a comment in `EventsPage.tsx` says times are "India Standard Time" though
    they follow the school's time zone (fixed with this plan). The guard gaps are in §1.

## 4. Engine gaps under most modules

These sit under several modules at once. Each is built once in the engine; the packs fill it.

### A. The academic structure is too thin
**Before:**
- A subject is school-wide: a name, a colour and one `per_week` for every grade.
- A class's subjects are guessed from its timetable.
- Every student sits every subject of an exam.
- There are no streams and no electives.
- Add a subject asks only for a name and its periods a week; Add a class asks only for the class, grade, section and
  class teacher.

**Engine (every country):**
- **Curriculum per grade (or class).** Each subject on it carries:
  - its periods a week;
  - a code;
  - its kind, from a list the pack names;
  - its marking scheme.
- **Option groups:** "choose 1 of N", with a capacity per option, who may choose, and a choosing window. Streams are
  option groups over a set of subjects.
- **Each student's subjects** (`student_subjects`). Attendance by period, the timetable, exams, report cards,
  certificates and board files read them.
- **Split and combined lessons:** two groups of one class taught at the same period by two teachers, and students of two
  sections taught together.
- **Wings:** named groups of grades the school sets once (Primary = 1–5). A coordinator's "looks after" and the
  report-card layouts follow them from year to year.

**India pack:**
- **Subject kinds:**
  - scholastic and co-scholastic;
  - first, second and third language;
  - additional or optional;
  - internal only (Library, PE).
- **Streams for 11–12:** Science (PCM, PCB), Commerce and Humanities.
- **Option groups:** the second language (Hindi, Sanskrit, French), the third language for 6–8, and the fifth or sixth
  subject (Computer Science, Physical Education, Painting).
- **Board subject codes**, such as CBSE 041.
- **Wings:** pre-primary, primary, middle, secondary and senior secondary.

**Second user:**
- UK: GCSE options and A-level choices; key stages as wings.
- US: electives and course codes; elementary, middle and high school.

### B. Standard student and staff fields
**Before:** the custom fields come from the pack. The India pack adds Aadhaar, APAAR and passport for students, and PAN and
Aadhaar for staff, each with its format.

**Engine:**
- **Pack-defined standard fields:** fields a pack declares under fixed keys, which the school can rename, hide or make
  required, but whose keys stay. Exports, templates and returns can then rely on them.
- **Both parents as people at admission,** each with occupation, qualification and income where the school keeps them,
  not only "guardian".
- **ID documents as a list:** type, number, issued by and expiry (one-shot plan §3.3.6), not one field per ID.

**India pack:**
- PEN (the UDISE+ student id);
- mother's name and father's name;
- social category (General, SC, ST, OBC, EWS), religion and minority;
- mother tongue and nationality;
- CWSN and its type, and BPL;
- admitted under RTE;
- the previous school, its TC number and date;
- the class first admitted to;
- the caste certificate number.

**Second user:**
- UK: UPN and ULN, ethnicity, first language, SEN status and Free School Meals, which the school census needs.
- US: the state student ID, an IEP or 504 plan, and English-learner status.

### C. Printed documents cannot say enough
**Before:** certificate words take 11 placeholders.

**Engine:** one shared list of placeholders for every template (certificates, receipts, report cards, ID cards, admit
cards, letters):
- every student field, standard and custom;
- computed values:
  - attendance totals, working days and days present;
  - the month fees are paid up to, and dues;
  - values in words: a date or a number;
  - the student's subjects;
  - promotion status, and the last exam with its result;
- school fields from the pack's identity list.

A missing value prints a blank line to fill by hand; it never prints the placeholder.

**India pack:**
- **School identity fields:** affiliation number, board school code, UDISE code, and the trust or society.
- **The TC's about 25 fields:**
  - parents' names, nationality and category;
  - date of birth in figures and in words;
  - the class last studied, in figures and in words;
  - the last board exam and its result, and the subjects studied;
  - whether the student qualified for promotion;
  - dues paid up to (month), and any fee concession;
  - working days and days present;
  - NCC, scouts or games, and conduct;
  - the dates of application and issue, and the reason for leaving;
  - affiliation number and UDISE code.
- **Countersignature lines** (the DEO, in some states).

**Second user:** the UK's leaving report and reference, and a US transcript.

### D. Reports are a fixed list of nine
**Before:** `office.service.ts` holds nine reports in code.

**Engine:** a report engine.
- A report is data: its columns, filters, grouping, totals and print layout.
- A pack ships reports, and the school adds its own.
- A **Government** tab holds the returns a country files, each built from the standard fields (B).

**India pack:**
- **Money registers:**
  - a day book or daily collection register, by mode and by collector;
  - head-wise collection;
  - a concession register;
  - a cheque register;
  - defaulters with the months unpaid.
- **Student registers:**
  - a monthly attendance register (students × days, in roll order, with totals);
  - category-wise, gender-wise and age-wise strength;
  - the RTE register, the TC register, and the admission (general) register.
- **Exam registers:**
  - the tabulation (marks) register;
  - result analysis by subject, teacher and section;
  - toppers.
- **Other registers:** the library accession register, route-wise strength, and the staff attendance register.
- **Government returns:** UDISE+ and the board's registration (IX/XI) and LOC (X/XII) files.

**Second user:**
- UK: the school census, and attendance in sessions with its codes.
- US: state enrolment and attendance reports.

### E. One copy of each rule
Roll-number order and the exam result each lived in several copies that disagreed; both are fixed on the branch
(§8, Exams). **Engine:**
- each rule has one home, a SQL expression or view plus one app helper;
- a guard test fails on a second copy.

The app's two teacher sorts already moved to one natural sort. Still to find the same way: dues, attendance %, rank.

### F. Board packs set only grading
**Engine:**
- **An assessment structure per grade band:**
  - exam kinds with their weights;
  - components (theory, practical, internal), each with a maximum, which exam kinds feed it, and how (best of N,
    average, scaled to M);
- **pass rules as a list:** per component, per subject, aggregate, grace;
- **promotion rules;**
- **co-scholastic areas with their scales;**
- **report-card layouts;**
- **the minimum attendance to sit an exam;**
- **registration file layouts.**

All of it is data the school can change.

**India pack, by board:**
- **CBSE:**
  - 9–10: 80 board + 20 internal (periodic tests, notebook, subject enrichment, multiple assessment);
  - 6–8: periodic tests, half-yearly and yearly;
  - 11–12: theory + practical (70/30 or 80/20);
  - 33% in each subject, and in theory and practical apart;
  - 75% attendance to sit the board exam;
  - co-scholastic areas on a 3-point scale.
- **CISCE:** 80/20.
- **Each state board on its own terms,** for example Karnataka SSLC's 125-mark first language and GSEB's percentile rank.

**Second user:**
- GCSE and A level: coursework and exam components.
- IB: internal and external assessment.
- US: semesters with a GPA from credit hours.

### G. Calendar rules
**Before:** `calendar.weeklyOff` takes whole weekdays only.

**Engine:**
- days off by nth-weekday rule ("2nd and 4th Saturday");
- a half day on a weekday through that day's own bells;
- kinds of day (exam day, PTM, staff day) that attendance and the timetable read;
- public holidays from a holidays connection.

**India pack:**
- 2nd and 4th Saturdays off as the starter;
- the national gazetted holidays and each state's list, from a provider connected by default.

**Second user:**
- UK: INSET days and half terms.
- UAE: the Friday half day.

## 5. Module by module

### 1. Exams, results and report cards
**Before:**
- An exam covers one class or several.
- Each subject paper has a date, time, room, invigilator and a whole-number maximum, up to 12 subjects.
- Marks are entered as a mark, a grade or rubric levels.
- Results show the total, %, grade, GPA and rank, and the year's result is weighted by exam kind with best-of-N.
- Remarks come from a list; publishing locks the marks, and reopening needs a reason.
- Results include exams moved in from old systems (fixed on the branch).
- Report cards in board formats are planned.

**Engine:**
- **Papers per component,** each with its own maximum and date, and decimal marks checked end to end.
- **Results from the structure in F:**
  - component totals and the pass rules;
  - term and cumulative results by the structure's formula;
  - promotion status: promoted, promoted with grace, compartment or supplementary, detained.
- **Only the student's subjects** in marks grids, results and report cards (A).
- **Co-scholastic areas** entered per term.
- **Report-card designer per wing:** the template designer plus report-card blocks:
  - the marks table and its components;
  - co-scholastic grades;
  - attendance, height and weight;
  - remarks and promotion status.

  Report cards are made in bulk as PDFs (a `job_queue` kind) and sent to the app.
- **Marks entry by subject teacher:** classScope plus the subject. Marks then pass a verification step before publishing
  (the `marks-verify` workflow), and re-evaluation is a request.
- **Exam operations:** a date sheet across classes, admit cards, seating plans and invigilation duty.
- **Analysis reports** through D.

**India pack:**
- CBSE, CISCE and state-board structures, pass rules and promotion rules (F);
- no-detention rules (detention in V and VIII only after a re-exam);
- starter report-card layouts per board and wing, with the NEP Holistic Progress Card;
- the tabulation register;
- board registration and LOC files, with board results imported back.

**App:**
- **Families:** the report card PDF, the date sheet, the admit card, and results by component and term with the pass
  status per subject.
- **Teachers:** marks for their own subjects, by component.

### 2. Fees
**Before:**
- Fee heads, and structures by grade and category, each line with one due date, so each instalment is its own line.
- One payment against one invoice, with one receipt.
- Payment methods from the pack; a waiver by request; receipt cancellation by a second person.
- **Late fees and reminders:** the late-fee rule and reminder days, now shown truly on the fee structure page (fixed on
  the branch).
- **Tax on chosen heads;** online payment with refunds and reconciliation.
- **Transport fee:** one per route, billed once.
- **The new year:** fee titles move to the new year on their own (fixed on the branch).

**Engine:**
- **Fee plans:**
  - a structure is a head and an amount, for a grade, stream or category, under an instalment plan (a list of due dates
    and shares);
  - billing makes the invoices;
  - titles take `{ay}` and `{month}`;
  - structures are kept per academic year, and year-end copies them with an optional % increase (open defect 4).
- **Concession rules** (the planned `fees.concessions`):
  - who they cover: sibling order, category, staff ward, a list, or by hand;
  - which heads they apply to, as a % or an amount;
  - applied when billing, so an invoice shows gross, concession and net;
  - with a register.
- **One payment for several dues and siblings** on one receipt with its lines, at the desk and in the app.
- **Cheques:** with a pending-clearance state; clearing or a bounce, which reverses the payment and bills the charge to a
  head the school names.
- **Credit and advances:** an overpayment kept as credit and offered on the next bill; the previous year's dues
  carried as an opening balance.
- **Optional fees per student;** fees by stream.
- **Transport by stop slab** with the months used.
- **Admission-time fees** billed at enrolment, with a refundable deposit refunded or adjusted at leaving.
- **Tax rates per head,** with the default marking no head.
- **No dues before leaving:** fees and library today; the engine makes the list a setting.

**India pack:**
- UPI, net banking and cheque (already set);
- GST at 18% split into CGST and SGST, on the heads the school marks; core tuition stays exempt;
- RTE full exemption as a concession rule, with the state's reimbursement claim in a register;
- the registration fee, a one-time admission fee and a caution deposit as starter heads;
- **the tuition fee certificate for income tax (section 80C),** per child per financial year (April to March, the
  pack's tax year);
- the money registers in D;
- the lakh and crore grouping in exports (already keyed to the currency, not the country).

**Second user:**
- UK: Direct Debit instalments and sibling discounts.
- US: payment plans and a 1098-T-style statement where it applies.

**App:**
- pay several dues together and for siblings;
- see the instalment plan;
- a receipt with its lines;
- the pack's tax certificate (80C in India).

### 3. Students and guardians
**Before:**
- **The record:** name in parts and a second script, admission number from a series, class, roll, date of birth,
  gender, blood group, house, address in the pack's parts, fee category, guardians with their channels, and custom
  fields.
- **Life on the roll:** leaving with a reason, leave, files, app invites, and photo updates by request.
- **Roll order:** rolls sort as numbers everywhere (fixed on the branch).
- **The summary:** it now counts the view on screen (fixed on the branch).
- **Add student:** takes one guardian and none of the register fields.

**Engine:**
- standard fields and both parents (B);
- **a roll-number rule** on the class or school (alphabetical, girls first, boys first, by admission number), with
  "renumber" at year-end;
- class history: moved from 8 A to 8 B on a date;
- re-admission of a student who left;
- siblings from shared guardians, plus a manual link;
- the general (admission) register through D.

**India pack:**
- the fields in B, in the order the UDISE+ form and the TC ask for them;
- the general register in its statutory columns.

**App:** families see these fields and ask for corrections (the data-update step, one-shot plan §6.2).

### 4. Admissions
**Before:**
- an enquiry and the school's stages, with a score and documents ticked as received;
- an online form with the child, grade, date of birth and guardian;
- enrolling needs a class and a date of birth;
- the board scrolls sideways when stages outgrow the window (fixed on the branch).

**Engine:**
- the application form built in the form builder and joined to admissions;
- documents uploaded with the application and carried to the student;
- **age rules per grade:** a minimum age on a cut-off date, as a list;
- an application fee paid online;
- seats per grade with a waitlist;
- test or interaction slots with marks and a result list;
- a points-based lottery as an admission rule;
- admission categories with reserved seats;
- enrolment fills the whole student record from the application.

**India pack:**
- the NEP age rule (Class 1 at 6+ on 31 March), with each state's cut-off as a choice;
- RTE as an admission category (seats allotted by the state portal; the school records the allotment);
- Delhi nursery-style points as a starter lottery;
- birth certificate, Aadhaar, the previous TC and report card, and the caste certificate as starter document types.

**Second user:**
- UK: an admission's offer and acceptance dates.
- US: a district's age cut-off.

**App:** nothing before enrolment (a web page, as planned).

### 5. Certificates and ID cards
**Before:**
- **Certificate types:** words with placeholders, their own number series, a fee, a no-dues check, approval through
  steps, QR verification, and requests from the app.
- **Each type's two school choices** (fixed on the branch), both on by default for the TC:
  - "only for students marked as left";
  - "once per student until revoked".
- **The TC request:** it may be made while the child is still on the roll, and issued once they leave (fixed on the
  branch).
- **ID cards:** issued, with a driver's naming their job (fixed on the branch).

**Engine:**
- **A withdrawal step,** for a type marked "leaves the school": request → no dues → issue → the student marked left with
  the date and reason from the request (open defect 2).
- **Duplicate copies** that keep the original number and print "Duplicate" (open defect 3).
- **Prepare and sign as two roles:** the office prepares, and the head signs (blueprint roles).
- **The shared placeholders** from C.
- **A certificate register** through D.

**India pack starter types:**
- the TC in the board's or state's format;
- the bonafide, study and character certificates;
- the date-of-birth certificate;
- the 80C fee certificate;
- the migration certificate (the school forwards the board's).

**Second user:**
- UK: a leaver's reference.
- US: a transcript request.

### 6. Attendance
**Before:**
- daily (morning and afternoon) and period attendance, with the school's marks;
- leave from families, absence alerts, a lock after N days, persistent absence and a goal %;
- **fixed on the branch:**
  - roll numbers on the roll call, in number order;
  - period attendance offered only to people who mark it;
  - the app's figure labelled as this month's.

**Engine:**
- the monthly register through D;
- working days and days present per term and year, as placeholders (C) for the report card and the TC;
- **a minimum attendance to sit an exam:** a % and which exam kinds, with a shortage list and a condonation request
  (a workflow).

**India pack:**
- the 75% CBSE board-exam rule;
- medical condonation;
- the register in its statutory layout.

**Second user:** the UK's session-coded register (already `attendance.registers: ampm` in the GB pack), and US
average daily attendance.

**App:**
- **Families:** the totals for the term, and the condonation request.
- **Students:** see their own record. Leave is the family's (fixed on the branch).

### 7. Timetable
**Before:**
- a week, A/B weeks or a day cycle;
- periods and bells, with a day's own bells for those who edit the timetable;
- rooms and booking, cover for absent teachers, publishing, and a no-clash check;
- a names-only colleague picker for every role (fixed on the branch).

**Engine:**
- periods per subject per grade (A);
- split and combined lessons (A);
- zero period and assembly as kinds of period;
- the daily arrangement (substitution) sheet;
- the teacher-load limit as a setting: warn, ask a second person, or refuse (open defect 5);
- generation (one-shot plan §6.5).

**India pack:**
- a Saturday half day through that day's own bells;
- the arrangement register in the form schools print.

**App:** teachers see the substitutions given to them today.

### 8. Transport
**Before:**
- routes with stops and times, vehicle, driver, attendant and trips a day;
- riders, the live bus where the plan includes it, near-stop alerts, and a route fee billed once;
- **a driver's Home** says trips are not run from the app where there is no live bus (fixed on the branch).

**Engine:**
- **Documents with expiry on vehicles and staff:** a list of document types the school keeps, with reminders.
- **Riders' directions:** one-way or both, pick-up and drop at different stops.
- **Stop slabs** for the fee (Fees).
- **Route-wise strength** through D.

**India pack:** the Supreme Court and CBSE bus-safety list as starter documents:
- the vehicle's registration, fitness, permit, insurance and pollution certificates;
- the speed governor;
- the driver's licence and police verification;
- a female attendant.

**Second user:**
- UK: DBS checks and MOT.
- US: driver certification and bus inspection.

**App:** drivers get their vehicle's document reminders.

### 9. Library
**Before:**
- titles with ISBN and barcode, and copies as a count;
- item and member types;
- loans, renewals, fines with grace and a cap, and reservations from the app.

**Engine:**
- **Copies as rows,** each with an accession number from a series, a barcode, a condition, and withdrawal.
- **Classification:** DDC or the school's own.
- **The book's bibliographic details:** publisher, edition, price, language, and source (bought or donated, with the
  bill number).
- **Lost-book charges** billed to fees.
- **The accession and issue registers** through D.

**India pack:** the accession register in its usual columns.

### 10. Staff, staff attendance, leave and payroll
**Before:**
- **The record:** designation, department, manager, subjects and custom fields (PAN and Aadhaar from the pack).
- **Attendance:** check-in in a window, with a geofence.
- **Leave:** types with accrual, carry and half days, and approvals.
- **Fixed on the branch:**
  - a switched-off account is told so at sign-in;
  - the log words each field changed.
- **Open then:** `joined_on` and `machine_id` had no form (open defect 8).

**Engine:**
- **A service book:**
  - qualifications, joining and confirmation;
  - pay scale and increments, and transfers;
  - documents (with expiry, from Transport).
- **Payroll** (one-shot plan §6.12):
  - salary heads;
  - statutory deductions as data: rates, ceilings and slabs in the pack, never in code;
  - the salary slip, an annual tax form and a bank file.
- **The staff attendance register** through D.

**India pack:**
- B.Ed and CTET/TET as qualification types;
- maternity (26 weeks), CCL, duty leave and compensatory off as starter leave types;
- EPF, ESI, professional tax by state and TDS, with Form 16.

**Second user:**
- UK: PAYE, National Insurance and pensions, with the P60.
- US: federal and state withholding, with the W-2.

**App:** teachers see their own service record.

### 11. Homework and class diary
**Before:**
- homework by class and subject, with attachments, marks, online hand-in, grading and returns;
- the diary by kind, with a remark for one child and acknowledgements.

**Engine:**
- **holiday homework** as one set per class for a break;
- **subject-teacher scope:** classScope plus the subjects a teacher teaches (A);
- **a homework calendar per class,** warning when two tests or heavy work land on one day;
- **marks that feed exam components,** such as notebook and portfolio marks (F);
- **the diary's printed pages:** the almanac, the rules, and the leave and late record.

**India pack:** CBSE notebook and subject-enrichment marks wired to the 9–10 internal component.

**Test school:** add every school day's homework and diary entries (open defect 9).

### 12. Notices, messages, events, gallery, forms, meetings
**Before:**
- **Close to complete.**
- **Messages:**
  - they name the school's own app;
  - they are titled for the reader;
  - they are read in the reader's language.

  All three were fixed on the branch.
- **Forms:** the head can read forms (`forms.read`, fixed on the branch).

**Engine:**
- **numbered circulars** from a series ("Circular No. 45/2026-27" is the series' format, not code);
- **a PTM attendance register;**
- **events with houses,** and participants and winners carried to certificates.

**India pack:** SMS through DLT-registered templates and WhatsApp templates (both are Hub providers).

### 13. Visitors, gate pass and pick-up
**Before:**
- complete for the desk's day;
- authorised pick-up people with photos;
- the gate pass offered only to families (fixed on the branch).

**Engine:**
- a visitors' register through D;
- a photo and an ID as settings that can be required.

**India pack:**
- CBSE's safety-audit visitor rules (ID and photo required) as the starter;
- POCSO-minded pick-up rules (only the authorised, with photos) on by default.

### 14. Approvals and roles
**Before:**
- the steps engine covers leave, waivers, notices, admissions, photos, cancelled receipts, gate passes, certificates and
  invited visitors;
- **fixed on the branch:**
  - each decision carries its step;
  - a stale screen reloads;
  - Approve says Approve.

**Engine:** new steps as `DEFAULT_WORKFLOWS` entries:
- TC withdrawal;
- fee concessions;
- attendance condonation;
- marks verification;
- re-evaluation;
- the data-update request.

**India pack: the starting roles** in the blueprint:
- Principal and Vice Principal;
- Office Superintendent (prepares certificates, keeps registers);
- Accountant;
- Exam In-charge;
- Class Teacher and Subject Teacher;
- a Coordinator per wing;
- Librarian;
- Transport In-charge;
- Receptionist;
- PET;
- Counsellor;
- Nurse.

**Second user:**
- UK: the head teacher, the SENCo, a head of year and the bursar.
- US: the principal, a counselor and the registrar.

### 15. Year, school profile, reports, moving in
**School profile:**
- **Engine:** identity fields from the pack, the management body, recognition dates, and the head's signature image for
  documents.
- **India pack:** board and affiliation number, the board school code, the UDISE code, and the trust or society.

**Year:**
- the calendar rules (G);
- year-end:
  - renumbers rolls;
  - carries fee structures with an increase;
  - promotes by the promotion rules (pass, compartment, detained) instead of moving everyone up.
- **Already fixed on the branch:** fee titles move to the new year.

**Reports:** D. **Moving in:** importers for the standard fields (B) and student subjects (A), through the one import
engine.

### 16. The app, every role
**Fixed on the branch:**
- a student's and a driver's Home;
- a student's wording;
- Help per role, for families;
- the staff privacy notice;
- screen-reader names (35 controls);
- reloads that kept going after a screen closed.

**To build (all built since, but the languages after Marathi):**
- **Parents and students:**
  - report cards, the date sheet and the admit card;
  - paying several dues at once, and the pack's fee certificate;
  - their subjects and electives, chosen in the school's window;
  - corrections to their data;
  - the TC withdrawal request;
  - term attendance totals and condonation.
- **Teachers:**
  - marks by component for their own subjects;
  - remarks and co-scholastic grades;
  - today's substitutions;
  - homework scoped to their subjects;
  - their service record.
- **Drivers:** the vehicle's document reminders.
- **Help:** questions for teachers and drivers (open defect 6).
- **Languages:**
  - **India pack:** finish Marathi (open defect 7), then Tamil, Telugu, Kannada, Bengali, Malayalam and Punjabi, one at
    a time.
  - **Other packs:** each pack's own languages: the US offers Spanish, and the UAE offers Arabic.

## 6. Order of work

The order it was built in; what is left is in "Where it stands".

1. **Open defects 2, 3, 5, 6, 7, 8, 9, 10** and the guard gaps (§1). Each is small and stands alone.
2. **The pack model** (§1). Packs become versioned bundles of lists, templates, reports and steps, with preview and
   apply. Nothing below can be shipped as India-only data until this exists.
3. **Academic structure (A)** and **assessment structure (F).** These fix open defect 1 and unblock Exams, Timetable and
   Homework.
4. **Standard fields (B), placeholders (C) and the report engine (D).** These unblock Certificates, the registers and
   the Government tab.
5. **Fees:** years, plans, concessions, multi-due payment and cheques. This fixes open defect 4.
6. **Calendar rules (G), Attendance eligibility, Transport documents, Library copies, Admissions rules.**
7. **Staff service book and payroll** (one-shot plan §6.12).
8. **The India pack written in full** on the above, with CBSE and CISCE, then each state board. The GB, US and AE
   packs get each feature's second user in the same change.

## 7. Checks added as each part landed

All are in place except opening every page as every role on a school outside India.

- **The international guard,** widened to `gstin`, `sac` and `udise` identifiers (§1).
- **A pack-coverage test:** every engine feature a pack fills is filled by at least two packs, or the build fails.
- **A rule-copy guard** (E) for each rule moved to one home.
- **A test per pack:** a new school with that pack opens every page as every role, with no India value showing on a
  non-India school, and no blank where a pack value is expected.
- **The language check:** an offered language must be whole, or the console must mark it as partial.

## 8. Fixed during the audit (branch `fix/rolls-results-fee-rules`, 65 commits, merged)

**Exams, rolls and attendance:**
- roll numbers sorted as numbers everywhere;
- results include imported published exams (0 of 48 before);
- roll numbers on the roll call;
- period attendance offered only to people who mark it.

**Fees:**
- the Rules card shows the late-fee rule and reminders the server applies;
- fee titles move to the new year.

**Certificates:**
- a TC only after leaving, and once per student;
- the request can be made while the student is on the roll.

**Approvals and stale screens:**
- Approve says Approve;
- a refused change (404/409) reloads the screen in admin, console and app;
- each decision carries its step;
- a missing or in-use record answers 404/409, not 500;
- a removed record's sheet no longer fetches it again.

**Roles:**
- `forms.read` for the head;
- no closed page drawn when leaving it;
- Bells offered only to editors;
- a names-only colleague picker;
- the roll-call widget dialog fixed.

**App, per role:**
- **Students:**
  - Home was blank, and parents' Home would have been in any school without fees;
  - leave is now left to the family;
  - wording of their own, Help per role, and no fees tile.
- **Drivers:**
  - Home without a live bus;
  - the ID card;
  - the search hint and where notices arrive.
- **Staff:** a privacy notice of their own.
- **Young students:** consent and data requests left to the family.
- **Everyone:**
  - Add to calendar waits for the week;
  - Back buttons only where there is somewhere to go;
  - profile figures no longer cut off;
  - the attendance tile labelled as this month's.

**Words:**
- messages name the school's app (21 templates and the invites);
- reader-facing titles;
- dates day first (9 places);
- pages found by their English names in Hindi and Gujarati;
- a language save no longer reloads everything (33→23, 49→23 requests).

**Screen readers:**
- 35 controls named on the button;
- glass buttons read their words;
- the profile capsule.

**App reliability:**
- closed screens' watches end;
- no layout error at sign-in;
- the layout is redone only on a role change;
- Reduce motion no longer throws;
- search loads in parallel.

**Admin and console:**
- the dock fits its labels;
- the Admissions board keeps its columns;
- the calendar arrows and title;
- the students summary;
- "Room Room";
- failed downloads and error toasts;
- the staff log's "[object Object]";
- the switched-off account message;
- the console app-roles rows and Health on a phone;
- unchanged blueprint saves keep their version.

**Tests and tools:**
- screens tests as all four roles;
- two flaky app tests fixed;
- the test student invited once;
- fresh family sessions;
- the shoot tool for drivers and students;
- the app crawler;
- a reset that spares a sibling checkout;
- the database backup test's time.

**Not bugs, re-checked:**
- "Concessions apply" does act on waivers;
- exam kinds exist by default;
- the 500s under load answer 200 alone;
- refusals that explain themselves.
