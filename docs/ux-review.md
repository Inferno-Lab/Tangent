# UX review: admin, console and the app (6 December 2026)

> A dated report: it says what was seen that day, and much of it has been fixed since. Check the page itself before acting on a line.

Nothing here was changed in code. Read against two lenses: interaction design (purposeful motion, timing scale, loading, feedback,
gestures, reduced motion) and micro-interaction specs (trigger, rules, feedback, duration, loops, accessibility).

## What was covered

- **Admin (85 pages) and console (51 pages)**, signed in, every page, at 1440 dark and light, 768 (tablet) and 390 dark and light.
- **Pop-ups**: every page's drawers and dialogs in dark, light and 390; **inline states**: selects, date pickers, tooltips, row
  hover, inline editors, the unsaved-changes warning (`interact.mjs`).
- **Real states, signed in, with only the page's own data call broken**: 500, 401, 3 s slow, offline (reload and action), a failed
  save, on Fees, Students, Reports, Cockpit, Health, Fleet, Diary settings, at 1440 and 390.
- **Shell, sign-in, public and 404 pages, toasts and motion** (with reduced motion on and off).
- **The app, headless**: guest, parent, teacher, student and driver (the last two switched on in the console for the test, since
  restored), dark (AMOLED), light, scrolled, 360×640, 390×844 and 840 tablet, every sheet, dialog, toast and keyboard-up state.

## What was not checked (read this first)

- Haptics, TalkBack and VoiceOver, and a real device. Everything in the app was shot headlessly.
- Motion was judged from the CSS and code and from still frames. Slide-to-pay and pull-to-refresh were not exercised as gestures.
- Hindi and Marathi in the app: the packs load from the server and were not loaded in the harness, so the mixed-language
  rendering (about 58 % of keys were translated then; Hindi and Gujarati are whole since 8 December 2026) was not seen. Arabic (right-to-left) was not seen either.
- Staff app roles other than the class teacher (no other staff role was shot in the app).
- Offline and 401 only through the browser harness, not on a phone.
- Each contact sheet shows the top of a page (the automated probes saw the whole page); long pages below the first screens were
  read from probes and scroll shots, not every pixel.
- The harness (`test/tool/shoot_test.dart`) fails for the guest ("Sign in to continue"): the test posts a consent without a
  session. It is a test fault, but it hides the guest flow from the repo's own shoot; fix it.

## Defects seen (fix first, each is small)

1. **Console Cockpit at 390** (dark and light): Revenue does not collapse. "PAYING SCHOOLS" and "STILL TO PAY" print one letter per
   line and ₹45,500 breaks after the comma.
2. **Console Billing scene at 390**: the month strip clips the amounts ("3,20", "3,24").
3. **Native "Choose File / No file chosen" shows on console school → Data** (and anywhere a `FilePick` sits in a `.fend` row).
   Cause traced: `blocks.css:64`, `.nest .fend>:not(.fld,.btn,.chip,.cb):not(:has(.fld)){display:flex;…}`, beats the `hidden`
   attribute on the input in `fields.tsx:251` (computed display is flex, width 253 px). Fix: add `[hidden]` to the `:not(...)`,
   and add a rule in `rules.test.ts` that no `input[type=file]` is ever visible.
4. **Console 404 (`/nope`)**: the page behind the card is white in a dark capture, and there is no `<h1>`.
5. **Admin Timetable week grid**: subject names break inside words ("Environme/ntal Studies", "Mathemati/cs").
6. **Admin Account at 390**: the sign-in email breaks mid-word.
7. **Admin Transport → Riders**: the class select has no label of its own.
8. **Admin Library → Loans**: the "Search loans" label covers the box only, so the Out now/History control is not level with it.
9. **Scene art clipped on the right**: Certificates → Issued ("CERT-0001 / C…"), console Requests, console Billing and Flags at 390.
10. **Headings**: admin `/forms`, `/messages`, `/messages/settings` (the gate pages) have no `<h1>`.
11. **Unnamed controls**: the 20 px checkboxes on Roles, ID cards, Staff attendance → Month and Design.
12. **App**: the leave form's Send bar covers the note field at rest; the sign-in placeholder is cut; the Privacy sheet's photo switch
    shows a white knob on a white track in one state; sign-in and onboarding show a blank square where the school's crest goes.
13. **"Good evening, Dr." on admin mobile and tablet** (`pages/phone/PhoneDashboard.tsx:50` takes `name.split(' ')[0]` of
    "Dr. Meenakshi Raghavan"). The desktop Today view uses `firstName(d.greetingName)`; use the same everywhere. The hour is also
    computed in IST (`+ 330`) in `PhoneDashboard.tsx:11` and `DashboardPage.tsx:38`, so a school in another time zone is greeted by
    the wrong part of the day; use the school's time zone setting.
14. **Admin Cockpit-style layouts and lists at 390**: console Schools list renders its table one letter per line ("S/u/n"),
    Flags squeezes its toggle grid to two-letter columns, and the invoice dialogs and some pop-overs are wider than the screen.
15. **App at 840 (tablet)**: the side rail overlaps content on some screens and the greeting shows twice (rail and header).
    Sheets are inconsistent: Diary, Invite a visitor and Signed-in devices are centred cards, New homework and New notice are
    full-width with stretched fields.
16. **Admin Approvals → Decided at 390**: a row's text runs one word per line in a narrow column next to its badge.
17. **Failed save in an inline editor** (Diary → Settings): the error is the raw server text ("boom") in red at the bottom of a long
    editor, below the Save button, with no scroll to it and no toast. The kind "Code" field shows a placeholder "UNW" that reads
    like a value.
18. **A 401 on a page's data** shows the same "That didn't load / Unauthorized" card as a 500, with Try again. A 401 should send
    the person to sign in (and return them to the page), not offer a retry that cannot work.
19. **Offline reload** (admin and console): a blank white page (the browser's), a white flash in a dark product, no cached shell
    and no message. Offline *actions* fail silently: a tab click or a select goes nowhere with no notice.
20. **App roles**: student, driver and teacher show a permission or "paused" state through the error card (with Try again).
    "You can't see this" and "something broke" need different copy and no retry.

## Cross-cutting findings (the same cause in many places)

**A. Press feedback is patchy on web.** `:active` exists only on `.btn/.mini`, `.nv`, `.cb`, `.sw` (`nest.css`, `controls.css`). Tabs,
segmented controls, chips, table rows, menu items and the `Change` buttons give no pressed state. The app is better: every tap goes
through `Pressable`.

**B. Touch targets.** Admin: 19 checkboxes at 20–22 px, 4 icon buttons at 26 px, a 38×22 switch, text links 16–18 px high. Console:
14 switches at 38×22, 9 links at 31×18, 6 chips at 29 px. Controls are 42 px elsewhere. Grow the hit area (padding or a `::before`).

**C. Scene art shows invented people and numbers with no label.** Admin and console empty states draw sample names and figures
(Rosa Klein, Northfield, "10 payments", "4.2 · 20 schools") beside copy saying there are none, and sometimes beside real rows
(Visitors → Expected has a real "Ruth Okafor" under a scene of fake visitors; Fees → Online shows "Payments 0" beside a
"10 payments" scene). The app labels its sample tiles "Examples"; give the web scenes the same chip and hide them from assistive tech.

**D. Tab strips overflow on mobile.** *Correction:* the strip already fades at the cut edge and scrolls the active tab into view; the cut tabs seen in the capture are the fade, working. Nothing to add.

**E. The sidebar scrolls as a whole in a short window.** Its brand block scrolls away and the last item is cut mid-row. Pin the
brand, scroll only the list, fade its bottom edge.

**F. Logs read like code.** Admin Audit: "StaffLeave asked … to: 2026-12-16 · who: … days: 1 · type: casual". Console Audit: "Imported
records … file: … kind: pickup_people created: 173 skipped 0 updated 0". Make them sentences with the numbers as chips.

**G. Reduced motion.** *Correction:* the route's `nFade` under reduced motion is on purpose: movement is replaced by a cross-fade, which is what the setting asks for. Not a defect.

**H. Disabled with no reason.** "Change password", "Print the cards", "Save rollout rules" and "Take away" are greyed with no hint.

**I. Account and sessions.** Every session reads "Unknown device" (admin and the app's Signed-in devices sheet). Password fields have
no show/hide on web (the app's sign-in has one). Parse the user agent ("Chrome on Windows") and show last active.

**J. Loading.** Both sides have skeletons that match the final layout (web `Skeleton`; since 1 January 2027 the app's `Skeleton` outlines, one of each page's own). The 3 s slow captures
confirm it: the skeleton shows at once and swaps without a jump. Gap: nothing guarantees a minimum display, so a fast response can
flash the skeleton. *Correction to the first report:* the app's Home is not "late" or "nearly empty". Its sections enter as a
staggered `Rise` (`dashboard_view.dart:482-485`, stagger capped at 5 steps), and Needs you, Coming up, siblings and quick tiles are
all there. I withdraw both claims. What remains true: on a closed day the first screen is short; showing next Monday's first class
or the next due fee would give it a purpose.

**K. Haptics.** 14 files use them. `Haptics.success()` is the same light tap as `light()`, and there is no distinct pattern for a
threshold crossing (slide to pay, pull to refresh, swipe).

**L. Leaving with unsaved edits.** Checked: both admin and console warn when you leave an open inline editor with typed changes.
Good. The warning is a dialog; it does not say *which* setting is unsaved. Name it.

**M. Responsive middle.** At 768 admin and console switch to the phone dock and drop the sidebar although there is room for a
collapsed rail; some overlays (menus, date pickers) keep their desktop width and run off-screen. Add a 768–1100 layout (icon rail).

**N. Light mode holds up.** Contrast and hierarchy survive; the same layout breaks as in dark. Light-specific: the dark hero cards
(Fees, Cockpit, Library "Out on loan") stay dark, which is on purpose, but their white-on-dark chips are the only dark
islands on some mobile pages, so keep one per page.

**O. Native pickers and fonts.** The one native control still visible is the file input (defect 3). Everything else is a house part.

## Admin: area by area

- **Dashboard / Approvals**: strongest screens; "Waiting for me" with one row leaves a large blank page: add "Recently decided".
- **Reports → Money**: the last column touches the viewport edge on the sheet.
- **Students, Staff**: dense and consistent; filter chips wrap awkwardly at 390 (Class 1 A, Fees, "+ Attendance" on three lines).
- **Admissions**: a Kanban with no drag; stage moves need buttons. Add drag with a keyboard route and undo.
- **Attendance**: P/A/L/V targets ~30 px at 390; no "mark the rest present". **Staff attendance → Today**: 62 "Not marked" rows each
  with a select; add bulk "Mark all present" and a keyboard path. Balances is a row of text pills; a small bar per leave type
  would read faster.
- **Timetable**: defect 5; the teacher-load donut and side panel are good.
- **Exams**: 48 identical "Half-Yearly Examination" cards, "Show 12 more · 36 not shown"; group by exam, with the class as a row.
- **Fees**: the bar chart has no axis or value on the lit bar; a red "78.8% on last month" arrow sits on a ₹0 figure.
- **Notices**: "0%" and "100%" side by side say one thing twice.
- **Events**: no "New event" in the header on this capture (check the role).
- **Library**: the three stat cards repeat on Books, Loans and Waiting; every loan reads "Late · ₹12" in red.
- **Transport**: label/value rows span a wide gap; Riders puts two 42 px selects on every one of 308 rows.
- **Visitors**: seven tabs; Roll call lists 840 names with no search or filter.
- **Academic year**: the best new screen; holiday labels stack and touch (Ganesha Chaturthi, Gandhi Jayanti).
- **School profile → Roles**: a very long list of 20 px checkboxes; add search and group collapse.
- **Settings tabs**: consistent; the single card is titled just "Settings", and Timetable's row says "2 parts" with no values.
- **Mobile (390) and tablet (768)**: tab overflow (D), 30 px roll-call targets, the email wrap, the phone dock at 768 (M).

## Console: area by area

- **Fleet, Health, Cells, Releases, Billing, Cockpit (desktop)**: clear, calm, good hierarchy. On a 500 Health keeps its other
  sections and shows an error only where it failed: the right pattern, copy it to Cockpit, which blanks the whole page.
- **Integrations**: "Switch to live" is a bright primary beside "Allow list" on a page where it needs a second person; show who approves.
- **Plans**: a red "Remove" on every row all the time; neutral until hover or focus, red in the confirm.
- **Console settings**: 38×22 switches; a switch that "needs a second person" does not say so on its row.
- **Team**: "No authenticator yet" pill with no action.
- **School → Configuration**: "Lock for this school…" repeats on every setting; one per group would do.
- **Mobile and tablet**: Cockpit, Billing, Schools list, Flags (defects 1, 2, 14); the rest holds up.

## App: area by area

- **Home (parent)**: see J. Put the amount on "Pay fees" when something is late (₹8,500, 149 days late is only on Fees).
- **Academics, Results**: subject names are cut with an ellipsis ("Computer Sci…").
- **Fees, Attendance calendar, Timetable, Library, Leave, Bus**: strong, clear and consistent.
- **Gallery, Meetings, Certificates, Grading, Diary**: good empty states, labelled "Examples".
- **Notifications**: per-child chips are good; add swipe to mark read.
- **Teacher**: the Home "Needs you" card is the right idea; Marks and Homework forms are long, the Assign bar is good. On tablet,
  the sheets are inconsistent (defect 15).
- **Student and driver** (when turned on): both render, but they inherit the parent's empty states; copy for "nothing here yet"
  should say what this role does (a driver's first screen should be the route, not a feed).
- **Sheets**: handle, title, one primary at the bottom, consistent; keyboard-up states keep the primary visible.
- **Sign-in, onboarding**: friendly; add the school's crest and make "Forgot?" part of the password row.
- **Small phone (360×640)**: holds; Home needs one more scroll to reach quick tiles, and the dock plus a keyboard leaves little room.

## Micro-interaction specs

Durations use the existing tokens (web `--t1/2/3` = 120/200/300 ms; app `AppMotion`: press 90, t1 120, t2 200, t3 300, t4 420,
spring 280); easing is the house ease-out for entering, ease-in for leaving. Every one has a reduced-motion form that removes
movement and keeps the colour or text change.

1. **Press** (web tabs, segmented, chips, rows, menu items). Trigger: pointer down or Space/Enter. Rules: background steps one
   surface darker; buttons scale to .98. Feedback: visual only. 120 ms in, 200 ms out. Loop: none. Accessibility: keep the focus
   ring; no scale under reduced motion.
2. **Setting saved** (the `Change` part). Trigger: Save. Rules: button shows its busy label; on success the row's value flashes
   `--brand-soft` and fades; a toast only for errors or Undo; on failure, scroll to and focus the message, next to the Save button.
   200 ms flash, 600 ms fade. Accessibility: `aria-live=polite` "Saved".
3. **Mark attendance** (admin and app). Trigger: tap P/A/L/V. Rules: the chip fills, the totals roll to the new number, "Undo"
   holds 8 s; a "Mark the rest present" action. 120 ms fill, 300 ms count; app haptic `selection`. Accessibility: 44 px targets,
   arrow keys across a row, the mark written as a word.
4. **Tab strip overflow.** Trigger: more tabs than fit. Rules: 24 px edge fade on the cut side, the active tab scrolls into view
   on load and on change, arrows on hover (desktop). 200 ms scroll. Accessibility: roving tabindex, `aria-selected`.
5. **Empty-state scene.** Trigger: a page or tab with nothing. Rules: an "Example" chip on invented content; the scene plays once
   on entering view and rests; copy and the one action stay first in reading order. Reduced motion: static. `aria-hidden` scene.
6. **Skeleton to content.** Trigger: first load. Rules: skeleton matches the layout; shown at least 200 ms, then a 200 ms
   crossfade; late sections fill in place and never push content. Reduced: swap, no fade.
7. **Slide to pay** (app). Trigger: drag the handle. Rules: commits at 85 %; short of that it springs back. Medium haptic at the
   threshold, a check morph (300 ms), success haptic and toast; failure springs back (280 ms) with the error haptic.
   Accessibility: a plain "Pay ₹8,500" confirm for TalkBack and Switch Access.
8. **Switch and checkbox.** Trigger: tap on the control or its label. Rules: 44 px hit area, knob travel 200 ms, the on state also
   shows a tick (not colour alone), a disabled one explains why. Haptic `selection` in the app.
9. **Destructive confirm.** Trigger: Remove, Erase, Sign out. Rules: neutral until the confirm; red only on the confirming button;
   erasing a school asks for its name to be typed. 200 ms. Accessibility: focus lands on the safe choice.
10. **Disabled primary.** Trigger: a form that cannot be sent. Rules: the button stays tappable and says what is missing
    ("Enter your current password"), focus goes to the first field that needs it; no shake. `aria-describedby`.
11. **Stage move** (Admissions). Trigger: drag a card, or the card's menu "Move to…". Rules: target column lifts 200 ms, the card
    settles 200 ms, Undo 8 s. The menu is the keyboard route; announce "Moved to Offer".
12. **Pull to refresh and threshold haptic** (app). Existing; add a light haptic when the circle completes, none on early release.
13. **Child switcher** (app). Existing; add `selection` haptic and reload only the sections that depend on the child.
14. **Toast stack** (web). Existing timing (4 s, 10 s with an action, 8 s error, pause on hover and focus: already there); add a
    maximum of three, polite for success and assertive for errors.
15. **Load failure** (web and app). Trigger: a data call fails. Rules: 401 goes to sign-in and returns; 403 says "you can't see
    this" with no retry; 5xx and offline keep what is on screen, show the card only where it failed, and retry itself when the
    connection returns. 200 ms. `role=alert` once.
16. **Leave with unsaved edits.** Existing dialog; name the setting, offer Save, Discard, Stay; focus Stay.

## Suggested order

1. Defects 1–20, in this order: 3 (one CSS line), 13 (wrong name, wrong time zone), 1, 14 and 2 (390 layouts), 18–20 (states),
   then the rest. Add the missing checks: a 390 scan for words wrapped one letter per line, a rule that a `hidden` file input
   stays hidden, a heading on every page including gates, and a 768 pass in `check-pages`.
2. Cross-cutting A, B, D, E, C, F, H, M (one shared cause each, in `web-ui`).
3. App: Home's purpose on a closed day and the amount on Pay fees; tablet sheets; then bulk attendance and Kanban drag.
4. The specs above as small boards in `design/hue/` before building, as the house rule asks.

## Status after the fix pass (branch `fix/ux-review-findings`)

**Fixed:** defects 1–11, 13, 14, 16–18, 20 (with a check each: the `ux` scan in `tools/lib/scans.mjs`, `rules.test.ts`, `test/ux_review_test.dart`); defect 12 (crest never blank, hints wrap, off-switch track), 15 (rail takes its own column, sheets one width); cross-cutting A, B, C, E, F (as chips), H (three buttons), I (show/hide password), J (haptic), L (names what is unsaved); 401/offline notice.

**Not done (each is a feature, not a defect):** offline reload page (needs a service worker), the 768–900 icon rail (M), micro-interactions 3, 8 (tick shape), 9, 10 (beyond Account), 11 (Admissions drag), 12–13, bulk "mark the rest present", Exams grouping, Library stat cards, Riders selects, Home on a closed day, audit lines as full sentences (the pairs are chips now), the leave Send bar over the note at rest (it scrolls clear: the page ends above the bar).
