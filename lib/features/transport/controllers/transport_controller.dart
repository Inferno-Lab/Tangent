import 'dart:async';

import 'package:get/get.dart';
import 'package:tangent/core/services/live_stream.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/utils/loadable.dart';
import 'package:tangent/core/utils/open_link.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/data/repositories/campus_repository.dart';

class TransportController extends GetxController with Loadable, LiveListen {
  @override
  void onInit() {
    super.onInit();
    // The bus moved: it moves on the map. A trip started or ended, or a child was marked: the page is read again.
    listenLive('bus.', (e) {
      if (e.type != 'bus.position' || !(route?.live ?? false)) return unawaited(load());
      // Another child's bus is not this page's.
      if (e.data case {'routeId': final String id, 'lat': final num lat, 'lng': final num lng} when id == route?.routeId) {
        bus.value = BusPlace(lat: lat.toDouble(), lng: lng.toDouble());
      }
    });
    // While the bus runs, the minutes to the stop, the stops it has passed and whether it is still heard from, once a minute.
    _each = Timer.periodic(const Duration(minutes: 1), (_) => (route?.running ?? false) ? unawaited(load()) : null);
  }

  @override
  void onClose() {
    _each?.cancel();
    super.onClose();
  }

  Timer? _each;
  TransportInfo? route;
  final bus = Rxn<BusPlace>();

  @override
  Future<void> load() async {
    final id = Get.find<AuthService>().activeStudentId.value;
    if (id == null) {
      await run(() async {}, isEmpty: () => true);
      return;
    }
    await run(() async {
      route = await Get.find<TransportRepository>().forStudent(id);
      bus.value = route?.bus;
    }, isEmpty: () => route == null);
  }

  Future<void> callDriver() async {
    final phone = route?.call?.phone;
    if (phone == null) return;
    await openContact(Uri(scheme: 'tel', path: phone));
  }
}
