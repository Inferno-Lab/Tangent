import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:get/get.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/routes/middlewares.dart';
import 'package:tangent/core/routes/page_access.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/live_stream.dart';
import 'package:tangent/core/services/push_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/features/settings/widgets/privacy_sheet.dart';

class ShellController extends GetxController {
  final index = 0.obs;

  /// The tab keys in dock order, set by the shell: the console chooses each role's tabs.
  List<String> tabs = const ['home', 'academics', 'chat', 'more'];

  bool get isTeacher => Get.find<AuthService>().role == UserRole.teacher;
  bool get isDriver => Get.find<AuthService>().role == UserRole.driver;

  AppLifecycleListener? _life;

  @override
  void onInit() {
    super.onInit();
    // Live updates (chat, notifications, the bus) while the app is in front.
    if (Get.isRegistered<LiveStream>()) Get.find<LiveStream>().start();
    if (Get.isRegistered<PushService>()) unawaited(Get.find<PushService>().start());
    unawaited(SchoolConfig.load().then((_) => askConsentIfNeeded()));
    // What the school lets this person do can change while the app is away: a page taken from their role is gone when they are back.
    unawaited(Get.find<AuthService>().refresh());
    _life = AppLifecycleListener(onResume: () => unawaited(Future.wait([SchoolConfig.load(), Get.find<AuthService>().refresh()])));
  }

  @override
  void onReady() {
    super.onReady();
    // A link or notification that started the app: its screen opens over Home.
    DeepLinks.openPending();
  }

  @override
  void onClose() {
    _life?.dispose();
    super.onClose();
  }

  void go(int value) => index.value = value;

  /// The page of a tab the console left out of the dock (More lists it too).
  static const _pages = {'chat': AppRoutes.chat, 'classes': AppRoutes.teacherClasses, 'timetable': AppRoutes.timetable};

  /// Brings the shell to the tab [key] from any screen, or opens its page where the dock does not have it.
  static void showTab(String key) {
    // Never past the first screen: popping every route left the app with nothing to draw (a black screen).
    Get.until((route) => route.settings.name == AppRoutes.shell || route.isFirst);
    if (Get.currentRoute != AppRoutes.shell || !Get.isRegistered<ShellController>()) {
      unawaited(Get.offAllNamed<void>(AppRoutes.shell));
      return;
    }
    final shell = Get.find<ShellController>();
    final at = shell.tabs.indexOf(key);
    if (at >= 0) {
      shell.go(at);
    } else if (_pages[key] case final page?) {
      openIfMine(page);
    }
  }

  Future<void> onBack() async {
    if (index.value != 0) {
      index.value = 0;
      return;
    }
    final leave = await confirmSheet(
      title: 'shell.exit_title',
      body: 'shell.exit_body',
      confirm: 'shell.exit_confirm',
      danger: false,
      icon: PhosphorIconsRegular.signOut,
    );
    if (leave) unawaited(SystemNavigator.pop());
  }
}
