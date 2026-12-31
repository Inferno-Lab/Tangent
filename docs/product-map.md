# Tangent product map

**Status:** in force. The one-pass repair (PR #35) moved every page to match it; rules 5 and 7 changed on 2026-11-12. The menus below are as built on 27 December 2026; the "Before" columns are how it stood on 10 November 2026, before the repair, and say why a thing moved. Modules still planned are in [`one-shot-plan.md`](one-shot-plan.md).

This page says where every thing in Tangent lives and why. It is the missing rulebook: `docs/DESIGN.md` says how a page looks, this says where a page, a tab, a setting or a button belongs. Every new module in `docs/one-shot-plan.md` is placed by it before any code is written.

Lines marked **D1, D2…** were decisions for the owner; section 9 lists them, all taken as proposed.

## 1. The ten placement rules

Every choice below follows from these. When a new thing does not fit, the rule is changed here first, never worked around in code.

1. **One home.** Every thing (a page, a setting, a list, an action) lives in exactly one place. Other places link to it; they never show a second copy.
2. **One grouping idea per menu.** The admin menu is grouped by the job being done. The console menu is grouped by what is being worked on. No group is a place for leftovers.
3. **A menu item is a thing people work with** (Students, Fees, Library). Different views of the same thing are tabs on its page, not more menu items.
4. **Every tab has its own address**, so it can be linked, bookmarked and reached with Back.
5. **The school runs its own day; Tangent keeps what is paid for, risky or technical** (changed 2026-11-12, `docs/one-shot-plan.md` section 1). Every setting declares its owner. School-owned settings (how attendance, grading, fees, library, transport… work, the school's lists, words and app layout) are edited in the admin on the page of the module they change. Tangent-owned ones (plan, modules, limits, providers, app build and theme, security and retention floors) are changed in the console. Tangent can change anything for support and lock a single setting for a single school. Every school starts from a starter pack, so nothing has to be set up.
6. **A setting lives with the thing it changes.** Settings are grouped by module. Only settings that belong to no module sit in a short fixed list of school-wide groups (section 5).
7. **A setting is edited where it applies**: on the Settings tab of the module it changes. A school setting Tangent has locked shows there read-only with its reason ("Locked by Tangent: your group sets fees centrally."); Tangent's own settings are not shown in the admin at all, and are set on the school's Configuration tab in the console.
8. **Shared services have one home and every module plugs into them:** approvals, reports, audit log, import, messages to families, search, dashboard cards. A module never builds its own.
9. **Nothing that is a school's data is written in code.** Fee types, roles, menu labels, class names, payment methods and message wording come from data the console or the school keeps.
10. **One name, one meaning.** A word used in a menu or heading names one thing across admin, console and app. One-time things (setting a school up) leave the menu when they are finished. A person's own preference is not a school setting.

## 2. Who uses what

| Person | Uses | Comes to do |
|---|---|---|
| Principal | Admin only (on a phone the admin fits the screen; the principal does not use the app) | See how the school is doing, decide what is escalated or needs the head's signature, run the school's settings and roles (never others' daily work: [`roles-and-flows.md`](roles-and-flows.md)) |
| Vice principal, coordinator, exams officer | Admin (coordinators and exams officers who teach also use the app) | The academic day, cover, a stage's classes, the exam timetable and marks |
| Office manager | Admin | Staff records, staff attendance and leave, the calendar and classes, forms, the gallery |
| Admissions officer, front desk | Admin | Enquiries to enrolment; visitors, gate passes, pick-ups, late arrivals, certificate requests |
| Accountant | Admin | Kinds of fee and structures, bill, collect, refund, chase dues, money reports |
| Librarian, transport manager | Admin | The library; routes, stops, riders and drivers |
| Teacher | App (admin if the school's teachers do not use the app) | Attendance (the daily roll as class teacher), homework, marks, the diary, families, the requests that come to them |
| Parent | App | Follow their child, pay, read, reply, apply for leave |
| Student | App | See their own timetable, homework, results and notices; hand in homework |
| Bus driver | App | Run the day's trips: share the bus's position, mark who boarded and got off, report delays |
| Tangent implementation | Console | Set a school up, import its data, configure it, take it live |
| Tangent support | Console | Answer schools' requests, look inside a school, fix |
| Tangent release and operations | Console | Ship code and apps, watch health, keep servers and third parties working |
| Tangent finance and compliance | Console | Bill schools, agreements, breaches, data requests |

The app has four roles: student, parent, teacher and bus driver (the driver is added so the live bus is real, not painted). The console switches each role on or off per school (owner, 2026-11-10); a role that is off cannot sign in to the app. One setting holds it (`app.roles`), and another says how each role signs in (`app.signIn`).

## 3. The school admin

### 3.1 The menu

Grouped by the job being done (rule 2). A school only sees the items its modules and the person's permissions allow. No list of pages is kept by hand: the menu comes from each module's `pages` (`packages/config-engine/src/modules.ts`).

| Group | Item | Tabs on the page | Before |
|---|---|---|---|
| **Home** | Dashboard | | Under "Teach" |
| | Approvals | Waiting for me, Sent by me, Decided | No page: only cards on the dashboard |
| | Forms | | New |
| | Reports | Attendance, Money, Learning, People, Registers, Government | Under "Money" |
| | Branches | | New: one owner's schools seen together |
| **People** | Students | Students, On the app; a student's own page | Same |
| | Staff | List; a staff member's own page | Same |
| | Admissions | Enquiries, Follow-ups | Same |
| | Staff attendance | Today, Leave, Balances, Month | New |
| | Certificates | Requests, Issued, ID cards | New |
| | Payroll | Months, Staff pay | New |
| **Teach** | Attendance | Roll call, Every period, Leave requests | Leave requests sat on the dashboard |
| | Timetable | Timetable, Rooms | Same |
| | Homework | | Same |
| | Exams | Exams, The year's result | Same |
| | Syllabus | Plan, Tracker | New |
| | Daily report | | New |
| | Progress cards | Cards, Notes | New |
| | Diary | | New |
| **Money** | Fees | Overview, Invoices, Receipts, Online payments, Fee structure | Three menu items (Fees, Invoices, Online payments); fee structure was under "Classes and calendar" |
| **Reach** | Notices, Messages, Events | | Same |
| | Gallery | | Under "Campus" |
| | Meetings | Meetings, Parent committee | New |
| **Campus** | Library | Books, Loans, Waiting | Same |
| | Transport | Routes, Riders, Live bus | Same |
| | Health | Allergies and conditions, Medicine, Accidents, Check-ups | New |
| | Daycare | Today, Bookings, Billing | New |
| | Menu | | New |
| | Stock | Items, Given out | New |
| | Visitors | On site, Expected, Gate passes, Pick-up, Late arrivals, Roll call | New |
| **School** | Academic year | Years and terms, Holidays, Classes, Subjects, Options, Bell times, Year-end | Two items: "Classes and calendar" and "Year-end" |
| | School profile | Identity, Plan and modules, Roles, Your data | "School setup", 8 tabs |
| | Privacy requests | | A panel inside School setup → Privacy |
| | Audit log | | A tab inside School setup |
| | Inspection folder | Folder, Concerns | New |
| | Moving in | Until the school is live | Stayed in the menu for ever |

A page whose module has settings also has a Settings tab, for those who may change them (rule 7).

What changed and why:

- **Home** is new. Dashboard, Approvals and Reports are for looking across the whole school; none of them is teaching or money.
- **Fees becomes one item with tabs** (rule 3). Fee structure moves to it from the academic setup page because it is money, and it is what invoices are made from.
- **Gallery moves to Reach**: it is something the school shares with families, like notices and events. Campus is for the school's physical services. **D1**
- **Academic year** takes Year-end as a tab: promoting and starting a year is done to the same list of years, terms and classes.
- **School setup is split** (rules 1 and 7). What belongs to no module becomes "School profile". The two pieces of real work hidden in it (privacy requests, audit log) become their own items. Each module's rules also show on that module's page.
- **Moving in** shows until the school is live, then leaves the menu (rule 10). Its "Everything, to take with you" export moves to School profile.
- **Approvals gets a page.** Fee waivers, refunds, notices and leave all wait in one queue (rule 8); the dashboard keeps a count that links to it.

### 3.2 Where future modules go

So that no new module is "thrown wherever there is room". Numbers are the module numbers in `docs/one-shot-plan.md` section 6. A module marked "tab" or "inside" gets no menu item of its own. Those built so far are in the menu above.

| Group | Modules |
|---|---|
| Home | 28 Analytics and MIS (inside Reports and Dashboard), 32 Government reporting (tab in Reports) |
| People | 1 Admissions, 2 Student profiles, 12 HR and recruitment (inside Staff), 24 Certificates and ID cards (an action on a student or staff member; templates in the console), 27 Alumni, 35 Documents (on the person's page) |
| Teach | 3 Attendance, 4 Curriculum and lesson plans, 5 Timetable, 6 Exams and report cards, 7 Homework and diary, 8 Study material and online classes, 9 Online tests (tab in Exams), 26 Sports, houses and activities |
| Care (new group, appears with its first module) **D2** | 18 Health, 19 Behaviour and safeguarding, 20 Special needs, 41 Careers guidance |
| Money | 10 Fees, 39 Scholarships and concessions (tab in Fees), 11 Accounting, 12 Payroll, 42 Fundraising |
| Reach | 21 Communication (Notices, Messages), 25 Events and trips, 36 Helpdesk and complaints, 37 Surveys, 40 Staff collaboration (inside Messages) |
| Campus | 13 Library, 14 Transport, 15 Hostel, 16 Inventory, 17 Canteen, 23 Visitors and gate, 38 Front office |
| School | 35 Form builder |
| Not in the admin menu | 22 The apps (section 6), 29 Multi-campus (its own sign-in above schools), 30 Settings and roles, 31 Integrations, 33 Security and backups (all console), 34 AI (features inside other modules, never a page of its own) |

## 4. The console

### 4.1 The menu

Grouped by what is being worked on (rule 2).

| Group | Item | Tabs on the page | Before |
|---|---|---|---|
| **Schools** | Fleet | | Operate |
| | Onboarding | | Operate |
| | Requests | | Care |
| | Support sessions | | Care, called "Support" |
| **Product** | Plans and modules | Schools, Plans, Planned | Operate, called "Modules" |
| | Blueprints | | Ship, mixed with rules for risky changes and release rollout |
| | Flags | | Ship; "Pause a feature" overlapped Modules |
| **Platform** | Releases | Releases, Rollout rules, Database changes | Two items (Releases, Migrations); rollout rules sat in Blueprints |
| | Mobile builds | | Ship |
| | Integrations | Connections, Routing, Approved templates, Activity, Webhooks, Test inbox | Test inbox was a separate item under Care |
| | Cells | | Operate |
| | Health | | Care |
| | Languages | | New |
| **Business** | Billing | | Care |
| | Cockpit | Revenue, Money owed, Costs, School health, Weekly summary | New |
| | Sales | Deals, Renewals | New |
| | Compliance | Agreements, Breaches, Sub-processors, Data requests | Care |
| **Console** | Approvals | | Care |
| | Team | | Care; also held console colours |
| | Vault | Items, Health, Bin | New |
| | Console settings | Rules for risky changes | Rules were in Blueprints |

What changed and why:

- **"Care" is removed.** It held eight unrelated things.
- **Pausing a module** is done in one place, Plans and modules (rule 1). Flags keeps only switches for unfinished features. **D3**
- **Database changes** is the new name for the console's "Migrations" (rule 10), as a tab of Releases, since a release is what carries them.
- **Test inbox** becomes a tab of Integrations: it is where messages go when no connection is live.
- **Console settings** is new, for what configures the console itself: which changes need a second person.
- **Approvals** sits under Console: it is the queue for the console team's own risky changes. **D4** (or under Schools)

### 4.2 A school's page

Eight tabs, each with its own address (`/schools/greenfield/configuration`); there were ten, kept in memory with none.

| Tab | Holds | Before |
|---|---|---|
| Overview | Status, set-up steps, usage, go-live checklist | Overview |
| Plan and modules | Plan, limits, modules and features, dates. The only place a school's modules are chosen | Entitlements, plus the "Modules" settings group, plus the Modules page |
| Configuration | Every setting, grouped by module (section 5), history, templates, preview | Configuration |
| Roles | Roles and who has them | Roles |
| Data | Import, files from the school, export, students who left and erasure | "Migration" tab and "Records" tab |
| Messaging | What reaches this school's families, texts used, failures, the school's own connections | Integrations tab |
| Technical | Versions, database, app builds, health, backups | "Versions" and "Health" tabs |
| Audit | | Audit |

"Migration" stops being a tab name (rule 10): the school's tab is **Data**, the admin's is **Moving in**, the console's is **Database changes**.

## 5. Settings

> Who owns each setting, and where the school edits it, is now in `docs/one-shot-plan.md` Appendix A; this section keeps the grouping.

One grouping rule (rule 6): a module's settings are under that module. School-wide groups are only these six; the 13 groups there were before mixed four different ideas. The table shows where a setting goes by example: the whole list (278 settings) is `SETTINGS_META` in `packages/contracts/src/settings-meta.ts`.

| Group | Settings |
|---|---|
| **School identity** | name, short name, tagline, place, phone, email, address, default language, logo, logo letters, what the school calls a student and a class |
| **Look** | the brand colour, which every other colour comes from |
| **The app** | who uses the app, how each role signs in, each role's dock tabs, home cards and quick buttons, languages offered |
| **Sign-in and security** | two-step sign-in, password length, session lengths |
| **Privacy** | notice, grievance officer, retention, photo consent, consent required |
| **Messaging** | which message goes where, quiet hours, wording of each message |
| *then one group per module the school has:* | |
| Academic year | weekly off days; the school may edit classes, calendar |
| Attendance | notify families, days it can be changed, attendance goal |
| Fees | receipts, payment methods, late fee, reminders, GST, refund approval, who approves waivers, daily target, the school may edit fee structures |
| Notices | need approval before going out |
| Timetable | the school may edit its timetable |
| Homework | on-time goal |
| Library | loan days, fine, renewals |
| Transport | bus-is-near minutes |
| Staff | the school may put staff into roles |
| Dashboard | classes on the roll-call card |

Settings that stopped being settings:

| Setting | Why | Becomes |
|---|---|---|
| `modules.enabled` | Second home for modules | Removed; Plan and modules is the only place |
| `term.name`, `term.examsStart` | Typed by hand, but the school's calendar and exams already know them | Read from the calendar and the exam schedule |
| `students.pinnedClass` | A person's preference, not a school rule | Remembered per person |
| `fees.gstHeads` options, and the fee types written into four pages | A school's fee types are its data | A list of fee types per school; every page and this setting read it **D5** |
| `demo.mode` | Not something to set per school by hand | A property of the school in the registry |

Also data, not code (rule 9): **role templates** moved from code to the blueprint a school is created from, so the console can change the starting roles (**D6**). Since 2 December 2026 they are jobs, not levels ([`roles-and-flows.md`](roles-and-flows.md)).

## 6. The app (students, parents and teachers)

The app has no menu of its own to argue about. For each of its four roles (student, parent, teacher, driver) the console chooses, under The app: whether the role may use the app at all, its bottom tabs (up to three in order of importance; More is always the fourth and holds the rest), its home cards and its quick buttons; each choice belongs to a module. The settings are `app.roles`, `app.signIn` and `app.layout`. **D7**

## 7. What every module declares

One record per module, in one file. The menu, the routes, the permissions list, the settings groups, the app's choices, the import kinds, the messages and the tests' page lists are all produced from it. They used to be about ten separate lists kept by hand, and they disagreed.

| A module states | Example: Library |
|---|---|
| Key, name, one-line description, state (live, beta, planned) | `library`, "The catalogue, issue and return, fines and reservations", live |
| Features the console can give or take | Reserve and renew from the app |
| Home: admin group, page, tabs | Campus → Library → Books, Loans, Waiting |
| Permissions, and which a starting role gets | `library.read`, `library.write`; office gets both |
| Settings, with their group | loan days, fine per day, renewals → Library |
| App: tabs, home cards, quick buttons it offers | Library tab |
| Imports | Books |
| Messages it sends | Reserved book ready |
| Reports | Overdue books |
| Approvals it asks for | none |
| Dashboard cards | none |
| What it writes to the audit log | book added, issued, returned, fine waived |
| Test data | books and loans in the test school's files (`tools/dataset`), on every weekday |

A line may say "none", but it may not be missing: a build check fails if a live module leaves a line out, if a page, permission, setting, message or import belongs to no module, or if two modules claim the same thing. That check (`packages/config-engine/src/modules.test.ts`) is what keeps the next module from scattering.

## 8. Names that changed

| Before | Now | Where |
|---|---|---|
| Migrations | Database changes (a tab of Releases) | Console |
| Migration (school tab) | Data | Console, a school's page |
| Entitlements | Plan and modules | Console, a school's page |
| Modules (page) | Plans and modules | Console |
| Support | Support sessions | Console |
| Classes and calendar + Year-end | Academic year | Admin |
| School setup | School profile | Admin |
| Fees + Invoices + Online payments | Fees | Admin |

## 9. Decisions (all taken as proposed, owner 2026-11-10)

| | Question | Proposed |
|---|---|---|
| D1 | Gallery under Reach or Campus? | Reach |
| D2 | A new admin group "Care" for health, behaviour and special needs when those modules come? | Yes |
| D3 | Pausing a module: only in Plans and modules, removed from Flags? | Yes |
| D4 | Console Approvals under Console or under Schools? | Console |
| D5 | Fee types become a list each school has (set in the console or by the school behind a switch, like the timetable)? | Yes, edited with the fee structure, behind the same switch |
| D6 | Starting roles come from the blueprint instead of code? | Yes |
| D7 | Teachers' app tabs become console-configured like families'? | Yes |
| D8 | Group names: admin Home, People, Teach, Care, Money, Reach, Campus, School; console Schools, Product, Platform, Business, Console. | As listed |
| D9 | Anything on this map that is in the wrong place, missing, or should not exist at all. | |
