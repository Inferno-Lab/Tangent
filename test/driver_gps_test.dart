import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/data/models/driver.dart';
import 'package:tangent/data/repositories/driver_repository.dart';
import 'package:tangent/features/driver/controllers/driver_controller.dart';

/// A school with one van, that keeps what the driver's phone tells it.
class _School implements DriverRepository {
  bool running = false;
  final heard = <(double, double)>[];

  @override
  bool get live => true;

  @override
  Future<List<DriverRoute>> day() async => [
    DriverRoute.fromJson({
      'id': 'r',
      'name': 'Van',
      'stops': const <Object>[],
      'trips': [if (running) {'id': 't', 'startedAt': '2026-12-31T03:00:00Z'}],
      'sessions': [{'key': 'morning', 'name': 'Morning', 'from': '00:00'}],
    }),
  ];

  @override
  Future<String> start({required String routeId, required String kind}) async {
    running = true;
    return 't';
  }

  @override
  Future<void> end(String tripId) async => running = false;

  @override
  Future<void> position(String tripId, {required double lat, required double lng}) async => heard.add((lat, lng));

  @override
  void hangUp() {}

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  late _School school;
  late DriverController c;
  late DateTime now;
  MockStreamHandlerEventSink? phone;
  var allowed = 2;
  var asked = 0;

  Future<void> breathe() => Future<void>.delayed(const Duration(milliseconds: 20));

  /// The phone finds itself here, [after] seconds later.
  Future<void> at(double lat, {double accuracy = 5, int after = 6}) async {
    now = now.add(Duration(seconds: after));
    phone!.success({'latitude': lat, 'longitude': 73.8, 'accuracy': accuracy, 'timestamp': now.millisecondsSinceEpoch});
    await breathe();
  }

  setUp(() {
    now = DateTime(2026, 12, 31, 8);
    Clock.source = () => now;
    allowed = 2;
    asked = 0;
    phone = null;
    messenger
      ..setMockMethodCallHandler(const MethodChannel('flutter.baseflow.com/geolocator'), (call) async {
        if (call.method == 'requestPermission') {
          asked++;
          allowed = 2;
        }
        return call.method == 'isLocationServiceEnabled' ? true : (call.method.endsWith('Permission') ? allowed : null);
      })
      ..setMockStreamHandler(const EventChannel('flutter.baseflow.com/geolocator_updates'), MockStreamHandler.inline(onListen: (_, sink) => phone = sink));
    SchoolConfig.lay(const {'modules': ['transport'], 'features': ['transport.liveBus'], 'settings': <String, dynamic>{}}, 'driver');
    Get.testMode = true;
    school = _School();
    Get.put<DriverRepository>(school);
  });
  tearDown(() async {
    // The phone hands out one stream at a time: let this one go before the next test asks.
    await Get.delete<DriverController>(force: true);
    await breathe();
    Clock.source = DateTime.now;
    Get.reset();
    SchoolConfig.lay(const {}, 'parent');
  });

  test('before a trip the driver sees the bus and nobody else hears of it; on a trip the school does', () async {
    c = Get.put(DriverController());
    await breathe();
    await at(18.50);
    expect(c.here.value?.latitude, 18.50);
    expect(c.seenBy, 'driver.seen_you');
    expect(school.heard, isEmpty);
    await c.start(c.routes.single);
    await breathe();
    await at(18.51);
    await at(18.52);
    expect(school.heard, [(18.51, 73.8), (18.52, 73.8)]);
    expect(c.trail, hasLength(2));
    expect(c.seenBy, 'driver.seen');
    await c.end('t');
    await breathe();
    await at(18.53);
    expect(school.heard, hasLength(2), reason: 'the trip is over');
    expect((c.here.value?.latitude, c.trail.length), (18.53, 0));
  });

  test('nobody is asked where they are before a trip, unless they tap for it', () async {
    allowed = 0;
    c = Get.put(DriverController());
    await breathe();
    expect((asked, c.gps.value), (0, Gps.ask));
    await c.locate();
    await at(18.5);
    expect((asked, c.gps.value), (1, Gps.on));
  });

  // The phone spoke only after 25 metres: a bus in a jam for ten minutes went off the families' map.
  test('a bus standing still says so once a minute', () async {
    school.running = true;
    c = Get.put(DriverController());
    await breathe();
    await at(18.5);
    for (var i = 0; i < 20; i++) {
      await at(18.5);
    }
    expect(school.heard, hasLength(3));
  });

  test('a place known only to a kilometre is not shown or sent', () async {
    school.running = true;
    c = Get.put(DriverController());
    await breathe();
    await at(18.5, accuracy: 1500);
    expect((c.gps.value, c.here.value, school.heard.length), (Gps.rough, null, 0));
  });

  test('location turned off in the middle of a trip, and on again, goes on by itself', () async {
    school.running = true;
    c = Get.put(DriverController());
    await breathe();
    await at(18.5);
    phone!.error(code: 'LOCATION_SERVICES_DISABLED');
    phone = null;
    await breathe();
    await at(18.6);
    expect(c.here.value?.latitude, 18.6);
    expect(school.heard.last, (18.6, 73.8));
  });

  test('where nobody may see the bus the driver still has the map, and nothing is sent', () async {
    SchoolConfig.lay(const {'modules': ['transport'], 'features': ['transport.liveBus'], 'settings': {'transport.families': 'none', 'transport.officeLive': false}}, 'driver');
    school.running = true;
    c = Get.put(DriverController());
    await breathe();
    await at(18.5);
    expect((c.here.value?.latitude, c.seenBy, school.heard.length), (18.5, 'driver.seen_none', 0));
  });
}
