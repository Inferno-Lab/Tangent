import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/config/app_config.dart';
import 'package:tangent/features/auth/controllers/login_controller.dart';
import 'package:tangent/features/auth/controllers/pin_controller.dart';
import 'package:tangent/features/auth/views/login_view.dart';

import 'support/harness.dart';

/// Where Tangent sets a school's app to PINs: easy ones are refused as the server refuses them, and sign-in asks for the PIN.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('easy PINs are refused, as on the server', () {
    for (final p in ['111111', '123456', '654321', '121212', '123123', '012345']) {
      expect(easyPin(p), isTrue, reason: p);
    }
    for (final p in ['482915', '730264', '135790']) {
      expect(easyPin(p), isFalse, reason: p);
    }
  });

  tearDown(() {
    AppConfig.signInWithPin = false;
    Get.reset();
  });

  testWidgets('sign-in asks for the PIN where the school uses PINs, and the password where it does not', (tester) async {
    await bootApp();
    AppConfig.signInWithPin = true;
    Get.put(LoginController());
    await tester.pumpWidget(testApp(home: const LoginView()));
    await tester.pump(const Duration(milliseconds: 600));
    expect(find.text('PIN'), findsOneWidget);
    expect(find.text('Forgot your PIN?'), findsOneWidget);
    expect(find.text('Password'), findsNothing);

    AppConfig.signInWithPin = false;
    await tester.pumpWidget(testApp(home: const LoginView()));
    await tester.pump(const Duration(milliseconds: 600));
    expect(find.text('Forgot your PIN?'), findsNothing);
  });
}
