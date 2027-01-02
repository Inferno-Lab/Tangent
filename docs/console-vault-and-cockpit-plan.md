# The vault and the founders' cockpit

**Status:** built on 2026-12-01. Written for the founders in plain words: each part says what you see, what it protects
against and what happens when something goes wrong. Where the first plan (2026-11-29) and what was built differ, the built
version is described first and what was not built is named (A8, end of B0). The rest of Part B is the first plan, kept for
what is still to come.

- **The vault** (Console → Vault): one place for every password, key, code and secret file Tangent depends on, open to every
  super admin and nobody else.
- **The founders' cockpit** (Business → Cockpit, Business → Sales): money in, money owed, what each school costs, how each
  school uses Tangent, a weekly summary by email, and a sales and renewals tracker.

The console's own guards were tightened first (`docs/HANDOFF.md` §24, §25). The vault relies on them: it is exactly as safe
as the way someone becomes a super admin.

---

## Part A. The vault

### A1. What it is for

Today Tangent's most important secrets live in many places: the keys Render keeps for the server, the database owner's
password at Neon, the Google Play and Apple accounts, the Firebase files, payment and messaging providers' dashboards, the
domain registrar, bank logins, the recovery codes for each of those accounts, contracts and registration papers. Some are in
someone's head, some in a chat, some in a spreadsheet. If one founder is unavailable, or one account is lost, the business
can be locked out of something it cannot replace.

The vault puts all of them in one place, so that:

- every founder can find what they need in seconds, without asking;
- nothing is lost when a laptop, a phone or a person is;
- every look, copy and change is recorded, and the others hear about the important ones;
- a copy of the database alone does not reveal what is inside (A4 says what it does not protect against).

**What it is not.** It is not where the running platform reads its secrets from: the server still needs the keys of the
messaging, payment and storage providers to work, and those stay in Integrations, sealed as they are today. The vault holds
the people's copy of those (and everything else); later, a button can send a key from the vault into Integrations, so it is
typed only once. It is also not for schools or for Tangent's other staff: only the founders.

### A2. What goes in it

Each item has a kind, so the vault knows which fields to show and which to keep hidden:

| Kind | What it holds | Examples |
|---|---|---|
| Account sign-in | address, username, password, the account's authenticator (the vault shows its live six-digit code), backup codes, notes | Render, Neon, GitHub, Google Play Console, App Store Connect, Firebase, the registrar, Slack |
| Key or token | the key, which service and which environment (test or live), what it may do, when it expires, who changes it | payment provider keys, messaging keys, the AI provider key |
| Database | address, user, password, database name | the registry's owner login, a school database's emergency login |
| Server and SSH | private and public key, its passphrase, which machines | a build machine, a future cell |
| Certificate | the certificate and its private key, when it expires | a custom domain's certificate, Apple push certificates |
| App signing | the Android signing key file and its passwords, Apple's signing files | the upload key every school app is signed with |
| Bank and payments | sign-in and the account details you need to give others | the business bank account, the payment provider's dashboard |
| Document | any file | incorporation papers, contracts, the DLT registration, tax registrations, insurance |
| Secure note | free text | how to reach the bank's manager, what to do if the domain lapses |
| Recovery codes | the one-time codes accounts give you to get back in | the codes for Google, Apple, GitHub, the registrar |
| Settings bundle | many named values together, like a configuration file | the server's environment settings |

Items live in **folders** you name, for example "Platform", "App stores", "Money", "Legal", "Messaging". Every super admin
sees every folder.

### A3. Who can open it

- **Every super admin, with nothing more to type.** The owners chose this (2026-12-01): opening the vault is as easy as
  opening any console page. A super admin signed in to the console (password and authenticator code) sees Console → Vault
  and opens it.
- **Nobody else.** Support, implementation, release, finance, compliance and auditor roles never see it: the menu leaves it
  out, the page shows "For super admins only", and the server refuses every vault request without the `vault.use`
  permission, which only the super admin role holds.
- **So the lock is on becoming a super admin.** Only a super admin can make another one, and it needs a second super admin's
  approval (Team → Approvals). An invitation link or reset code for a console account is shown only to super admins (the Test
  inbox and Integrations activity used to show them to every role that could open those pages; that hole is closed). Taking
  the role away, or switching a person off, ends their sessions at once.

### A4. How it keeps things safe, in plain words

- **Sealed before it is stored.** Every item's name, address, username, password, authenticator key, notes, fields and files
  are sealed with the server's sealing key (`SECRETS_KEY`) before they reach the database. A copy of the database alone shows
  only sealed text. Only an item's folder, kind, owner, dates and sizes stay open, for reminders and the health page.
- **The sealing key can be changed.** Changing `SECRETS_KEY` (keeping the old one as `SECRETS_KEY_PREVIOUS` for one start) reseals
  every vault item, version and file with the new key, as it does the other sealed values.
- **A school's database never holds it.** The vault lives in the registry (the console's database), in tables the school
  API's database role cannot read.
- **Every look is recorded.** Opening an item, copying a value, downloading a file, opening an earlier version, adding,
  changing, deleting, importing and downloading a locked copy each go into the item's history and the console's chained
  history (where a removed or changed line shows). Imports, locked-copy downloads and restores also go to the team's Alerts.

**What this does not protect against, said plainly.** The server can open the vault (that is what lets a super admin open it
with nothing more to type). Someone who takes over the server, or gets both the database and the sealing key, can read it, and
so can anyone who becomes a super admin. That is the price of no extra password; the first plan's design (a vault password
and a secret key only the founders hold) stays the stronger option if that trade ever changes.

### A5. Day to day

- **Find** an item by any part of its name, address, username or folder; filter by folder, by kind, or starred only.
- **Kinds**: account sign-in (with its authenticator), key or token, database, server and SSH, certificate, app signing, bank
  and payments, recovery codes, settings bundle, document, secure note. Each kind shows its own fields; any item can add up to
  24 more, each hidden until shown or several lines long.
- **Open** an item: every secret is hidden until you press Show. **Copy** puts it on the clipboard and clears it after 30
  seconds (unless something else was copied since). An account's **authenticator code** shows and refreshes by itself, so any
  founder can sign in to a shared account without passing a phone around.
- **Make a strong one** fills in a 22-character password made in your browser.
- **Files**: up to 20 per item, 10 MB each, sealed like everything else.
- **Earlier versions**: the last 50 of each item are kept. Look at one (its secrets hidden until shown) and put it back with
  one click; the current one is kept as a version too.
- **Two founders changing one item at once**: the second save is refused ("Someone else changed it meanwhile") instead of
  quietly replacing the first; close it and open it again to see theirs.
- **Owner and dates**: each item can name who looks after it, when it expires and how often it should change. The list shows a
  chip in the last 30 days; the team's Alerts hear at 30, 7 and 1 days before, and on the day.
- **Health** (Vault → Health): expired, expiring soon, due to change, the same password in more than one item, weak
  passwords, not changed in a year, sign-ins without an authenticator, and items nobody looks after.
- **Bin** (Vault → Bin): a deleted item waits 30 days with its files and versions, can be restored until then, then goes for
  good. "Delete for good" empties it earlier, after a question.

### A6. Moving things in, and a copy of everything

- **Import from a password manager**: a CSV exported from Bitwarden, 1Password, LastPass, Chrome or a spreadsheet becomes
  sign-ins, into a folder you choose or each row's own. A row already in the vault (same name, address and username) is left
  out, so importing twice doubles nothing. The page reminds you to delete the CSV afterwards.
- **Download a locked copy** (Vault → More): every item and file in one `.tangentvault` file, locked with a passphrase you
  choose (at least 12 characters; scrypt and AES-256-GCM). Tangent cannot open it without the passphrase.
- **Restore a locked copy**: choose the file and type its passphrase; items already in the vault are left as they are. A wrong
  passphrase or a damaged file is refused and nothing changes.
- **Without the console at all**: `node tools/vault-open.mjs <file>` opens a locked copy on any computer with Node, for when
  Tangent itself is down.

### A7. When things go wrong

| What happened | What happens |
|---|---|
| A founder leaves, or their account may be in someone else's hands | Take away the super admin role or switch them off under Team: their sessions end at once. Then change at each service what the vault held (each item's history shows what they opened). |
| A super admin's password is stolen | Signing in still needs their authenticator code, and a new device is alerted. |
| Someone copies the database | Only sealed text, unless they also have `SECRETS_KEY`. |
| The server or `SECRETS_KEY` leaks | Treat the vault as read: change the most important passwords at their services, then change `SECRETS_KEY` (everything is resealed at the next start). |
| The console's database is lost | Restore its backup, or restore the latest locked copy. Download one regularly and keep it off our platform. |
| `SECRETS_KEY` is lost | Every sealed value, the vault included, can no longer be opened. Set a new key and restore the latest locked copy: that is why the sealing key itself must also be kept outside the vault (a locked copy, or a sealed envelope). |
| An item deleted by mistake | Vault → Bin → Restore, within 30 days. |
| A password changed by mistake | Open the item → Earlier versions → Look → Put this version back. |
| A file over 10 MB | Refused with the limit shown. |

### A8. Not built (from the first plan)

The vault password, secret key, Emergency Kit, passkeys, vault membership apart from the super admin role, collections
limited per founder, auto-lock, the recovery kit, emergency access, one-time links for outsiders, the leak check, screen-share
blur, the console on its own address (`CONSOLE_HOST`, needs a domain) and a desktop app. Most of these existed to protect the
vault from the server and from a super admin; the owners chose easy access for every super admin instead.

---

## Part B. The founders' cockpit

### B0. As built (2026-12-01)

Who sees it: super admins and the **finance** role, and anyone else given `billing.read` (they look; changing prices,
payments, deals and costs needs `billing.write`, and setting a school up from a deal also needs `schools.write`).

- **Business → Cockpit → Revenue**: monthly recurring revenue and the year at today's numbers; what changed since last month
  (new, grew, shrank, left, net); kept over a year; the next three months (with and without trials converting); by plan,
  module, country and currency; the largest schools; schools in their trial and what they would pay. A school whose contract
  has no exchange rate to the price-list currency is listed apart as "not priced", never guessed.
- **Money owed**: every sent, unpaid invoice with what is left and how late, in buckets (not due, up to 30, 31 to 60, over 60
  days late) per currency, the reminders already sent, disputes, and schools that paid more than invoiced (credit).
- **Billing** now records **part payments** (an amount, or empty for all that is left), **takes back** the last payment (a
  bank reversal), marks an invoice **disputed** (reminders stop) and closes the dispute, and cancels an unpaid invoice with a
  **credit note** and a reason. **Reminders** go by email 3 days before the due date and 3 and 10 days after; at 20 days the
  team's Alerts are told to call. Each is listed on the invoice.
- **Costs**: per school and month, its messages (each provider's price), storage and database (priced per GB you set, else
  shown as sizes), what it pays and the margin; platform costs for all schools once; a monthly budget. Alerts at 80% and 100%
  of the budget and when a school's message cost jumps against its week.
- **School health**: a score from 0 to 100 from the last weeks (staff and families signing in, attendance on school days, its
  own off days and holidays left out, invoices on time, Tangent's reliability, open requests), the reasons in words and what
  to do. Settling in (no score) until four weeks after go-live is marked; paused schools and schools whose database does not
  answer are shown as such. Kept ten minutes, or until a school is added, paused or taken live; "Check again" works it out now.
- **Weekly summary**: the same numbers once a week by email to every super admin and finance person, and on the page with
  "Email it to me now". Vault items expiring or due appear only as a count.
- **Business → Sales**: deals with contact, source, size, stage (first contact, demo, proposal, agreed, lost with a reason),
  next step and date, plan, modules and discount, the yearly and monthly price from the price list, and a printable
  proposal. A similar school name warns before saving a twin ("Save anyway"). An agreed deal starts the new-school wizard
  with its details (once; opening it again returns to the same draft). The open stages are a board: a deal is dragged on,
  or moved from its own menu. **Renewals** lists each school's contract end (set on
  the school's Details), the last day to give notice (60 days by default), and the team hears 90, 60 and 30 days before it.

**Not built yet**: a payment link on invoices and payments marking themselves paid (needs Tangent's own payment provider
account), tax invoice formats per country, adoption trends over eight weeks and module use in the health score, per-founder
time zones for the summary, groups of schools in one deal, discount approval, a renewal carrying a new price, and the
"suggest pausing a late school" prompt.

### B1. What it is for

Today the console shows each school's health, plan and invoices, but nothing tells you, in one place, how the business is
doing: how much comes in each month, who owes what, which schools are growing or drifting away, what each school costs us,
and which deals and renewals are coming. The cockpit is a set of pages under a new **Business** menu (beside Billing and
Compliance), a weekly email, and a simple sales tracker. It uses what Tangent already records: plans and prices, invoices,
schools' student numbers, messages sent and their cost, health checks, sign-ins and support requests.

Who sees it: super admins and the **finance** role (money pages); compliance and auditors can read it; nobody else.

### B2. Money coming in

**What you see** (Business → Revenue):

- **Monthly recurring revenue**: what all live schools pay per month on their plan and add-ons, today. Also as a yearly
  figure.
- **Change this month**, split into its causes: new schools, schools that grew (more students, more modules), schools that
  shrank, schools that left. This shows whether growth comes from new sales or from existing schools.
- **Kept revenue**: of what existing schools paid a year ago, how much they pay now (above 100% means existing schools grew
  more than others left).
- **By plan, by module, by country, by currency**, and the ten largest schools.
- **Trials**: schools in a trial, when each ends, and what they would pay.
- **Forecast**: the next three months if nothing changes, and with the trials that are likely to convert.

**Edge cases and how they are counted:**

| Case | How it is counted |
|---|---|
| A school in its trial | Not revenue; shown under Trials with what it would pay |
| A school that joins mid-month | Counted from the day it went live; its first invoice is for the part of the month |
| A school paused for not paying | Still counted in recurring revenue while it is a customer, marked "paused"; leaves the figure when it is offboarded |
| A school billed in another currency | Converted at the rate in its contract for the totals, shown in its own currency on its row; a school with no rate is listed as "not priced" rather than guessed |
| Students count goes up or down during the month | Revenue follows the count on the month's last day, as invoices do today |
| A discount or an agreed price | The agreed price is used; the list price is shown beside it |
| A refund or credit note | Taken off the month it was given, never rewriting earlier months |
| A school with several branches | Each branch is a school; a group view adds them up when the group module exists |

### B3. Collecting Tangent's own invoices

Today invoices are made and emailed, and someone marks them paid by hand. Planned:

- **A payment link on each invoice** through Tangent's own payment provider account (the school pays by card, bank transfer
  or the local methods its country uses). Paid invoices mark themselves paid, with the provider's reference.
- **Reminders by schedule**: a friendly note 3 days before the due date, then 3 and 10 days after, then a call task for a
  founder at 20 days. Every reminder is listed on the invoice.
- **Tax invoices** in the format each country needs, with Tangent's tax number, and **credit notes** for corrections.
- **Money owed**: who owes what, how late (under 30 days, 30 to 60, over 60), and the total.

**Edge cases:**

| Case | What happens |
|---|---|
| A school pays part of an invoice | The invoice shows what is left; reminders continue for the rest |
| A school pays twice | The second payment is held as credit for the next invoice, and a founder is told to offer a refund |
| A school pays by bank transfer outside the link | A founder records it (reference and day), as today |
| The wrong amount arrives | Recorded as part payment or credit; nothing is rounded silently |
| A payment is reversed by the bank | The invoice goes back to unpaid, the school's contact and a founder are told |
| An invoice was wrong | Never edited after sending: a credit note cancels it and a new invoice is made |
| A school disputes an invoice | Reminders stop while it is marked "in dispute", with a note of why |
| Paying in a different currency than the invoice | The provider converts; the invoice records what arrived and the difference |
| A school is many months late | The cockpit suggests pausing it; pausing stays the console action it is today, with its own rule in Console settings |

### B4. How each school is using Tangent (school health)

**What you see** (Business → School health): every school with a **health score** from 0 to 100 and the reason in words, sorted
so the ones that need attention come first. The score combines:

- **Use**: how many staff and families sign in each week compared with the school's size; whether attendance is marked
  every school day; whether the modules it pays for are used.
- **Adoption over time**: rising, steady or falling over the last eight weeks.
- **Support**: how many requests and problems the school raised, and how fast they were answered.
- **Paying**: invoices on time or late.
- **Reliability**: whether Tangent itself was slow or down for them.

Each school's page then shows the same signals over time, and a short list of what to do ("Families are not signing in:
send the invitation reminder from Students → On the app").

**Edge cases:**

| Case | What happens |
|---|---|
| Holidays and weekly off days | Days the school is closed (its own calendar) are left out, so a holiday never looks like a drop |
| A school that just went live | Shown as "settling in" for its first four weeks, with no score |
| A very small school | Compared with its own size, never with large schools' totals |
| A school that turned the app off for families | Family sign-ins are left out of its score |
| Exam weeks and term ends | Compared with the same period's usual pattern once a year of data exists |
| Data arriving late (a school that imports attendance weekly) | Its attendance signal looks at the week, not the day |
| A school that is paused | No score; shown as paused |

The score's rules are written down on the page, so a founder can see why a school scored as it did; we will tune them with
you after a month of real use.

### B5. What each school costs us

**What you see** (Business → Costs): for each school, and in total, each month:

- **Messages**: texts, WhatsApp and emails sent, and what they cost (Tangent records each message and its provider's price
  today).
- **Storage**: how much space its files and backups take, and its cost.
- **Database and hosting**: its share, by the size of its database (shared costs are split by size, and the page says it is
  a share, not a measured amount).
- **Margin**: what the school pays minus these costs.

**Alerts**: a school whose message costs double in a day (often a mistake or abuse), a school that costs more than it pays,
and the month's total going over a budget you set.

**Edge cases**: free tiers (shown as zero cost with a note), a provider changing its prices (the price on the day each
message was sent is used), messages that failed (not counted unless the provider charges for them), costs Tangent pays for
all schools together (the test track, monitoring) shown once as "platform", not spread.

### B6. The weekly summary

Every Monday morning (in each founder's own time zone), an email and a page with:

- money: recurring revenue and its change, invoices paid and owed;
- schools: new, gone live, paused, left; the five with the lowest health and why;
- the week's incidents, errors and failed backups or restore drills;
- requests waiting for a founder (Approvals, schools' requests);
- what expires in the next 30 days: contracts and domains by name; vault items only as a count by collection (the server
  knows their dates, never their names or contents; the names show once you open the vault).

If nothing changed it says so in one line. If something important happens mid-week (a school goes down, a payment is
reversed), that goes to the Alerts at once, not into the summary. If the email cannot be sent, the summary is still on the
page and the Alerts say the email failed.

### B7. Sales and renewals

A simple tracker, not a full sales system:

- **Leads and deals**: a school, its contact, where it came from, its size, the stage (first contact, demo, proposal,
  agreed, lost), the next step and when, and notes.
- **Proposals** made from the price list (plan, add-ons, students, any discount), in the school's currency, as a PDF.
- **Agreed → set up**: an agreed deal fills the onboarding wizard's first page (name, country, contact, plan), so nothing is
  typed twice.
- **Renewals**: each school's contract end date, its notice period, and reminders 90, 60 and 30 days before; a renewal can
  carry a new price.

**Edge cases**: the same school entered twice (the tracker warns on a similar name or contact), a group of schools
negotiating together (one deal with several schools), a contact who leaves the school (keep the history, add the new one),
a lost deal coming back (reopened, with its history), a discount that needs a founder's agreement above a level you set.

### B8. Build order

1. **Revenue and money owed**: uses what billing already records; no new outside account needed.
2. **Collecting invoices**: payment links and reminders. Needs Tangent's own payment provider account (yours to open), tax
   invoice formats per country.
3. **Costs**: messages first (already recorded), then storage (measured each night), then the database share.
4. **School health**: needs a few weeks of sign-in and usage data to be meaningful; built with "settling in" from the start.
5. **Weekly summary**: once 1 to 4 exist, it adds them up.
6. **Sales and renewals**.

Each page gets the console's usual states (loading, empty for a brand-new install, error, read-only for roles that may only
look), tests of the sums against invoices it should match, and the page and flow checks.

### B9. Decisions for you

| Question | We recommend |
|---|---|
| The payment provider for Tangent's own invoices | The one you already use for schools in India, and Stripe elsewhere |
| Reminder schedule | 3 days before, then 3, 10 and 20 days after |
| When the cockpit suggests pausing a late school | 45 days late |
| Monthly cost budget for alerts | A figure you choose; the alert goes at 80% and 100% |
| What counts as a weekly active family | Signed in to the app at least once that week |
| Who besides founders sees money pages | The finance role only |
