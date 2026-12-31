import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_theme.dart';
import 'package:tangent/core/translations/app_translations.dart';
import 'package:tangent/core/widgets/glass.dart';
import 'package:tangent/core/widgets/street_map.dart';

const _size = Size(360, 340);
const _a = (lat: 18.508, lng: 73.793), _b = (lat: 18.502, lng: 73.815), _bus = (lat: 18.505, lng: 73.80);

Future<void> _show(WidgetTester tester, {List<Place> stops = const [_a, _b], Place? bus, bool follow = false}) async {
  await tester.pumpWidget(
    GetMaterialApp(
      translations: AppTranslations(),
      locale: const Locale('en'),
      theme: AppTheme.build(AppColors.light),
      home: Align(
        alignment: Alignment.topLeft,
        child: SizedBox.fromSize(
          size: _size,
          child: StreetMap(label: 'Map of Van', pins: [for (final (i, s) in stops.indexed) MapPin(s, number: i + 1)], bus: bus, follow: follow),
        ),
      ),
    ),
  );
  await tester.pump(const Duration(seconds: 1));
}

void main() {
  final bus = find.byIcon(PhosphorIconsFill.bus);
  const middle = Offset(180, 170);

  test('a place is where the street map’s pictures have it', () {
    expect(worldOf((lat: 0, lng: 0)), const Offset(.5, .5));
    // Karve Statue in Pune: at zoom 15, picture 23102/14669 (OpenStreetMap's own arithmetic).
    final at = worldOf(_b) * 32768;
    expect((at.dx.floor(), at.dy.floor()), (23102, 14669));
  });

  testWidgets('with no trip every stop is in view', (tester) async {
    await _show(tester, bus: _bus);
    for (final f in [find.text('1'), find.text('2'), bus]) {
      expect((Offset.zero & _size).deflate(16).contains(tester.getCenter(f)), isTrue, reason: '$f');
    }
    // Nor under the buttons, where a wide route's last stop went.
    final buttons = tester.getRect(find.byType(GlassIconButton).first).left;
    expect(tester.getRect(find.text('2')).right, lessThan(buttons - 8));
  });

  testWidgets('on a trip the map follows the bus, stays where a finger puts it, and the crosshair follows again', (tester) async {
    await _show(tester, bus: _bus, follow: true);
    expect(tester.getCenter(bus), offsetMoreOrLessEquals(middle, epsilon: 1));
    final from = tester.widget<CachedNetworkImage>(find.byType(CachedNetworkImage).first).imageUrl;
    expect(from, startsWith('https://tile.openstreetmap.org/16/'));
    await _show(tester, bus: _b, follow: true);
    expect(tester.getCenter(bus), offsetMoreOrLessEquals(middle, epsilon: 1), reason: 'the bus moved and the map with it');

    expect(find.bySemanticsLabel('Centre on bus'), findsNothing, reason: 'nothing to go back to');
    await tester.dragFrom(middle, const Offset(-120, 0));
    await tester.pump(const Duration(seconds: 1));
    expect(tester.getCenter(bus).dx, lessThan(100));
    await _show(tester, bus: (lat: _b.lat, lng: _b.lng + .001), follow: true);
    expect((tester.getCenter(bus) - middle).distance, greaterThan(40), reason: 'still where the finger left it');
    await tester.tap(find.byIcon(PhosphorIconsRegular.crosshair));
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));
    expect(tester.getCenter(bus), offsetMoreOrLessEquals(middle, epsilon: 1));
    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('the buttons come closer and go further, and the credit is in sight', (tester) async {
    await _show(tester, bus: _bus, follow: true);
    double apart() => (tester.getCenter(find.text('1')) - tester.getCenter(bus)).distance;
    final at = apart();
    await tester.tap(find.byIcon(PhosphorIconsRegular.minus));
    await tester.pump();
    expect(apart(), moreOrLessEquals(at / 2, epsilon: 1));
    expect(find.text('© OpenStreetMap'), findsOneWidget);
    await tester.pumpWidget(const SizedBox.shrink());
  });

  // On the driver's Home a finger scrolling the page over the map dragged the map away from the bus instead.
  testWidgets('in a page that scrolls, one finger scrolls the page and two move the map', (tester) async {
    await tester.pumpWidget(
      GetMaterialApp(
        theme: AppTheme.build(AppColors.light),
        home: ListView(
          children: const [
            SizedBox(height: 340, child: StreetMap(label: 'Map of Van', pins: [], bus: _bus, follow: true)),
            SizedBox(height: 2000),
          ],
        ),
      ),
    );
    await tester.pump(const Duration(seconds: 1));
    Offset onMap() => tester.getCenter(bus) - tester.getTopLeft(find.byType(StreetMap));
    final at = onMap();
    // A quick flick: its first step is already long enough for either.
    final flick = await tester.startGesture(tester.getCenter(find.byType(StreetMap)));
    for (var i = 0; i < 3; i++) {
      await flick.moveBy(const Offset(0, -60));
    }
    await flick.up();
    await tester.pump(const Duration(seconds: 1));
    expect(tester.getTopLeft(find.byType(StreetMap)).dy, lessThan(-60), reason: 'the page moved');
    expect(onMap(), offsetMoreOrLessEquals(at, epsilon: 1), reason: 'the map did not');
    await tester.dragFrom(const Offset(300, 100), const Offset(-120, 0));
    await tester.pump(const Duration(seconds: 1));
    expect(onMap(), offsetMoreOrLessEquals(at, epsilon: 1));

    final one = await tester.startGesture(const Offset(300, 100), pointer: 7), two = await tester.startGesture(const Offset(400, 100), pointer: 8);
    for (var i = 0; i < 6; i++) {
      await one.moveBy(const Offset(-20, 0));
      await two.moveBy(const Offset(-20, 0));
    }
    await one.up();
    await two.up();
    await tester.pump(const Duration(seconds: 1));
    expect(onMap().dx, lessThan(at.dx - 60), reason: 'two fingers move it');
    await tester.pumpWidget(const SizedBox.shrink());
  });
}
