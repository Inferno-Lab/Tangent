# Adding things

Keep each change small and complete, and commit each step that works (AGENTS.md, How work ships). Before pushing, `pnpm check`; then look at the screen (a headless shot at minimum). Before any of it, find everything the change reaches (AGENTS.md, Work in depth).

## A screen

1. **Controller** `lib/features/<feature>/controllers/<name>_controller.dart`: `class X extends GetxController with Loadable`; implement `load()` with `run(() async { … }, isEmpty: () => items.isEmpty)`. Derived values go in getters. Never build widgets here.
2. **Screen** `screens/<name>_view.dart`: `GetView<X>` returning `Obx(() => PageFrame(children: [ViewStateView(state: …, skeleton: Skeleton([…]), emptyArt: …, emptyTitle: …, emptyBody: …, emptyActions: […], child: …)]))`. Read an observable inside the `Obx`. The skeleton is this page's own outline (`docs/design-system.md`, Loading).
3. **Binding** `bindings/<feature>_binding.dart`: `class XBinding extends Bindings` whose `dependencies()` is `Get.lazyPut(X.new, fenix: true)`. Tab screens bind in `ShellBinding`.
4. **Route**: constant in `AppRoutes`, entry in `AppPages.pages` with `XBinding()`. Its module, its roles and the permissions it takes go in `core/routes/page_access.dart` (`test/route_guard_test.dart` fails otherwise), and a tile or link to it asks `mayOpen(route)`. Parts and sheets the screens share go in `widgets/`.
5. **Copy**: keys in `en_redesign.dart`; use `'x.y'.tr` or `'x.y'.trp({'name': v})`.
6. **Test data** if needed: the dataset school (`tools/dataset/school.mjs`, `docs/test-school.md`); a new JSON shape goes in `docs/APP_MODELS.md`.
7. **Tests**: add the route to `test/support/routes.dart`: `screens_smoke_test.dart` runs every role at phone, small and tablet sizes, and `loading_*_test.dart` holds its outline to what comes.
8. **Roles**: a screen shows only what the person's role and the school's settings allow (`AuthService` permissions, `SchoolConfig`); the school's own lists and words come from `SchoolConfig`, never a list in the app (`docs/roles-and-flows.md`).

## A repository

1. In `data/repositories/<area>_repository.dart` add `class XRepository` taking a `RemoteDataSource` and calling `_remote.get/post` (no interface: a seam with one implementation is only added where another is planned, like `AssistantRepository`).
2. Register it in `InitialBinding`, and in `bootLive` (`test/support/harness.dart`).
3. Describe the HTTP shape in `docs/API_CONTRACT.md` (`apps/api/test/plan.test.ts` fails on a family route it does not name). A write bumps the session so open screens reload.
4. Test it against the local school (a test tagged `school`, like `test/live_api_test.dart`); `test/remote_binding_test.dart` covers the registration.

## A model

`data/models/<name>.dart`, with a `fromJson` tolerant of missing optional fields. Dates arrive as ISO strings.

## An AI feature (chatbot, summaries, smart replies)

The seam exists: `AssistantRepository.ask(userId, prompt, history) → AssistantReply(text, suggestions, route)` in `data/repositories/assistant_repository.dart`.

1. **UI and controllers depend on the interface only.** Build the screen against `RemoteAssistantRepository` and the school's assistant route; in a widget test, a small class implementing `AssistantRepository` stands in for the answers.
2. **The app never holds a model key.** The backend owns the provider, prompts, retrieval over school data and guardrails (children's data, no cross-school access). `RemoteAssistantRepository` calls `POST /users/:userId/assistant`, which the server does not have yet: adding it is the first step.
3. **Another provider, or an on-device model,** is another class implementing `AssistantRepository`, chosen in `InitialBinding`. No screen changes.
4. **Gate it**: entry points check `AppConfig.assistantEnabled` (`--dart-define=ASSISTANT=true`). Unfinished AI never reaches families by default.
5. **Design for failure**: loading skeleton, an error state with retry, a first-open state with suggestion chips (`AssistantReply.suggestions`), and deep links (`route`) so answers lead into the app.
6. **Need more than a reply?** Streaming: add `Stream<String> askStream(...)` to the interface with a default that wraps `ask`, so existing adapters keep working. Actions: return a typed `route` (and extend `AssistantReply`); never run a write from model text without a confirm sheet.
7. Privacy: send ids and the prompt, not names or phone numbers; the backend resolves context.

## A feature flag

Add `static const fooEnabled = bool.fromEnvironment('FOO');` to `AppConfig`, check it where the entry point is shown, and document the define in `AGENTS.md`. Later the admin console can serve flags instead; call sites stay the same.

## Copy in another language

The English is in `en_redesign.dart`; every other language is `assets/i18n/<lang>.json`, kept on the console's Languages page and served to the phone (a word a language lacks reads in English). A new text gets its Hindi, Gujarati and Marathi in the same commit (AGENTS.md, Words and languages). After changing the English, write `assets/i18n/en.json` again: `flutter test test/i18n_assets_test.dart --dart-define=UPDATE_I18N=true`.

## An admin or console page (platform)

The steps and the reasons are in `docs/HANDOFF.md` section 9.1, and who does what in `docs/roles-and-flows.md`; in short:

0. The module's `flows` in its manifest first (who does the work, who decides it, who is told, who reads it), then the
   permissions, requests and messages they need and the starting roles that get them; nothing a school does its own way is
   written in code.
1. Contracts (`packages/contracts`), then a new SQL migration (`packages/db/migrations/school/`, never edit an applied one), then its import kind (`IMPORT_KINDS`, `packages/db/src/import/kinds.ts`) and the test school's file for it (`tools/dataset/school.mjs`) so Sunrise Valley brings its data in.
2. Service + controller in `apps/api/src/school/` with `@RequireModule` and `@Require`, audit entries for writes, tests in `apps/api/test/modules.test.ts` (or `api.test.ts` for the core areas, `family.test.ts` for the app's API). Rebuild the package (`pnpm --filter @tangent/api build`) before the dev server sees it.
3. Method in `packages/api-client`, then the page: copy `apps/admin/src/pages/fees/FeesPage.tsx` (or a console page such as `apps/console/src/pages/flags/FlagsPage.tsx`), use `Page`, the shared blocks and `EmptyState`/`EmptyNote`/`EmptyCard`; give it loading, empty, error and read-only states. Route in `router.tsx`. An admin page's place in the menu, its tabs and who sees them come from its module's `pages` (`packages/config-engine/src/modules.ts`); a console page is added to `apps/console/src/app/nav.ts`.
4. Look at it against `docs/DESIGN.md`, then add its address to `tools/lib/pages.mjs` (the page checks) and a flow to `tools/e2e-flows.mjs`. Pages without a canvas board need the owner's design review.
