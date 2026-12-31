@Tags(['school'])
library;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/routes/app_pages.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_theme.dart';
import 'package:tangent/core/translations/app_translations.dart';
import 'package:tangent/core/widgets/dock.dart';
import 'package:tangent/data/datasources/remote_datasource.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/features/auth/widgets/welcome_overlay.dart';
import 'package:tangent/features/shell/controllers/shell_controller.dart';

import 'support/harness.dart';

/// The account has one button of its own, level with the dock on a phone and under the rail on anything wide; More has none.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  Future<void> open(WidgetTester tester, UserRole role, Size size) async {
    await bootLive();
    Get.testMode = false;
    tester.view
      ..devicePixelRatio = 1
      ..physicalSize = size;
    addTearDown(tester.view.reset);
    addTearDown(Get.reset);
    await real(tester, () => signIn(role));
    await real(tester, markWelcomeSeen);
    // A new school's family has not agreed yet, and its privacy notice would cover the page.
    if (role == UserRole.parent) await real(tester, () => Get.find<RemoteDataSource>().post('/v1/f/consent', <String, dynamic>{}));
    await tester.pumpWidget(
      GetMaterialApp(
        translations: AppTranslations(),
        locale: const Locale('en'),
        theme: AppTheme.build(AppColors.light),
        initialRoute: AppRoutes.shell,
        getPages: AppPages.pages,
      ),
    );
    await settle(tester);
  }

  Future<void> close(WidgetTester tester) async {
    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump(const Duration(seconds: 30));
  }

  final button = find.byType(GlassAccountButton);

  testWidgets('on a phone it stands level with the dock, at its end, and opens the account', (tester) async {
    await open(tester, UserRole.parent, const Size(360, 640));
    final dock = tester.getRect(find.byType(GlassDock)), me = tester.getRect(button);
    expect(me.center.dy, dock.center.dy);
    expect(me.height, dock.height, reason: 'as tall as the bar: any less and it looks small beside the tabs');
    expect(me.left, greaterThan(dock.right));
    expect(me.right, lessThanOrEqualTo(360));
    final shell = Get.find<ShellController>();
    shell.go(shell.tabs.indexOf('more'));
    await settle(tester);
    expect(find.text('Account'), findsOneWidget, reason: 'the button alone: More has no account card');
    await tester.tap(button);
    await settle(tester);
    expect(Get.currentRoute, AppRoutes.profile);
    await close(tester);
  });

  for (final size in const [Size(1024, 768), Size(844, 390)]) {
    testWidgets('at ${size.width.round()}×${size.height.round()} it stands under the rail, on the screen', (tester) async {
      await open(tester, UserRole.driver, size);
      final rail = tester.getRect(find.byType(GlassRail)), me = tester.getRect(button);
      expect(me.center.dx, moreOrLessEquals(rail.center.dx, epsilon: 1));
      expect(me.top, greaterThan(rail.bottom));
      expect(me.bottom, lessThanOrEqualTo(size.height));
      await close(tester);
    });
  }
}
