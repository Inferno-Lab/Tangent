# Tangent for Indian schools: module audit and plan

Crawled 84 admin pages as the principal and every page of 10 staff roles (808 popups and actions opened, no error text
found); app screens shot for parents and teachers. **Fixed on branch `fix/rolls-results-fee-rules` (not pushed):**
bugs 1, 2, 3, 4 (the titles) and 5 below, plus the roll call showing roll numbers, the phone dock cutting labels
("Attendanc") and the approve button reading "Review" (देखें, જુઓ in Hindi and Gujarati) while it approved at once.

**Second pass (every admin page as every role with a crawler that presses every control, and the app for parents,
teachers, students and drivers in light, dark, Hindi and Gujarati). Also fixed on the branch:**
- A TC is asked for while the child is still on the roll (the family's application) and issued only once they are
  marked as left; once per student.
- Leaving a page someone's role does not include drew it for a moment and asked the server for its data (a 403);
  `check-roles` now presses Go to the dashboard on every closed page and fails on any request.
- Every message named "the Tangent app"; a school's app is built under its own name. Messages now say `{app}`, and the
  invites say the school has its own app. A contracts test fails on a template that names Tangent.
- A student below the age of consent could withdraw the family's consent (filing an erasure request) and ask for data
  requests; the server refuses and the app says their family decides.
- The app spoke to a student as to a parent ("This child does not use the school bus"); student wording sits beside
  the family's as `key_me`. Help listed a parent's questions (fees, switching children) to teachers and drivers.
- Staff read the family privacy notice; the driver's search hint was the family's; dates in nine places were US
  ordered ("Dec 11, 2026"; a design rule now fails on a date skeleton); the profile's "Attendance 100%" was this
  month's; a page could not be found by its English name in Hindi or Gujarati.
- **A student's Home was blank** ("This isn't part of your account"): it asked for fees, which a student is refused.
  A school without the fees module would have blanked every parent's Home the same way. The app's tests had no
  student, so the test school now has students on its app, and the screens smoke test opens every screen as a
  parent, teacher, student and driver and fails on any refused screen.
- **A driver's Home was a dead end** where the school has no live bus ("paused"); it now says trips are not run from
  the app there. The driver's ID card read " teacher" with an empty subject.
- A student was offered New request on Leave, and Explain on an absence, which the server refuses (a child's leave is
  the family's); More read "Tell the school will be away".
- Period-wise attendance offered Save period to a principal, who reads attendance but does not mark it (403).
- Forms had no read permission, so the head could not see the school's forms (`forms.read` added, kept from making
  them).
- **Picking a colleague was refused to most roles**: a teacher's or room's week, placing a lesson, a meeting's teachers
  and a report sent regularly listed colleagues from the full staff record (`staff.read`), so a teacher, a coordinator
  and an accountant saw an empty list (403). Everyone on the staff now picks from names only (`/v1/staff/names`, no
  contacts), and a teacher picker lists only those who teach by the school's records (a subject, a lesson or a class),
  no longer drivers and the accountant.
- The dashboard's widget dialog showed the roll-call classes only after some other change, and a ticked class showed
  no tick; it offered the office, whose board has no roll-call, a choice that changed nothing.
- The console's Configuration left a driver's tile mostly empty beside a parent's, and Health gave an error's message
  90px on a phone.

**Third pass (a crawler with no depth limit: every control on every admin page as 11 roles, each press followed into
whatever it opens, popups inside popups, replayed from a fresh load; the console the same way; the app by its semantics
tree as a parent, teacher, student and driver). Also fixed on the branch, each with a check that fails the build:**
- **A screen left stale after a refused change**: approving a request a colleague had just decided said so in a toast
  but kept the row and its live button until a reload; the same for anything removed or taken first, in admin, console
  and the app. A change answered 404 or 409 now reloads what is on screen (the shared HTTP client; the app's session bus).
- **A two-step approval could be decided on a step the person never saw** (step 1 pressed after a colleague took it went
  through as step 2). Every decision carries the step shown; the server refuses one that moved on.
- **A press on something removed answered a server error** (acknowledging a notice taken down: a foreign key, 500). The
  API answers not found, still in use, or already there, in the reader's language.
- **Screen readers**: 35 app controls were named outside their button, so the button itself had no name (Search's close)
  or, where the name spoke for the child, no tap at all (a notice, a notification, a gallery button, Call driver: heard,
  not pressable). Pressable carries its own name and state; two design rules fail either shape.
- **Every sign-in and restart** raised a "rebuilt during build" error (the dock laid out mid-build); with Reduce motion,
  Help's answers and every field's problem line threw a layout error. Search for a teacher of many classes waited for
  two calls per class in turn; it loads side by side.
- The calendar's month arrows looked usable at the edge of the allowed range and did nothing.
- **Every closed app screen kept reloading**: a controller's watch on the session and the active child outlived its
  screen, so each write reloaded every screen ever opened (and toasted their failures); the driver's screen loaded twice.
- **Counts and words**: Students' "in view" counted the whole roll under any view (840 over the 8 who left); a family's
  invite and notifications were headed with the school's name for the message ("Invite a student to the app"); a room's
  week read "Room Room 8A"; Home's profile button said "Manoj, . Open profile." before the class was known.
- **Controls offered with nothing behind them**: the Bells tab offered the principal a day's own times that the server
  refused (needs `timetable.edit`); the app's Download report card showed with no report card; the gate pass's Add pressed
  into nothing with every child unticked.
- **Removed, then fetched again**: after Yes, remove, an exam's or homework's sheet fades out still mounted while the page
  refreshes, and asked the server for the record just removed (404s). A removed record's sheet now keeps what it shows.
- **A switched-off account**: a staff member the school switched off, with the right password or PIN, was told "No account
  here uses this email"; it now says the school switched the account off and to ask the office (a wrong secret still
  tells nothing).
- **Layout**: Admissions with five stages squeezed each column to 126px at 1440 (names over ten lines); a board now keeps
  220px columns and scrolls sideways past what fits.
- **The log**: a staff edit wrote "custom: [object Object]"; the log now words each field changed.
- **Add to calendar** (app timetable): pressed by a parent while the week loaded, it sent no class ("Say which class.");
  it now shows once there is a week to add.
- **Reloads nobody asked for** (app): saving the person's language (every start, every resume, every switch) reloaded
  every open screen; a start now makes 23 requests instead of 33, a language switch 23 instead of 49.
- **Buttons a screen reader could not name** (app): a glass button with words on it (Notifications' Mark all as read,
  Leave's New leave, Results' exam picker) was announced as just "button"; its words are now its name.
- **Console blueprints**: a step switched and switched back, then saved, made a new version identical to the last; an
  unchanged recipe now stays at its version and Save shows only for a real change.
- **A local reset stopped a sibling checkout** (`tools/dev-reset.sh` matched the folder's name, so `Tangent-console`'s
  server and database went with it: 14 processes); it now matches this checkout's own path.

**What the third pass covered and what came back.** Admin: all 84 pages as the principal and every page each of the
other starting roles opens; pages that failed only while the machine was saturated were crawled again alone and came
back clean, and every report the logs showed answering 500 answers 200 when called directly as each role. Console: 51
of its 74 pages; the 23 left are the Configuration page filtered to one group, whose every control the unfiltered page
pressed. App: six parts each as a student, a parent, a teacher and a driver, every part clean on its last run. What is
left are refusals that say why (a route with riders, a slot already taken, a translation with no provider connected) and
presses the crawler cannot see change (picking a choice, focusing a field). Not covered: a real phone, payments with a
live provider, the admin in Hindi and Gujarati by crawl (the page checks read both).

## Bugs found while auditing (fix first)

1. **[FIXED]** **Roll numbers sort as text** everywhere a list is in roll order: 1, 10, 11 … 19, 2, 20. `students.roll_no` is text and
   every query says `order by s.roll_no` (attendance roll call, marks grid, class lists, certificates, letters). The app
   copies it twice (`teacher_controller.dart:212`, `:560`, string `compareTo`) while `roster_controller.dart:22` sorts by
   number: three copies of one sort that disagree. Seen on the admin roll call (Ahana, roll 2, after roll 19) and the
   marks grid.
2. **[FIXED]** **Exam results report shows "0 published exams"** while 48 exams are published. Reports, the student record's results
   and the app's results trend read `exam_results`, a copy written only by `publishExam`; the import marks exams
   published without writing it (`packages/db/src/import/kinds.ts:714`). Two sources of truth for one result.
3. **[FIXED]** **A leaving certificate (TC) is not tied to leaving**: it could be issued for a student still on the roll
   (left-on defaults to today), any number of times, and the office could not find a student who had left to ask for
   one. Each certificate type now has two school choices, on by default for the TC: only for students marked as left
   (with `{leavingReason}` and `{transferTo}` placeholders) and once per student until revoked; checked when asked and
   when approved. Still open: issuing the TC does not itself mark the student left, and there is no "Duplicate" copy
   (Certificates below).
4. **[FIXED: titles] Fee titles carry the year** ("Tuition Q1 2026-27"); year-end moved due dates a year on but kept the
   titles, so next year's invoices said last year. Starting a year now moves the year in each title, in the form the
   school wrote it. **Still open:** fee structures have no year of their own, so last year's are overwritten (Fees below).

5. **[FIXED]** **The fee structure page shows the wrong rules:**
   - `FeeStructure.tsx` `Rules()` reads `fees.lateFeePct` and `fees.remindDaysBefore`;
   - the server charges by `fees.lateRule` (`fees.service.ts:274`) and reminds by `fees.reminderDays` (`:248`);
   - so the page can say "Late fine: None" while fines are charged;
   - it also says "Tangent sets these, ask Tangent", but both are the school's own settings (Fees → Settings).
6. **[NOT A BUG, re-checked]** The "Concessions apply" mark on a fee head does act: an approved fee waiver comes off the
   student's first unpaid fee of a head that takes concessions (`approvals.service.ts`). What is missing is standing
   concession rules (Fees below).
7. **[NOT A BUG, re-checked]** "Kind of exam" offering only "None": exam kinds exist by default (Unit test, Term,
   Final); the empty list seen was a crawl timing artefact.
8. **New exam offers every subject of the school for any class** (Biology for Class 1), because subjects are not tied to
   grades (cross-cutting A).

## Cross-cutting gaps (the cause behind most module gaps)

These sit under several modules at once. Fixing them once, as data the school or a board pack sets, is what keeps the
module work from hardcoding any school.

### A. The academic structure is too thin
Today a subject is school-wide (`subjects`: name, colour, one `per_week` for every grade). A class's subjects are guessed
from its timetable slots. Every student of a class sits every subject of an exam. There is no stream and no elective.

An Indian school needs, as its own data:
- **Curriculum per grade (or class):** which subjects grade 3 studies (EVS) and which grade 9 studies (Science).
  Each subject in that list carries:
  - its periods a week;
  - its subject code (a board's, like CBSE 041, or the school's own);
  - its kind: scholastic, co-scholastic, language (first, second or third), additional or optional, or
    internal-only (Library, PE);
  - its marking scheme.
- **Streams and subject groups for classes 11–12, and option groups wherever there is a choice:**
  - streams: Science PCM, Science PCB, Commerce, Humanities;
  - option groups: a second language (Hindi, Sanskrit, French), a third language for 6–8, a fifth or sixth subject
    (Computer Science, Physical Education, Painting).
  - Each group has its rules (choose 1 of N), a capacity per option, and who is allowed to choose.
- **Each student's subjects** (`student_subjects`): what attendance per period, the timetable, exams, report cards,
  certificates and board registrations all read.
- **Split and combined lessons in the timetable:** 11 A's Biology and Computer Science groups taught at the same period by
  two teachers; two sections' Sanskrit students taught together.

Seen in the crawl: **Add a subject** takes only a name and periods a week; **Add a class** only class, grade,
section and class teacher (no stream, room or seat limit).

### B. The student register lacks the fields Indian returns and certificates need
The India pack adds Aadhaar, APAAR and passport as the school's own fields. UDISE+, board registration (LOC) and the
transfer certificate need more, under stable keys every export and template can name:
- PEN (UDISE+ student id);
- mother's name and father's name as separate fields, not only "guardian";
- social category (General, SC, ST, OBC, EWS), religion, minority;
- mother tongue, nationality;
- CWSN (and its type), BPL;
- admitted under RTE (25% seats);
- previous school, its TC number and date;
- class first admitted to;
- caste certificate number.

These become **pack-defined standard fields**: the school can rename them, hide them or make them required, but their
keys are fixed, so exports can rely on them.

### C. Printed documents cannot say enough
Certificate words take 11 placeholders. A CBSE or state TC needs about 25:
- parents' names, nationality, category;
- date of birth in words;
- class last studied, in words;
- the last board exam and its result;
- subjects studied;
- whether the student qualified for promotion;
- dues paid up to (month);
- fee concession;
- working days and days present;
- NCC, scouts or games;
- conduct;
- dates of application and issue;
- reason for leaving;
- the school's affiliation number and UDISE code.

**Every template** (certificates, receipts, report cards, ID cards, admit cards, letters) should draw on one shared list
of placeholders:
- every student field, the pack fields included, and every custom field;
- computed values: attendance totals, the month fees are paid up to, values in words, the student's subjects;
- school fields: affiliation number, school code, UDISE code, board.

### D. Reports are a fixed list of nine
`office.service.ts` holds nine reports in code. An Indian school's registers and returns are missing:
- for the money side: a day book or daily collection register (by mode and by collector), head-wise collection,
  a concession register, a cheque register;
- for students: a monthly attendance register (students × days, in roll order), category-wise and gender-wise strength,
  age-wise strength, an RTE register, a TC register, the admission (general) register;
- for exams: a tabulation (marks) register, result analysis by subject, teacher and section, toppers;
- for the library: an accession register;
- for transport: route-wise strength;
- for staff: a staff attendance register.

What fixes this:
- **a report engine:** a definition of columns, filters, grouping and totals, as data;
- India's statutory registers shipped as **pack reports**;
- a **"Government" tab** that builds UDISE+ and board files from B.

### E. One copy of each rule
Roll-number order (bug 1) and the exam result (bug 2) each live in several copies that disagree. Each rule needs one home
(a SQL expression or view, plus one app helper) and a guard test that fails on a second copy.

### F. Board packs set only grading
`packs.ts` CBSE, ICSE and State set a grading scale and a pass mark. A board pack should also carry:
- exam kinds and weights per grade band (CBSE 9–10: 80 board + 20 internal; 6–8: periodic tests, half-yearly, yearly);
- component structures (theory, practical, internal);
- pass rules (33% per subject, and in theory and practical apart);
- co-scholastic areas and their 3-point scales;
- report card layouts per grade band;
- the TC format;
- subject codes;
- the minimum attendance to sit the board exam (75%);
- registration (LOC) file layouts.

All of it is data the school can change. State boards differ (Karnataka SSLC's 125-mark first language, GSEB's
percentile rank), so the state pack is one per state board, not a single "State".

## Module by module

Each module: what it does today (seen on screen and in the code), what an Indian school's journey needs that it cannot
do, the plan (as settings, lists, templates and steps, never code written for one school), and the app's side.

### 1. Exams, results and report cards
**Today:**
- An exam belongs to one class, or several classes at once. Each subject has a date, time, room, invigilator and a
  whole-number maximum, up to 12 subjects.
- Marks are entered as a mark, a grade or rubric levels.
- Results show total, %, grade, GPA and rank (class or year). The year result is weighted by exam kind, with best-of-N.
- Remarks come from a list. Publishing locks marks; reopening needs a reason.
- The board packs set the grading scale only. Report cards in board formats and the NEP HPC are marked *planned*.

**What an Indian school cannot do yet:**
- **Components of a subject:** CBSE 9–10 is 80 theory + 20 internal assessment (periodic tests, notebook, subject
  enrichment, multiple assessment), XI–XII theory + practical (70/30, 80/20), and ICSE 80/20. Today a subject has one
  maximum.
- **Pass rules per subject:** 33% in each subject, and in theory and practical apart. Today there is one overall pass %.
  The rules also need to cover grace marks, compartment or supplementary candidates, and the no-detention rules
  (detention in V and VIII after a re-exam).
- **Students who do not take a subject:** electives, a second language, 11–12 streams. Today every student is listed for
  every subject (cross-cutting A).
- **Term structure:**
  - Term 1 and Term 2 results;
  - a cumulative result with the school's formula (CBSE 6–8: PT + notebook + subject enrichment + half-yearly/yearly);
  - promotion: promoted, promoted with grace, compartment, detained.
- **Co-scholastic areas and discipline:** work education, art, health and PE on A/B/C. These are needed on the report
  card.
- **Report cards:**
  - layouts per grade band, with attendance (working days / present), height and weight, and co-scholastic grades;
  - the class teacher's and principal's remarks;
  - issued in bulk as PDFs and in the app.
- **Exam operations:** date sheet across classes, admit cards / hall tickets, seating plan, invigilation duty roster.
- **Marks entry by subject teacher:** per subject, a teacher enters only their own subjects; marks are verified and
  moderated before publishing.
- **Result analysis:**
  - subject-wise, section-wise and teacher-wise;
  - toppers and the merit list;
  - the tabulation register (marks register) for the school's records.
- **Board work:** board registration (IX/XI) and LOC (X/XII) files from student data and subjects; the board's results
  imported back.
- **Decimal marks** (37.5): the maximum is a whole number today, and decimal scores need checking end to end.

**Plan (all as data):**
- **Assessment structure per grade band:**
  - components per subject (name, maximum, which exam kinds feed it, and how: best of N, average, scaled to M);
  - pass rules as a list (per component, per subject, aggregate);
  - promotion rules;
  - all shipped in the CBSE, CISCE and each state board pack.
- **Exam papers per component** (theory and practical as separate papers with their own maximums and dates).
- **Subject lists per student** from cross-cutting A, so marks grids, results and report cards list only the student's
  subjects.
- **Co-scholastic areas** as a list with their scales, entered per term.
- **Report card designer per grade band** (the existing template designer, plus report-card blocks: marks table,
  components, co-scholastic, attendance, remarks, promotion status). Board starter layouts come in the pack. Bulk PDF
  generation runs as a job.
- **Date sheet, admit card template, seating and invigilation**, as plan §6.6 says.
- **Marks entry:** permission per subject teacher (classScope plus the subject), then a verification step
  (workflow `marks-verify`).
- **Reports** from cross-cutting D: tabulation register, analysis, toppers. Board files go under the Government tab.
- **Fix bug 2:** results are computed from marks in one place, or the copy is written by every path that publishes.

**App:**
- families: the report card PDF, the date sheet and the admit card;
- results per component and per term, with the pass status per subject;
- teachers: marks for their own subjects, with the components.

### 2. Fees
**Today:**
- Fee heads, and fee structures by grade (and category) with one due date per line, so each instalment is its own line.
- Invoices, and a payment against one invoice with one receipt.
- Payment methods; a waiver by request; receipt cancellation by a second person.
- Late fines, reminders, tax on chosen heads, online payment with refunds and reconciliation, and transport billed
  per route.
- Standing concession rules are *planned*; today the "Concessions apply" mark on a head only says where an approved
  one-off waiver may come off.

**What an Indian school cannot do yet:**
- **One payment for several dues, and for siblings, on one receipt** with the fee-head break-up. Today it is one invoice
  per payment, at the desk and in the app.
- **Instalment plans:** monthly, quarterly, half-yearly or yearly, chosen per school, or per family where the school
  allows. Today a quarterly tuition is 4 hand-made lines per grade; monthly would be 12 per grade.
- **Standing concessions:** sibling, staff ward, RTE (full exemption, with reimbursement claimed from the state), merit,
  management. Each has a % or an amount per head, applied when billing, with its register.
- **Cheques:** bank, number and date; post-dated cheques; clearing and bounce. A bounce reverses the receipt and adds the
  bounce charge.
- **Advance payments and credit balance;** the previous year's dues carried as an opening balance with their own head.
- **Fees by stream** (11–12 Science vs Commerce), **optional fees per student** (lab, activity, hostel), and **transport by
  stop or distance slab** with months used. Today transport is one fee per route, billed once.
- **Admission-time fees:** registration, admission (one-time), caution deposit (refundable at TC).
- **Fee year:** structures kept per academic year, with a year-on-year increase. Today there is no year, and titles carry
  the year (bug 4).
- **Registers:**
  - a day book by mode and collector, and head-wise collection;
  - a defaulters list by class, with the months unpaid;
  - a concession register;
  - the **tuition fee certificate** families need for income tax (Section 80C), per child per financial year.
- **No dues:** before a TC; partly there (certificates check fees and library).
- **Tax:** core tuition is GST-exempt. The India pack's 18% applies only to the heads the school marks, which is right;
  but the rate should be per head (some heads 5% or 12%), and the default should mark no head.

**Plan:**
- **Fee plans:** a structure = head + amount + grade/stream/category + an instalment plan (a list of due dates and
  shares). Billing makes the invoices. Titles take `{ay}` and `{month}` tokens. Structures are per academic year;
  year-end copies them with an optional % increase.
- **Concession rules** (the planned `fees.concessions`):
  - a list of rules: who (sibling order, category, staff ward, RTE, by hand), which heads, % or amount;
  - applied when billing, with the invoice showing gross, concession and net;
  - a register report.
- **Collect:**
  - pick several dues across the family's children → one payment → one receipt with lines; the app does the same
    (one order for several invoices);
  - cheque details with a pending-clearance state, clear or bounce;
  - a bounce reverses the payment and bills the charge (a fee head the school names).
- **Credit balance and advance:** an overpayment is kept as credit and offered on the next bill.
- **Transport fee** from the stop's slab (a list of slabs on Transport → Settings), billed with the instalment plan, from
  the month the student joins the route.
- **Admission fees** billed at enrolment from the admission stage's settings. The caution deposit is refunded or
  adjusted at leaving.
- **Reports** (cross-cutting D) and the 80C certificate as a template.

**App:**
- pay several dues together, and for siblings;
- see the instalment plan;
- the receipt with its lines;
- the tuition fee certificate PDF.

### 3. Students and guardians
**Today:**
- name (given and family, second script), admission number from a series, class, roll, DOB, gender, blood group, house,
  address in parts, fee category;
- guardians with relation, language, channels, collect/messages/bills;
- custom fields (the India pack adds Aadhaar, APAAR, passport);
- leaving with a reason; leave; files; family invites and app accounts; photo updates by request.

**Seen on screen:** Add student takes one guardian (a second is added afterwards) and none of the register fields
(category, religion, mother tongue…).

**What an Indian school cannot do yet:**
- the standard fields of cross-cutting B (UDISE+, LOC, TC);
- **both parents at admission** (father and mother, with occupation, qualification and income where the school records
  them);
- **roll numbers:**
  - kept in natural order (bug 1);
  - re-numbered at the start of a year by the school's rule (alphabetical, girls first or boys first, by admission
    number);
  - shown on every register;
- **the general register (admission register):**
  - admission number, date and class admitted;
  - leaving date, class and reason;
  - TC number, printed as the statutory register;
- **sibling linking** (used by concessions) and **student subjects** (cross-cutting A);
- **section change mid-year** with history;
- **re-admission** of a student who left.

**Plan:**
- pack standard fields;
- a roll-number rule on the class (or a school setting) with "renumber" at year-end;
- natural sort in one place;
- the general register report;
- siblings derived from shared guardians, with a manual link;
- class history (student moved from 8 A to 8 B on a date).

**App:** families see and request corrections to these fields (the data-update workflow in plan §6.2).

### 4. Admissions
**Today:**
- an enquiry with child, grade, guardian, phone, email, source and note;
- the school's stages (enquiry → applied → test → offer → enrolled), a score, and documents ticked as received;
- an online form (off at the test school) with child, grade, DOB, guardian, phone, email;
- enrolling needs a class and DOB.

**What an Indian school cannot do yet:**
- **An application form the school designs** (the form builder exists, but is not joined to admissions), with
  **documents uploaded**: birth certificate, Aadhaar, previous TC and report card, caste certificate, photos.
- **Age eligibility per class** by a cut-off date: NEP Class 1 at 6+ on 31 March, with state cut-offs differing. The
  form should check it.
- **A registration / application fee** paid online, and seats per grade with a waitlist.
- **Entrance test or interaction:** slots, marks, a result list; points-based lotteries (Delhi nursery) and RTE seats.
  RTE seats are given by the state portal; the school records the allotment.
- **Admission fee at enrolment** (Fees above); enrolment fills the full student record from the application.

**Plan:** as plan §6.1, plus age rules per grade (a list), RTE as an admission category, and documents as files on the
application, carried to the student.

**App:** none before enrolment (a web page), as planned.

### 5. Certificates and ID cards
**Today:**
- types with words and 11 placeholders, their own series, a fee, and a no-dues check;
- families may ask in the app; approval through steps; QR verification; ID cards.

**What an Indian school cannot do yet:**
- the TC's fields (cross-cutting C);
- **TC tied to leaving:**
  - a withdrawal request (the family's application) → no dues → TC issued → the student is marked left, with the
    reason and date;
  - **issued once**; any later copy is marked "Duplicate";
  - the TC register;
- the bonafide certificate, study certificate, character certificate, migration (from boards; the school only
  forwards), the date-of-birth certificate and the 80C fee certificate as starter types in the India pack;
- counter-signature lines (the DEO in some states) in the template;
- an office role that **prepares** a certificate and the principal who **signs** (blueprint roles; data).

**Plan:** placeholders from C; a certificate type marks "leaves the school" (TC) and "once only"; the withdrawal workflow;
pack starter types.

### 6. Attendance
**Today:**
- daily register (morning/afternoon), period attendance, the school's marks with meanings;
- leave from families, absence alerts, a lock after N days, persistent absence, a goal %.

**What an Indian school cannot do yet:**
- the **monthly attendance register** (students × days in roll order, with totals), printed as the register;
- **working days and days present per term and year**, carried to the report card and the TC;
- **minimum attendance to sit an exam** (75% for CBSE board exams), with a condonation request (medical) and a shortage
  list;
- roll order on the roll call (bug 1);
- roll numbers shown on the roll call.

**Plan:** register report; attendance totals as computed placeholders; an eligibility rule (a % and which exam kinds) with
a shortage report and a condonation workflow.

### 7. Timetable
**Today:**
- a week, A/B weeks or a day cycle;
- periods and bells, rooms and booking, cover for absent teachers, publishing, no-clash check.

**What an Indian school cannot do yet:**
- **periods per subject per grade** (cross-cutting A; today one `per_week` for every grade);
- **split and combined lessons** (electives, languages);
- **zero period and assembly**; different bell times on Saturday (the plan says per day; check it is built for every
  section);
- the **arrangement (substitution) register** printed daily, and **teacher load** against a limit (there is
  `max_periods_per_week`): Change teacher shows "32 / 30" and still gives the lesson to a teacher past their limit,
  with no word. A school setting should say whether the limit warns, needs a second person, or refuses.

**Plan:** curriculum periods per grade; split lessons; a daily arrangement sheet; plan §6.5 generation.

### 8. Transport
**Today:**
- routes with stops and times, vehicle, driver, attendant, trips a day;
- riders; live bus; near-stop alerts; the route fee billed once.

**What an Indian school cannot do yet:**
- fees by stop slab and months (Fees above);
- **vehicle compliance** with expiry reminders (the Supreme Court / CBSE bus safety guidelines):
  - vehicle registration, fitness certificate, permit, insurance, pollution certificate;
  - speed governor; the driver's licence and police verification; a female attendant;
- one-way or both ways; pick-up and drop at different stops;
- route-wise strength report.

**Plan:** documents with expiry on vehicles and staff (a list of document types the school keeps, with reminders); stop
slabs; directions per rider.

### 9. Library
**Today:**
- titles with ISBN/barcode, copies as a count, item and member types;
- loans, renewals, fines with grace and cap, reservations from the app.

**What an Indian school cannot do yet:**
- an **accession number per copy** (the accession register), each copy with its own barcode, condition and
  withdrawal;
- classification (DDC or the school's own);
- the issue register;
- lost-book charges billed to fees (fines go to fees already).

- Add a book asks only title, author, ISBN, category, shelf, item type, barcode, copies: no publisher, edition,
  price, language, source (bought or donated) or bill number, which the accession register records.

**Plan:** copies as rows with accession numbers from a series; the accession register report.

### 10. Staff, staff attendance and leave (payroll planned)
**Today:**
- staff with designation, department, manager, subjects and custom fields (the India pack adds PAN, Aadhaar);
- check-in in a window with a geofence, office marks, late/early;
- leave types with accrual, carry and half days; approvals.

**Seen on screen:** the staff form asks for name, email, phone, designation, department, line manager, roles, "Teaches"
(subjects only, not which classes) and "Looks after", plus PAN and Aadhaar. The database keeps `joined_on` and
`machine_id`, but no form shows either.

**What an Indian school cannot do yet:**
- **service book:**
  - qualification (B.Ed, CTET/TET), date of joining, confirmation;
  - pay scale, increments, transfers;
  - documents;
- **payroll** (planned): salary heads, EPF, ESI, professional tax by state, TDS, salary slip, Form 16, bank file;
- leave types such as maternity (26 weeks), CCL, duty leave and compensatory off as pack starters;
- the staff attendance register.

**Plan:** plan §6.12, with the India pack's statutory deductions as data (rates and ceilings in settings, never in code).

### 11. Homework and class diary
**Today:**
- homework by class and subject, with attachments, marks, online hand-in, grading and returns;
- the diary by kind, with remarks for one child and acknowledgements.

**What an Indian school needs besides:**
- **holiday homework** (summer and winter breaks, by class, as one set);
- **subject-teacher scope:** a teacher sets homework only for the subjects and sections they teach (classScope plus the
  subject);
- **the school diary's printed pages:** almanac, rules, the leave and late record, signed by parents;
- **the homework calendar per class**, so two tests or heavy work do not land on one day;
- **CBSE notebook and portfolio marks**, which feed exam components (Exams above).

**Dataset:** the test school has 6 homework rows, all made by tests on one day. Homework and the diary need every school
day's worth in the test school's files, like attendance.

### 12. Notices, messages, events, gallery, forms, meetings
These are close to complete. India-specific needs:
- **circulars with a number and a date** (Circular No. 45/2026-27) from a series;
- **acknowledgement slips** (`needs_ack` exists);
- **notices in the family's language;**
- **SMS through DLT-registered templates** (supported by the Hub);
- **WhatsApp templates;**
- **the PTM attendance register;**
- **events:** an annual day and sports day with houses, and participants and winners carried to certificates.

### 13. Visitors, gate pass and pick-up
Complete for the desk's day. India-specific needs:
- the visitors' register printed in the board's format;
- the CBSE safety audit's visitor policy (ID mandatory, photo);
- POCSO-related pick-up rules: only authorised people, with photos (pick-up people with photos exist).

### 14. Approvals and roles
- The steps engine covers leave, waivers, notices, admissions, photos, cancelled receipts, gate passes, certificates and
  invited visitors.
- **Missing for India:**
  - the TC withdrawal;
  - fee concessions;
  - attendance condonation;
  - marks verification;
  - re-evaluation;
  - the data-update request.
- **The India blueprint** should start with the roles Indian schools have:
  - Principal and Vice Principal;
  - Office Superintendent / Head Clerk (prepares certificates, keeps registers);
  - Accountant;
  - Exam In-charge;
  - Class Teacher and Subject Teacher;
  - Coordinator per wing (pre-primary, primary, middle, senior);
  - Librarian;
  - Transport In-charge;
  - Receptionist;
  - PET (sports);
  - Counsellor;
  - Nurse.

  A coordinator already sees only the classes they look after (`staff.looks_after`; the test school's coordinator sees
  6 A–8 B). Wings (pre-primary, primary, middle, secondary, senior secondary) should be named groups of grades the
  school sets once, so "looks after: middle wing" follows the classes from year to year.

### 15. Year, school profile, reports, moving in
- **School profile:**
  - board and affiliation number, school code (board), UDISE code;
  - the management (trust or society);
  - recognition and affiliation dates;
  - the principal's signature image for documents.
- **Year:**
  - **2nd and 4th Saturdays off:** `calendar.weeklyOff` takes whole weekdays only. It needs nth-weekday rules
    ("2nd and 4th Saturday"), and half days on a weekday (Saturday till 12:30) through that day's own bell;
  - **exam days and PTM days** on the calendar as kinds of day: attendance and the timetable read them;
  - year-end renumbers rolls;
  - fee structures are carried with an increase;
  - promotion follows the promotion rules (pass, compartment, detained) instead of moving everyone up.
- **Reports:** cross-cutting D. **Moving in:** importers for the standard fields (B) and for student subjects.

### 16. The app (every role)
- **Parents and students:**
  - report cards;
  - date sheet and admit card;
  - pay several dues at once;
  - the 80C certificate;
  - their subjects and electives (choosing where the school opens a window);
  - corrections to their data;
  - the TC withdrawal request;
  - attendance totals for the term;
  - condonation requests.
- **Teachers:**
  - marks per component, only for their own subjects;
  - the class teacher's remarks and co-scholastic grades;
  - substitutions assigned to them today;
  - homework scoped to their subjects;
  - their service record.
- **Drivers:** the vehicle's document reminders.
- **Languages:** a school can offer Marathi (Sunrise Valley does), but the app's Marathi covers 1,006 of 1,797 texts,
  so a Marathi family reads nearly half the app in English. Finish Marathi (Maharashtra's state board schools), then
  Tamil, Telugu, Kannada, Bengali, Malayalam and Punjabi; until a language is whole, the console marks it as partly
  translated when Tangent offers it.
- **Help:** a teacher and a driver have no common questions of their own yet (marking attendance, homework, cover; the
  route and the roll on the bus).
- **Public holidays:** Year → Holidays → Bring in public holidays depends on a holidays connection the console sets
  per school; without one it says to ask Tangent. India's gazetted holidays and each state's list should come with a
  connected provider by default (configurable per state, never fixed in code), so a school starts its calendar from
  them.
- **Order:** the app's two teacher sorts (bug 1) move to one natural sort.
