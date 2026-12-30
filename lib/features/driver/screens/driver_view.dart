import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/validators.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/driver.dart';
import 'package:tangent/features/driver/controllers/driver_controller.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/widgets/glass.dart';
import 'package:tangent/core/utils/clock.dart';

/// The driver's Home and Trips: today's routes, start a trip, see each child at their stop (and mark them, where the school
/// does), say the bus is late, end the trip.
class DriverView extends GetView<DriverController> {
  const DriverView({super.key});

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
            skeleton: const SkeletonCards(),
            state: controller.state.value,
            onRetry: controller.load,
            errorKey: controller.errorMessage.value,
            emptyArt: EmptyArt.transport,
            emptyTitle: controller.off ? 'driver.off' : 'driver.empty',
            emptyBody: controller.off ? 'driver.off_body' : 'driver.empty_body',
            emptyHint: controller.off ? 'driver.off_hint' : 'driver.empty_hint',
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [for (var i = 0; i < routes.length; i++) Rise(index: i + 1, child: _RouteCard(route: routes[i], controller: controller))],
            ),
          ),
        ],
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
      child: Row(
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
          if (marks) for (final e in events)
            Padding(
              padding: const EdgeInsets.only(left: 6),
              child: Chip2(
                'driver.do_$e'.tr,
                on: now == e,
                onTap: controller.busy.value ? null : () => unawaited(controller.mark(route, trip.id, rider, e, stop.id)),
              ),
            ),
        ],
      ),
    );
  }
}
