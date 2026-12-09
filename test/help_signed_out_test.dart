import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/config/app_config.dart';
import 'package:tangent/core/routes/app_pages.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/routes/middlewares.dart';
import 'package:tangent/features/settings/screens/settings_view.dart';

import 'support/harness.dart';

void main() {
  setUpAll(loadAppFonts);

  setUp(() async {
    await bootApp();
    // The app as on a phone: started, nobody signed in, the brand read before the sign-in page showed.
    Get.testMode = false;
    DeepLinks.booted = true;
    AppConfig.schoolPhone = '+91 98450 04100';
    AppConfig.schoolEmail = 'office@school.test';
  });

  tearDown(() {
    AppConfig.schoolPhone = '';
    AppConfig.schoolEmail = '';
    Get.reset();
  });

  testWidgets("the sign-in page's Contact the school opens Help with the office's phone and email", (tester) async {
    tester.view.physicalSize = const Size(390 * 3, 844 * 3);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final pages = [for (final p in AppPages.pages) if (p.name == AppRoutes.login || p.name == AppRoutes.help) p];
    await tester.pumpWidget(testApp(pages: pages));
    await tester.pump(const Duration(seconds: 1));
    await tester.tap(find.textContaining('Contact the school office', findRichText: true));
    await tester.pumpAndSettle();
    expect(find.byType(HelpView), findsOneWidget, reason: 'signed out, Help opens instead of sending the family back');
    expect(find.text('Call'), findsOneWidget);
    expect(find.text('Email'), findsOneWidget);
    expect(find.text('Chat office'), findsNothing, reason: 'chat needs an account');
  });
}
