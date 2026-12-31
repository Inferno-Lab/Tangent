# Roles and flows

**Status:** in force since 2 December 2026. It replaces "the principal has everything" and the four starting roles. Every
module, page and screen follows it, and the checks below fail the build when one does not.

The owner's complaint that started it: everything felt thrown together. The principal was asked to mark rolls, collect fees
and decide every child's leave. Teachers saw families' fees. A class teacher had no way to answer the leave a family sent
them. Pages showed buttons that failed when pressed. Behind all of it: no module said how its work flows, and roles were
levels, not jobs.

## 1. The rules

1. **A role is a job, not a level.** The starting roles are the pack in `packages/contracts/src/permissions.ts`
   (`ROLE_TEMPLATES`): principal, vice principal, coordinator, exams officer, admissions officer, front desk, accountant,
   librarian, transport manager, office manager and teacher. They are data. The console's Blueprints → Starting roles keeps
   each school type's pack, and the school renames, splits or merges them (School profile → Roles). A new school's country
   renames the jobs it calls otherwise and adds its own (`ROLE_PACKS`: India's Receptionist, PET, counsellor and nurse; the UK's
   head of year, bursar and SENCo; the US registrar and counselor). A person may hold several roles.
2. **The head oversees and decides; the person whose job it is does the work.** The principal reads the whole school, holds
   the keys to the school (`KEYS_TO_THE_SCHOOL`: settings, roles, staff, approvals, audit), decides what is escalated or needs
   the head's signature, and does not mark rolls, collect fees or write the diary unless the school gives the role that.
   The role a school is set up with (`locked`) can be changed like any other but always keeps the keys, and its holder may
   give any role.
3. **A permission says what may be done (see, change, approve, set up), never which classes.** Which classes a person's
   work reaches is one rule, `classScope` in `apps/api/src/school/support.ts`: every class with `classes.all`, else the classes
   they are class teacher of, teach, cover, or look after (the staff record's "Looks after", for a coordinator). Where a
   module needs a narrower reach (the daily roll call is the class teacher's), it is the module's **setting**
   (`attendance.rollBy`, `diary.writers`), with a sensible default, never a hard rule. A saved roll is corrected by whoever
   approves requests, unless the school lets those who take it change it (`attendance.changeSaved`).
4. **A request goes to the person the school's steps name.** Every kind of request (`WORKFLOW_PROCESSES`) goes through steps
   that name who takes each: anyone allowed, a role, one person, the child's class teacher, or the asker's line manager, with
   days to answer and what happens after (remind, escalate, approve). A starting step for a role
   nobody at the school holds is passed over (a small preschool has no office). The starting steps are data (`DEFAULT_WORKFLOWS`): a
   child's leave and early pick-up to the class teacher, staff leave to the line manager, a certificate prepared by the office
   and signed by the head, each escalating after days.
   Approvals → Settings shows and changes them. "Waiting for me", the dashboard's "Needs you" and the app's Home list only
   what is that person's to decide, never their own request. Whether staff answer in the app too is `approvals.inApp`.
5. **What a role may not see is left out of the answer, not hidden on the page.** Fees need `fees.read`, families' phone,
   email and address need `students.contacts`, each report its area's permission (`ReportInfo.see`). The API answers without
   them; the page then has nothing to hide.
6. **A screen offers only what the person can do.** No Add, Import, Edit, Publish or Approve button for someone the server
   would refuse; a form they may not change is read-only; a page or tab not on their menu is not opened by its address either
   (`PlanGate`, `usePageTabs`). A module's settings are changed by `settings.manage` with sight of the module, or by the
   module's own setup permission (`ModuleManifest.setup`, the accountant's `fees.setup`), and the module's part of the school's
   setup (fee heads and structures) by that permission too: `maySetUp` in config-engine is the one rule the server and the
   admin ask.
7. **Every module says how its work flows** (`ModuleManifest.flows`): for each piece of work, who does it, the request it
   waits on, whom it tells and who reads what came of it. A module's pages, permissions, requests and messages each serve one
   of its flows.
8. **Nothing that is a school's way of working is written in code.** Who takes a step, which categories a role posts in
   (`notices.categories[].roles`), what a fee is called, when the school year starts (`SCHOOL_YEAR_STARTS` from the school's
   country), its words, lists and rules are data with defaults from the starter packs. A new school names its country; nothing
   assumes India.

9. **A school's type brings its own starting roles** (`TYPE_ROLES` in `packages/contracts/src/school-types.ts`, the console's
   Blueprints): a preschool starts with one Admin who does all the work of the office, and teachers who reach every class
   (`classes.all`) and work only in the app. The rules above hold for both.
10. **Whether a role may use the admin on the web is a tick on the role** ("Can use the admin on the web"), checked at sign-in, at
   renewal and on every request; it cannot be taken from the last person who holds the keys. A staff member without it is told to use
   the school's app.
11. **A school with one admin does not block itself.** Where nobody else could decide a request, its asker may, by confirming with
   their password, and the audit log says so. `approvals.alone` turns this off for a school that always wants two people.

## 2. Adding to a module (or a new one)

1. Write its flows first, in its manifest (`packages/config-engine/src/modules.ts`), then the permissions, requests and
   messages those flows need, then the pages.
2. A new kind of request: add it to `WORKFLOW_PROCESSES`, give it starting steps in `DEFAULT_WORKFLOWS` if "anyone allowed" is
   not who usually decides it, and register what deciding does (`ApprovalsService.effect`).
3. A list or answer with something sensitive in it: leave it out of the answer without the permission (rule 5), and add the
   case to `apps/api/test/roles.test.ts`.
4. Give the starting roles that do the work the new permissions (`ROLE_TEMPLATES`), and a migration that gives existing
   schools' roles what they had before, if a permission is split from another.
5. Put the test school's data for it in `tools/dataset` (its files, or school life in `load.mjs` for what people do after
   moving in), so every role finds its work on any day.

## 3. The checks

| Check | Fails when |
| --- | --- |
| `packages/config-engine/src/modules.test.ts` (every module says how its work flows) | a built module has no flows; a permission, request or message serves no flow; a page is opened by a permission no flow uses; a flow names another module's permission, request or message |
| `apps/api/test/roles.test.ts` | a starting role gets work that is not its job, a request goes to the wrong person, an answer carries what the role may not see |
| `tools/check-roles.mjs` (CI, a job of its own for each test school) | for any starting role, a page on their menu has a refused or failing request, an error or nothing to show, or a page not on their menu opens |
| `tools/check-modules.mjs` (CI, in three jobs side by side) | with any one module off, every feature off, or every module off, a page still on the menu asks for what the school does not have, throws or shows nothing; `test/modules_off_test.dart` is the app's half |
| `tools/check-pages.mjs` | the usual layout, overflow and error checks, as the principal |
