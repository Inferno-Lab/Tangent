import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/routes/page_access.dart';
import 'package:tangent/core/services/auth_service.dart';

/// A screen asked for from outside the app (a link like tangent://open/fees, or a notification), opened once the app is ready.
class DeepLinks {
  const DeepLinks._();

  /// True once the splash has loaded the school and the session: before that a link waits.
  static bool booted = false;
  static String? pending;

  // Widget tests open screens directly, with no splash before them.
  static bool get ready => booted || Get.testMode;

  /// Work waiting for the family to come back by a link (a payment waits for tangent://open/fees): true takes the link,
  /// so it wakes that work instead of opening a second copy of the page over the open sheet.
  static bool Function(String route)? waiting;

  /// Before the app's own handling of a link (registered first, in main): what [waiting] takes, and a link to the page
  /// already in front, never open twice.
  static final WidgetsBindingObserver arrivals = _Arrivals();

  /// Opens the screen a link asked for, after the shell is up.
  static void openPending() {
    final route = pending;
    pending = null;
    if (route != null && route != AppRoutes.shell) openIfMine(route);
  }
}

class _Arrivals with WidgetsBindingObserver {
  @override
  Future<bool> didPushRouteInformation(RouteInformation routeInformation) async {
    if (!DeepLinks.ready) return false;
    final route = routeInformation.uri.path;
    return (DeepLinks.waiting?.call(route) ?? false) || route == Get.currentRoute;
  }
}

class AuthMiddleware extends GetMiddleware {
  /// [signedOut]: a page a family also needs before signing in (Help, reached from the sign-in page's "Contact the school").
  AuthMiddleware({this.signedOut = false});

  final bool signedOut;

  @override
  RouteSettings? redirect(String? route) {
    // Reaching the shell (through the splash, or directly in tests) means the app is up.
    if (route == AppRoutes.shell) DeepLinks.booted = true;
    // A cold start from a link lands here before the splash ran: remember where it wanted to go, start properly.
    if (!DeepLinks.ready) {
      DeepLinks.pending = route;
      return const RouteSettings(name: AppRoutes.splash);
    }
    if (!signedOut && !Get.find<AuthService>().isLoggedIn) {
      if (route != AppRoutes.shell) DeepLinks.pending = route;
      return const RouteSettings(name: AppRoutes.login);
    }
    // A page the school does not have (switched off or paused in the console) or that is not this person's to open is never
    // opened, however it is reached: an old notification, a link, a button left on another screen. Home says so instead.
    if (!mayOpen(route)) {
      sayNotMine(route);
      return const RouteSettings(name: AppRoutes.shell);
    }
    return null;
  }
}
