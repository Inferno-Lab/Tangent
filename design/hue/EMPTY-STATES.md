# Empty states

Approved by the owner on 10 November 2026, together with Tangent Hue ([README](README.md)). Built: the web kit is `packages/web-ui/src/empty/` (its scenes generated from the boards by `build.mjs`), the app's `lib/core/widgets/empty_kit.dart`. Modules added since have their own scenes on `EmptyAdmin6`–`8` and `EmptyConsole5`–`6`; the inventory below is the first set.

The source of truth is the boards: `src/EmptyFrame.html` (the kit), `src/EmptyAdmin*.html`, `src/EmptyConsole*.html` and `src/EmptyApp*.html`, with `empty.css` for the kit's CSS. They are on the canvas pages **Empty states · admin / console / app**. Build with `node build.mjs`; check them with `node qa.mjs @e EmptyAdmin1`.

## The rules

1. **No shared layout.** Each page has its own composition, drawn from what the page does (its grid, its receipt, its shelf, its route). The owner rejected one shared two-column frame: "every empty state has the same structure and the same layout".
2. What *is* shared is the kit: the words block and the scene parts.
3. **Words:** a heading that says it is empty ("No homework has been set yet"), one line of at most 60 characters on what the page is for, one main button that fixes it; a second link only when truly needed; never a dead end. No hint box, no paragraph (the owner, 31 December 2026: too many words made an empty page look full). Where a school cannot fix it itself, the button asks Tangent (a setting Tangent keeps or has locked; the school sets the rest itself).
4. **Scene:** one finished picture, built only from the product's own parts (cards, rows, tags, bars, tiles). **Nothing in it moves** (the owner, 1 January 2027: the 10 s stories made people wait for something to appear): no entrance, no loop, no count-up. No images or icons inside it. `aria-hidden`, nothing clickable. `rules.test.ts` and `design_rules_test.dart` fail on anything that moves.
   **It never looks like a skeleton**: soft grey bars on a white card are how the product says “loading”, so a scene is a poster in the school's colour: the ground is its soft tint, paper is white (a lighter step of the ground in the dark), lines are two steps of the hue, and chips, discs and blocks are solid.
5. **No words or figures in the scene.** An invented name or amount reads as the school's own record. The boards keep their sample text (it sets each bar's length); `EmptyState.tsx` draws every text outside the words block as a bar of the school's colour, and the app's `empty_kit.dart` draws bars.
6. **Tokens only**, so light, dark and every school colour work.
7. **Narrow** (below about 760 px): every web composition falls back to one column, and on a phone the scene is drawn smaller, whole, never with its parts squeezed. On the phone each page has its own arrangement (see the app boards).
8. **Page icons** in labels and buttons come from `icon-map.mjs` (`[[es:@fees|…]]`), so the empty state, the menu and the app tabs show the same icon.
9. **Only when truly empty.** A page says it is empty once its data says so, never while it loads or when it failed (`NotYet` stands in a list's place until then; the page checks fail an empty state that shows and goes away again, `empty too early`). A filter or search with no results is not an empty page (Search has its own no-match state).

## How it was built

- **Web (admin and console):** one module in `packages/web-ui` (for example `src/empty/`) with the words block and the scene parts (`empty.css`: the `.sc` parts, the `.lay` one-column fallback); `build.mjs` writes every board's scene into `scenes.ts`.
- **App (Flutter):** an `EmptyKit` in `lib/core/widgets/` (words block, scene parts) and one still scene per screen (`EmptyArt`), shown by `ViewStateView(emptyArt: …)` where the data is really empty. Copy goes through translation keys (`en` first).
- Wire each one only on the empty branch of the page's data (no rows from the API, not a failed or loading request).

## Inventory

### School admin (`apps/admin/src/pages/…`)

| Page | Composition | Line under the heading | Button · link |
| --- | --- | --- | --- |
| dashboard | Ghost of the dashboard fills in behind a floating card | Your school's day, on one screen | Set up your school · Invite teachers |
| attendance | Deep panel; a wall of class tiles lights up as rolls come in | Who is in school, class by class | Take a roll · Send teachers the app |
| timetable | The week grid is the panel; the words take three cells of it | The week, for every class | Build the timetable · Import from a spreadsheet |
| homework | Centred words over a three-card line: set, handed in, checked | Homework set, handed in, checked | Post homework |
| exams | A report card writes itself; words to the right | Marks in, report cards out | Add an exam · Copy last year's exams |
| students | Spreadsheet rows flow into student records across the width; words below, split | Every student, with their family | Import students · Add one student |
| staff | An org chart grows from the principal; words to the left | Your teachers and office team | Add staff · Import from a spreadsheet |
| admissions | A board; the words are its first column, families move along it | Enquiries, from first call to first day | Share the admission form · Add an enquiry |
| fees | A statement: header row, one huge figure, the fee lines, a full-width bar | What every family owes, and what has come in | Set up fees · Import dues |
| invoices | A till receipt prints and gets a PAID stamp | Invoices and receipts, numbered and kept | Create invoices |
| fees (online payments) | A live ticker of payments across the top; settled figure beside the words | Payments families make online | Ask Tangent to turn it on |
| reports | The bar chart is the whole panel; the words sit in its corner | Numbers you can hand to the board | Start with attendance · Set up fees |
| notices | The words are the draft notice; delivery squares fill beside it | Tell every family at once | Write a notice |
| messages | The words arrive as the first chat bubbles; a reply bar holds the button | Conversations with families, in one inbox | Write to a parent |
| events | A tilted event ticket fills with people | The school calendar, with who is coming | Add an event |
| gallery | A photo mosaic; the words are its biggest tile | Photos from school, shared with families | Make an album |
| year (classes and calendar) | Words and class chips above; the year runs as a ribbon of months below | Your classes, terms and holidays | Set up the year · Copy from last year |
| moving-in | Deep words column; file columns find their match with connecting lines | Bring your old records across | Upload a spreadsheet · Get the template |
| library | A shelf of book spines across the top; one goes out on loan | Books, and who has them | Add books · Import the register |
| transport | A bus route runs around the words | Routes, stops and who rides | Add a route |

### Tangent console (`apps/console/src/pages/…`)

| Page | Composition | Line under the heading | Button · link |
| --- | --- | --- | --- |
| fleet | Centred words; school cards slide in below | Every school you run, and how it is doing | Add a school |
| onboarding | A five-step path on the left; words on the right | Schools on their way to going live | Start onboarding |
| cells | A rack filling with schools; a big "places used" count | Where each school's data lives | Add a cell |
| releases | Rollout rings ripple out from the version | Versions, and where each one is | Publish a release |
| releases (migrations) | A version ladder: databases climb from 041 to 043 | Database changes, school by school | Open releases |
| builds | A build line a phone travels along: build, sign, review, live | Each school's own app, built and shipped | Build an app |
| flags | A switchboard of twelve schools switching on | Try a change on a few schools first | Add a flag |
| blueprints | A dashed stencil stamps out school cards | A starting setup for every new school | Make a blueprint · Save one from an existing school |
| integrations | A hub with a wire to each provider | Texts, payments, storage and maps, in one place | Connect a provider |
| health | Deep monitor: uptime figure and a heartbeat strip | Every check on every school | Add a school |
| approvals | Good-empty: a green clear desk; a request is stamped and filed | Nothing is waiting for your approval | See past approvals |
| requests | A wall of sticky notes; the words are the first note | Everything schools have asked for | Log a request |
| support | Two-pane inbox; the words sit where the thread will be | Help for schools, in one inbox | Set up the support address |
| billing | A year of monthly bills, paid one by one | What each school pays Tangent | Set up billing |
| compliance | Deep ledger that writes itself | Consent, data requests and who saw what | Review the consent wording |
| team | Empty seats fill with invited colleagues | The people who run Tangent | Invite someone |

### Parent and teacher app (`lib/features/…`)

| Screen | Composition | Heading | Button |
| --- | --- | --- | --- |
| dashboard (parent home) | Words in the school-coloured header; faded preview cards; button at the bottom | Maya's school day, every day | Turn on notifications |
| notices | A fanned deck of notices; centred words below | Notices from Northfield | Turn on notice alerts |
| fees | Big 0.00 in the header; words; a receipt prints | Maya's fees and receipts | Turn on fee reminders |
| homework | A homework card with photo slots; words below | Maya's homework, and when it is due | Turn on homework reminders |
| chat | Example thread; the words as a centred note; composer holds the button | Talk to Maya's teachers | Message the class teacher |
| timetable | A day timeline; the words are its first card | Maya's lessons, day by day | Back to Home |
| attendance | The month in the header; words in the sheet | Maya's days in school | Turn on attendance alerts |
| exams_results | A grade ring with subject chips | Maya's marks and report cards | Turn on result alerts |
| events | Words first, then a ticket with I'm coming / Can't make it | What's on at school | Turn on event alerts |
| gallery | Photo grid; the words fill the first tile | Photos from Maya's class | Turn on photo alerts |
| transport | A vertical route beside the words | Maya's bus, stop and times | Message the office |
| library | A shelf above the words; one book on loan | Books Maya has borrowed | Turn on return reminders |
| leave | Words first, then a request that sends itself | Tell school when Maya will be away | Ask for leave |
| notifications | Good-empty: alerts slide away to a big 0 | You're all caught up | Choose your alerts |
| search (no match) | Search field in the header; "Did you mean" and results | Nothing matches “…” | Clear the search |
| teacher_home | Words and the day's periods in the header | Your classes and your day | Message the office |
| mark_attendance | A roll of names you tap; words in a deep card at the bottom | The roll for {class} | Message the office |
| assign_homework | A draft that writes itself, with a hand-in count | Homework you set | Set homework |
| grading | Good-empty: a pile of work flies off to "0 left" | Nothing left to check | Set homework |
| marks_entry | Words in the header; a marks sheet typing in | Marks for each exam | See exam dates |

The exact body copy and examples for each are in the board sources. Where a line above tells a story (“a draft that writes itself”), the scene is that story's last moment.
