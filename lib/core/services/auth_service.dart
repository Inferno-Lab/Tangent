import 'dart:async';
import 'dart:convert';

import 'package:get/get.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/services/live_stream.dart';
import 'package:tangent/core/services/push_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/services/storage_service.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/data/datasources/remote_datasource.dart';
import 'package:tangent/data/models/user.dart';

class AuthService extends GetxService {
  AuthService(this._storage) {
    // The app is laid out for a role when the person is set, never while a screen is drawing (the shell used to, mid-build).
    // Only a new role relays it: a new photo or child keeps the layout, and a new setup is laid out by SchoolConfig.load.
    ever<AppUser?>(user, (u) {
      final r = (u?.role ?? UserRole.parent).name;
      if (r != SchoolConfig.role) SchoolConfig.applyRole(r);
    });
  }

  final StorageService _storage;
  final user = Rxn<AppUser>();
  final activeStudentId = RxnString();

  bool get isLoggedIn => user.value != null;

  UserRole? get role => user.value?.role;

  /// A child's leave is the family's to ask for (the server refuses anyone else), where the school takes it; a student reads theirs.
  bool get asksLeave => role == UserRole.parent && SchoolConfig.hasFeature('attendance.leave');

  void restore() {
    final raw = _storage.read<String>(StorageKeys.sessionUser);
    if (raw == null) return;
    // A saved person without a saved token (an older build, or a token that was dropped) has to sign in again.
    if (_storage.read<String>(StorageKeys.accessToken) == null) return;
    final decoded = jsonDecode(raw);
    if (decoded is! Map<String, dynamic>) return;
    final next = AppUser.fromJson(decoded);
    user.value = next;
    activeStudentId.value =
        _storage.read<String>(StorageKeys.activeStudent) ?? user.value?.studentId ?? user.value?.childIds.firstOrNull;
  }

  Future<void> setSession(AppUser next, {String? studentId}) async {
    user.value = next;
    final resolved = studentId ?? next.studentId ?? next.childIds.firstOrNull;
    activeStudentId.value = resolved;
    await _storage.write(StorageKeys.sessionUser, jsonEncode(next.toJson()));
    if (resolved == null) {
      await _storage.remove(StorageKeys.activeStudent);
    } else {
      await _storage.write(StorageKeys.activeStudent, resolved);
    }
  }

  Future<void> switchChild(String studentId) async {
    activeStudentId.value = studentId;
    await _storage.write(StorageKeys.activeStudent, studentId);
  }

  /// Reads the signed-in person again: their photo, their children and what their role lets them do, as the school has them
  /// now (all were kept from the day they signed in). What is saved stays when the school cannot be reached.
  Future<void> refresh() async {
    final id = user.value?.id;
    if (id == null) return;
    try {
      final next = AppUser.fromJson(Map<String, dynamic>.from(await Get.find<RemoteDataSource>().get('/me') as Map));
      // Signed out, or someone else signed in, while it was asked.
      if (user.value?.id != id || next.id != id) return;
      final child = activeStudentId.value;
      await setSession(next, studentId: next.childIds.contains(child) ? child : null);
    } on AppException {
      return;
    }
  }

  /// Signs out: forgets the saved session, shows the sign-in screen and drops
  /// the session once the old screens have left, so none rebuild with no user.
  ///
  /// [server]: the school is told too, so this device's session ends there and the phone gets no more of this account's
  /// notifications; attendance still waiting for signal is sent first. Not when the school already ended the session.
  Future<void> signOut({bool server = true}) async {
    // Already out: a request sent before is refused later and asks again, which put a second sign-in page on the first, and
    // the first took the text boxes with it when it closed.
    if (_leaving || !isLoggedIn) return;
    _leaving = true;
    try {
      await _leave(server);
    } finally {
      _leaving = false;
    }
  }

  bool _leaving = false;

  Future<void> _leave(bool server) async {
    final remote = Get.isRegistered<RemoteDataSource>() ? Get.find<RemoteDataSource>() : null;
    if (server && remote != null) {
      try {
        await remote.client.flushOutbox().timeout(const Duration(seconds: 10));
        if (Get.isRegistered<PushService>()) await Get.find<PushService>().forget().timeout(const Duration(seconds: 5));
        await remote.post('/v1/auth/logout', const {}).timeout(const Duration(seconds: 5));
      } on Object {
        // Offline or refused: the session still ends on this phone, and on the server when it expires.
      }
    }
    // Never sent later under whoever signs in next on this phone.
    await remote?.client.clearOutbox();
    if (Get.isRegistered<LiveStream>()) Get.find<LiveStream>().stop();
    if (Get.isRegistered<PushService>()) unawaited(Get.find<PushService>().stop());
    await _storage.remove(StorageKeys.sessionUser);
    await _storage.remove(StorageKeys.activeStudent);
    await _storage.remove(StorageKeys.accessToken);
    await _storage.remove(StorageKeys.refreshToken);
    await _storage.remove(StorageKeys.recentSearches);
    await _storage.remove(StorageKeys.lessonsEnd);
    await _storage.clearCache();
    if (Get.testMode) {
      _clear();
      return;
    }
    unawaited(Get.offAllNamed<void>(AppRoutes.login));
    await Future<void>.delayed(AppMotion.t3);
    _clear();
  }

  void _clear() {
    user.value = null;
    activeStudentId.value = null;
  }
}
