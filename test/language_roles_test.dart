@Tags(['school'])
library;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/routes/app_pages.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/services/theme_service.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_theme.dart';
import 'package:tangent/core/translations/app_translations.dart';
import 'package:tangent/core/translations/languages.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/features/shell/controllers/shell_controller.dart';

import 'support/harness.dart';
import 'support/routes.dart';

/// Each role reads the whole app in Hindi, then picks English: no page it opens after that says anything in Hindi. The school's
/// own lists (its marks, its leave reasons) and what the server wrote stayed in the language read before.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(loadAppFonts);
  final hindi = RegExp(r'[\u0900-\u097F]');

  Future<void> settle(WidgetTester tester) async {
    for (var i = 0; i < 12; i++) {
      await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 40)));
      await tester.pump(const Duration(milliseconds: 120));
    }
  }

  for (final role in [UserRole.parent, UserRole.teacher, UserRole.student, UserRole.driver].where(inApp)) {
    testWidgets('${role.name}: nothing stays in Hindi once English is picked', (tester) async {
      await bootLive();
      Get.testMode = false;
      tester.view.physicalSize = const Size(390 * 3, 844 * 3);
      tester.view.devicePixelRatio = 3;
      addTearDown(tester.view.reset);
      await real(tester, () => signIn(role));
      final details = (await real(tester, () => detailRoutes(role)))!;
      await tester.pumpWidget(
        GetMaterialApp(
          translations: AppTranslations(),
          locale: const Locale('en'),
          fallbackLocale: const Locale('en'),
          theme: AppTheme.build(AppColors.light),
          initialRoute: AppRoutes.shell,
          getPages: AppPages.pages,
          builder: (context, child) => ToastHost(child: child ?? const SizedBox.shrink()),
        ),
      );
      await settle(tester);

      final left = <String>[];
      var said = 0;
      void look(String where) {
        for (final t in tester.widgetList<RichText>(find.byType(RichText, skipOffstage: false))) {
          final text = t.text.toPlainText(includePlaceholders: false);
          // Each language is named in itself in the picker.
          if (!hindi.hasMatch(text) || kLanguageNames.containsValue(text)) continue;
          said++;
          left.add('$where: $text');
        }
      }

      Future<void> tabs() async {
        final shell = Get.find<ShellController>();
        for (var tab = 0; tab < shell.tabs.length; tab++) {
          shell.go(tab);
          await settle(tester);
          look('tab $tab');
        }
      }

      final theme = Get.find<ThemeService>();
      expect(await real(tester, () => theme.setLocale(const Locale('hi'))), isTrue);
      await settle(tester);
      // The tabs stay open behind Settings, where the language is picked.
      await tabs();
      expect(said, greaterThan(20), reason: 'the tabs read in Hindi first');

      expect(await real(tester, () => theme.setLocale(const Locale('en'))), isTrue);
      await settle(tester);
      left.clear();
      await tabs();
      for (final route in [...routesFor(role), ...details]) {
        Get.toNamed<void>(route)?.ignore();
        await settle(tester);
        look(route);
        Get.back<void>();
        await settle(tester);
      }
      expect(left.toSet().toList(), isEmpty);
      await drain(tester);
    }, timeout: const Timeout(Duration(minutes: 6)));
  }
}
