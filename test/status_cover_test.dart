import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_theme.dart';
import 'package:tangent/core/widgets/page.dart';

const _bar = 44.0;

/// The strip over the status bar, as painted: its colour's opacity, or null when nothing covers the bar.
double? _cover(WidgetTester tester) {
  final strip = find.descendant(of: find.byType(StatusCover), matching: find.byType(ColoredBox));
  for (final e in strip.evaluate()) {
    final box = e.renderObject! as RenderBox;
    if (box.localToGlobal(Offset.zero) == Offset.zero && box.size.height == _bar) return (e.widget as ColoredBox).color.a;
  }
  return null;
}

Future<void> _page(WidgetTester tester, {required bool art}) async {
  await tester.pumpWidget(
    GetMaterialApp(
      theme: AppTheme.build(AppColors.light),
      home: MediaQuery(
        data: const MediaQueryData(size: Size(390, 844), padding: EdgeInsets.only(top: _bar)),
        child: PageFrame(
          topPadding: art ? 0 : null,
          children: [for (var i = 0; i < 40; i++) SizedBox(height: 60, child: Text('Row $i'))],
        ),
      ),
    ),
  );
}

void main() {
  testWidgets('a page keeps the status bar covered, however far it scrolls', (tester) async {
    await _page(tester, art: false);
    expect(_cover(tester), 1);
    await tester.drag(find.byType(ListView), const Offset(0, -400));
    await tester.pumpAndSettle();
    expect(_cover(tester), 1);
  });

  testWidgets('art at the top edge shows under the clock at rest, and the cover returns once the list moves', (tester) async {
    await _page(tester, art: true);
    expect(_cover(tester), isNull, reason: 'the art fills the top edge');
    await tester.drag(find.byType(ListView), const Offset(0, -400));
    await tester.pumpAndSettle();
    expect(_cover(tester), 1, reason: 'text never reads under the clock');
  });

  testWidgets('the clock is light over dark art, and the theme’s again once the page scrolls over it', (tester) async {
    tester.view
      ..devicePixelRatio = 1
      ..physicalSize = const Size(390, 844)
      ..padding = const FakeViewPadding(top: _bar);
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      GetMaterialApp(
        theme: AppTheme.build(AppColors.light),
        home: Scaffold(
          body: StatusCover(
            art: true,
            child: ListView(
              padding: EdgeInsets.zero,
              children: [
                BarsOver(ink: AppColors.light.onDeep, child: Container(height: 300, color: AppColors.light.deep)),
                const SizedBox(height: 1200),
              ],
            ),
          ),
        ),
      ),
    );
    await tester.pump();
    expect(SystemChrome.latestStyle?.statusBarIconBrightness, Brightness.light);
    // The art is still under the clock here, but behind the page's own colour.
    await tester.drag(find.byType(ListView), const Offset(0, -80));
    await tester.pumpAndSettle();
    expect(SystemChrome.latestStyle?.statusBarIconBrightness, Brightness.dark);
  });
}
