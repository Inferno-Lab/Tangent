import 'dart:async';

import 'package:get/get.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/data/models/student.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/features/dashboard/controllers/around_school_controller.dart';
import 'package:tangent/features/dashboard/widgets/child_switcher.dart' show ChildrenCache;
import 'package:tangent/features/search/controllers/search_controller.dart' show AppSearchController;

/// The More tab: the school's pages that are not in the dock, each with a line of its own content, and a search over
/// those pages and the school's notices, homework, events and chats.
class MoreController extends GetxController {
  final query = ''.obs;

  /// A parent's children with their classes, for the profile card ("Maya, 6 B · Leo, 2 A").
  final kids = <(Student, SchoolClass)>[].obs;

  AroundSchoolController get glance => Get.find<AroundSchoolController>();

  /// The search's own copy of the school's lists, made on the first letter typed (most visits never search).
  AppSearchController get search => Get.isRegistered<AppSearchController>(tag: 'more')
      ? Get.find<AppSearchController>(tag: 'more')
      : Get.put(AppSearchController(), tag: 'more');

  @override
  void onInit() {
    super.onInit();
    unawaited(_kids());
    // The active child decides most lines (their bus, their diary, their books).
    _child = ever(Get.find<AuthService>().activeStudentId, (id) {
      // Null is a sign-out: nobody is left to ask for.
      if (id != null) unawaited(glance.load());
    });
  }

  Worker? _child;

  @override
  void onClose() {
    _child?.dispose();
    super.onClose();
  }

  Future<void> _kids() async {
    final auth = Get.find<AuthService>();
    if (auth.role != UserRole.parent) return;
    try {
      kids.assignAll(await ChildrenCache.load(auth.user.value?.childIds ?? const []));
    } on Object {
      // shortcut: offline, the card names the parent alone until the next pull.
    }
  }

  Future<void> reload() async {
    if (Get.isRegistered<AppSearchController>(tag: 'more')) await Get.delete<AppSearchController>(tag: 'more');
    if (query.value.trim().isNotEmpty) search.query.value = query.value;
    await Future.wait([glance.load(), _kids()]);
  }

  void find(String text) {
    query.value = text;
    search.query.value = text;
  }
}
