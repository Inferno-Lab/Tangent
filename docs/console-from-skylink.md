# What the console can take from Skylink

**Written:** 12 December 2026. **Source:** "Every Skylink module, explained" (Rewardix's console, as of 7 December 2026),
read against our console module by module (`apps/console`, `apps/console-api`, `packages/contracts`).

Skylink and our console do the same job for different businesses: Skylink runs the business around many client loyalty
platforms, and ours runs the business around many schools. So most of Skylink maps onto us. Where it talks about a client's
platform, read "a school"; where it says AWS or GitLab, read our Render, Neon and GitHub. Each row below says what Skylink has, what we
have today (and where), and a verdict:

- **Build**: we have nothing like it, and it fits Tangent.
- **Extend**: we have part of it; the row says what is missing.
- **Have**: ours already does this (sometimes better); nothing to take.
- **Skip**: it belongs to Rewardix's business, or costs more than it gives us now. The row says why.

The build order at the end puts the rows in the order they pay off.

---

## 1. Teams, roles and access

| Skylink | Ours today | Verdict |
|---|---|---|
| **Groups**: permission packs an admin makes; a person can be in several | Seven fixed roles in code (`CONSOLE_ROLES`, `CONSOLE_ROLE_PERMISSIONS` in `contracts/src/console.ts`); a person can hold several | **Extend.** Let a super admin make roles from the 20 permissions (like a school's own roles), with the seven as the starting pack. `vault.use` stays super-admin only, and making or widening a role goes through `team.grant` (a second super admin), or one person could give themselves anything. |
| **Member** group: signed in, no module opens until put in a group | Invitation sets roles up front | **Have.** Our invitation-only team is stricter. |
| **Sign in with Microsoft** (SSO, with MFA) | Password and an authenticator code | **Build later.** Google or Microsoft sign-in for the founders' own accounts. Low value while the team is a few people; worth it before outside staff join. |
| **Allowed IPs**: sign-in only from known networks | Every sign-in records its address and browser; a new browser is alerted (HANDOFF §24) | **Build.** An allow-list per person or for everyone under Console settings (blank = anywhere), checked in `ConsoleAuthGuard` and at sign-in; changing it is a loosening (a second super admin). Cheap, and it closes the console to stolen passwords from anywhere else. |
| A "typical day by role" | — | **Build (small).** A short "what this role is for" line on each role in Team, the way `CONSOLE_ROLE_INFO.help` is, plus the role's home page (support lands on Support sessions, finance on Cockpit). |

## 2. Overview

| Skylink | Ours today | Verdict |
|---|---|---|
| **Dashboard with "Needs you"**: incidents, unpaid invoices, documents waiting, reviews, people waiting for a group, built from what the person can open | Fleet page: health, approvals waiting, the release; the bell's Alerts dialog (approvals, an incident, slow schools) | **Extend.** Make Fleet's top a "Needs you" list built per permission: approvals I may decide (`approverRoles`), schools' open requests (`schools.configure`), overdue invoices and disputes (`billing.read`), failed jobs and backups, vault items expiring (`vault.use`), renewals inside their notice window, deals whose next step is due, compliance items unsigned, breach clocks running. Each line opens the item. |
| **Assistant**: chat that answers from live data with the asker's permissions | Nothing (the app has an assistant seam, `AssistantRepository`, for families) | **Build later.** "Which schools haven't marked attendance this week?", "What does Greenfield's contract include?" answered from the console API as the asker. Needs an AI provider decision (the Hub already has a `translation` capability with an AI provider). Never sends a school's personal data to the model: answer from counts and Tangent's own records. |
| Assistant making changes after a yes, scheduled questions | — | **Skip for now.** Our risky changes already go through Actions and a second person; an assistant that asks would sit on top of them later. |

## 3. Acquire (the CRM)

Our Sales page (`pages/sales`, `apps/console-api/src/sales.ts`) is a board of deals by stage, each with its contact, next step and date,
plan, modules, discount, a printable proposal, a twin warning, a lost reason, and set-up into the wizard. Renewals are a tab.

| Skylink | Ours today | Verdict |
|---|---|---|
| **CRM Today**: who to call today, in order; log a call and book the next step together; quiet lists (nothing booked, stuck, gone quiet 30/60/90/120 days) | A deal has `nextStep` and `nextOn` | **Build.** A "Today" tab on Sales: next steps due or overdue first, then renewals at their notice date, then deals gone quiet (no activity for 30, 60 or 90 days). "Log a call" (connected, no answer, left a message, meeting booked, sent info) writes an activity and books the next step in one form. |
| Assign calls to reps; follow-up pop-ups while a tab is open; morning and evening summary | — | **Skip for now.** We are a few founders. The weekly summary (`cockpit.ts`) can carry "your next steps this week" instead. |
| **Organizations**: one record per company with its history | The deal *is* the school; a won deal becomes a school | **Extend.** A school group or trust (several schools, one decision maker) is a real case for us (B7 in `console-vault-and-cockpit-plan.md`, "groups of schools in one deal", not built). Add an optional group to a deal and to schools, rather than a separate CRM of companies. |
| **People**: contacts with phone, email, LinkedIn; left the company; email permission | One contact per deal (`contactName/Email/Phone`) | **Extend.** Several contacts per deal and per school (principal, owner, trustee, IT person), each with a role, "left the school", and how they may be contacted. The school's Details dialog keeps one contact today. |
| **Activity history**: every call, email and note | `notes` is one free-text field | **Build.** A timeline on each deal and each school: calls, emails sent from the console (invoices, reminders, proposals already go through the Hub), notes and stage changes, each with who and when. It is also what "gone quiet" is measured from. |
| **Leads board by stage** with drag between stages; filters | A board of the four open stages with what each is worth a year; drag or the card's menu; search, country, plan, due now; lost deals in a list of their own | **Have** (January 2027). |
| **Disqualify with a reason; Dormant; convert** | Lost with a reason; agreed → set up | **Have.** |
| **Imports** of contacts and leads from a spreadsheet | — | **Build (small).** The vault already parses CSV; a deals import (name, contact, country, students, stage, source) for the lists a founder already keeps. |
| **Scoring**: A+ to D from fit and engagement, the why, calibration, a model to tune | — | **Skip for now.** Scoring pays off with hundreds of leads. At our size a "gone quiet" list and the stage are enough. Revisit with a sales team. |
| **Account research** by AI on the company's website | — | **Skip for now.** Same AI decision as the Assistant; low value for schools a founder visits in person. |

## 4. Outreach

| Skylink | Ours today | Verdict |
|---|---|---|
| **Campaigns**: email sequences with waits and daily limits | — | **Skip for now.** School sales are a few personal emails, not sequences. Our email connection (`PlatformHub`) can send a single email from a deal (with the activity recorded) instead: that part is **Build**, under "Activity history". |
| **Approvals** of each draft before it sends | Approvals exist for risky actions | **Skip** with campaigns. |
| **Country policies**: outreach blocked until Legal approves (DPDP, GDPR, CAN-SPAM, CASL) | Country packs carry each country's privacy notice and legal minimums (one-shot plan §3.2, §3.7) | **Skip** with campaigns; if campaigns come, the country pack is where a country's marketing rule lives. |
| **Analytics**: replies, clicks, bounces, unsubscribes stop further email | Message delivery reports for school messages (Hub) | **Skip** with campaigns. |

## 5. Close

| Skylink | Ours today | Verdict |
|---|---|---|
| **Engagements**: every deal through Discovery → Live/Churned with win probability, expected value, forecast by close date | Deals with stages, a price from the price list; Cockpit's forecast is revenue from live schools and trials | **Extend.** Add an expected close date and a probability per stage (defaults: contact 10%, demo 30%, proposal 60%, agreed 100%), and a pipeline forecast on Cockpit → Revenue ("likely new revenue in the next three months"). |
| **Proposals** with several priced options (Good, Better, Best), revisions, approval by someone other than the author, one click from the accepted option to a contract | One printable proposal per deal from its plan, modules and discount | **Extend.** Options on a proposal (two or three plans or module sets side by side), kept as revisions with the date sent. A discount above a level the founders set waits for a second person through Actions (B7's "discount approval", not built). The accepted option fills the wizard's plan step, as "set up" already does for the deal. |
| Cost and margin per proposal from supplier rates | Cockpit → Costs works out each school's cost and margin | **Extend (small).** Show the expected monthly cost beside a proposal, from Costs' per-student averages. |
| **Tenants**: the customer's legal name, tax number, billing address, place of supply | School Details: contact, tax number (`gstin`), curriculum, contract currency, rate, agreed price, contract end and notice, data region (`SchoolDetailsPatch`) | **Extend.** Add the legal entity's name (a trust or society is often not the school's name), the billing address and the place of supply. Invoices need them (see Invoices). |
| **App Guide** per client | The school's plan and modules are the record of what it has | **Have.** |
| **Service catalog**: hosting model, resilience tier, support/SLA plans with response and fix times and credits | Plans with modules and limits (`plans`, Modules → Plans) | **Build later.** A support level per plan or contract (hours, first response, fix time, credit if missed) is worth having once schools pay for a premium. Then the uptime and response times we already measure can be checked against it. |
| **Contracts**: commercials (fixed, slab pricing, minimum commitments, setup charges, pass-through costs), limits and features pushed to the platform, service schedule, invoice schedule with a simulator, status Draft/Active/Grace/Suspended/Terminated, audit history | Contract fields on the school (currency, rate, agreed per-student price, end date, notice days); limits and modules are the entitlement, pushed with `entitlements.push`; billing is monthly per student | **Extend.** Three pieces, in order: (1) **Invoice schedule**: monthly, quarterly, half-yearly or yearly per school (schools in India mostly pay by term or year), and a preview of the next invoice; `billMonth` then bills only schools due that month. (2) **Charges beyond per student**: a one-time set-up fee, a yearly minimum, and pass-through charges (SMS beyond the plan's allowance, which Costs already counts). (3) **Grace**: an unpaid school past its due date goes into a grace period with a date, then the existing pause action is suggested (B3's "45 days late" prompt). |
| **Documents**: NDAs, proposals, MSAs, SLAs, DPAs, sign-offs; approve, mark internal, share outside with an expiring link; retention with legal hold | Compliance → Agreements holds each school's signed DPA file; the vault holds documents for founders | **Extend.** Per school, a Documents list: signed agreement, DPA, proposal sent, go-live sign-off, any other file, each with a kind, date and who added it (the compliance file storage already exists). An expiring share link for a document (a signed link like `token.ts` already makes for files). Retention can wait. |

## 6. Deliver

| Skylink | Ours today | Verdict |
|---|---|---|
| **Deployments**: each client environment with owners, status (Provisioning/Active/Degraded/Retired), compute, credentials, vulnerabilities, third parties, uptime monitors | Each school: status, cell, region, versions, health, backups, builds, set-up run (School → Technical, Overview) | **Have**, mostly. Two small additions: an **owner at Tangent** per school (who looks after it: shown on Fleet and School, and used by "Needs you"), and the school's **third parties** (its own Hub connections are on Messaging already). |
| Credentials kept in a vault, shared only with allowed people | The vault (super admins only) | **Extend (small).** Link vault items to a school (a school's emergency database login, its domain registrar) and show "Credentials: 2 in the vault" on Technical to super admins. |
| **Cloud accounts**: AWS accounts, cost, identities, compliance | Cells and their School databases connections; Cockpit → Costs | **Skip.** We run on Render and Neon; Costs already covers spend. Revisit with the aws-cell target. |
| **Sync**: push limits and features to each platform, fetch usage, runs with Pending/Running/Succeeded/Failed/**Drift detected**, retry | `entitlements.push` writes the school's entitlement, which the school API reads within 15 seconds (one process, one registry); usage is read live (students, storage, SMS) | **Have** the push. **Build** drift: a daily check that each school's settings still satisfy its Tangent locks and floors, that its migrations are all applied, and that its modules match its entitlement, listed on Health ("2 schools differ from what Tangent set") with a fix button. Mostly guards against a bug or a hand edit, since one server serves all schools. |
| **Change requests** from clients through Requested → Analysis → Estimated → Awaiting approval → Approved → UAT → Released → Closed, with engineering progress | Requests page: a school asks (area and message), Tangent answers done or declined (`ChangeRequestRow`) | **Extend.** Add the stages that fit us: open, in progress (with who has it), waiting on the school, done, declined; a note thread instead of one answer, so the school sees progress on its side; and a link to the GitHub issue or pull request when it needs code. |
| **Tasks**: the team's GitHub work on one board | — | **Skip.** GitHub's own board does this; linking requests to issues (above) is the useful part. |

## 7. Operate

| Skylink | Ours today | Verdict |
|---|---|---|
| **Uptime**: monitors per address, 24-hour/7-day/30-day uptime, incident history, a public status page per client | Health probes every school every minute, incidents opened and closed, slowest answers, a public platform status page (`compliance.ts` `publicStatus`) and the admin's `/status` | **Extend.** Keep the probes' results so each school shows **uptime for 24 hours, 7 and 30 days** and its incident history on Technical (today only the last answer time and last problem). That number is what a support level (Service catalog) would promise. |
| **Utilization**: usage readings per client beside the contract | Students, storage and SMS per school (School → Plan, Billing → usage, Cockpit) | **Extend (small).** Add the signs of use the health score already reads (staff and families signing in, attendance marked) to the school's Overview over eight weeks, which is the "adoption trend" B4 left unbuilt. |
| **Alert channels**: Slack, Teams or email, attached to monitors and clients | Alerts connections (Slack, Discord, email) through `PlatformHub.alert`, one set for everything | **Extend (small).** Route alerts by kind (security, billing, schools down) to different channels, and Teams as a provider. |

## 8. Assure and bill

| Skylink | Ours today | Verdict |
|---|---|---|
| **Compliance → Security incidents** | Breaches with the 72-hour clock, the notice, per school | **Have.** |
| **Change records** (ISO 27001 change control of our own releases) | Releases with waves, Actions with a second person, the chained history | **Have**, in substance. An export of releases and approved risky actions for a date range as an .xlsx would make it an auditor's change record: **Build (small)**. |
| **Suppliers**: third parties with access, rate cards, risk review, which deployments use them | Sub-processors list (name, purpose, serves, region) | **Extend.** Add a review date and outcome, the contract or DPA file, and which schools use each (worked out from the Hub's routes per school). |
| **DSAR search**: find everything held about a person | Data requests across schools (`compliance/requests`), handled by each school | **Have** for schools' people. Tangent's own records about a person (console users, deal contacts) are small; a search across deals' contacts and the team would close it: **Build (small)** once contacts exist. |
| **Audit logs** with before and after, archived daily, deleted after retention | Chained history with verify, per school, filters, export; settings changes keep from/to | **Extend (small).** Record the address a change came from (sessions already know it) on each line, and a daily copy to file storage (backups already go there). Retention: keep everything for now. |
| **Invoices**: Draft, Proforma, Tax invoice, Paid, Void; PDF with **our seller details**; payments; reminders | Monthly invoices, send, part payments, take back, cancel with a credit note, dispute, reminders 3 days before and 3, 10, 20 after, a print from the browser signed only "Tangent" | **Extend.** (1) **Seller profile** (below) printed on every invoice and credit note. (2) A **proforma** before the tax invoice for schools that pay against one. (3) A real PDF (the school API's `pdf.ts` already makes them) attached to the email. |
| **Time logs** from GitLab | — | **Skip.** Not how Tangent bills. |

## 9. Settings

| Skylink | Ours today | Verdict |
|---|---|---|
| **Users**: activate, deactivate, groups | Team: invite, roles, switch off, reset an authenticator | **Have.** |
| **Groups** | Fixed roles | See section 1 (**Extend**). |
| **Seller profile**: our billing identity on invoices and contracts | Nothing: invoices print "Tangent" only | **Build.** Tangent's legal name, address, tax number (GSTIN), bank details for transfers, invoice number series and footer, under Console settings, used by invoices, credit notes and proposals. Needed before the first real invoice. |
| **AI settings**: a model gateway and a model per feature | The Hub's translation provider (Languages page drafts) | **Build later**, with the Assistant: one AI connection in Integrations and a model per use. |

## 10. Background jobs

Ours (`HealthPage` jobs list, `scheduleJob`, `job_queue`): health probes, backups and restore drills, OTP and session sweep,
console sweep, vault expiry, invoice and renewal reminders, cost alerts, the weekly summary, the audit fingerprint, and per
school fee reminders, fines, reconciliation, scans, retention and imports. Skylink's jobs that map to something above:
**drift check** (Sync), **uptime history** (Uptime), **next steps due** (CRM Today, into the weekly summary), **audit copy**
(Audit logs). The rest (AWS inventory, Inspector, tag and cost sync, scoring, outreach sending) belong to rows marked Skip.

## 11. Things Skylink does that we already do better

- A second person for risky changes with rules per action, and a chained, verifiable history.
- Provisioning a school from the console through editable blueprints, with retry and skip.
- Releases in waves that halt on errors.
- Support sessions: read-only, 30 minutes, with a reason and a visible banner.
- The vault (Skylink keeps credentials per deployment only).

---

## Recommended build order

Each step is one branch and one pull request, with its server tests, page checks and a browser flow.

1. **Seller profile** and invoices that carry it, plus the tenant's legal name and billing address (section 5, 8, 9). Needed
   before Tangent sends a real invoice.
2. **"Needs you" on Fleet** per permission (section 2). Turns the front page into the day's work.
3. **Activity timeline and Today** on Sales: log a call, next steps due, gone quiet; several contacts per deal (section 3).
4. **Invoice schedule, set-up fee, minimum and grace** on the contract (section 5).
5. **Change requests with stages and a thread** (section 6).
6. **Uptime history per school** and alert routing by kind (section 7).
7. **Custom console roles** and **allowed addresses** (section 1).
8. **Documents per school** with expiring share links (section 5).
9. **Drift check** on Health (section 6).
10. **Proposal options, pipeline forecast, discount approval** (section 5).
11. Later, with an AI provider chosen: the **Assistant**; with a sales team: **scoring** and **campaigns**; with paying
    premium schools: **support levels** and the service catalog.

## Decisions for the owner

| Question | Suggested |
|---|---|
| Tangent's legal entity, address and tax number for the seller profile | Yours to give |
| Invoice schedules to offer | Monthly, by term (three a year), yearly |
| Probability per deal stage for the forecast | 10 / 30 / 60 / 100% |
| Whether console roles can be made by super admins | Yes, behind a second super admin |
| Allowed addresses for console sign-in | Off by default; turn on once the team works from known places |
| An AI provider for the console Assistant | Decide with the app's assistant |
