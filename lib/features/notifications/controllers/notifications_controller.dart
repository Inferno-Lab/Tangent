import 'dart:async';

import 'package:get/get.dart';
import 'package:tangent/core/services/live_stream.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/utils/loadable.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/data/repositories/campus_repository.dart';
import 'package:tangent/data/repositories/directory_repository.dart';

/// Notification areas that come from the school rather than a person.
const schoolNoticeTypes = {'general', 'event', 'notice'};

/// A notification's area: the server names each by its message (`homework.new`, `fees.overdue`), the app by the first part.
String notificationArea(String type) => type.split('.').first;

class NotificationsController extends GetxController with Loadable, LiveListen {
  @override
  void onInit() {
    super.onInit();
    // A new notification shows at once.
    listenLive('notification', (_) => unawaited(load()));
  }

  /// Observed, so the bell on Home shows a dot only while something is unread.
  final items = <AppNotification>[].obs;

  /// First names of a parent's children, for the per-child filter.
  List<String> children = [];

  /// 'all', 'school' or a child's first name.
  final filter = 'all'.obs;

  /// Rows swiped away, hidden at once while the dismissal saves.
  final gone = <String>{}.obs;

  List<AppNotification> get visible {
    final f = filter.value;
    final list = items.where((n) => !gone.contains(n.id)).toList()..sort((a, b) => b.date.compareTo(a.date));
    if (f == 'all') return list;
    if (f == 'school') return list.where((n) => schoolNoticeTypes.contains(notificationArea(n.type))).toList();
    return list.where((n) => '${n.title} ${n.body}'.contains(f)).toList();
  }

  int get unread => items.where((n) => !n.read && !gone.contains(n.id)).length;

  @override
  Future<void> load() async {
    final user = Get.find<AuthService>().user.value;
    if (user == null) {
      await run(() async {}, isEmpty: () => true);
      return;
    }
    await run(() async {
      items.assignAll(await Get.find<NotificationRepository>().forUser(user.id));
      gone.clear();
      children = [];
      if (user.role == UserRole.parent) {
        final directory = Get.find<DirectoryRepository>();
        for (final id in user.childIds) {
          children.add((await directory.student(id)).name.split(' ').first);
        }
      }
    }, isEmpty: () => items.isEmpty);
  }

  /// Brings back one dismissed by mistake (the Undo on its toast).
  Future<void> undo(AppNotification n) async {
    try {
      await Get.find<NotificationRepository>().restore(n.id);
      gone.remove(n.id);
    } on AppException catch (error) {
      ToastHelper.show(error.message, kind: ToastKind.error);
    }
  }

  Future<void> dismiss(AppNotification n) async {
    gone.add(n.id);
    ToastHelper.show('notifications.removed', action: ('notifications.undo', () => unawaited(undo(n))));
    try {
      await Get.find<NotificationRepository>().dismiss(n.id);
    } on AppException catch (error) {
      gone.remove(n.id);
      ToastHelper.show(error.message, kind: ToastKind.error);
    }
  }

  /// Opens what a notification is about and marks it read (a read is quiet: it does not reload every screen).
  void open(AppNotification n) {
    unawaited(Get.toNamed<void>(n.route));
    if (n.read) return;
    _markRead((x) => x.id == n.id);
    unawaited(Get.find<NotificationRepository>().markRead(n.id).catchError((Object _) {}));
  }

  Future<void> readAll() async {
    final id = Get.find<AuthService>().user.value?.id;
    if (id == null) return;
    try {
      await Get.find<NotificationRepository>().markAllRead(id);
      _markRead((_) => true);
    } on AppException catch (error) {
      ToastHelper.show(error.message, kind: ToastKind.error);
    }
  }

  void _markRead(bool Function(AppNotification) which) =>
      items.assignAll([for (final x in items) which(x) ? x.copyWith(read: true) : x]);
}
