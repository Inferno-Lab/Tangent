import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/widgets/theme_reveal.dart';

void main() {
  final light = ThemeData(brightness: Brightness.light);
  final dark = ThemeData(brightness: Brightness.dark);
  Brightness? drawn;

  Widget app(ThemeData data, {bool still = false}) => Directionality(
    textDirection: TextDirection.ltr,
    child: ThemeReveal(
      data: data,
      still: still,
      child: Builder(builder: (context) {
        drawn = Theme.of(context).brightness;
        return const SizedBox.expand();
      }),
    ),
  );
  final picture = find.byType(CustomPaint);

  testWidgets('the old theme lies over the new one and opens from the press', (tester) async {
    await tester.pumpWidget(app(light));
    await tester.tapAt(const Offset(60, 80));
    await tester.pumpWidget(app(dark));
    expect(drawn, Brightness.dark, reason: 'the new theme is whole at once');
    expect(picture, findsOneWidget);
    await tester.pump(AppMotion.reveal ~/ 2);
    expect(picture, findsOneWidget);
    // Changed back before it ended: it starts again from what is shown.
    await tester.pumpWidget(app(light));
    expect(drawn, Brightness.light);
    await tester.pump();
    await tester.pump(AppMotion.reveal * 1.1);
    await tester.pump();
    expect(picture, findsNothing);
  });

  testWidgets('with Reduce motion the theme changes in one frame', (tester) async {
    await tester.pumpWidget(app(light, still: true));
    await tester.pumpWidget(app(dark, still: true));
    expect(drawn, Brightness.dark);
    expect(picture, findsNothing);
  });
}
