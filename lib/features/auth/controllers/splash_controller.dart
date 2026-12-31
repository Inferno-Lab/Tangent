import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:get/get.dart';
import 'package:tangent/core/config/app_config.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/routes/middlewares.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_profile_service.dart';
import 'package:tangent/core/services/storage_service.dart';
import 'package:tangent/core/theme/tokens.dart';

class SplashController extends GetxController {
  /// The school is known, so its opening can play: at once, except on a first start of a build without the school's brand in it.
  final known = AppConfig.schoolName.isNotEmpty.obs;

  @override
  void onReady() {
    super.onReady();
    unawaited(_open());
  }

  Future<void> _open() async {
    if (!known.value) {
      await SchoolProfileService.ready;
      known.value = true;
    }
    // The opening is ~1.8 s after the window settles; give it room to finish. A new answer from the school (how each role signs
    // in, its colours) is waited for a little longer, never for as long as a server that is down.
    await Future.wait([Future<void>.delayed(AppMotion.intro), ?SchoolProfileService.ready?.timeout(AppMotion.intro * 2, onTimeout: () {})]);
    if (!isClosed) _go();
  }

  void _go() {
    DeepLinks.booted = true;
    final auth = Get.find<AuthService>();
    if (auth.isLoggedIn) {
      // A role the school moved to PINs: one signed in before it sets their PIN once, then goes on as usual.
      final user = auth.user.value;
      final rule = user == null ? null : AppConfig.signInFor(user.role.name);
      final pinFirst = rule != null && rule.pin && !rule.given && !user!.hasPin;
      unawaited(Get.offAllNamed<void>(pinFirst ? AppRoutes.setPin : AppRoutes.shell, arguments: pinFirst ? {'afterSignIn': true} : null));
      return;
    }
    // The first-run steps come once, before the first sign-in (the owner brought them back, 20 Nov 2026).
    final seen = !AppConfig.appRoles.any(OnboardingController.roles.contains) || (Get.find<StorageService>().read<bool>(StorageKeys.onboardingSeen) ?? false);
    unawaited(Get.offAllNamed<void>(seen ? AppRoutes.login : AppRoutes.onboarding));
  }
}

/// The first-run steps: one for each of students, parents and teachers the school uses the app for.
class OnboardingController extends GetxController {
  final page = 0.obs;
  final controller = PageController();

  static const roles = ['student', 'parent', 'teacher'];
  final steps = [for (final r in roles) if (AppConfig.appRoles.contains(r)) r];

  bool get last => page.value >= steps.length - 1;

  Future<void> next() async {
    if (!last) return goTo(page.value + 1);
    await finish();
  }

  Future<void> previous() async {
    if (page.value > 0) await goTo(page.value - 1);
  }

  Future<void> goTo(int index) => controller.animateToPage(index, duration: AppMotion.t4, curve: kEase);

  Future<void> finish() async {
    await Get.find<StorageService>().write(StorageKeys.onboardingSeen, true);
    unawaited(Get.offAllNamed<void>(AppRoutes.login));
  }

  @override
  void onClose() {
    controller.dispose();
    super.onClose();
  }
}
