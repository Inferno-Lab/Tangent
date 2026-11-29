# The vault and the founders' cockpit: the plan

**Status:** planned, not built. Written 2026-11-29 for the founders. It is in plain words on purpose: each part says what you
will see, what it protects against, what can go wrong and what happens then. Where the plan needs a decision from you, it
says so and gives the choice we recommend.

Two things are planned here:

- **The vault**: one safe place inside the console for every password, key, code and secret file Tangent depends on, open
  only to the founders (super admins), and built so that even someone who broke into our servers could not read it.
- **The founders' cockpit**: the pages that tell you how the business is doing (money in, money owed, which schools use
  Tangent well and which are drifting, what each school costs us), a weekly summary by email, and a simple sales and
  renewals tracker.

The console's own guards were tightened first (`docs/HANDOFF.md` §24). The vault relies on them: it is only as safe as the
way someone becomes a super admin.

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
- a break-in at our hosting, our database provider or our code still does not reveal what is inside.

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
| Platform keys | the server's own master keys | the sealing key, the token signing key, the backup key |
| Bank and payments | sign-in and the account details you need to give others | the business bank account, the payment provider's dashboard |
| Document | any file | incorporation papers, contracts, the DLT registration, tax registrations, insurance |
| Secure note | free text | how to reach the bank's manager, what to do if the domain lapses |
| Recovery codes | the one-time codes accounts give you to get back in | the codes for Google, Apple, GitHub, the registrar |
| Settings bundle | many named values together, like a configuration file | the server's environment settings |

Items live in **collections** you name, for example "Platform", "App stores", "Money", "Legal", "Messaging". A founder may
be given some collections and not others (for example, a third founder who handles sales could have "Money" but not
"Platform").

### A3. Who can open it

- **Only super admins**, and **being a super admin is not enough**. A founder is a member of the vault only after an
  existing member lets them in, and that needs a second founder's approval. This matters because, until now, one super
  admin could make another; the console's guards now stop that, and the vault adds a second lock: the way the vault is
  locked (A4) means that nobody can read it unless a member has given them their own key to it.
- Support, implementation, release, finance, compliance and auditor roles never see it, not even its list of items. The
  console's search does not find vault items.
- A member can be limited to some collections.
- **Opening the vault always asks again**, even when you are signed in to the console: your vault password (or your
  passkey) and a fresh code from your authenticator. It locks itself after 10 minutes of not being used, when the computer
  sleeps, and when you sign out.

### A4. How it keeps things safe, in plain words

Think of a safe deposit box whose key only you hold, kept in a bank that cannot open the box.

- **Everything is locked on your own computer before it is sent.** When you save an item, your browser locks it with a key
  that never leaves your computer unlocked. Our servers only ever store the locked box. Someone who copied our whole
  database, broke into our hosting, or read our server's memory would get locked boxes and nothing to open them with. This
  is how 1Password and Bitwarden work, and the main reason to build it this way: Tangent's console runs on the same server
  as the school API that every parent's phone talks to, so the vault must not depend on that server staying safe.
- **Two things open your key: a password you know and a secret key you keep.** The vault password is one you choose (it is
  not your console password). The secret key is a long random code made on your computer when you join, kept on your
  devices and printed on your **Emergency Kit** (one page you print and keep somewhere safe at home). Someone who guesses or
  steals your vault password still needs the secret key, and someone who steals a database copy cannot try passwords
  against it, because without the secret key they would have to guess something as long as a 30-letter random word.
- **A passkey can stand in for the password.** On a laptop or phone that supports it, you can open the vault with your
  fingerprint or face (a passkey). A passkey cannot be typed into a fake website, so it also protects against the most
  common attack: a convincing fake sign-in page. We will add passkeys for signing in to the console itself at the same time.
- **Each founder holds their own copy of the key to each collection, locked for them alone.** Letting someone in means a
  member's browser makes them their own copy. Taking someone out means the collection gets a new key, and every member gets
  a new copy (the vault does this by itself).
- **Each item is tied to its place.** A locked item cannot be cut out and pasted into another item's place without it showing
  as damaged.
- **What the server can see, and why.** Only what reminders and the history need: which collection an item is in, its kind,
  who looks after it, when it expires or is due to change (only if you give a date), its size, and when it was made or
  changed. Never its name, address, username, password, notes or files.
- **The vault lives at the console's own address**, never at the school admin's address, with the strictest browser rules
  we can set: it loads nothing from anywhere else (not even fonts) and refuses to run anything it did not ship. This needs
  `CONSOLE_HOST` set up (`docs/HANDOFF.md` §8.2), which needs a domain from you.

**The one weakness we cannot remove, said plainly.** Because the vault is a web page, it is as safe as the page your browser
receives. If someone could change the console's code on our server or in our repository, they could change the page to
copy what you type. We reduce this risk: the code only reaches the server through a reviewed pull request with green
checks, every published page is fingerprinted and checked by the browser, and the vault's page warns if its code changed
since you last opened it. A small desktop or command-line app, which does not take its code from the server each time, is
the stronger option for later (A13).

### A5. Day to day

- **Open** the vault from the console's menu (Console → Vault). It asks for your vault password or passkey, and a code.
- **Find** an item by typing any part of its name, address, tag or notes. Search happens on your computer, after the vault
  is open; the server never sees what you searched for.
- **Copy** a password or key with one click: it is cleared from the clipboard after 30 seconds. **Reveal** shows it on
  screen until you hide it again or leave the item. Each copy and reveal is recorded.
- **Live codes**: an account's six-digit authenticator code is shown in the item and refreshes by itself, so a shared
  account (Render, Google Play) can be signed in to by any founder without passing a phone around.
- **Add** an item from its kind's form, or **drop a file** onto it. A **generator** makes strong passwords (random letters,
  or easy-to-type word phrases) when you create or change an account.
- **History**: every item keeps its earlier versions. If someone changes a password by mistake, the previous one is one
  click away.
- **Owner and reminders**: each item can name who looks after it and how often it should be changed. The vault reminds that
  person (and shows it on the vault's front page) before something expires or is due to change.
- **Health**: a page that lists weak, reused or old passwords, items with no owner, keys that have not been changed for a
  long time, and accounts without an authenticator. It is worked out on your computer.
- **Where it is used**: an item can be linked to the Integrations connection that uses the same key, so when you change it
  at the provider you know what else to change.

### A6. Letting a founder in, and taking one out

**Letting someone in:**

1. They must already be a console super admin (which itself needed a second founder).
2. A member chooses "Add to the vault" and which collections. A second founder approves it in Approvals.
3. The new member opens the vault for the first time: they choose their vault password, their secret key is made, and they
   print their Emergency Kit. Only then does a member's browser give them their copy of each collection's key (the next time
   any member opens the vault, it happens by itself).
4. Everyone hears about it in the team's Alerts.

**Taking someone out** (they leave, or their account may be in someone else's hands):

1. Any member chooses "Remove from the vault". This takes effect **at once** (no waiting for approval), because removal is
   how you stop an attacker; the others are told immediately.
2. The collections they had get new keys, and every item is locked again with them, the next time a remaining member opens
   the vault.
3. The vault then lists **every item that person could see**, so you can change those passwords at the services themselves.
   This step matters: a person who was in the vault may have copied things while they were a member, and no software can
   take back what someone already knows.

### A7. When things go wrong: recovery

| What happened | What you do | What the vault does |
|---|---|---|
| You forgot your vault password | Ask another founder to **recover** you: you set up again (a new vault password, a new secret key, a new Emergency Kit), and they approve | Their browser makes you new copies of each collection's key; nothing in the vault is lost, and everyone is told |
| You lost your phone (authenticator) | Another super admin resets your authenticator under Team (it needs a second super admin) | The vault asks for your vault password and secret key, then your new authenticator |
| You lost the laptop the secret key was on | Type the secret key from your Emergency Kit on your new laptop | Works as before; the lost laptop's sign-in can be ended from My account |
| The laptop was stolen **while the vault was open** | From any device, end that laptop's sign-in (My account) and tell the others | The vault locks on that device at its next request; treat everything it showed as seen and change the most important passwords |
| Every founder lost access at once (the worst case) | Use the **recovery kit**: one recovery key, printed and split into three parts kept by three trusted people or places; any two parts together open everything | Made when the vault is set up; checked once a year ("can we still recover?") |
| A founder dies or cannot act | **Emergency access**: a named founder asks for access to the other's collections; it opens after a waiting period you choose (for example 48 hours) unless the owner says no | The owner is told at once and can refuse |
| Our database is lost | Restore the console's backup | The vault comes back as it was in that backup; items saved after it are gone (you are warned on restore) |
| Render, Neon or GitHub account is lost | Use the **offline copy** (below) | The vault reminds the founders monthly to download an encrypted copy of the vault, kept off our platform |

**The offline copy.** Once a month the vault asks a founder to download one encrypted file of everything, locked with the
recovery key, to keep somewhere off our platform (a drive in a safe). Without it, a vault that lives on our own servers could
be lost with them.

**If all of these are lost** (every founder's password and secret key, the recovery kit and the offline copy), the contents
cannot be recovered by anyone, including us. That is the price of nobody else being able to open it. The set-up page says
this in plain words before the vault is created.

### A8. What the others hear about

Sent to the team's Alerts (Slack, Discord or email) as they happen:

- someone was added to or removed from the vault, or their collections changed;
- the vault was opened from a device that person has not used before;
- several wrong vault passwords or codes in a row (after 5, that person's vault stays locked for 15 minutes);
- the whole vault, or a whole collection, was downloaded;
- the recovery kit or emergency access was used, asked for, or changed;
- an item in "Platform" or "Money" was revealed or copied (other collections: recorded, not alerted, unless you choose).

Everything else (each item opened, copied, revealed, added, changed or deleted, by whom and when) is in the vault's own
history, kept as a chain like the console's history, so a line changed or removed later shows.

### A9. Sharing outside the founders

Sometimes a key has to go to someone else: a contractor setting up the app stores, an accountant needing a portal login.
**Off by default.** If you switch it on, a founder can make a **one-time link**: it opens once, or until a time you choose,
it can need a short password you tell the person separately, and the link itself carries the key to open it, so our server
cannot read it either. Making one is recorded and alerted. A safer habit, recommended in the page itself: give the contractor
their own account at the service instead of a shared password.

### A10. Moving things in

- **From a spreadsheet, 1Password or Bitwarden**: their export files are read on your computer and become items; the
  original file should then be deleted (the page reminds you, and does not upload the file anywhere).
- **From where secrets live now**: a guided checklist for the first week ("Render: the sealing key, the token key, the
  backup key, the first admin password; Neon: the owner login…"), so nothing is forgotten.

### A11. Scenarios we designed for

| Scenario | What happens |
|---|---|
| Someone steals a founder's console password | They still need the authenticator code to sign in, then the vault password (or passkey) and the secret key to open the vault. Their sign-in from a new device is alerted to everyone. |
| Someone steals a founder's password **and** phone | Still no vault: they need the vault password and the secret key too. |
| A fake console sign-in page (phishing) | A passkey refuses to work on a fake site; a password typed there still does not open the vault without the secret key. Phishing is why passkeys are part of the first phase. |
| Someone with a database copy | Only locked boxes. They cannot even try passwords against them without each founder's secret key. |
| Someone breaks into the server | Same: the server never had anything unlocked. They could try to change the page founders receive; the fingerprint checks and the "this page changed" warning are there for that, and alerts go out if the console's code changes outside a release. |
| A super admin account is taken over | It cannot join the vault on its own (a member must let it in, with a second founder). If it was already a member, the others remove it (at once) and change what it could see. |
| Two founders change the same item at the same time | The second save sees the first and asks which to keep; both versions are kept in history. |
| A founder works offline | The vault does not open without the server: there is no offline mode on the web (the Emergency Kit and the offline copy are the fallback). |
| A very large file | Files up to 100 MB; larger ones are refused with the limit shown. |
| A file you meant to keep, deleted by mistake | Deleted items stay in the bin for 30 days, then go for good (a second founder can empty the bin earlier). |
| Screen sharing during a meeting | Values are hidden until revealed; the vault can be set to blur itself while you share your screen (the browser tells it). |
| Leaving the laptop open | It locks after 10 minutes without use, and when the laptop sleeps or the tab is hidden for long. |
| A browser extension reading pages | The vault cannot fully stop an extension you installed; the set-up page recommends a browser profile with no extensions for the console. |
| A founder leaves on bad terms | Removed at once; the vault lists what they saw; change those first ("Platform" and "Money"). |
| A request from the police or a court for what is in it | We can hand over only locked boxes; only the founders can open them. |
| Restoring the console from an old backup | The vault is as it was then; the restore page warns that items saved since will be missing and the offline copy may be newer. |
| A key expires unnoticed | Expiry reminders go to the item's owner 30, 7 and 1 days before, and to the Alerts on the day. |
| A password found in a public leak | The optional leak check compares a short, scrambled fingerprint of each password with a public list of leaked ones; the password itself never leaves your computer. Off by default; asks first. |

### A12. What we will not do (and why)

- **No "forgot everything, reset it for me" button.** Nobody, including Tangent, can open the vault for you. Recovery is
  the Emergency Kit, the recovery kit, emergency access and the offline copy.
- **No access for non-founder roles**, even read-only.
- **No reading the vault from the running platform.** The servers do not need it, and must not be able to.
- **Not a replacement for each service's own security.** Every important account should still have its own authenticator;
  the vault's health page points out the ones that do not.

### A13. Build order

Each phase is usable on its own, and nothing in a later phase changes what an earlier one stored.

1. **Ground work**: the console on its own address (`CONSOLE_HOST`, needs your domain), passkeys for signing in to the
   console, the vault's set-up page (vault password, secret key, Emergency Kit), membership with approval, collections, the
   first item kinds (sign-ins with live codes, keys, notes, files), copy and reveal, auto-lock, the vault's history and
   alerts, removal with new keys, and from the very first item **the recovery kit and the offline copy**: a vault that
   holds anything must already be recoverable if every founder lost access.
2. **Living with it**: every item kind, versions, owners and reminders, the generator, the health page, moving things in
   (spreadsheet, 1Password, Bitwarden) and the first-week checklist, the bin.
3. **Recovery, the rest**: recovering a founder who forgot their vault password, emergency access with its waiting
   period, the yearly recovery check.
4. **Extras**: one-time links (off by default), the leak check (off by default), "send this key to its Integrations
   connection", screen-share blur.
5. **Later**: a desktop or command-line app that does not depend on the web page.

Each phase ends with its checks: tests that the server never receives anything unlocked, that a removed member's old copy
opens nothing new, that a changed or swapped item shows as damaged, that recovery works from the printed kit, and the
console's page and flow checks.

### A14. Decisions for you

| Question | We recommend |
|---|---|
| The console's own address (needs a domain at Render) | `console.<your domain>`, before the vault ships |
| How long before it locks itself | 10 minutes |
| Who holds the three parts of the recovery kit | Two founders and one sealed envelope with a lawyer or in a bank safe |
| Emergency access waiting period | 48 hours |
| Which collections alert on every reveal or copy | "Platform" and "Money" |
| One-time links for outsiders | Off; switch on only if needed |
| The leak check | Off; switch on after reading what it sends |

---

## Part B. The founders' cockpit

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
