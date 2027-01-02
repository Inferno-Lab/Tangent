---
description: Add a screen the way this codebase does it
argument-hint: "<feature> <screen name>"
---
Add the screen in $ARGUMENTS following `docs/adding-a-feature.md` → "A screen":
1. Controller in `lib/features/<feature>/controllers/` (`GetxController` with `Loadable`).
2. Screen in `screens/` (a `GetView` that finds its controller, never makes one) using `PageFrame` and `ViewStateView` with its own outline while it loads (`skeleton`, docs/design-system.md → Loading) and a designed empty state (`emptyArt`, a title that says it is empty, one short line, actions).
3. Binding in `bindings/<feature>_binding.dart` (`Get.lazyPut(X.new, fenix: true)`), and the route in `app_routes.dart` + `app_pages.dart` with that binding. Shared parts and sheets go in `widgets/`; `test/architecture_test.dart` checks the layers.
4. Copy in `en_redesign.dart` using `.tr` / `.trp`. Test content goes in the dataset school (`tools/dataset/school.mjs`) when it needs any.
5. Add the route to `test/support/routes.dart` (the smoke and loading tests open every one), then run `tool/verify.sh` and shoot the screen light and dark, on the test school and on a brand-new school.
