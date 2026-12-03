import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/theme/app_theme.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/translations/app_translations.dart';
import 'package:tangent/features/dashboard/widgets/birthday.dart';

import 'support/harness.dart';

// flutter test test/birthday_test.dart --dart-define=SHOOT_DIR=D:/out also saves frames of the celebration, light and dark.
const _dir = String.fromEnvironment('SHOOT_DIR');
final _key = GlobalKey();
final _burst = find.byWidgetPredicate((w) => w.runtimeType.toString() == '_Burst');

Future<void> _home(WidgetTester tester, {bool dark = false, bool still = false}) async {
  tester.view.physicalSize = const Size(390 * 1.5, 844 * 1.5);
  tester.view.devicePixelRatio = 1.5;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
  await tester.pumpWidget(
    RepaintBoundary(
      key: _key,
      child: GetMaterialApp(
        debugShowCheckedModeBanner: false,
        translations: AppTranslations(),
        locale: const Locale('en'),
        theme: AppTheme.resolve(mode: dark ? AppThemeMode.amoled : AppThemeMode.light, platformBrightness: Brightness.light),
        builder: (context, child) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: still), child: child!),
        home: Scaffold(body: SafeArea(child: ListView(padding: const EdgeInsets.all(16), children: const [BirthdayCard(names: ['Aarav'])]))),
      ),
    ),
  );
}

Future<void> _save(WidgetTester tester, String name) async {
  if (_dir.isEmpty) return;
  await tester.runAsync(() async {
    final image = await (_key.currentContext!.findRenderObject()! as RenderRepaintBoundary).toImage(pixelRatio: 1.5);
    final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
    File('$_dir/$name.png')
      ..createSync(recursive: true)
      ..writeAsBytesSync(bytes!.buffer.asUint8List());
  });
}

void main() {
  setUpAll(loadAppFonts);

  testWidgets('a birthday bursts over Home, clears itself, and bursts again on a tap', (tester) async {
    for (final dark in [false, true]) {
      await _home(tester, dark: dark);
      await tester.pump();
      expect(_burst, findsOneWidget);
      var at = 0;
      for (final step in [350, 350, 600]) {
        await tester.pump(Duration(milliseconds: step));
        await _save(tester, 'birthday_${dark ? 'dark' : 'light'}_${at += step}');
      }
      await tester.pump(AppMotion.intro);
      expect(_burst, findsNothing, reason: 'the celebration takes itself away');
      await tester.tap(find.byType(BirthdayCard));
      await tester.pump();
      expect(_burst, findsOneWidget, reason: 'a tap celebrates again');
      await tester.pump(AppMotion.intro * 2);
      await tester.pumpWidget(const SizedBox.shrink());
    }
  });

  testWidgets('with reduced motion the cake stands still and nothing bursts', (tester) async {
    await _home(tester, still: true);
    await tester.pump();
    await tester.pump(AppMotion.t4);
    expect(_burst, findsNothing);
    await tester.tap(find.byType(BirthdayCard));
    await tester.pump();
    expect(_burst, findsNothing);
    await _save(tester, 'birthday_still');
  });
}
