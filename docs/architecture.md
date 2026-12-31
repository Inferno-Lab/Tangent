# Architecture

## Layers and what each may know

| Layer | Lives in | May use | Must not |
| --- | --- | --- | --- |
| Binding | `features/*/bindings` | `Get.lazyPut(X.new, fenix: true)` for what its route needs | hold state |
| Screen, widget | `features/*/screens`, `features/*/widgets`, `core/widgets` | its controller (`Get.find`), design-system widgets, `.tr` | make a controller, call a repository, hold business logic |
| Controller | `features/*/controllers` | repositories, services, `Loadable` | build widgets, read `BuildContext` (toasts and routes go through helpers) |
| Repository | `data/repositories` | a data source | know about GetX state or widgets |
| Data source | `data/datasources` | `ApiClient` | be called from a controller |

Each repository file holds one class per area (`academic`, `campus`, `directory`, `auth`, `driver`, `school_life`) that calls the family API; the tests run the same classes against the local test school. `AssistantRepository` alone is an interface with a `RemoteAssistantRepository`: the planned AI feature's seam, where another model provider would be a second class.

## Data flow of a screen

1. A route in `app_pages.dart` names its feature's `Binding` (`features/<feature>/bindings/`), which registers the controller; tab screens are bound by `ShellBinding`.
2. `Loadable.onInit` calls `load()`; `run(...)` flips `state` between loading, success, empty and error. `isEmpty:` decides when the empty design shows.
3. The view reads `controller.state` in an `Obx` and hands it to `ViewStateView`.
4. A write (pay, send, submit) goes through the repository and bumps `SessionBus.revision`, and every open `Loadable` controller reloads itself; a push or a live event does the same.
5. Changing the active child (`AuthService.activeStudentId`) reloads them as well.

## Dependency injection

`lib/core/bindings/initial_binding.dart` registers repositories lazily (`fenix: true`, so they rebuild after a `Get.delete`). Tests build their own graph in `test/support/harness.dart` (`bootLive` against the local school, `bootApp` for widgets that read nothing).

## Feature switches

`AppConfig` is the only place for them: `assistantEnabled` (compile-time, `--dart-define=ASSISTANT=true`). A school build profile can change per-school values (name, tagline, logo). Anything user-facing that is unfinished sits behind a flag until its screen and backend exist.

## Roles

`UserRole` is student, parent, teacher or driver (students and drivers only where the console turns them on, `app.roles`). The shell (`features/shell`) picks tabs by role and by the school's `app.layout`: three at most, then More, and the account button stands beside the bar. Families start with Home / Academics / Chat, students with Home / Homework / Timetable, teachers with Home / Classes / Chat; a driver's Home is the route they drive. What the bar leaves out is in More. Every member of staff but the bus crew is a `teacher` here, so a page also says which permissions it takes: `core/routes/page_access.dart` lists every page's module, roles and permissions, and `mayOpen(route)` is asked before a tile is shown and before a page opens. Chat threads are stored from the family's side; `threadForMe` swaps the title for the person it names.

## Navigation

GetX named routes (`AppRoutes`). Tab switching from inside a screen: `ShellController.showTab('chat')` (a dock key). Sign-out: `AuthService.signOut()`.

## Platform pieces

- `Glass` (`core/widgets/glass.dart`) is a solid floating surface. See `docs/design-system.md` → Glass.
- The school's brand is in its app: the build workflow writes `assets/brand/brand.json` (what `GET /v1/brand` answers) and `assets/brand/logo.png`, the
  launch screen's logo (`drawable/launch_logo.xml`, `LaunchImage.imageset`) and the icon, so the first start draws at once, without the server;
  the live brand replaces it when it comes. In the repository `brand.json` is `{}` and there is no logo: a school's files are never committed.
- Android: adaptive icon, Android 12 splash styles in `values-v31`, `kotlin.incremental=false` in `gradle.properties` (cross-drive builds).

## The platform around the app

This file describes the Flutter app. The rest of the repository is a TypeScript platform: school admin (`apps/admin`), console (`apps/console`), school API and console API (`apps/api`, `apps/console-api`) run together by `apps/server`, and shared packages. How it is built and why: `docs/HANDOFF.md`; the look: `docs/DESIGN.md`; what each module does and what is left: `docs/module-plan.md`; what is planned: `docs/one-shot-plan.md`.

```
 admin (React)  ─┐
 console (React) ┼─►  apps/server ─►  school API (/v1, tenant by X-School)  ─►  one PostgreSQL database per school
 Flutter app    ─┘                ─►  console API (/console/v1)             ─►  registry database (schools, plans, runs, releases)
```

How the app meets it: every build has the dart-defines `SCHOOL` and `API_BASE_URL` (`AppConfig.assertSchool` refuses to start without them), and `InitialBinding` registers the repositories. They call the family API (`/v1/f/*`, `docs/API_CONTRACT.md`) through `lib/core/network/api_client.dart`, which adds `X-School`, the bearer token and one token renewal on a 401. Each role signs in as the console sets (`app.signIn`: phone or email, password or PIN, a code after or instead; `AuthRepository`, whose `OtpRequired` says a code is asked). `SchoolProfileService` also replaces `AppConfig.schoolName` and `schoolTagline` with the school's own from `GET /v1/brand`.
