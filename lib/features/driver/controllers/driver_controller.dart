import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/utils/loadable.dart';
import 'package:tangent/core/widgets/street_map.dart' show Place;
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/core/widgets/ui/problems.dart';
import 'package:tangent/data/models/driver.dart';
import 'package:tangent/data/repositories/driver_repository.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:url_launcher/url_launcher.dart';

/// Whether this phone can say where it is: not known yet, yes, it must be asked, only the phone's settings can allow it, the
/// phone's location is off, or it knows only roughly.
enum Gps { unknown, on, ask, blocked, off, rough }

/// The bus driver's day: start a trip, the phone shares where the bus is until it ends, each child is marked on and off.
class DriverController extends GetxController with Loadable {
  final routes = <DriverRoute>[].obs;
  final busy = false.obs;

  /// Where this phone is, and where it has been on the trip under way: the driver's own map. It leaves the phone only on a trip.
  final here = Rxn<Position>();
  final trail = <Place>[].obs;
  final gps = Gps.unknown.obs;

  StreamSubscription<Position>? _gps;
  AppLifecycleListener? _life;

  /// The trip the phone is watching for (null: only for the driver's own map).
  String? _for;
  DateTime _sent = DateTime(2000);
  Position? _sentAt;
  bool _asking = false;
  bool _sending = false;
  String? _refused;

  DriverRepository get _repo => Get.find<DriverRepository>();

  @override
  void onInit() {
    super.onInit();
    // Back from the phone's settings with location turned on: it starts by itself.
    _life = AppLifecycleListener(onResume: () => unawaited(_watch()));
  }

  @override
  void onClose() {
    _life?.dispose();
    unawaited(_gps?.cancel());
    if (_gps != null) _repo.hangUp();
    super.onClose();
  }

  /// Trips are the school's live bus (console: the plan's Live bus tracking): without it the driver has no trips to run here.
  bool get off => !SchoolConfig.hasFeature('transport.liveBus');

  /// Who hears about the bus, in the words the driver reads: the office alone where families see nothing of it, or nobody.
  String get _where => SchoolConfig.busShown == 'live' ? '' : (SchoolConfig.busShared ? '_office' : '_none');

  /// What the driver reads under the map: who sees the bus on this trip, or that nobody does before one.
  String get seenBy => !SchoolConfig.busShared ? 'driver.seen_none' : (_running == null ? 'driver.seen_you' : 'driver.seen$_where');
  String? get _running => routes.map((r) => r.running).whereType<BusTrip>().firstOrNull?.id;
  String get _late => SchoolConfig.busShown == 'none' ? '_office' : '';
  String get endBody => 'driver.end_body$_where';
  String get lateSend => 'driver.late_send$_late';
  String get lateTold => 'driver.late_told$_late';

  @override
  Future<void> load() => run(() async {
    if (off) return routes.clear();
    routes.assignAll(await _repo.day());
    // A trip still running (the app was closed mid-trip) keeps sharing where the bus is.
    unawaited(_watch());
  }, isEmpty: () => routes.isEmpty);

  /// The trip it is time for on this route: the last whose time has come (the first before any has); without the school's
  /// list (an older server), morning before noon and afternoon after.
  TripSession sessionNow(DriverRoute route) {
    final now = Clock.now();
    final hm = '${now.hour.toString().padLeft(2, '0')}:${now.minute.toString().padLeft(2, '0')}';
    if (route.sessions.isEmpty) {
      return now.hour < 12
          ? TripSession(key: 'morning', name: 'driver.morning'.tr, from: '00:00')
          : TripSession(key: 'afternoon', name: 'driver.afternoon'.tr, from: '12:00');
    }
    return route.sessions.lastWhere((s) => s.from.compareTo(hm) <= 0, orElse: () => route.sessions.first);
  }

  /// Which way a running trip goes, from its session (to school before noon when the server's list does not have it).
  String tripWay(DriverRoute route, BusTrip trip) =>
      route.sessions.where((s) => s.key == trip.kind).firstOrNull?.way ?? (trip.startedAt.toLocal().hour < 12 ? 'to' : 'from');

  String? markOf(DriverRoute route, String tripId, String studentId) =>
      route.marks.where((m) => m.tripId == tripId && m.studentId == studentId).firstOrNull?.event;

  Future<void> call(String phone) => launchUrl(Uri(scheme: 'tel', path: phone));

  Future<void> start(DriverRoute route) => _act(() async {
    trail.clear();
    await _repo.start(routeId: route.id, kind: sessionNow(route).key);
    // It shares where the bus is once it sees the trip running; marking a child never waits for the phone's location question.
    await load();
  }, 'driver.started$_where');

  Future<void> end(String tripId) => _act(() async {
    await _repo.end(tripId);
    await _gps?.cancel();
    _gps = null;
    trail.clear();
    _repo.hangUp();
    await load();
  }, 'driver.ended');

  Future<void> mark(DriverRoute route, String tripId, Rider rider, String event, String stopId) => _act(() async {
    await _repo.mark(tripId, studentId: rider.id, event: event, stopId: stopId);
    await load();
  }, null);

  Future<void> late(String tripId, int minutes, String reason) => _act(() async {
    await _repo.delay(tripId, minutes: minutes, reason: reason);
    await load();
  }, 'driver.late_sent$_late');

  /// The driver asks to be on the map: the phone's own question, or its settings once only they can allow it.
  Future<void> locate() async {
    switch (gps.value) {
      case Gps.blocked || Gps.rough:
        await Geolocator.openAppSettings();
      case Gps.off:
        await Geolocator.openLocationSettings();
      case _:
        await _watch(ask: true);
    }
  }

  /// Watches where this phone is, for the driver's own map and, while a trip runs, for whoever may see the bus. Nobody is asked
  /// for their location before a trip unless they tap for it ([ask]). Without permission the trip still runs; families
  /// then see the bus from its tracker, or not at all, and the driver is told.
  Future<void> _watch({bool ask = false}) async {
    // Every reload comes here, also while the phone's question is open: asked twice at once, Android answers neither.
    if (_asking || off || routes.isEmpty || (_gps != null && _for == _running)) return;
    _asking = true;
    try {
      var allowed = await Geolocator.checkPermission();
      final shares = _running != null && SchoolConfig.busShared;
      final told = _refused == _running;
      if (allowed == LocationPermission.denied && (ask || (shares && !told))) allowed = await Geolocator.requestPermission();
      final on = await Geolocator.isLocationServiceEnabled();
      if (allowed == LocationPermission.denied || allowed == LocationPermission.deniedForever || !on) {
        gps.value = !on ? Gps.off : (allowed == LocationPermission.denied ? Gps.ask : Gps.blocked);
        here.value = null;
        // Said once a trip, not after every child marked.
        if (shares && !told) {
          ToastHelper.show('driver.no_location$_where', kind: ToastKind.error);
          _refused = _running;
        }
        return;
      }
      // One at a time: a second listener is handed the first one's stream, with the first one's settings.
      await _gps?.cancel();
      if (isClosed) return;
      _for = _running;
      _gps = Geolocator.getPositionStream(locationSettings: _for != null && SchoolConfig.busShared ? _whileDriving() : const LocationSettings(distanceFilter: 5))
          .listen(_moved, onError: _lost);
    } finally {
      _asking = false;
    }
    // A trip started or ended while the question was open.
    if (_for != _running) unawaited(_watch());
  }

  /// Location was turned off in the middle: said on the map, and looked at again when the app comes back in front.
  void _lost(Object _) {
    unawaited(_gps?.cancel());
    _gps = null;
    here.value = null;
    unawaited(_watch());
  }

  /// The phone moved: the driver's map follows, and on a trip the school hears of it, at most every 5 seconds over the live
  /// line and every 20 as ordinary calls; a bus standing still says so once a minute, or it would drop off the families' map.
  void _moved(Position p) {
    // The first fixes, and a phone that gives only a rough place, can be a kilometre out: no place is better than a wrong one.
    if (p.accuracy > 200) {
      gps.value = Gps.rough;
      return;
    }
    gps.value = Gps.on;
    here.value = p;
    final trip = _for;
    if (trip == null) return;
    final at = (lat: p.latitude, lng: p.longitude);
    if (trail.isEmpty || Geolocator.distanceBetween(trail.last.lat, trail.last.lng, at.lat, at.lng) > 10) trail.add(at);
    if (!SchoolConfig.busShared || _sending) return;
    final last = _sentAt;
    final still = last != null && Geolocator.distanceBetween(last.latitude, last.longitude, at.lat, at.lng) < 10;
    if (Clock.now().difference(_sent) < Duration(seconds: still ? 60 : (_repo.live ? 5 : 20))) return;
    _sent = Clock.now();
    _sentAt = p;
    _sending = true;
    unawaited(_repo.position(trip, lat: at.lat, lng: at.lng).catchError((Object _) {
      // It did not arrive: the next place goes out without waiting for the bus to move.
      _sentAt = null;
    }).whenComplete(() => _sending = false));
  }

  /// Keeps sharing with the screen off or a map app in front, which is how a bus is driven: Android shows a notification for
  /// as long as the trip runs, iOS its blue location sign. Both need only "while using the app", given with this page open.
  LocationSettings _whileDriving() => switch (defaultTargetPlatform) {
    TargetPlatform.android => AndroidSettings(
      intervalDuration: const Duration(seconds: 2),
      foregroundNotificationConfig: ForegroundNotificationConfig(
        notificationTitle: 'driver.sharing'.tr,
        notificationText: 'driver.sharing_body$_where'.tr,
        enableWakeLock: true,
        setOngoing: true,
      ),
    ),
    TargetPlatform.iOS => AppleSettings(
      activityType: ActivityType.automotiveNavigation,
      pauseLocationUpdatesAutomatically: false,
      showBackgroundLocationIndicator: true,
    ),
    _ => const LocationSettings(),
  };

  Future<void> _act(Future<void> Function() body, String? done) async {
    if (busy.value) return;
    busy.value = true;
    try {
      await body();
      if (done != null) ToastHelper.show(done);
    } on AppException catch (e) {
      showProblem(e);
    } finally {
      busy.value = false;
    }
  }

  final reason = TextEditingController();
}
