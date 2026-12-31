import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:geolocator/geolocator.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_theme.dart';
import 'package:tangent/core/translations/app_translations.dart';
import 'package:tangent/core/utils/view_state.dart';
import 'package:tangent/core/widgets/street_map.dart';
import 'package:tangent/data/models/driver.dart';
import 'package:tangent/features/driver/controllers/driver_controller.dart';
import 'package:tangent/features/driver/screens/driver_view.dart';

class _Day extends DriverController {
  @override
  Future<void> load() async => state.value = ViewState.success;
}

Future<void> _open(WidgetTester tester, {required Map<String, dynamic> settings, bool map = false, List<Map<String, String>> calls = const []}) async {
  tester.view
    ..devicePixelRatio = 1
    ..physicalSize = const Size(390, 844);
  addTearDown(tester.view.reset);
  SchoolConfig.lay({'modules': ['transport'], 'features': ['transport.liveBus'], 'settings': settings}, 'driver');
  addTearDown(() => SchoolConfig.lay(const {}, 'parent'));
  Get.put<DriverController>(
    _Day()
      ..routes.add(
        DriverRoute.fromJson({
          'id': 'r',
          'name': 'Van 1',
          'vehicle': 'MH12',
          'stops': [
            {'id': 's', 'name': 'Paud Road', 'pickup': '08:35', if (map) 'lat': 18.509, if (map) 'lng': 73.813, 'riders': [{'id': 'c', 'name': 'Anvi Joshi', 'className': 'Nursery', 'calls': calls}]},
            {'id': 's2', 'name': 'School gate', 'pickup': '08:50', 'riders': [{'id': 'd', 'name': 'Home Only', 'className': 'Nursery', 'way': 'from'}]},
          ],
          'trips': [{'id': 't', 'kind': 'morning', 'startedAt': '2026-12-30T03:00:00Z'}],
          'marks': [{'tripId': 't', 'studentId': 'c', 'event': 'boarded'}],
          'sessions': [{'key': 'morning', 'name': 'Morning', 'from': '00:00'}],
        }),
      ),
  );
  addTearDown(Get.reset);
  await tester.pumpWidget(
    GetMaterialApp(translations: AppTranslations(), locale: const Locale('en'), theme: AppTheme.build(AppColors.light), home: DriverView(map: map)),
  );
  // The cards rise in: the first pump starts it, the second ends it.
  await tester.pump(const Duration(milliseconds: 600));
  await tester.pump(const Duration(seconds: 1));
}

void main() {
  testWidgets('the driver marks each child on, off or absent', (tester) async {
    await _open(tester, settings: const {});
    for (final t in ['Anvi Joshi', 'On the bus', 'On', 'Off', 'Absent']) {
      expect(find.text(t), findsOneWidget, reason: t);
    }
    // Beside the buttons a name was squeezed to a letter a line on a small phone.
    expect(tester.getTopLeft(find.text('On')).dy, greaterThan(tester.getBottomLeft(find.text('Anvi Joshi')).dy));
  });

  testWidgets('where the school does not mark children, the driver sees only who is at each stop', (tester) async {
    await _open(tester, settings: const {'transport.crewMarks': false});
    expect(find.text('Anvi Joshi'), findsOneWidget);
    expect(find.text('Nursery'), findsOneWidget, reason: 'the class, not a mark made before it was switched off');
    expect(find.textContaining('Paud Road'), findsOneWidget);
    for (final t in ['On the bus', 'On', 'Off', 'Absent']) {
      expect(find.text(t), findsNothing, reason: t);
    }
    expect(find.text('End trip'), findsOneWidget, reason: 'the trip still runs and ends');
  });

  testWidgets('a child’s parents are there to call where the school allows it', (tester) async {
    final handle = tester.ensureSemantics();
    await _open(tester, settings: const {'transport.crewMarks': false}, calls: [{'name': 'Meera Joshi', 'phone': '+919800000001'}, {'name': 'Rohan Joshi', 'phone': '+919800000002'}]);
    for (final t in ['Meera Joshi · +919800000001', 'Rohan Joshi · +919800000002']) {
      expect(find.text(t), findsOneWidget);
    }
    expect(find.bySemanticsLabel('Call Meera Joshi, Anvi Joshi’s family'), findsOneWidget);
    handle.dispose();
  });

  testWidgets('Home is the stops on a map and how many children ride this way, with nothing to tick', (tester) async {
    await _open(tester, settings: const {}, map: true);
    expect(find.text('1 child'), findsNWidgets(2), reason: 'the route and its stop: the other goes home only, and this is the trip to school');
    expect(find.text('0 children'), findsOneWidget);
    expect(tester.widget<StreetMap>(find.byType(StreetMap)).pins.map((p) => p.number), [1], reason: 'only a stop with a place has a pin');
    expect(find.text('1 stop is not on the map yet. The office can place it.'), findsOneWidget);
    for (final t in ['Anvi Joshi', 'On', 'End trip']) {
      expect(find.text(t), findsNothing, reason: t);
    }
  });

  // The map was a painting with no bus on it: the driver drove, and nothing moved.
  testWidgets('the bus on the driver’s map is where the phone is, and moves with it', (tester) async {
    await _open(tester, settings: const {}, map: true);
    final c = Get.find<DriverController>();
    StreetMap map() => tester.widget<StreetMap>(find.byType(StreetMap));
    expect(map().bus, isNull);
    for (final at in [(lat: 18.51, lng: 73.81), (lat: 18.52, lng: 73.82)]) {
      c.gps.value = Gps.on;
      c.here.value = Position(latitude: at.lat, longitude: at.lng, timestamp: DateTime(2026), accuracy: 5, altitude: 0, altitudeAccuracy: 0, heading: 90, headingAccuracy: 0, speed: 8, speedAccuracy: 0);
      await tester.pump();
      expect((map().bus, map().heading, map().follow), (at, 90.0, true));
    }
    expect(find.text('Families see the bus here, live.'), findsOneWidget);
    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('a phone that may not say where it is offers the one thing that puts it right', (tester) async {
    await _open(tester, settings: const {}, map: true);
    final c = Get.find<DriverController>();
    for (final (gps, button) in [(Gps.ask, 'Show my location'), (Gps.blocked, 'Open settings'), (Gps.off, 'Open settings'), (Gps.rough, 'Open settings')]) {
      c.gps.value = gps;
      await tester.pump();
      expect(find.text(button), findsOneWidget, reason: gps.name);
    }
    c.gps.value = Gps.unknown;
    await tester.pump();
    expect(find.text('Finding where you are…'), findsOneWidget);
  });
}
