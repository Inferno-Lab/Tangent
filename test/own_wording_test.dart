// A student reads the family's screens about themself ("No school bus for you"), never as a parent reads them.
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/storage_service.dart';
import 'package:tangent/core/translations/app_translations.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/data/models/user.dart';

void main() {
  setUp(() => Get.put(AuthService(StorageService(memory: <String, dynamic>{}))));
  tearDown(Get.reset);

  AppUser as(UserRole role) =>
      AppUser(id: 'u', role: role, name: 'A', email: '', phone: '', avatarUrl: '', password: '', childIds: const []);

  test('a student gets their own wording where there is one, everyone else the family’s', () {
    final auth = Get.find<AuthService>();
    auth.user.value = as(UserRole.student);
    expect('transport.empty_body'.own, 'transport.empty_body_me');
    expect('transport.empty_hint'.own, 'transport.empty_hint');
    auth.user.value = as(UserRole.parent);
    expect('transport.empty_body'.own, 'transport.empty_body');
  });

  test('every student wording has the family wording it stands in for', () {
    final orphans = english.keys.where((k) => k.endsWith('_me') && !english.containsKey(k.substring(0, k.length - 3)));
    // Two keys end in "_me" as words, not as a student's version: "See me" and "It was not meant for me".
    expect(orphans.toSet().difference({'teacher.note_see_me', 'chat.reason_not_for_me'}), isEmpty);
  });
}
