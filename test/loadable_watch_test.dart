import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/session_bus.dart';
import 'package:tangent/core/services/storage_service.dart';
import 'package:tangent/core/utils/loadable.dart';
import 'package:tangent/data/models/user.dart';

class _Counting extends GetxController with Loadable {
  int loads = 0;

  @override
  Future<void> load() async => loads++;
}

void main() {
  tearDown(Get.reset);

  test('a closed screen’s controller stops reloading when the session changes', () async {
    final bus = Get.put(SessionBus());
    final c = Get.put(_Counting());
    await Future<void>.delayed(Duration.zero);
    final first = c.loads;
    bus.bump();
    await Future<void>.delayed(Duration.zero);
    expect(c.loads, first + 1, reason: 'an open screen reloads after a write');
    // Its route closes (GetX deletes the controller); a fresh one is made the next time the screen opens.
    await Get.delete<_Counting>();
    bus.bump();
    await Future<void>.delayed(Duration.zero);
    expect(c.loads, first + 1, reason: 'a deleted controller kept reloading, and toasting its failures, on every write');
  });

  test('signing out reloads nothing: with nobody signed in every open page was refused, and said so in a red alert', () async {
    final bus = Get.put(SessionBus());
    final auth = Get.put(AuthService(StorageService(memory: <String, dynamic>{})));
    auth.user.value = const AppUser(id: 'u', role: UserRole.parent, name: 'Joel', email: '', phone: '', avatarUrl: '', password: '', childIds: ['a', 'b']);
    auth.activeStudentId.value = 'a';
    final c = Get.put(_Counting());
    await Future<void>.delayed(Duration.zero);
    final first = c.loads;
    auth.activeStudentId.value = 'b';
    await Future<void>.delayed(Duration.zero);
    expect(c.loads, first + 1, reason: 'another child is another page');
    auth.user.value = null;
    auth.activeStudentId.value = null;
    bus.bump();
    await Future<void>.delayed(Duration.zero);
    expect(c.loads, first + 1);
  });
}
