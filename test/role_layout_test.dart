// The app is laid out for a role the moment the person is set, so no screen rearranges the dock while it is drawing.
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/services/storage_service.dart';
import 'package:tangent/data/models/user.dart';

void main() {
  tearDown(Get.reset);

  AppUser as(UserRole role) =>
      AppUser(id: 'u', role: role, name: 'A', email: '', phone: '', avatarUrl: '', password: '', childIds: const []);

  test('setting the person lays the app out for their role at once', () {
    final auth = Get.put(AuthService(StorageService(memory: <String, dynamic>{})));
    auth.user.value = as(UserRole.teacher);
    expect(SchoolConfig.role, 'teacher');
    auth.user.value = as(UserRole.driver);
    expect(SchoolConfig.role, 'driver');
    auth.user.value = null;
    expect(SchoolConfig.role, 'parent');
  });

  test('a new photo or child keeps the layout; only a new role lays it out again', () {
    final auth = Get.put(AuthService(StorageService(memory: <String, dynamic>{})));
    auth.user.value = as(UserRole.teacher);
    SchoolConfig.quick.assignAll(['timetable', 'payFees']);
    auth.user.value = auth.user.value!.copyWith(avatarUrl: 'me.jpg');
    expect(SchoolConfig.quick, ['timetable', 'payFees']);
  });
}
