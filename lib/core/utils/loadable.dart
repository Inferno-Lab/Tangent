import 'dart:async';

import 'package:get/get.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/connectivity_service.dart';
import 'package:tangent/core/services/error_reporter.dart';
import 'package:tangent/core/services/session_bus.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/utils/app_locale.dart';
import 'package:tangent/core/utils/view_state.dart';
import 'package:tangent/core/widgets/toast.dart';

/// Another screen's controller while that screen is open, else null: `Get.find` would make one, and send its requests, only to look.
T? ifOpen<T extends GetxController>() => Get.isRegistered<T>() && !Get.isPrepared<T>() ? Get.find<T>() : null;

mixin Loadable on GetxController {
  final state = ViewState.loading.obs;
  final errorMessage = 'errors.generic'.obs;

  bool get watchRevision => true;

  /// Nothing is known yet: what a page says from its data is a bar until then, never "0".
  bool get isLoading => state.value == ViewState.loading;

  Future<void> load();

  /// The language of what the screen shows: words the server wrote in another one do not stay up.
  String? _shownIn;

  /// What the screen before this one holds is shown at once; the answer then only brings it up to date.
  void known() {
    _shownIn = AppLocale.code;
    state
      ..value = ViewState.success
      ..refresh();
  }

  final _watches = <Worker>[];

  /// [ever] that ends with this controller. A plain [ever] on what outlives it (the session, the active child) kept a
  /// closed screen's controller reloading, and toasting its failures, on every change for as long as the app ran.
  void watch<T>(RxInterface<T> value, void Function(T) on) => _watches.add(ever<T>(value, on));

  void watchSession() {
    final auth = Get.isRegistered<AuthService>() ? Get.find<AuthService>() : null;
    // Signing out clears the child too: with nobody signed in, every open page asked again, was refused and said so in red.
    void again(Object? _) {
      if (auth == null || auth.isLoggedIn) unawaited(load());
    }

    if (watchRevision && Get.isRegistered<SessionBus>()) watch(Get.find<SessionBus>().revision, again);
    if (auth != null) watch(auth.activeStudentId, again);
  }

  Future<void> run(
    Future<void> Function() body, {
    bool Function()? isEmpty,
  }) async {
    // What the screen shows already (a list, or the friendly empty page) stays up while it reloads, and when the reload
    // fails: the person keeps reading and hears of the failure in a toast. Only a first load that fails shows the error page.
    final lang = AppLocale.code;
    final shown = _shownIn == lang && (state.value == ViewState.success || state.value == ViewState.empty);
    if (!shown) state.value = ViewState.loading;
    try {
      await body();
      _shownIn = lang;
      final next = (isEmpty?.call() ?? false) ? ViewState.empty : ViewState.success;
      // Screens rebuild on `state`; a reload that ends where it started (success again) must still tell them, or
      // an approval showed its toast while the list kept the old row until the page was opened again.
      if (state.value == next) {
        state.refresh();
      } else {
        state.value = next;
      }
    } on AppException catch (error) {
      // A refusal (403) or a feature that is off (423) is the server saying no, not breaking: its own words, no Try again.
      _failed(switch (error.status) { 403 => 'errors.forbidden', 423 => 'errors.unavailable', _ => error.message }, shown);
    } on Object catch (error, stack) {
      // A bug (bad data, a case nobody wrote for): the screen says it could not load and offers Retry, instead of
      // spinning for ever; the school's server hears of it.
      ErrorReporter.report(error, stack);
      _failed('errors.generic', shown);
    }
  }

  void _failed(String message, bool shown) {
    errorMessage.value = message;
    if (!shown) {
      state.value = ViewState.error;
      return;
    }
    // Offline, the page's offline capsule already says why nothing new came.
    final offline = Get.isRegistered<ConnectivityService>() && !Get.find<ConnectivityService>().isOnline.value;
    if (!offline) ToastHelper.show(message, kind: ToastKind.error);
  }

  @override
  void onInit() {
    super.onInit();
    watchSession();
    unawaited(load());
  }

  @override
  void onClose() {
    for (final w in _watches) {
      w.dispose();
    }
    _watches.clear();
    super.onClose();
  }
}
