# Tangent "Nest" design concept

> **Admin and console: Hue layouts in the Nest look** (14 November 2026). Tangent Hue gives the layouts, parts, icons and empty states; the look is Nest's, as described below: warm neutrals that never take a school's tint (`WEB_NEUTRALS` in `packages/contracts/src/hue.ts`), Manrope and Bricolage Grotesque, pill buttons and fields, 24px cards with a hairline, the ink main action, the spot illustrations (`packages/web-ui/src/illustrations`) and Nest's motion. The school's colour stays in the accents. The approved boards and their spec are in [`design/hue/`](../design/hue/README.md): one hue per school (`packages/contracts/src/hue.ts`, injected by `useHue`), Phosphor icons through `<Icon>`, and board scenes through `<EmptyState>`. For a layout, a part or a scene the boards win; for the look (surfaces, type, radii, heights, motion) this file and `packages/web-ui/src/nest.css` win.

The design language of the **school admin** and the **console**. (The mobile app: `docs/design-system.md`.) This file is written so it can be turned into a skill: it states the idea, the tokens, every component, the motion, the states, the page recipes and the checks, with the reasons. The source of truth for exact values is `packages/web-ui/src/nest.css`; the approved boards are in `design/hue/` (see `design/README.md`).

## 1. The idea

A calm, bright, rounded workspace for people who run a school all day: office staff, principals, and the small Tangent team behind them. It should feel like a well-made modern SaaS product, not a school and not a toy.

- **One floating frame.** The whole product sits in a large rounded "frame" lifted off a quiet neutral page. Inside: a quiet menu on the left and the page on the right. It feels like an object, not a full-bleed web page.
- **Neutral and ink as the voice, one accent for data, colour only for state.** Ink marks what is current and primary (the menu's current page, the primary button); the accent (the school's brand colour) carries data, links and selection; amber is a warning, green is done, red says "look at this". Nothing is coloured just to decorate.
- **Big friendly numbers, small honest labels.** Headings and figures use a characterful display face; everything else is a clean sans. Numbers are the heroes (attendance, money, counts) and roll when they change.
- **Rounded everything, but disciplined.** Pills for controls, large radii for containers, never sharp corners, never mixed radii in one group.
- **Motion that explains, quickly.** Things rise in, grow from their button, vibrate when wrong, draw their lines once. Everyday controls answer in 180–280 ms with no bounce; nothing moves without a reason; reduced motion turns it all into instant states.
- **Honest.** No invented features, no fake numbers dressed as data (the sign-in picture is the one place for made-up content), no cute mascots. Empty and error states are first-class pages with an illustration, one true sentence and the next step.
- **What it is not:** it is not "Chalk & Glass" (no glass blur, no chalkboard), not playful (no mascots, pencil-shaped bars, jars, dot rows, confetti characters), not dense enterprise grey.

Why: the owner wanted admin and console to look like one consistent, premium product (references picked by the owner: modern SaaS dashboards, rounded cards, bold numerals) and explicitly rejected themed metaphors. Childish elements from the first canvas draft were replaced in the build (`design/README.md`).

## 2. Tokens

All tokens are CSS variables on `.nest` (light) and `.nest.dark` (dark). **Never hard-code colours in components; use the variables** (`rules.test.ts` fails on any hex, `rgb()` or named colour outside the token blocks; printed receipts and the logo are the named exceptions). The theme follows the device (`prefers-color-scheme`) unless the person chose one from the account menu (`localStorage tangent.theme`); the root gets the `dark` class, and every colour swaps in the same frame (`theme-swap` turns transitions off for one frame).

**Every colour follows the school's one hue from the console** (`brand.color`; `hueTokens(h, mode)` in `packages/contracts/src/hue.ts`, generated defaults in `packages/web-ui/src/hue.css` by `node tools/gen-hue.mjs`). The hue sets the accent only: surfaces, ink and lines are the fixed neutrals of `WEB_NEUTRALS`, and status and spectrum colours are the same for every school. Nobody picks a colour one by one, and there is no colour editor any more: the console sets the brand colour, and the console's own hue is fixed.

### Colour (light / dark)

Neutral surfaces and ink, one accent for data, links, focus and selection, and colour only for state. The accent and status values below are the default brand's; every pair of every hue is checked by `node design/hue/contrast.mjs` (text 4.5:1, field borders 3:1).

| Role | Variable | Light | Dark | Use |
| --- | --- | --- | --- | --- |
| Page background | `--bd` | `#E9E9E6` | `#0A0A0B` | Behind the frame |
| Frame and menu | `--bg` | `#F3F3F1` | `#111113` | The big rounded surface and the side menu |
| Card | `--s1` | `#FFFFFF` | `#19191C` | Cards, tiles, inputs, dialogs |
| Sunk | `--s2`, `--s3` | `#F6F6F4`, `#EDEDEA` | `#1E1E22`, `#26262A` | Inset areas, tracks, hover fill, chips |
| Lines | `--line` / `--line2` | `#E5E5E1` / `#D6D6D1` | `#2A2A2E` / `#34343A` | Hairlines only |
| Field border | `--field` | `#8A8A84` | `#6B6B72` | Inputs, selects, checkboxes, the search pill (3:1) |
| Ink | `--ink` / `--ink2` / `--ink3` | `#1A1A1C` / `#4D4D53` / `#6A6A70` | `#F2F2F3` / `#B8B8BE` / `#8E8E96` | Text: primary / secondary / tertiary. `--ink` with `--s1` on it is also the main button and the menu's current page |
| **Accent** | `--brand` (`--brand-h` hover, `--brand-soft`, `--brand-soft2`, `--brand-ink` text, `--brand-line` chart bars), text on it `--on-brand` | `#1957D2` | `#BCD2F8` | Data, links, selection, the "today" column. Never a button. |
| "You are here" | `--bright`, `--on-bright` | `#CADCFB` | `#C5D8FB` | The boards' one highlighted number or part |
| Deep | `--deep` / `--deep2` / `--deep3`, `--hero`, text `--on-deep` / `--on-deep2` | `#1A1A1C` | `#26262A` | Ink tiles, toasts, floating bars, the sign-in panel; see-through white on it is `color-mix(in srgb,var(--on-deep) N%,transparent)` |
| **Done** | `--ok` (`--ok-s` soft, `--ok-i` ink on soft, `--ok-d` on deep, `--on-ok` on solid) | `#1E7D3E` | see `hue.css` | Done, healthy, paid |
| **Warning** | `--warn` (the same five) | `#F6AE36` | | A warning fill; text on its soft fill is `--warn-i` |
| **Danger** | `--bad` (the same five) | `#BE222A` | | Errors, overdue, absent, the delete button |
| **Notice** | `--info` (the same five) | `#1B6CB2` | | Neutral information |
| Spectrum | `.sp-<colour>` sets `--c`, `--cs`, `--ci`; everywhere `--sp-<colour>-c/-cs/-ci` | twelve colours | same | Names things: subjects, houses, payment methods |
| Heat | `--heat1`…`--heat5` | | | "How much", in grids |
| Overlay | `--scrim` | `#1111136B` | `#0000009E` | Behind dialogs and panels |

Colour rules:

- Tiles are cards with a hairline (`t-v`, `t-a`, `t-l`, `t-p`, `t-g`); `t-i` is the one ink tile. Colour is kept for data and state, never for decoration.
- Text on a solid colour is its own `--on-…` token; text on a soft fill is its `-i` ink (`--warn-s` with `--warn-i`).
- Contrast: body text ≥ 4.5:1, field borders ≥ 3:1. Any brand colour is allowed: the hue engine works out what is readable on it.
- Status is never colour alone: pill text says Healthy/Degraded/Down; charts have labels and tooltips.
- Avatars take a soft colour from `tintFor`, so they follow the theme.
- No gradients on bars, charts or the school mark: flat colours.

### Type

**Ten sizes, three weights** for anything new: 11, 12, 13, 14, 15, 17, 22, 28, 34, 38 px; 500, 600, 700. (The guard also lets the boards' own sizes through, `SIZES` in `rules.test.ts`.) Art numerals (the 404 page, illustrations) are drawings, not type.

| Role | Face · weight · size | Use |
| --- | --- | --- |
| figure | Bricolage 700 · 38 | Tile numbers, amounts |
| page | Bricolage 700 · 34 | Page titles |
| big number | Bricolage 700 · 28 | Numbers inside cards |
| section | Bricolage 700 · 22 | Card and section titles |
| title | Manrope 700 · 17 | Row titles, dialog titles |
| field | Manrope 600 · 15 | Text inside inputs |
| body | Manrope 500 · 14 (strong 700) | Text and tables |
| small | Manrope 500 · 13 (strong 700) | Meta, help, menu items |
| caption | Manrope 600 · 12 | Chips, captions |
| label | Manrope 700 · 11 uppercase +.08em | Group labels, table headers |

- Every digit is set in Geist (`Tangent figures`), and a number takes the class `num`, which also keeps it from breaking across lines. Hindi and Marathi: Poppins; Gujarati: Baloo Bhai 2 (the owner's choice, December 2026); the Latin letters and figures around them stay in the fonts above.
- Sentence case everywhere. Plain words ("Waiting for approval", "Not marked"), never jargon in front of staff.

### Shape, depth, spacing

- Radii (what new work uses): 2 (hairline marks), 6 (bars, checkbox, code), 10 (menu rows, small squares), 14 (inputs, menus, tooltips), 18 (inner panels, row cards, stat tiles), 24 (cards, dialogs, panels, toasts), 28 (the frame), 999 (pills, buttons, chips) or 50%. A shape inside another takes the outer radius minus the gap.
- Shadows: `--sh1` hairline (cards), `--sh2` hover lift, `--sh3` floating (frame, dialogs, toast), all neutral (no coloured or glowing shadows). In dark, shadows become pure black or none.
- Spacing scale (px, what new work uses up to 56): 0, 1, 2, 4, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 56. Grid gap 16; card padding 24; label to field 6; field to field 16; touch targets ≥ 40.
- Control heights: 22 (counters, trend pills), 26 (chips, status), 34 (`sm` buttons, small fields), 42 (buttons, icon buttons, fields, selects, search: a field and its button line up), 50 (the sign-in form only). A smaller control beside a field (a `sm` button, a chip, a tick) sits level with the field's 42px box: the row is a `.fend` (or `.frow` when a message shows under the field), not a nudged margin.
- Layout: 12-column grid (`grid`, spans `s3 s4 s5 s6 s7 s8 s12`), collapsing to one column under 1100 px. Page width fills the frame.
- Focus: 2.5 px ink ring (black, white in dark), 3 px offset, following each control's own shape. Never remove it.

## 3. Structure of a page

```
page background (flat)
└─ frame (rounded 28, sh3)                       ← .fr
   ├─ menu (272 px, collapsible to 88 px)         ← .sb  (sticky, scrolls itself on short windows)
   │    workspace/school block · group labels · items (icon, label, shortcut hint or count)
   │    context card (term countdown / "requests to approve") · account block (menu: theme, sign out)
   └─ main (.mn)
        title row (h1 34px display, one-line sub, spacer, search pill, actions)
        content grid of tiles and cards
   overlays: palette (Ctrl K), dialogs, drawer, toast, bulk bar, support frame
```

- **Menu items** are links (work with middle-click and keyboard), the current page is an ink pill (white in dark), hover is the sunk fill; they show `G D`-style keyboard hints (press `G` then a letter) or a count badge. Groups: admin Home / People / Teach / Care / Money / Reach / Campus / School; console Schools / Product / Platform / Business / Console ([`product-map.md`](product-map.md)).
- **Phone (≤ 900 px):** the menu is replaced by a floating **dock** (pill, ink background, four icons; the current one opens to show its name) and a **More** sheet that lists the full menu and sign out. The dashboard becomes a dedicated phone home (two big tiles, a summary, "Needs you" with Approve/Undo, a bars card). All other pages stack to one column; tables scroll sideways inside their card or stack their controls; card title rows wrap; segmented controls scroll.
- **Page header:** `h1` + one short sentence of context ("1,498 enrolled across 42 sections"). Primary action on the right, black pill. Search pill shows `Ctrl K`.
- **Command palette:** Ctrl/Cmd K or `/`; groups (People, Go to, Actions); arrows, Enter, Esc; shows shortcuts.

## 4. Components (use the real ones from `packages/web-ui`)

| Component | Spec |
| --- | --- |
| **Button** `.btn` | Pill, 42 px (34 `sm`), 700 14 px, 1.5 px border. States: hover changes colour in `--t1` (secondary: sunk fill and `--ink3` border; `pri`: a lighter ink; `dng`: deeper soft red; `wht`, `dngf`: 8% darker), press scales .97 in `--t1`, focus ring, disabled .4 with no press, busy shows a spinner in place of the icon. Variants: `pri` (ink; **one per card, dialog or toolbar**; list-row actions are secondary), `wht` (on the ink tile only), `ghost`, `dng` (soft red), `dngf` (the delete confirm). There is no blue button. `MenuButton` opens a `Menu` under it (chevron turns while open). |
| **Chip** `.chip` | 26 px pill, 12 px/700; tones plain, `v c a g k`. Counts and states ("56", "Not yet", "Draft"). |
| **Status pill** `.st` | 26 px pill with a dot: `g` Healthy/Paid/Live, `a` Degraded/Waiting, `v` Updating/Setting up, `c` Down/Overdue, `n` neutral. Always includes a word. |
| **Card** `.card` | White, 1 px line, radius 24, padding 24, `sh1`. Header row `.ch`: title 17–22 px display + chip + optional small button; wraps on phones. |
| **Tile** `.tile t-*` | A feature card with a hairline (`t-i` is the one ink tile), radius 24, a label chip, a big display number, a one-line explanation, optional corner arrow button. 3–4 per row at the top of a page. |
| **Fields** `.inp`/`Field` | 42 px (50 on sign-in, 34 `sm`), radius 14, 1.5 px border; resting border `--field`; focus = accent border plus a crisp 1 px line, no glow; label above (13.5 px/700); hint below in `--ink3`; error: red border, tint, message with a warning icon, and the field **vibrates** (see motion). `Field` takes text-like types only. **No browser widgets:** `DateField` (type "12 Nov" or pick from a Monday-first calendar; `compact` for a table row), `TimeField` (type "8:47" or pick a quarter hour), `MonthField`, `NumberField` (minus and plus) and `NumberInput` (a cell), `ColourField` (any colour: `ColourPicker`'s square, hue and opacity sliders, hex/`rgb()`/`hsl()` input, eyedropper), `Checkbox` (`.cb`, with or without words), `FilePick` (our button opens the file chooser). All work from the keyboard. |
| **Switch** `.sw` | 38×22 flat pill, 16 px knob; grey off, accent on, no spring and no shadow. Always paired with a label. |
| **Dropdown** `Select` / `SelectField` | Replaces the browser's `<select>`. A 42 px field (`compact` is a pill for page headers) with a chevron, none when it is read-only; the list is drawn in a portal on the page root with fixed coordinates, so no card, table or dialog can clip it; it flips upward near the bottom, scrolls inside, gets a search box above 10 options, and works with the keyboard (arrows, Home/End, Enter, Esc, type-ahead). Never use a bare `<select>`. |
| **Tooltip** `data-tip` | One shared tooltip (`Tooltips`, mounted by `Shell`); never the browser's `title`. Put `data-tip="Title (newline) more"` on any chart column, bar or segment; every `.us` usage row gets one for free; the collapsed menu uses it for names. A tip that repeats a cell's own words (a name cut off by its column) shows only when the text is actually cut off, after a short wait. |
| **Segmented** `Segmented` | Pill track with a white knob that glides under the chosen tab in `--t2`, measured from the real tab (never a guessed width); tabs, view switches, ranges. |
| **Menu and popovers** `Menu` / `Pop` | Everything that opens from a button (menus, the time list, the calendar, the colour picker) is one `Pop`: drawn on the page root so nothing clips it, under its button (over it when there is no room, beside it for the collapsed menu, right-aligned for a button at the right), grows from the button, arrows move inside, Escape, Tab or a click outside close it and focus returns. The dashboard's range and New menus are ordinary `MenuButton`s. |
| **Table** `.grd` | CSS-grid rows (`--cols`), 58–64 px, hairline separators, hover tint, header row 11.5 px uppercase. Rows are links where they open something. Wrap in `.scroll-x` with a min-width on phones. |
| **Board of stages** `Board` | One column per stage, each card in the stage it is at; each column is a tray whose coloured top says the stage in the biggest words on the board (20px), how many are in it, what the stage is, and what matters there now (3 tests this week, what the deals are worth a year); the last stage has the full colour. The top stays in sight while the cards scroll, and no chart stands in it (the owner, 2 January 2027). The `stages` scan fails a board that breaks this, or whose cards go back to small print. A card is lifted with the mouse (after 5 px) or a finger (held 300 ms; a quick swipe still scrolls) and leaves its slot behind. The stages that take it show so, one that does not says why, and a strip at the foot takes what leaves the board (Decline, Mark as lost). Escape calls it off. The card's ⋯ menu makes every move too, so nobody has to drag. What a move still needs (a day, a reason) is asked after the drop, and calling that off puts the card back. Cards show what decides the next step and nothing else; the rest is in the record. A move saves at once and is not confirmed. |
| **Usage bar** `.bar` | **14 px tall**, radius 6, `--s2` track, flat accent fill; `warn` variant flat amber; label left, value right. **Bars are never thin** (owner rule). Segmented tick bars (`tk3`, 20 ticks, 24 px tall) for SMS credits; release progress is 60 ticks. |
| **Charts** | Columns: wide, rounded tops, today highlighted in the accent, other days in `--brand-line`, previous period as a ghost behind, hover bubble. Lines: 3 px accent, drawn once, flat `--brand-soft` area below, dashed previous line, follow-pointer tooltip. Roll bars: segmented present/late/absent, filled. Fee bars: filled, labelled with percent. No pencils, jars or dot rows. Goal line dashed with a chip. Empty chart: columns hidden, one sentence ("Attendance appears here after the first roll call is marked."). |
| **Ticket** `.tkt` | The plan card: flat dark fill, notched sides (CSS mask), dashed perforation, plan name display 23 px, two icon lines, a white pill button, status chip and counts on the right. |
| **Dialog** `Dialog` | Centered card over a dimmed scrim (no blur: a blur repaints the page on every scroll), tag chip above the title, focus trapped, Esc and scrim close, focus returns where it was. Dark variant for dangerous actions (erase). Typed-confirmation input for irreversible actions. Search is the same layer (`SearchDialog`), 18% from the top. |
| **Panel** `Panel` | A record opened beside its list (student detail): slides in from the right; Esc and scrim close it. |
| **Toast** `ToastSlot` + `useToast()` | Dark pill, bottom centre (above the dock on a phone), green check or red cross circle + one sentence, optionally one button (Undo). `useToast` times every toast: 4 s, 6 s with an action, held while the pointer is over it; an error 8 s, with its close button. No page keeps its own toast timer (the guard fails on `setToast(`). |
| **Save bar** | Floating dark pill "You have unsaved changes · Discard · Save" when a form is dirty. |
| **Support frame** | Red inset frame around the window plus a red pill "Tangent support in <school> · read-only · mm:ss left · End session". |
| **Avatar** `.av` | 34–76 px circle, initials, tint pair; stacks overlap by 8 px with a ring. |
| **Illustration** | 12 flat object scenes (register, noticeboard, receipt, notebooks, search-paper, checklist, plug, padlock, torn-page, envelope, map-pin, calendar): thick near-black outline, flat accent/amber/red/green fills from the theme, soft ellipse shadow, still. **No faces, characters, animals, mascots.** Colours follow the theme. |
| **Empty card** `EmptyCard` | Header (title, chip with the zero), centred illustration, 22 px display heading, 14 px body, 1–2 actions. Variants: empty, error (red chip, "Try again"). A page or tab with nothing in it uses `EmptyState` and its own scene, a small list inside a card `EmptyNote`. Nothing in an empty state moves (the owner, 1 January 2027: what moved read as a page still loading). An address that does not exist shows the flip-board 404 (`packages/web-ui/src/notfound`). |
| **Skeleton** `.skc` | Shimmering rounded block with the final layout's size, so nothing jumps when data arrives. |

## 5. Motion

One timing scale, on `.nest` in `nest.css`: **`--t1` 180 ms** (press, toggle, a checkbox), **`--t2` 280 ms** (popups, menus, the tab knob, tooltips), **`--t3` 420 ms** (dialogs, panels, sheets, toasts, content arriving). What moves or changes size uses `--e` = `cubic-bezier(.25,.75,.2,1)`; what fades, changes colour or leaves uses `--es` = `cubic-bezier(.4,0,.2,1)`. A fade on a sharp curve is nearly done in its first frames: with shorter times it made the product look as if it had no animations (the owner, December 2026). There is no overshoot curve, and `rules.test.ts` fails on a `transition` with no curve or a fade on `--e`. A block that appears on a page fades in by itself (the zero-weight `nFade` rule in `nest.css`). The one exception is a tick that must run at constant speed (shimmer, spinners: `linear`). Everyday controls never bounce. Endless loops (spinner, skeleton shimmer, the sign-in floats) keep their own lengths. The guard test (`packages/web-ui/src/rules.test.ts`) fails on any other literal duration.

| Pattern | Behaviour |
| --- | --- |
| **Rise** | Content arriving enters 6 px lower with a fade in `--t3`; the stagger is capped at 100 ms, so a form is usable within about 400 ms of the page opening. The menu, search and dock are mounted once per app, so changing page only brings in the new page. |
| **Grow from the button** | Popups (menus, lists, calendar, the colour picker) scale from .96 at the edge they open from, in `--t2`. Dialogs and search do the same from the centre (or top) in `--t2`. |
| **Leave** | Every overlay fades out instead of vanishing: `Presence` keeps it for 280 ms marked `data-leaving` (not clickable, not focusable) and gives focus back at once. A row that a decision takes out of a list (an approval) folds away with `foldAway(row)`: its height, padding and opacity go to nothing in `--t2`, then the list reloads. |
| **Roll digits** | Each digit scrolls on a vertical strip to its new value (`Roll`, 1.1 em per digit); separators stay still. |
| **Vibrate (errors)** | `nShkA`/`nShkB`: ±9 px horizontal shake over .6 s. Two keyframe names alternate (`shk1`/`shk2` on a wrapper, `useShake().hit()`), so the same error can vibrate again and again. Used for wrong passwords, wrong codes, invalid fields. Shake the card or the field, never the frame. |
| **Draw** | Chart lines draw once (dash offset). |
| **Sign-in and joining** | The left side is a picture of its own (`packages/web-ui/src/login/LoginArt.tsx`, in `LoginFrame`): a school’s timetable flows past “now” and ticks its lessons off; a preschool (no class above UKG, whatever modules it uses: `scene` in `/v1/brand`) has building blocks that become a house, a boat and a rocket; the console has one line that turns every school’s wheel. Only transforms and opacity move, it is sized in one `em` that follows the panel, and it stands still for someone who asked for less motion. On the right, the form shakes when something is wrong. |
| **Hover, focus, theme** | Hover is a colour change in `--t1`; the focus ring appears at once; switching light and dark opens the new theme as a circle from the switch (`setTheme`, 560 ms): dark spreads over the page, light comes back as the dark folds into the switch; in one frame under reduced motion or without view transitions. The first tooltip waits 350 ms, then moves between neighbours at once; a focused control shows its tip with no wait. |
| **Reduced motion** | `prefers-reduced-motion` (and the `rm` class) makes animations instant and turns transitions off (`transition: none`). Never rely on motion to convey meaning. |

Animate transform and opacity only; never animate layout properties in lists.

### Scrolling and fitting (rules added 2026-10-18)

- **Nothing moves when a popup opens**: the page's scrollbar keeps its strip (`scrollbar-gutter:stable`), which dims with the scrim. `check-pages.mjs` fails a page that shifts.
- Every scroll area has a visible, themed bar (thin, neutral grey, a pill) and a plain background; add `.lscroll` to a list that can grow long.
- A list longer than about 12 rows scrolls inside its card (`max-height: min(66dvh, 680px)`); the page never grows with the data.
- The menu fits a short window: tighter rows under 900 px high, no context card under 780 px, and the account block stays pinned at the bottom.
- Text that names a person or thing wraps (`overflow-wrap:anywhere`); nothing is cut with an ellipsis or a line clamp, and no tooltip stands in for cut text (`rules.test.ts` and `--scans cutoff` fail on both).
- A scroll area keeps a plain background and chains to the page at its ends: painted-in edge shadows and `overscroll-behavior: contain` made scrolling feel stuck and slow.
- No glow anywhere: no soft coloured shadows, halo gradients, pulsing rings or blurred focus rings. Focus and hover change a border or a fill; the only ring is a crisp 1 px line.
- Empty space is fixed by arranging content, never by stretching cards: put short and tall things in one full-width column, give a short block siblings of equal weight (a row of tiles, a 2- or 3-column grid), make lists scroll inside a capped card, and add real information (a summary, a guide) before adding height. `node tools/check-pages.mjs --scans gaps` measures holes, unequal side-by-side cards and blank insides.
- Columns side by side end on one line. Mark the row `data-even` and the lists in it `data-even-scroll`: `EvenRows` (mounted by `Shell`) trims the taller column's list so it scrolls inside, or shows more of a capped list; whatever is still short then grows its last card down to the line (its content stays at the top). Each line of a wrapping row is evened on its own; `.cards` rows end together too. `data-even="fill"` also lets the last row's lists grow to the bottom of the window, and `data-fill` does that for a single list. Fields side by side sit in a `.two` row: its subgrid gives every field's label, box and message a shared row, so a label that wraps never pushes its box below its neighbour's (the `fields` scan fails it on any page, and in popups with `--popups`, which CI runs at 1440, 768 and 390). Every `check-pages` run fails a row whose columns end more than 16 px apart, a row of cards that reaches less than 70% across, a blank inside a card, and a tooltip that is off its element or outside the window (`tools/lib/scans.mjs`: `gaps`, `tips`).
- A segmented control's knob is measured from the real tab by `Segmented`; never build a `.seg` by hand or size a knob from guessed text widths. `node tools/check-pages.mjs --scans fit` checks knobs, wrapped pill text, text outside its box and missing values shown as `undefined`.
- A table that scrolls inside its card keeps its column titles (`.grd.th`) pinned at the top, and on a phone its first column stays put while it scrolls sideways.
- Reduced motion turns transitions off (`transition: none`). A bare 1 ms `transition-duration` turns `transition: all` on for every element and makes scrolling and layout work stutter.
- The menu collapses to a logo with the expand button under it; names show in the tooltip and the account menu opens beside the menu on the page root.
- On a phone a list keeps only its main columns (class `hs` hides the rest) or stacks its row; a board shows one stage at a time with the next one at its edge, and scrolls sideways with snap.

## 6. States (every page must have all of them)

1. **Loading:** skeletons shaped like the final page (`aria-busy`). Spinners only inside buttons.
2. **Empty (brand-new school):** `EmptyCard` with what will appear here and what to do; never a blank table or a lone "No data".
3. **Error:** `EmptyCard error` with the server's honest sentence and "Try again".
4. **Partial/forbidden:** a screen offers only what the person can do (`docs/roles-and-flows.md`, rule 6): no Add, Edit, Publish or Approve button the server would refuse, a form they may not change is read-only with a plain sentence ("You can look at attendance but not change it."), and a page or tab not on their menu does not open by its address.
5. **Conflict/locked:** a stale settings save explains who changed it; locked settings are disabled with a note.
6. **Success:** toast + the page already updated (optimistic where safe, with Undo for approvals).
7. **Waking server (free hosting):** skeletons stay until the first answer.

Copy rules: say what happened and what to do, in the person's words ("That didn't load", "Nothing has been posted yet"); no codes or stack traces; numbers, money, dates and times written the school's way: its locale, currency and clock (`packages/contracts/src/locale.ts`), never assuming India.

## 7. Page recipes

- **Dashboard:** welcome tile (avatar, greeting, quick buttons) · KPI tiles for the modules the person may see (present today, fees collected, approvals waiting) · wide chart tile (tabs Attendance/Fees/Homework, today or this week) · "Needs you" list with Approve/Review/Remind/Publish and Undo · class roll bars · fees by type · "Today at school" timeline · dashed "Add a widget".
- **List page (Students):** header with Import/Export/Add · view tabs (All / My class / Fees overdue / New) with counts · filter pills + dashed Add filter · four-figure summary strip · table card with sortable headers, select-all, row kebab, bulk bar, pagination footer · drawer for detail.
- **Timetable:** class menu, Week/Day/List segmented, publish button, week stepper, subject legend, grid with colour per subject, clash cell outlined red with a fix panel on the right, load ring and unplaced list.
- **Settings:** a Settings tab on each module's own page (School profile for what belongs to no module): grouped rows (label and help left, control right), only what the person may change, dirty save bar. What Tangent keeps (the look, the plan) is not shown.
- **Roll call / simple list pages:** table card + a summary tile + a save card; one toggle per row with the school's own marks.
- **Console fleet:** release tile (progress ticks, wave dots, pause/roll back), schools tile, health tile (stacked bar and counts), requests chart, cells list with ring gauges, schools table, incident card, "waiting schools" tile.
- **Console school:** breadcrumb, logo + name + status chip, tabs, vertical step timeline with a dark log, ticket, usage card, store checklist.
- **Wizard:** left step list (done steps get a green check) and one card per step; one decision per screen; review screen lists exactly what Launch will do; rehearse before launch.
- **Dangerous action:** dark dialog, red tag, explain consequences, typed slug, vibrate on mismatch, solid red button.

## 8. Rules checklist (a design review should check each)

1. Uses only variables from `nest.css` (a colour the console cannot change is a bug); works in light and dark and with a school’s own colours.
2. Type, radii and spacing from the scales (§2); no new one-off sizes. `rules.test.ts` fails on anything else.
3. One primary action per card, dialog or toolbar; row actions are secondary; destructive actions are red and confirmed.
4. All bars ≥ 14 px (usage) and charts have chunky marks.
5. Every interactive element has a visible focus ring, a label (icon-only buttons have `aria-label`) and a ≥ 40 px target.
6. Errors: red, near the field, say what to do, vibrate.
7. Empty/loading/error states exist and use the shared components.
8. No horizontal page scroll at 360 px; tables scroll inside their card; nothing clipped (`tools/check-pages.mjs --full` proves it).
9. Reduced motion respected.
10. No mascots, faces, pencils, jars, dot rows, glass blur, emoji icons; icons are Phosphor through `<Icon>`, one meaning one icon (`design/hue/icon-map.mjs`).
11. Copy is plain, sentence case, and written the school's way (its locale, currency and clock).
12. New class names do not collide with `nest.css` (search first) and page CSS is scoped `.pg-<page>`.

## 9. Anti-patterns (do not)

- Glass/blur panels, chalk textures, or anything from the mobile app's language.
- Thin bars, hairline progress lines used as data, pencil/jar/dot metaphors.
- Cartoon characters or animals for empty states.
- Colour-only status.
- Modals for things a menu or panel can do; a hand-built popup, list or picker where a shared part (`Menu`, `Pop`, `Select`, the fields) fits.
- Offering a button, tab or page the person cannot use (the server refuses it; show only what they can do).
- Fake data presented as real (placeholder numbers belong only on the sign-in panel).
- Different looks for admin vs console.

## 10. Turning this into a skill

A skill built from this file should: (1) load `nest.css` tokens and the component list as the vocabulary, (2) require the states in section 6 and the checklist in section 8 for every new page, (3) tell the model to reuse `packages/web-ui` components and `blocks.css` before writing CSS, (4) point at `design/hue/` for the approved boards, and (5) require running `node tools/check-pages.mjs --full` and `node tools/e2e-flows.mjs` before declaring a page done.
