import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/utils/loadable.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/core/widgets/ui/problems.dart';
import 'package:tangent/data/models/driver.dart';
import 'package:tangent/data/repositories/driver_repository.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:url_launcher/url_launcher.dart';

/// The bus driver's day: start a trip, the phone shares where the bus is until it ends, each child is marked on and off.
class DriverController extends GetxController with Loadable {
  final routes = <DriverRoute>[].obs;
  final busy = false.obs;
  StreamSubscription<Position>? _gps;
  DateTime _sent = DateTime(2000);
  bool _asking = false;
  bool _sending = false;
  String? _refused;

  DriverRepository get _repo => Get.find<DriverRepository>();

  @override
  void onClose() {
    unawaited(_gps?.cancel());
    if (_gps != null) _repo.hangUp();
    super.onClose();
  }

  /// Trips are the school's live bus (console: the plan's Live bus tracking): without it the driver has no trips to run here.
  bool get off => !SchoolConfig.hasFeature('transport.liveBus');

  /// Who hears about the bus, in the words the driver reads: the office alone where families see nothing of it, or nobody.
  String get _where => SchoolConfig.busShown == 'live' ? '' : (SchoolConfig.busShared ? '_office' : '_none');
  String get _late => SchoolConfig.busShown == 'none' ? '_office' : '';
  String get endBody => 'driver.end_body$_where';
  String get lateSend => 'driver.late_send$_late';
  String get lateTold => 'driver.late_told$_late';

  @override
  Future<void> load() => run(() async {
    if (off) return routes.clear();
    routes.assignAll(await _repo.day());
    // A trip still running (the app was closed mid-trip) keeps sharing where the bus is.
    final running = routes.map((r) => r.running).whereType<BusTrip>().firstOrNull;
    if (running != null) unawaited(_share(running.id));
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
    await _repo.start(routeId: route.id, kind: sessionNow(route).key);
    // It shares where the bus is once it sees the trip running; marking a child never waits for the phone's location question.
    await load();
  }, 'driver.started$_where');

  Future<void> end(String tripId) => _act(() async {
    await _repo.end(tripId);
    await _gps?.cancel();
    _gps = null;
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

  /// Sends the bus's position while the trip runs: at most every 5 seconds over the live line, every 20 as ordinary calls,
  /// and not at all where the school lets nobody see it. Without permission the trip still runs; families
  /// then see the bus from its tracker, or not at all, and the driver is told.
  Future<void> _share(String tripId) async {
    // Every reload comes here, also while the phone's question is open: asked twice at once, Android answers neither.
    if (_gps != null || _asking || !SchoolConfig.busShared) return;
    _asking = true;
    try {
      final told = _refused == tripId;
      var allowed = await Geolocator.checkPermission();
      if (allowed == LocationPermission.denied && !told) allowed = await Geolocator.requestPermission();
      if (allowed == LocationPermission.denied || allowed == LocationPermission.deniedForever || !await Geolocator.isLocationServiceEnabled()) {
        // Said once a trip, not after every child marked; turned on later, the next reload starts sharing.
        if (!told) ToastHelper.show('driver.no_location$_where', kind: ToastKind.error);
        _refused = tripId;
        return;
      }
    } finally {
      _asking = false;
    }
    // The trip may have ended while the question was open.
    if (!routes.any((r) => r.running?.id == tripId)) return;
    _gps = Geolocator.getPositionStream(locationSettings: _whileDriving()).listen((p) {
      if (_sending || Clock.now().difference(_sent) < Duration(seconds: _repo.live ? 5 : 20)) return;
      _sent = Clock.now();
      _sending = true;
      unawaited(_repo.position(tripId, lat: p.latitude, lng: p.longitude).catchError((Object _) {}).whenComplete(() => _sending = false));
    });
  }

  /// Keeps sharing with the screen off or a map app in front, which is how a bus is driven: Android shows a notification for
  /// as long as the trip runs, iOS its blue location sign. Both need only "while using the app", given with this page open.
  LocationSettings _whileDriving() => switch (defaultTargetPlatform) {
    TargetPlatform.android => AndroidSettings(
      distanceFilter: 25,
      foregroundNotificationConfig: ForegroundNotificationConfig(
        notificationTitle: 'driver.sharing'.tr,
        notificationText: 'driver.sharing_body$_where'.tr,
        enableWakeLock: true,
        setOngoing: true,
      ),
    ),
    TargetPlatform.iOS => AppleSettings(
      distanceFilter: 25,
      activityType: ActivityType.automotiveNavigation,
      pauseLocationUpdatesAutomatically: false,
      showBackgroundLocationIndicator: true,
    ),
    _ => const LocationSettings(distanceFilter: 25),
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
