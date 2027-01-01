import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/utils/loadable.dart';
import 'package:tangent/core/utils/view_state.dart';

class _Screen extends GetxController with Loadable {
  var fail = false;

  @override
  bool get watchRevision => false;

  @override
  Future<void> load() => run(() async {
    if (fail) throw const AppException('errors.network');
  });
}

/// A page opened from a list that holds what it shows.
class _Detail extends GetxController with Loadable {
  @override
  bool get watchRevision => false;

  @override
  void onInit() {
    known();
    super.onInit();
  }

  @override
  Future<void> load() => run(() async => throw const AppException('errors.network'));
}

void main() {
  setUp(() => Get.testMode = true);
  tearDown(Get.reset);

  test('what the screen before held is shown at once, and stays when the fresh answer fails', () async {
    final page = Get.put(_Detail());
    expect(page.state.value, ViewState.success);
    await Future<void>.delayed(Duration.zero);
    expect(page.state.value, ViewState.success);
  });

  test('another screen is asked only while it is open: nothing opens it, and sends its requests, to look', () {
    expect(ifOpen<_Screen>(), isNull);
    Get.lazyPut(_Screen.new, fenix: true);
    expect(ifOpen<_Screen>(), isNull);
    final screen = Get.find<_Screen>();
    expect(ifOpen<_Screen>(), screen);
  });

  test('a failed first load shows the error page; a failed reload keeps what the screen shows', () async {
    final screen = _Screen()..fail = true;
    await screen.load();
    expect(screen.state.value, ViewState.error);

    screen.fail = false;
    await screen.load();
    expect(screen.state.value, ViewState.success);

    screen.fail = true;
    await screen.load();
    expect(screen.state.value, ViewState.success);
    expect(screen.errorMessage.value, 'errors.network');
  });
}
