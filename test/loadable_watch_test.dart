import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/session_bus.dart';
import 'package:tangent/core/utils/loadable.dart';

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
}
