import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/validators.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/open_link.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/street_map.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/driver.dart';
import 'package:tangent/features/driver/controllers/driver_controller.dart';
import 'package:tangent/features/shell/controllers/shell_controller.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/widgets/glass.dart';
import 'package:tangent/core/utils/clock.dart';

/// The driver's Trips: today's routes, start a trip, see each child at their stop (and mark them, where the school does), say
/// the bus is late, end the trip. With [map] it is the driver's Home: each route's stops and the bus itself on a street map.
class DriverView extends GetView<DriverController> {
  const DriverView({this.map = false, super.key});

  final bool map;

  @override
  Widget build(BuildContext context) {
    return Obx(() {
      final routes = controller.routes.toList();
      return PageFrame(
        dockPage: true,
        onRefresh: controller.load,
        // Search, as on every role's home: the school's notices, events and people.
        actions: [
          GlassIconButton(
            icon: PhosphorIconsRegular.magnifyingGlass,
            label: 'common.search'.tr,
            onTap: () => Get.toNamed<void>(AppRoutes.search),
          ),
        ],
        children: [
          Rise(child: PageTitle('driver.title', subtitle: DateFormat('EEEE d MMMM').format(Clock.now()))),
          ViewStateView(
            skeleton: Skeleton([const SizedBox(height: 16), if (map) const _MapCardToCome() else const _RouteCardToCome()]),
            state: controller.state.value,
            onRetry: controller.load,
            errorKey: controller.errorMessage.value,
            emptyArt: EmptyArt.transport,
            emptyTitle: controller.off ? 'driver.off' : 'driver.empty',
            emptyBody: controller.off ? 'driver.off_body' : 'driver.empty_body',
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (final (i, r) in routes.indexed)
                  Rise(index: i + 1, child: map ? _MapCard(route: r, controller: controller) : _RouteCard(route: r, controller: controller)),
              ],
            ),
          ),
        ],
      );
    });
  }
}

/// A route on the driver's Home: how many children ride the trip under way (or the next one), the street map with the bus where this
/// phone is and each stop the office has placed, who sees it, and the stops in order with their children. Trips has the rest.
class _MapCard extends StatelessWidget {
  const _MapCard({required this.route, required this.controller});

  final DriverRoute route;
  final DriverController controller;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final trip = route.running;
    final way = trip == null ? controller.sessionNow(route).way : controller.tripWay(route, trip);
    final stops = [for (final (i, s) in route.stopsGoing(way).indexed) (n: i + 1, stop: s, children: s.riders.where((r) => r.rides(way)).length)];
    final unplaced = stops.where((s) => s.stop.lat == null || s.stop.lng == null).length;
    return Padding(
      padding: const EdgeInsets.only(top: 16),
      child: EduCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.all(16),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('driver.children'.trn(stops.fold(0, (sum, s) => sum + s.children)), style: context.type.h2),
                        Text(tidySeparators('${route.name} · ${'driver.stops'.trn(stops.length)}'), style: context.type.cap),
                      ],
                    ),
                  ),
                  if (trip != null) Chip2('driver.running'.tr, background: c.okSoft, foreground: c.ink),
                ],
              ),
            ),
            Obx(() {
              final p = controller.here.value;
              final bus = p == null ? null : (lat: p.latitude, lng: p.longitude);
              final pins = [
                for (final s in stops)
                  if ((s.stop.lat, s.stop.lng) case (final lat?, final lng?)) MapPin((lat: lat, lng: lng), number: s.n),
              ];
              if (!StreetMap.canShow(pins, bus)) return const SizedBox.shrink();
              return Padding(
                padding: const EdgeInsets.symmetric(horizontal: 8),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(AppRadius.field),
                  child: SizedBox(
                    height: 340,
                    child: StreetMap(
                      label: 'transport.map_label'.trp({'route': route.name}),
                      pins: pins,
                      bus: bus,
                      // Under a slow walk the phone's compass guesses.
                      heading: p != null && p.speed > 1.5 ? p.heading : null,
                      trail: trip == null ? const [] : controller.trail.toList(),
                      follow: trip != null,
                    ),
                  ),
                ),
              );
            }),
            _Seen(controller),
            if (stops.isNotEmpty)
              Pressable(
                onTap: () => ShellController.showTab('trips'),
                scale: .985,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    for (final s in stops)
                      DecoratedBox(
                        decoration: BoxDecoration(border: Border(top: BorderSide(color: c.line))),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                          child: Row(
                            children: [
                              _Number(s.n, placed: s.stop.lat != null && s.stop.lng != null),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(s.stop.name, style: context.type.ts),
                                    if (s.stop.timeFor(way).isNotEmpty) Text(s.stop.timeFor(way), style: context.type.cap),
                                  ],
                                ),
                              ),
                              const SizedBox(width: 12),
                              Text('driver.children'.trn(s.children), style: context.type.s),
                            ],
                          ),
                        ),
                      ),
                    if (unplaced > 0)
                      DecoratedBox(
                        decoration: BoxDecoration(border: Border(top: BorderSide(color: c.line))),
                        child: Padding(padding: const EdgeInsets.all(16), child: Text('driver.unplaced'.trn(unplaced), style: context.type.cap)),
                      ),
                  ],
                ),
              ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 16),
              child: trip == null
                  ? Btn(
                      'driver.start_trip'.trp({'name': controller.sessionNow(route).name}),
                      icon: PhosphorIconsRegular.play,
                      expand: true,
                      loading: controller.busy.value,
                      action: () => controller.start(route),
                    )
                  : Btn('driver.open_trip', kind: BtnKind.quiet, icon: PhosphorIconsRegular.listChecks, expand: true, onPressed: () => ShellController.showTab('trips')),
            ),
          ],
        ),
      ),
    );
  }
}

/// [_MapCard] to come: how many children, the map, who sees the bus, the stops, and the trip's button.
class _MapCardToCome extends StatelessWidget {
  const _MapCardToCome();

  @override
  Widget build(BuildContext context) => EduCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SkeletonRow([context.type.h2, context.type.cap], i: 3, padding: const EdgeInsets.all(16)),
        const Padding(padding: EdgeInsets.symmetric(horizontal: 8), child: SkeletonBox(height: 340, radius: AppRadius.field)),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
          child: Row(children: [const SizedBox(width: 20, child: Center(child: SkeletonBox(width: 18, height: 18))), const SizedBox(width: 8), Expanded(child: SkeletonText(context.type.s, .6))]),
        ),
        for (var i = 0; i < 3; i++) ...[
          const Hr(),
          SkeletonRow([context.type.ts, context.type.cap], i: i, lead: const SkeletonBox.round(28), end: SkeletonText(context.type.s, 64)),
        ],
        const Padding(padding: EdgeInsets.fromLTRB(16, 4, 16, 16), child: SkeletonBox(height: 56, radius: AppRadius.field)),
      ],
    ),
  );
}

/// [_RouteCard] to come: the route, its bus and the trip's button.
class _RouteCardToCome extends StatelessWidget {
  const _RouteCardToCome();

  @override
  Widget build(BuildContext context) => EduCard(
    padding: const EdgeInsets.all(16),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SkeletonRow([context.type.h3, context.type.cap], i: 1, padding: EdgeInsets.zero),
        const SizedBox(height: 16),
        const SkeletonBox(height: 56, radius: AppRadius.field),
      ],
    ),
  );
}

/// A stop's number, as its pin has it on the map; one the office has not placed has no pin, and its number no fill.
class _Number extends StatelessWidget {
  const _Number(this.n, {required this.placed});

  final int n;
  final bool placed;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Container(
      width: 28,
      height: 28,
      decoration: BoxDecoration(color: placed ? c.ink : null, shape: BoxShape.circle, border: placed ? null : Border.all(color: c.line2, width: 2)),
      child: Center(child: MediaQuery.withNoTextScaling(child: Text('$n', style: context.type.capB.copyWith(color: placed ? c.paper : c.ink2, height: 1)))),
    );
  }
}

/// Under the map: who sees the bus now; or why the phone cannot say where it is, with the one thing that puts it right.
class _Seen extends StatelessWidget {
  const _Seen(this.controller);

  final DriverController controller;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Obx(() {
      final gps = controller.gps.value;
      final on = gps == Gps.on;
      final live = on && SchoolConfig.busShared && controller.routes.any((r) => r.running != null);
      final button = switch (gps) {
        Gps.ask => 'driver.gps_show',
        Gps.blocked || Gps.off || Gps.rough => 'driver.gps_settings',
        _ => null,
      };
      return Padding(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                SizedBox(
                  width: 20,
                  child: Center(
                    child: live
                        ? PulseDot(AppColors.ok)
                        : Icon(on ? PhosphorIconsRegular.lockSimple : PhosphorIconsRegular.gpsSlash, size: 18, color: button == null ? c.ink2 : c.lateText),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(child: Text((on ? controller.seenBy : 'driver.gps_${gps.name}').tr, style: context.type.s)),
              ],
            ),
            if (button != null) ...[
              const SizedBox(height: 12),
              Btn(button, kind: BtnKind.quiet, icon: PhosphorIconsRegular.crosshair, expand: true, action: controller.locate),
            ],
          ],
        ),
      );
    });
  }
}

class _RouteCard extends StatelessWidget {
  const _RouteCard({required this.route, required this.controller});

  final DriverRoute route;
  final DriverController controller;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final trip = route.running;
    final done = route.trips.where((t) => t.endedAt != null).length;
    return Padding(
      padding: const EdgeInsets.only(top: 16),
      child: EduCard(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(route.name, style: context.type.h3),
                      Text(tidySeparators('${route.vehicle} · ${'driver.trips_done'.trn(done)}'), style: context.type.cap),
                    ],
                  ),
                ),
                if (trip != null) Chip2('driver.running'.tr, background: c.okSoft, foreground: c.ink),
              ],
            ),
            for (final p in route.papersDue)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Text(
                  (p.left < 0 ? 'driver.paper_gone' : 'driver.paper_due').trp({'paper': p.name, 'date': DateFormat('d MMM y').format(p.expiresOn)}),
                  style: context.type.s.copyWith(color: p.left < 0 ? c.badText : c.lateText),
                ),
              ),
            const SizedBox(height: 16),
            if (trip == null)
              Btn(
                'driver.start_trip'.trp({'name': controller.sessionNow(route).name}),
                icon: PhosphorIconsRegular.play,
                expand: true,
                loading: controller.busy.value,
                action: () => controller.start(route),
              )
            else ...[
              if (trip.lateMinutes > 0)
                Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: Text(controller.lateTold.trn(trip.lateMinutes), style: context.type.s),
                ),
              for (final stop in route.stopsGoing(controller.tripWay(route, trip))) ...[
                SectionLabel(tidySeparators('${stop.timeFor(controller.tripWay(route, trip))} · ${stop.name}'), top: 12),
                if (!stop.riders.any((r) => r.rides(controller.tripWay(route, trip)))) Text('driver.no_riders'.tr, style: context.type.cap),
                for (final rider in stop.riders.where((r) => r.rides(controller.tripWay(route, trip))))
                  _RiderRow(route: route, trip: trip, stop: stop, rider: rider, controller: controller),
              ],
              const SizedBox(height: 16),
              Row(
                children: [
                  Expanded(
                    child: Btn('driver.late', kind: BtnKind.quiet, icon: PhosphorIconsRegular.clockCountdown, action: () => _late(context, trip)),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Btn('driver.end', kind: BtnKind.ink, icon: PhosphorIconsRegular.flagCheckered, loading: controller.busy.value, action: () => _end(trip)),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }

  Future<void> _end(BusTrip trip) async {
    final ok = await confirmSheet(title: 'driver.end_title', body: controller.endBody, confirm: 'driver.end', danger: false, icon: PhosphorIconsRegular.flagCheckered);
    if (ok) await controller.end(trip.id);
  }

  /// Running late: how many minutes and why; the office and the families on the route are told.
  Future<void> _late(BuildContext context, BusTrip trip) async {
    var minutes = 10;
    controller.reason.clear();
    final send = await showSheet<bool>(
      StatefulBuilder(
        builder: (context, setState) => SheetBody(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
            Text('driver.late_title'.tr, style: context.type.h2),
            const SizedBox(height: 16),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final m in const [5, 10, 15, 30, 45])
                  Chip2('driver.minutes'.trp({'n': '$m'}), on: m == minutes, onTap: () => setState(() => minutes = m)),
              ],
            ),
            const SizedBox(height: 16),
            Field(controller: controller.reason, label: 'driver.late_reason', hint: 'driver.late_hint', help: 'field.late_reason', maxLength: 160, validator: Validators.text(max: 160, optional: true)),
            const SizedBox(height: 16),
            Btn(controller.lateSend, expand: true, onPressed: () {
              if (SheetBody.valid()) Get.back<bool>(result: true);
            }),
            const SizedBox(height: 16),
            ],
          ),
        ),
      ),
    );
    if (send ?? false) {
      final why = controller.reason.text.trim();
      await controller.late(trip.id, minutes, why.length < 3 ? 'driver.late_default'.tr : why);
    }
  }
}

class _RiderRow extends StatelessWidget {
  const _RiderRow({required this.route, required this.trip, required this.stop, required this.rider, required this.controller});

  final DriverRoute route;
  final BusTrip trip;
  final DriverStop stop;
  final Rider rider;
  final DriverController controller;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final marks = SchoolConfig.crewMarks;
    final now = marks ? controller.markOf(route, trip.id, rider.id) : null;
    const events = ['boarded', 'dropped', 'absent'];
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Avatar(rider.name, size: 36, background: c.paper2, foreground: c.ink),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    // Whole, on two lines: two children called Anvi must not read the same to the driver.
                    Text(rider.name, style: context.type.t),
                    Text(now == null ? rider.className : 'driver.mark_$now'.tr, style: context.type.cap),
                  ],
                ),
              ),
            ],
          ),
          // On a line of their own: beside the name they left it a letter wide on a small phone.
          if (marks)
            Padding(
              padding: const EdgeInsetsDirectional.only(start: 48, top: 8),
              child: Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final e in events)
                    Chip2(
                      'driver.do_$e'.tr,
                      on: now == e,
                      onTap: controller.busy.value ? null : () => unawaited(controller.mark(route, trip.id, rider, e, stop.id)),
                    ),
                ],
              ),
            ),
          for (final p in rider.calls)
            Pressable(
              onTap: () => unawaited(openContact(Uri(scheme: 'tel', path: p.phone))),
              label: 'driver.call'.trp({'name': p.name, 'child': rider.name}),
              excludeSemantics: true,
              child: Container(
                constraints: const BoxConstraints(minHeight: 44),
                padding: const EdgeInsetsDirectional.only(start: 48),
                child: Row(
                  children: [
                    Expanded(child: Text(tidySeparators('${p.name} · ${p.phone}'), style: context.type.s)),
                    const SizedBox(width: 12),
                    Icon(PhosphorIconsRegular.phone, size: 20, color: c.ink),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}
