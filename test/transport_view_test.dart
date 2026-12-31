import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/live_stream.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_theme.dart';
import 'package:tangent/core/translations/app_translations.dart';
import 'package:tangent/core/utils/view_state.dart';
import 'package:tangent/core/widgets/street_map.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/features/transport/controllers/transport_controller.dart';
import 'package:tangent/features/transport/screens/transport_view.dart';

class _Live extends LiveStream {
  final _said = StreamController<LiveEvent>.broadcast(sync: true);

  @override
  Stream<LiveEvent> on(String prefix) => _said.stream.where((e) => e.type.startsWith(prefix));

  void say(String type, Map<String, dynamic> data) => _said.add(LiveEvent(type, data));
}

class _Bus extends TransportController {
  @override
  Future<void> load() async => state.value = ViewState.success;
}

Map<String, dynamic> _stop(String name, {String time = '', bool mine = false, bool reached = false}) =>
    {'name': name, 'time': time, 'reached': reached, 'isMine': mine, 'lat': 18.5, 'lng': 73.8 + name.length / 1000};

Future<void> _open(WidgetTester tester, List<Map<String, dynamic>> stops, {required int eta, bool live = true, bool running = true, AppColors? theme}) async {
  tester.view
    ..devicePixelRatio = 1
    ..physicalSize = const Size(390, 844)
    ..padding = const FakeViewPadding(top: 44);
  addTearDown(tester.view.reset);
  SchoolConfig.features.add('transport.liveBus');
  addTearDown(() => SchoolConfig.features.remove('transport.liveBus'));
  Get.put<TransportController>(
    _Bus()
      ..bus.value = live ? const BusPlace(lat: 18.51, lng: 73.81) : null
      ..route = TransportInfo.fromJson({
        'studentId': 's',
        'routeName': 'Van',
        'busNumber': 'MH12',
        'etaMinutes': eta,
        'progress': 0,
        'live': live,
        'running': running,
        'stops': stops,
        'routeId': 'van',
      }),
  );
  addTearDown(Get.reset);
  await tester.pumpWidget(
    GetMaterialApp(translations: AppTranslations(), locale: const Locale('en'), theme: AppTheme.build(theme ?? AppColors.light), home: const TransportView()),
  );
  await tester.pump(const Duration(milliseconds: 600));
}

/// The page asks again each minute while it is open: it is left at the end, as going back leaves it.
void _busTest(String name, Future<void> Function(WidgetTester) body) => testWidgets(name, (tester) async {
  await body(tester);
  await tester.pumpWidget(const SizedBox.shrink());
  await Get.delete<TransportController>(force: true);
});

void main() {
  _busTest('a family sees its own stop marked, wherever it is on the route', (tester) async {
    await _open(tester, [_stop('Depot', time: '08:25'), _stop('Paud Road', time: '08:35', mine: true), _stop('School', time: '08:55')], eta: 7);
    expect(find.text('Paud Road · your stop'), findsOneWidget);
    expect(find.text('School'), findsOneWidget, reason: 'the last stop is not theirs');
    expect(find.textContaining('7 min', findRichText: true), findsOneWidget);
  });

  _busTest('the clock reads over the map in light and dark, which the map turns with', (tester) async {
    await _open(tester, [_stop('Depot', time: '08:25', mine: true), _stop('School', time: '08:55')], eta: 7, theme: AppColors.amoled);
    expect(SystemChrome.latestStyle?.statusBarIconBrightness, Brightness.light);
  });

  // The map was a painting: the bus sat at a guess along a drawn road and wobbled there, wherever it really was.
  _busTest('the bus is where the school says it is, moves when it moves, and another child’s bus moves nothing', (tester) async {
    final live = _Live();
    Get.put<LiveStream>(live);
    await _open(tester, [_stop('Depot', mine: true), _stop('School')], eta: 7);
    StreetMap map() => tester.widget<StreetMap>(find.byType(StreetMap));
    expect(map().bus, (lat: 18.51, lng: 73.81));
    expect(map().pins.map((p) => p.mine), [true, false]);
    live.say('bus.position', {'routeId': 'van', 'lat': 18.52, 'lng': 73.82});
    await tester.pump();
    expect(map().bus, (lat: 18.52, lng: 73.82));
    live.say('bus.position', {'routeId': 'other', 'lat': 1, 'lng': 1});
    await tester.pump();
    expect(map().bus, (lat: 18.52, lng: 73.82));
    await tester.pumpWidget(const SizedBox.shrink());
  });

  _busTest('the next stop is the first the bus has not reached', (tester) async {
    await _open(tester, [_stop('Depot', reached: true), _stop('Paud Road'), _stop('School', mine: true)], eta: 7);
    expect(find.text('Paud Road · next'), findsOneWidget);
    expect(find.text('Depot'), findsOneWidget);
  });

  _busTest('with no trip under way the family sees the times, never a map that looks live', (tester) async {
    await _open(tester, [_stop('Depot', time: '08:25', mine: true), _stop('School', time: '08:55')], eta: 0, live: false, running: false);
    expect(find.text('Your route and its times.'), findsOneWidget);
    expect(find.text('Depot · your stop'), findsOneWidget);
    expect(find.textContaining('Live'), findsNothing);
    expect(find.text('On the road'), findsNothing);
  });

  _busTest('a stop with no time yet is drawn, and no arrival time is made up', (tester) async {
    await _open(tester, [_stop('Depot', mine: true), _stop('Paud Road')], eta: 0);
    expect(tester.takeException(), isNull);
    expect(find.text('Depot · your stop'), findsOneWidget);
    expect(find.textContaining('0 min', findRichText: true), findsNothing);
    expect(find.text('On the road'), findsOneWidget);
  });
}
