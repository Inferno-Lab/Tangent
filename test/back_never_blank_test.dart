import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/app.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/services/storage_service.dart';
import 'package:tangent/features/auth/screens/login_view.dart';
import 'package:tangent/features/auth/screens/onboarding_view.dart';

import 'support/harness.dart';

/// Back on a first screen (sign-in, the first-run steps) keeps that screen and hands the app to Android, which sends it to the
/// background (MainActivity); it never leaves the app with nothing to draw.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  Future<List<String>> backOn(WidgetTester tester, {required bool seen}) async {
    await bootApp();
    Get.testMode = false;
    await real(tester, () => Get.find<StorageService>().write(StorageKeys.onboardingSeen, seen));
    final calls = <String>[];
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (c) async {
      calls.add(c.method);
      return null;
    });
    await tester.pumpWidget(const TangentApp());
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 3400));
    await tester.pump(const Duration(milliseconds: 800));
    calls.clear();
    await tester.binding.handlePopRoute();
    await tester.pump(const Duration(milliseconds: 800));
    return calls;
  }

  testWidgets('back on sign-in keeps it and sends the app to the background', (tester) async {
    final calls = await backOn(tester, seen: true);
    expect(Get.currentRoute, AppRoutes.login);
    expect(find.byType(LoginView), findsOneWidget);
    expect(calls, contains('SystemNavigator.pop'));
  });

  testWidgets('back on the first-run steps keeps them and sends the app to the background', (tester) async {
    final calls = await backOn(tester, seen: false);
    expect(find.byType(OnboardingView), findsOneWidget);
    expect(calls, contains('SystemNavigator.pop'));
  });
}
