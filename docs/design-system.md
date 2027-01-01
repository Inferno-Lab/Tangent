> This is the **mobile app's** side of **Tangent Hue**, the one design system of the app, the school admin and the
> console. The approved boards and the full spec are in [`design/hue/`](../design/hue/README.md); admin and console are
> in [`docs/DESIGN.md`](DESIGN.md).

# Tangent Hue in the app

Source of truth in code: `lib/core/theme/` (`app_colors.dart`, `app_typography.dart`, `tokens.dart`,
`app_palette_defaults.dart`) and `lib/core/widgets/`. Live catalogue: Settings → About → long-press the version row.
`test/design_rules_test.dart` fails on anything below that drifts.

## Idea

Hybrid, like the admin and the console (owner's call, 14 Nov 2026): Tangent Hue's layouts, parts, icons and empty
scenes, worn in the old **Chalk & Glass** look. Every screen sits on the chalk ground (no coloured header band); the
dock floats as a paper bar with an ink tab that slides; type is Bricolage Grotesque at its normal width. The neutrals never take the
school's tint (`APP_NEUTRALS` in `packages/contracts/src/hue.ts`): chalk, paper and ink from the old app, an ink
**deep** for the dock and headline cards, and marigold **bright** for the one thing that matters now (the period on
now, the chosen tab, the Pay button). Actions are the school's **brand**; state is ok, warn, bad and info; subjects take
one of twelve **spectrum** colours. The boards each screen is built from are in `design/hue/src` (ParentHome,
TeacherHome, ParentFees, ParentResults, RollCall, AppKit).

## Colour

- `context.app` (an `AppColors` for the theme: light, dark, AMOLED): `chalk` (page), `paper`/`paper2`/`paper3`
  (surfaces), `ink`/`ink2`/`ink3`, `line`/`line2`, `deep`/`deep2`/`deep3`/`hero`, `onDeep`/`onDeep2`, `bright`/`onBright`,
  `brand`/`onBrand`, `mariSoft`/`mariText` (brand soft fill and its ink), `okSoft`/`okText`, `lateSoft`/`lateText`
  (warn), `badSoft`/`badText`, `infoSoft`/`infoText`.
- `c.subjectFor(id)` and `c.spectrumFor('blue')`: a subject's or spectrum colour (fill, on, soft, ink) in the theme.
  The static `AppColors.subject(id)` / `spectrum()` / `houses` follow the app's theme too (`AppColors.activeDark`, set by
  `AppTheme.resolve`).
- `c.onDeepSide`: the theme as it reads on the deep colour, for anything drawn on an ink card.
- Defaults are generated from the hue engine (`appTokens` in `packages/contracts/src/hue.ts`) by `node tools/gen-hue.mjs`;
  at run time the school's palette from `/v1/brand` (the same `appTokens`) replaces them (`AppPalette`). Text on any fill: `AppPalette.on(fill)`.

## Type

`context.type.<role>` or `AppText.<role>(color:)`, set in Bricolage Grotesque (Poppins for Hindi and Marathi, Baloo Bhai 2 for Gujarati) through
`hueText()`. Every role is the family's one normal width. A screen sets only colour, tabular figures and line
height; it never changes size or weight.

## Shapes and space

Radii (`AppRadius`): hair 2, xs 7, sm 10, md 12, field 16, panel 20, card 24, sheet 28, pill 999. Spacing:
0, 1, 2, 4, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 56. Buttons are 56 tall (`Btn`, kinds primary, ink, bright, quiet,
danger, plain), fields 52.

## The frame

- `PageFrame` puts the title and the content on the chalk ground (no coloured header band, no sheet). Its first child is the
  header (title, the figure that answers the page) unless it is a loading, empty or error state; the title stays while the
  page scrolls under it. Floating top buttons are `GlassIconButton`.
- Bottom bars: a floating `Glass` pill, or the board's deep action bar flush with the edge (`edgeBar: true`, as
  `TeacherActionBar`).
- The tab bar is a floating paper bar with 24px corners whose chosen tab is an ink key that slides (`dock.dart`): four tabs at most, More
  last. The account is a smaller button of the same shape beside it, never one of the tabs.
- Home's shortcuts (`QuickTiles`) are low keys in their own colours that share the width of their row, so a row never ends in a gap.
- `CellArt` (the SignIn board's cells) is the brand art for sign-in and the first-run welcome.
- The splash is the school's own: its logo (its letters without one), name, tagline and “Powered by Tangent” on the ground the console chose (The app →
  Splash screen background). `splash_view.dart` draws it and the console's `SplashPreview.tsx` shows the same: change both.
  It opens out of the phone's launch screen (the logo stands where it stood) and hands the logo on to sign-in (`SplashView.flight`).
- A school's logo (`SchoolMark`) with a solid ground of its own fills its tile, launch screen and icon; any other stands on white with room round it.
- More (`more_view.dart`, `more_parts.dart`) replaces the boards' rows (`ParentMore`, `TeacherMore`, `MoreSearch`) since 31 December 2026: per group, up to
  two large tiles in the group's colour that say what is new, then one card of cells for the rest.

## Empty states

`ViewStateView(emptyArt:, emptyTitle:, emptyBody:, emptyActions:)` with an `EmptyArt` scene from
`empty_kit.dart`: a still picture of what the screen will hold, in the school's colour (nothing in an empty state moves: what moved
read as a page still loading), drawn without words: every word or figure is a bar. A new kind of screen gets its own picture;
`test/tool/empty_sheet_test.dart` lays them all on one sheet. The title says it is empty, one line of at most 60 characters under it. Check on a brand-new school (the console's new-school wizard, started empty).

## Loading

While a page loads it shows its own outline, so what comes lands where the eye already is. `ViewStateView(skeleton: Skeleton([…]))` takes
one from every page; build it from that page's own layout (its gaps, its cards, its chips), in its order, enough to fill the first screen:

- What is certain stands as it is: the title, a fixed label, a button the person's role or the school's settings give (dimmed until it
  can be used: `onPressed: controller.isLoading ? null : …`).
- What is not known is a bar with the room of what comes: `SkeletonText(style, width)` for a line in that style, `SkeletonBox` for a tile,
  a picture or a button, `SkeletonRow`, `SkeletonRows`, `SkeletonCards`, `SkeletonChips`, `SkeletonShelf` and `SkeletonBlock` for what they
  are named after. A label whose place hangs on how much comes above it is a bar too (`SkeletonLabel`).
- Never a guess: no "0", no "—", no name that may change. `controller.isLoading` tells a page so; `PageTitle(waiting:)` keeps the room of
  the line under a title.
- What the screen before already holds is shown at once: `ifOpen<DashboardController>()`, then `known()` in `onInit` or `load` (a homework opened
  from the list, the fees and the timetable Home read). The answer only brings it up to date.

The content fades in where the outline stood and nothing in it rises (`InPlace`). `test/loading_*_test.dart` opens every page of every role
with the school's answers held back, looks at it, lets them in and looks again: it fails on words that move or go, on bars where nothing
comes, on words with no bar, and on ground the page does not cover. `SHAPE_DIR` writes the pictures of both, `SHAPE_ONLY=fees` runs some,
and `SHAPE_AT`, `SHAPE_DARK`, `SHAPE_W` and `SHAPE_H` another day, theme or size.

## Icons

Phosphor, through `AppIcons` (`lib/core/widgets/app_icons.dart`, generated from `design/hue/icon-map.mjs` with the web
icons): regular for content, fill for the chosen tab, bold for small UI marks.

## Motion

`AppMotion` (`press`, `t1`–`t4`, `spring`, `stagger`, `loop`, `intro`) with `kEase` (what moves), `kFade` (what fades or leaves),
`kSpring` (under the finger). Taps go through `Pressable`.
