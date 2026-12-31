import 'dart:async';

import 'package:get/get.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/theme_service.dart';
import 'package:tangent/features/dashboard/controllers/around_school_controller.dart';
import 'package:tangent/features/search/controllers/search_controller.dart' show AppSearchController;

/// The More tab: the school's pages that are not in the dock, each with a line of its own content, and a search over
/// those pages and the school's notices, homework, events and chats.
class MoreController extends GetxController {
  final query = ''.obs;

  AroundSchoolController get glance => Get.find<AroundSchoolController>();

  /// The search's own copy of the school's lists, made on the first letter typed (most visits never search).
  AppSearchController get search => Get.isRegistered<AppSearchController>(tag: 'more')
      ? Get.find<AppSearchController>(tag: 'more')
      : Get.put(AppSearchController(), tag: 'more');

  @override
  void onInit() {
    super.onInit();
    // The active child decides most lines (their bus, their diary, their books).
    _child = ever(Get.find<AuthService>().activeStudentId, (id) {
      // Null is a sign-out: nobody is left to ask for.
      if (id != null) unawaited(glance.load());
    });
    // The lines and the search hold the school's words as the server wrote them, in the language read until now.
    _language = ever(Get.find<ThemeService>().locale, (_) => unawaited(reload()));
  }

  Worker? _child, _language;

  @override
  void onClose() {
    _child?.dispose();
    _language?.dispose();
    super.onClose();
  }

  Future<void> reload() async {
    if (Get.isRegistered<AppSearchController>(tag: 'more')) await Get.delete<AppSearchController>(tag: 'more');
    if (query.value.trim().isNotEmpty) search.query.value = query.value;
    await glance.load();
  }

  void find(String text) {
    query.value = text;
    search.query.value = text;
  }
}
