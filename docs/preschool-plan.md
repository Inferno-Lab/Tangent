# Preschool plan: one Tangent for schools and preschools

Status: **proposed, nothing here is built.** Written 27 December 2026; its facts were checked against `main` at `da6661c2` by
reading the code, not by running a preschool (there is no preschool test school yet; piece 3 makes one).

It comes from a demo with a first preschool (about 35 children, growing), and is written for every preschool after it. No rule
in it is for one client. It builds on `docs/one-shot-plan.md` §3.2 (starter packs, which already planned a school type) and §6.4
(syllabus).

## Where it stands (28 December 2026)

**All of it is built**, for every school, not only a preschool: the seven requests, the seven faults of section 3, the table of
section 5 and all eleven rows of 7.1. Everything after this section is the plan as it was written, before any of it was built.

| Plan | Built as | Off or on by |
| --- | --- | --- |
| §2 School type | `SCHOOL_TYPES` and `TYPE_ROLES` (`packages/contracts/src/school-types.ts`), edited in the console's Blueprints; the wizard asks School or Preschool first, then the classes; a school's Configuration → Starter packs compares it with its type later | The wizard. Only packs, the wizard and Blueprints may read the type (`packages/web-ui/src/rules.test.ts`) |
| §4.1 Every class for every teacher | One rule, `classScope`, wherever the app or the admin asks | "All classes" on the role |
| §4.2 Two phases | Admissions → Settings: one list, the first and last can be renamed and ask for papers, none in between is allowed; a child under the school's age is shown to the office as a warning and refused only on the online form | The list itself |
| §4.3 Syllabus and tracker | Module `syllabus`: plan, tracker, the week in the teacher's app, "Learning this week" for families, three reports, import, the foundation-stage goals | Its module and settings |
| §4.4 No seating plan | `exams.seating`, which now survives onboarding; the wizard shows features | Feature |
| §4.5 Present or absent | Every place takes its marks from `attendance.statuses`; "late" shows only where a mark means late | The list of marks |
| §4.6 Playgroup to UKG | The class ladder in the type; early names known to the import, year end and fees | Class names |
| §4.7 The van, web access, one admin | `transport.families` (live, route and times, nothing), "Can use the admin on the web" on a role, `approvals.alone`; the console lifts the live-tracking pause for one school; the driver's phone keeps sharing with the screen locked | Settings |
| §7.1 rows 1 to 11 | Modules `daily`, `progress`, `health`, `daycare`, `inspection`, `inventory`, `menu`, `campuses`; features `visitors.handover`, `people.followups`, `ptm.committee`; "Try at home" is a kind of diary entry | Modules and features |
| Asked for later | Videos in the gallery (`gallery.videos`), photos in notices, and the enrolment form: which details and papers are asked, which are needed, and the birth certificate's number (Students → Settings) | Features and settings |
| A switch for every part | Fourteen parts that came whole with their module now have a switch, on until Tangent turns it off: forms, reports, families' and staff leave, rooms, the syllabus tracker, daycare's bill, giving stock out, visitors invited ahead, gate passes, who may collect, late arrivals at the desk, the emergency roll call, ID cards | Console → a school → Plan and modules |

The answers section 9 waits for are settings, each starting as that table assumes.

**What is left**

- **The owner:** the price of the Preschool plan (450 is a placeholder); Google Play's declaration for location in the background
  before the van's app is published (`docs/deploy-free-test.md` §5); the school's answers to section 9.
- **On a real phone:** a van trip with the screen locked, Android and iPhone.
- **Later, by choice:** lesson plans and a resource bank on the syllabus's tables; a layer of state rules in the India pack.

## 1. The answer in short

1. **When a school is onboarded, Tangent picks its type: School or Preschool.** The type is a *starter pack*, like the country and
   the curriculum are today: a list of starting choices. It fills in modules, features, roles, classes, settings, words and the
   app's layout.
2. **After that, nothing in the product asks "is this a preschool?".** Every page, rule and message reads the setting, module or
   permission itself. A school can then differ from its type in anything, and a normal school can use a "preschool" choice. A
   check fails the build if code starts asking for the type.
3. **Of the seven requests, three already work by configuration, but with holes. Three need a new setting. One, the syllabus, is a
   new module.**
4. **Seven faults in today's product would hurt this school on day one** (section 3). The worst: if exams, the timetable, notices,
   events, homework or attendance is switched off, a parent's Home shows an error instead of opening.
5. Beyond the seven, Indian preschools most need a **daily report**, a **progress card without exams**, **health and allergies**,
   **safe hand-over** and **daycare hours** (section 7).

## 2. The school type

### 2.1 How the layers work

Today (`packSettings`, `packages/contracts/src/packs.ts`): `platform defaults → country → curriculum → the school's own changes`.

After: `platform defaults → country → curriculum → **school type** → the school's own changes`. The last one always wins.

| The type gives | Today | Preschool starts with |
| --- | --- | --- |
| Modules on and off | Chosen by plan only | Section 6 |
| Features on and off | Chosen by plan, then lost (fault 2) | Section 6 |
| Starting roles | One list for every school (Blueprints) | Admin, Teacher, Driver |
| App roles | `app.roles` | Parent, Teacher, Driver |
| Classes | None; made by hand or by import | A ladder to tick: Playgroup, Nursery, LKG, UKG |
| What is taught | Maths, Science, Social… in `seed/school.ts` | Learning areas: Language, Numbers, Motor skills, Art and music, Social and emotional |
| The day's bells | Eight lessons, in `seed/school.ts` | A short day in blocks (Circle time, Activity, Snack, Play) |
| Enrolment phases, roll-call marks, progress card | Country and platform defaults | Sections 4.2, 4.5, 7.2 |
| Words | `vocabulary` | "Progress card", "Van", "Theme" |
| App Home and tabs | `DEFAULT_APP_LAYOUT`, shaped for a school | No exams or timetable; the child's day first |

Rules for it:

- **The type is data.** `SCHOOL_TYPES` sits beside `CURRICULA` and `COUNTRY_PACKS`. What is Indian about a preschool (ages, the
  national learning goals, certificates) lives in the India pack under that type, so a preschool elsewhere gets its own.
- **Tangent edits it without a release**, in Blueprints, as it edits the starting roles today. A third type later (a tuition
  centre, a daycare) is a new entry, not new code.
- **A school that runs both** is type School with a pre-primary *wing* (`classes.wings` exists). The preschool features take a
  list of classes, so the daily report can be on for Nursery to UKG only. No third "both" type is needed.
- **Where it is kept:** a `school_type` column on the registry's `schools`, and in the school's record of what its packs gave it
  (`packs.given`), so a later change can be compared.
- **Schools live today** become type School, and nothing about them changes.

### 2.2 Onboarding, and changing it later

1. **Wizard, first step:** School or Preschool. The next steps are then filled in from it.
2. **Plan step:** modules *and their features*. Today it shows modules only.
3. **Classes step (new):** tick the classes and say how many sections, instead of an empty school.
4. **Review:** one page, "This is what the type set", each line changeable.
5. **Later:** the console's school page → Configuration → Starter packs already compares a school with its packs, area by area, and
   shows what the school changed itself. The type joins that list: preview, then a second person. It never overwrites a school's own
   change unless told to, and switching a module off hides its records, never deletes them.

### 2.3 What keeps it configurable

- **A build check:** only the packs, the wizard and Blueprints may read the school type. Anything else fails. This is the rule that
  stops "just one `if preschool`".
- **Both kinds are tested on every pull request:** the preschool test school runs beside Sunrise Valley.
- **A module test that switches each module off in turn** and opens every page of the admin and the app.

## 3. Faults in today's product to fix first

All were found by reading the code for this plan. They affect normal schools too.

| # | Fault | Where | What it does to a preschool |
| --- | --- | --- | --- |
| 1 | **The app loads several modules in one go, and one that is off fails them all.** Fees was fixed for this; the others were not. | `dashboard_controller.dart:140`, `academics_controller.dart:53`, `attendance_controller.dart:86`, `timetable_controller.dart:81`, `library_controller.dart:80`, `notices_controller.dart:91`, `teacher_controller.dart:86–103` | With exams off, parents and teachers get "not available" instead of Home |
| 2 | **Feature switches are lost at onboarding.** The last step rewrites the school's plan without its features. | `apps/console-api/src/provisioning/drivers.ts`, the `admin` step | "No seating plan" would come back on |
| 3 | **"Which classes may this teacher see" is asked ten different ways**, all missing the all-classes permission. | `family.service.ts:364` and `:343`, `diary.service.ts:30–67`, `notices.service.ts:84`, `files.service.ts:147`, `students.service.ts:192`, `meetings.service.ts:223`, `campus.controllers.ts:524`, `family.service.ts:97` and `:1016` | All-class access works on the web; the app still shows only the teacher's own classes |
| 4 | **"Late" is written into the app.** Tapping a child goes present → absent → late whatever marks the school uses. | `teacher_controller.dart:243`, `mark_attendance_view.dart` | One "late" and the server refuses the whole roll call |
| 5 | **A late arrival at the gate saves the mark's own key as its status.** | `visitors.service.ts`, `late()` | Wrong counts where a school renamed its marks |
| 6 | **A one-admin school can block itself.** Nobody may approve their own request, and risky settings always need approval. | `approvals.service.ts:257`, `support.ts` `change()` | With one admin, those requests wait forever |
| 7 | **Early classes are half known.** The class list titles them "Grade -2"; the year page reads a class's number from its name and gets 0; imports know Nursery, LKG and UKG but not Playgroup, KG or Balvatika; the lowest grade allowed is -3 in some places and -5 in others. | `YearTabs.tsx:280`, `YearPage.tsx:57–64`, `kinds.ts:86`, `contracts/src/modules.ts:353` and `:422`, `school.ts:465` | Wrong titles, no warning before children are moved out at year end, refused imports |

## 4. The seven requests

### 4.1 Every teacher sees every child and takes every roll call

- **Today:** a role can hold "all classes" (`classes.all`), and the server then opens every class and register.
- **Missing:** fault 3. Also, the app loads classes one after another, which is slow once a school has many.
- **Build:** one shared rule (`classScope`) in all ten places, and one call that loads all of a teacher's classes.
- **Configurable:** the tick is on the role (Staff → Roles). A preschool's Teacher role starts with it on, a school's with it off.
  Any school can give it to one role and not another. `attendance.rollBy` still says who takes the roll in schools that keep classes
  apart.
- **To know:** "all data" means child records, contacts, attendance and progress. **Fees stay hidden** unless the role is given them.
- **Follow through:** a morning reminder to every teacher who may take the roll when a class has no class teacher (today nobody is
  told), and families able to write to any teacher (`chat.familiesWriteTo` gets a third choice, needed when there is no timetable).

### 4.2 Enrolment phases

- **Today:** the phases between Enquiry and Enrolled are a list each school edits (Admissions → Settings), 0 to 10 of them. **An
  empty list already gives exactly two: Enquiry → Enrolled.**
- **Missing:** the first and last cannot be renamed; documents, dates and "tell the family" belong only to the middle phases, so a
  two-phase school cannot collect a birth certificate; "Ranked list" always shows.
- **Build:** all phases in one editable list. The first and last can be renamed and can ask for documents, but not be removed.
  Ranking shows only in a school that ranks.
- **A preschool starts with** two phases, no entrance test and no points.

### 4.3 Syllabus and tracker: a new module

What it is: what each class will learn this year, planned by month or week, and ticked off as it is taught.

| Part | What it does |
| --- | --- |
| **Plan** (admin) | For each class and learning area: units (or themes), their topics, and when each is planned. Copy from another class or last year. Import from Excel. |
| **Tracker** (admin) | Per class and area: planned, taught, behind. Each section keeps its own progress, as two sections move at different speeds. |
| **This week** (teacher's app) | The week's topics, one tap to mark as taught, with a note or photo. |
| **Learning this week** (parent's app) | What the class is learning. A switch, off until the school wants it. |
| **Reports** | Coverage by class, area and teacher; topics that are late. |

Configurable: the names of the levels (Unit, Theme, Chapter), the states (Not started, Started, Done, or the school's own), by month
or by week, who writes it, whether it needs approval, who marks it, whether families see it. **It must work with no timetable and
no exams**, so it hangs on class and learning area only. Normal schools get the same module with chapters and subjects.

Shipped as ready data for India: the national foundation-stage learning goals, so topics can be tied to them. Lesson plans, a
resource bank and timetable-based coverage (`one-shot-plan.md` §6.4) come later on the same tables.

It needs what every module here needs: its entry in `MODULES` with its `flows`, permissions, `@RequireModule` on each route, an
import kind, audit words, a year-end copy, empty states, four languages, and design boards the owner approves first.

### 4.4 No seating plan

- **Today:** already a switch (`exams.seating`); off, the button and both server routes go.
- **Missing:** fault 2, and features cannot be chosen in the wizard.
- **A preschool starts with** the whole Exams module off, so seating, admit cards and marks all go together.

### 4.5 Present or absent only

- **Today:** a school edits its own marks (`attendance.statuses`, at least one present and one absent). The web roll call follows it.
- **Missing:** fault 4, and "Late" still drawn in many places after it is removed.
- **Build:** every place takes its marks from the school's list, and "late" shows only if a mark means late:
  - app: roll call, attendance page, Home cards, the live strip, the onboarding demo;
  - admin: Attendance, the period register, Dashboard, Today, Students, Diary, Visitors → Late arrivals;
  - server: dashboard counts, the attendance reports, the diary, a student's summary, the import's accepted values;
  - the setting's own words, "Tell families when a child is absent or late".
- **To know:** approved leave with only two marks is saved as absent, with the leave still shown beside it. A school that wants it
  apart adds an "On leave" mark.

### 4.6 Playgroup, Nursery, LKG, UKG

- **Today:** a class can have any name, and -3 to 0 are there for the early grades.
- **Build:** fault 7, plus the class ladder as data in the type. Grade numbers stay inside; people see only names. Sorting,
  promotion (Playgroup → Nursery → LKG → UKG → leaves), fees by class, age rules and wings all follow the ladder. Other names (Pre-KG,
  Jr KG, Sr KG, Balvatika 1–3, Toddler) are known to the import.
- **At UKG's year end** the child leaves for another school, or in a school with both, moves to Class 1.

### 4.7 Van tracking for the admin only; three app roles, one web role

Two separate requests. Both become settings.

**Who sees the van.**

- **Today:** one switch (`transport.liveBus`) covers the admin's Live tab, the driver's trips *and* the family's map and messages.
  It is also **paused for every school** since 19 November 2026 (`0024_paused_chat_live_bus.sql`).
- **Build:** a setting, "What families see of the bus": the live bus and its messages, the route and times only, or nothing. The
  server enforces it: with "nothing", no position, trip or "bus is near" message leaves the office. Teachers see no transport in the
  app today, so nothing changes for them.
- **Lifting the pause for one school:** the server already lets a school's own switch beat the fleet's. The console's page cannot do
  it yet; its Lift button lifts it for everyone. Add "lift for this school".
- **Where the position comes from:** a GPS device in the van (a trackers connection exists), or the driver's phone. **By phone, the
  app asks for location only while it is open**, so tracking may stop when the phone locks. It needs a background service on
  Android and iOS, a line in the store listings, and a test on a real phone. In both cases the driver starts the trip in the app.

**Who uses what.**

- **App:** Parent, Teacher and Driver are one tick each in the console (`app.roles`). Works today.
- **Web:** any staff member can sign in to the admin today and sees what their role allows. **Build:** "Can use the admin on the
  web" on each role, checked at sign-in, at renewal and on every request. Never removable from the last admin.
- **One admin:** fault 6. When nobody else could approve, the only admin may approve their own request by confirming with their
  password, and the log says so. A setting turns this off for schools that want two people always.

## 5. Other things fixed in the normal flow that become configurable

| Today | Becomes |
| --- | --- |
| A progress card needs exams with marks before it can be sent (`year-results.service.ts`, `release()`) | A card made of areas and remarks only (section 7.2) |
| Starting subjects and an eight-lesson day in `seed/school.ts` | Part of the type |
| The first admin is always "Principal, Administration" | Chosen in the wizard |
| One list of starting roles for all schools | One per type |
| App Home and Academics expect exams, homework and a timetable | Built from what is on; an Academics tab with nothing in it is not shown |
| `vocabulary` has no word for subject, exam or bus | Added: "Learning area", "Assessment", "Van" |
| India's admission stages, tests, RTE quota and UDISE registers come with the country | Kept for schools; the preschool type leaves them out |
| Samples such as "8 A" and "Science marks for 8 A" | Taken from the school's own classes |

## 6. What a preschool starts with

Every row can be changed for each school.

| Module | Starts | Notes |
| --- | --- | --- |
| Students, Staff, Year and classes | On | Early classes, short names |
| Admissions | On | Two phases, no test, no ranking |
| Attendance | On | Present and absent; one roll call a day; no period register |
| Fees | On | Monthly or quarterly; kit, daycare and van as fee heads |
| Notices, Events, Gallery, Class diary | On | Diary until the daily report is built |
| Transport | On | Families see nothing until the school chooses |
| Visitors and pick-up | On | Named people only, with photo |
| Parent meetings, Certificates | On | Bonafide and leaving; no migration or board ones |
| Syllabus | On | New |
| Staff attendance, Payroll | The school's choice | |
| Homework | Off | Later as "Try at home" |
| Timetable | Off | A simple day plan instead |
| Exams | Off | Progress card without exams |
| Library | Off | |
| Chat | Off | Paused for every school today |

A **Preschool plan** (price, limits) is needed on the console's Plans page. The price is the owner's decision.

## 7. What else Indian preschools need

### 7.1 In order of worth

| # | What | Why | Builds on |
| --- | --- | --- | --- |
| 1 | **Daily report**: meals, nap, toilet, mood, activity, photo, note. Filled for the whole class in a few taps, sent at home time. The items are the school's list. | The feature parents open the app for; nearly every preschool product has it | Diary, Gallery |
| 2 | **Progress card and milestones**, no exams (7.2) | What parents receive at term end | `results.areas` |
| 3 | **Health and safety**: allergies shown on the roll call and meals, medicine with a parent's consent, accident notes, check-ups every three months with height and weight | The national guidelines ask for quarterly check-ups and their records | `one-shot-plan.md` §6.18 |
| 4 | **Safe hand-over in the teacher's app**: photo of who may collect, code, time | Pick-up exists on the web only; the teacher is the one at the gate | Visitors |
| 5 | **Enquiry follow-ups**: next call, campus visit, trial class, why a family said no | How preschools fill seats | Admissions, §6.1 |
| 6 | **Daycare and extra hours**: hours booked, in and out times, late pick-up charge, billing by hour or day | Many preschools earn from it; fees today have no idea of hours | Fees, Attendance |
| 7 | **Parent committee**: members, monthly meeting, minutes | The guidelines ask for a monthly meeting with a record | Parent meetings |
| 8 | **Inspection folder**: registration, fire, police checks, staff medicals, each with a reminder before it ends; children per teacher and helper; a private record of child-protection concerns; the seven registers printed together | Registration is renewed; the guidelines ask for 1 teacher and 1 helper for 20 children, and an inspector checks the rest | Staff documents, Reports |
| 9 | **Kits, uniforms and books**: stock, given to, paid | Usual at admission | §6.16 |
| 10 | **Weekly snack menu**, **Try at home** activities | Small, liked by parents | Notices, Homework |
| 11 | **Branches**: one owner, several centres, one view | When preschools grow or franchise | §6.29 |

Not recommended: live classroom video for parents. It shows other people's children to every parent and is a privacy risk. A camera
record kept by the school is a different thing, and the guidelines ask for it.

### 7.2 The progress card

The national curriculum for ages 3 to 8 says to observe, not to test. The card used as the model has five domains: physical;
social, emotional and ethical; cognitive; language and literacy; aesthetic and cultural. Each skill has one of three levels
(Beginner, Progressing, Proficient), shown with a neutral picture such as a flower. It adds the child's own page, the parents'
view and samples of work.

Tangent's areas and scales can already hold this. The build is: let a card go out with no exams, move it out of the Exams module's
reach, let teachers record an observation with a photo during the term, and ship the five domains as ready data. All of it stays
editable by the school.

### 7.3 Rules to design for

Not legal advice. Each school should confirm its own state's rules.

- **National guidelines for private play schools** (ages 3 to 6; they bind where a state adopts them): no admission under 3, no
  screening of child or parent, no tests, fees monthly or quarterly only, 3 to 4 hours a day, a camera system, and records of
  enrolment, attendance of children and staff, quarterly health, stock and fees. The application also asks for the syllabus
  followed at each level, which request 3 answers. **Playgroups often take children of 2:** the age
  rule stays each school's setting, with a warning rather than a block.
- **States differ.** Maharashtra registers preschools and is bringing in a stricter law; Gujarat has its own registration. These
  belong in a state layer of the India pack, not in the engine.
- **Privacy (DPDP rules 2025):** a parent's consent for a child's data; tracking allowed for safety on the way to and from school.
  An office-only van fits that.
- **GST:** preschool education is exempt, daycare may not be. Tax is already set per fee head; the school's accountant decides.

## 8. Order of work

Each piece is one branch and one pull request, with its check shown failing first.

| # | Branch | What | Needed for the first preschool |
| --- | --- | --- | --- |
| 1 | `fix/app-with-modules-off` | Fault 1, and the test that turns each module off | Yes |
| 2 | `fix/onboarding-keeps-features` | Fault 2 | Yes |
| 3 | `feat/school-types` | Section 2: the type, wizard, Blueprints, console, build check, **preschool test school** | Yes |
| 4 | `feat/early-years-classes` | Fault 7 and the class ladder | Yes |
| 5 | `fix/one-class-rule` | Fault 3 and request 1 | Yes |
| 6 | `fix/school-roll-call-marks` | Faults 4 and 5, request 5 | Yes |
| 7 | `feat/editable-admission-ends` | Request 2 | Yes |
| 8 | `feat/web-access-by-role` | Web access and the one-admin rule (fault 6) | Yes |
| 9 | `feat/office-only-van` | Request 7, the pause for one school, background location | Yes, if they track the van |
| 10 | `feat/syllabus-tracker` | Request 3 (boards first) | Yes |
| 11 | `feat/progress-card-no-exams` | 7.2 | Before their first term ends |
| 12 | `feat/daily-report` | 7.1 number 1 | Strongly advised |
| 13 on | One branch each | The rest of 7.1, in that order | No |

Pieces 1 and 2 come first because they are faults for every school. Piece 3 comes before the rest so each later piece adds its
preschool default as it lands and is tested on the preschool test school. Pieces 4 to 9 do not depend on each other.

**Every piece also covers:** the admin, console, app and server; the import and its template; reports and exports; messages; Hindi,
Gujarati and Marathi (the console stays English); an empty new school; schools already live, which must see no change; and the docs.

**Onboarding the first preschool, after piece 10:** wizard with type Preschool → review what it set → import children, parents and
staff → give the driver their route → the school checks one roll call, one enrolment, one van trip and one syllabus week on the
test track → go live. The app is a build of its own for the school, so a store listing takes extra days.

## 9. Questions for the school

The plan's own choice is used until they answer.

| # | Question | The plan assumes |
| --- | --- | --- |
| 1 | Are the three app roles parent, teacher and driver? | Yes |
| 2 | Which two enrolment phases, and which papers at each? | Enquiry → Enrolled, papers at Enrolled |
| 3 | Is there a GPS device in the van, or will the driver's phone be used? | The phone |
| 4 | Do parents get a message when the child is on or off the van, with no map? | No message |
| 5 | Should teachers see fees? | No |
| 6 | Should teachers be kept off the web admin completely? | Yes |
| 7 | Who writes the syllabus, by month or by week, and do parents see it? | Admin writes, by month, parents do not |
| 8 | Is approved leave simply absent? | Yes, with the leave shown |
| 9 | Youngest age taken? Which state? | 2 with a warning; not known |
| 10 | Daycare or extra hours? | No |
| 11 | What do they send parents today: a daily note, a progress card, on paper or WhatsApp? | Both, on paper |
| 12 | Which languages for parents? | English, Hindi, Gujarati |

**Questions for the owner:** the price of a Preschool plan; whether live tracking stays paused for other schools (the plan lifts it
for one); whether the first preschool waits for the syllabus or goes live before it.

## 10. What was not checked

- No page was opened and nothing was run. The faults in section 3 come from reading the code; each gets a failing check first.
- Phone tracking with the screen locked, on a real Android phone or iPhone.
- The final text of Maharashtra's new preschool law, and the current rules of Gujarat, Karnataka and Delhi, from official sources.
- The DPDP rules and the GST position were read on third-party sites, not in the official gazette.

## 11. Sources

- [NCPCR, Regulatory Guidelines for Private Play Schools](https://www.ncpcr.gov.in/public/uploads/165753774662cc04d28580b_regulatory-guidelines-for-private-play-schools-by-national-commission-for-protection-of-child-rights-85-kb.pdf) (the rules and the inspection checklist)
- [CBSE, Holistic Progress Card teacher guide](https://cbseacademic.nic.in/web_material/Manuals/HPC_TeacherGuide.pdf) and [PARAKH on assessing the foundational stage](https://parakh.ncert.gov.in/index.php/blog/assessment-foundational-stage-captures-not-just-what-children-know-who-they-are-becoming)
- [Maharashtra registration, news report](https://www.punekarnews.in/maharashtra-government-makes-registration-mandatory-for-all-private-pre-primary-education-centres/) and [a vendor's summary of the new law](https://edpayu.com/preschool/blog/india/preschool-registration-maharashtra/)
- [DPDP Rules, Fourth Schedule](https://www.dpdpa.com/schedule/schedule4.html) (not the official site)
- [GST for playschools and daycare](https://taxgarden.in/blog/income-tax-gst-for-playschool-daycare-owners-india-ay-2026-27) (a tax blog)
- What preschool products offer: [Capterra India](https://www.capterra.in/directory/30108/child-care/software), [OpenEduCat](https://openeducat.org/preschool-management-software-in-india/), [LittleLives on enquiry follow-ups](https://www.littlelives.com/littlevoice/for-schools/some-schools-dont-have-a-lead-problem-they-have-a-follow-up-problem)
