import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/view_state.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/glass.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/route_map.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/features/transport/controllers/transport_controller.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';

/// Bus: painted map with the bus as a glass bubble, then the stops sheet.
class TransportView extends GetView<TransportController> {
  const TransportView({super.key});

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final inset = MediaQuery.paddingOf(context);
    return Obx(() {
      final route = controller.route;
      if (route == null || controller.state.value != ViewState.success) {
        return PageFrame(
          leading: const BackGlass(),
          onRefresh: controller.load,
          children: [
            const PageTitle('transport.title'),
            const SizedBox(height: 16),
            ViewStateView(
              skeleton: const SkeletonCards(),
              state: controller.state.value,
              onRetry: controller.load,
              errorKey: controller.errorMessage.value,
              emptyTitle: 'transport.empty'.own,
              emptyBody: 'transport.empty_body'.own,
              emptyArt: EmptyArt.transport,
              emptyHint: 'transport.empty_hint',
              emptyActions: [EmptyAction('common.ask_office', icon: PhosphorIconsRegular.lifebuoy, onTap: () => Get.toNamed<void>(AppRoutes.help))],
              child: const SizedBox.shrink(),
            ),
          ],
        );
      }
      // Without live tracking (console: Transport → Live bus tracking), and whenever the bus is not sharing where it is (no trip
      // now, or no signal), the family sees the route and its timetable, never a map that would look live.
      final tracked = SchoolConfig.hasFeature('transport.liveBus');
      if (!tracked || !route.live) {
        return PageFrame(
          leading: const BackGlass(),
          onRefresh: controller.load,
          children: [
            PageTitle('transport.title', subtitle: !tracked ? 'transport.live_off' : route.running ? 'driver.running' : 'transport.times'),
            const SizedBox(height: 16),
            EduCard(
              padding: const EdgeInsets.all(20),
              child: _StopsSheet(route: route, controller: controller, live: false),
            ),
          ],
        );
      }
      return Scaffold(
        backgroundColor: c.chalk,
        body: LayoutBuilder(
          builder: (context, box) {
            // The map is drawn at 390 wide and scales with the screen; the
            // sheet always keeps at least 45% of the height.
            final scale = box.maxWidth / 390;
            final mapH = math.min(470 * scale, box.maxHeight * .55);
            return Stack(
              children: [
                Positioned(
                  left: 0,
                  right: 0,
                  top: 0,
                  height: mapH,
                  // The map is light in every look.
                  child: BarsOver(
                    ink: AppColors.light.ink,
                    child: RouteMap(
                      label: 'transport.map_label'.trp({'route': route.routeName}),
                      stops: [for (final s in route.stops) MapStop(name: s.name, time: s.time, reached: s.reached, mine: s.isMine)],
                      progress: route.progress,
                      bus: const _BusBubble(),
                    ),
                  ),
                ),
                Positioned(
                  left: 16,
                  right: 16,
                  top: inset.top + 8,
                  child: Row(
                    children: [
                      const BackGlass(),
                      const Spacer(),
                      Glass(
                        height: 44,
                        width: 170,
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            PulseDot(AppColors.ok),
                            const SizedBox(width: 8),
                            Flexible(
                              child: Text(
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                'transport.live'.trp({'route': route.routeName.split(' · ').first}),
                                style: AppText.chip(color: c.ink, height: 1),
                              ),
                            ),
                          ],
                        ),
                      ),
                      const Spacer(),
                      GlassIconButton(
                        icon: PhosphorIconsRegular.crosshair,
                        label: 'transport.centre'.tr,
                        onTap: () => _BusBubble.nudge.value++,
                      ),
                    ],
                  ),
                ),
                Positioned(
                  left: 0,
                  right: 0,
                  top: mapH - 26,
                  bottom: 0,
                  child: _StopsSheet(route: route, controller: controller),
                ),
              ],
            );
          },
        ),
      );
    });
  }
}

class _BusBubble extends StatefulWidget {
  const _BusBubble();

  /// Bumped by "Centre on bus" to make the bubble bounce where it is.
  static final nudge = 0.obs;

  @override
  State<_BusBubble> createState() => _BusBubbleState();
}

class _BusBubbleState extends State<_BusBubble> with TickerProviderStateMixin {
  late final _ride = AnimationController(vsync: this, duration: const Duration(seconds: 3));
  late final _pop = AnimationController(vsync: this, duration: AppMotion.t4, value: 1);
  late final Worker _worker;

  @override
  void initState() {
    super.initState();
    _worker = ever(_BusBubble.nudge, (_) => _pop.forward(from: 0));
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (context.reduceMotion) {
      _ride.value = 0;
    } else if (!_ride.isAnimating) {
      _ride.repeat(reverse: true);
    }
  }

  @override
  void dispose() {
    _worker.dispose();
    _ride.dispose();
    _pop.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: Listenable.merge([_ride, _pop]),
    builder: (context, child) {
      final t = kEase.transform(_ride.value);
      final pop = 1 + .18 * math.sin(math.pi * _pop.value) * (1 - _pop.value);
      return Transform.translate(
        offset: Offset(10 * t, -8 * t),
        child: Transform.scale(scale: pop, child: child),
      );
    },
    child: DecoratedBox(
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        boxShadow: [
          BoxShadow(
            color: AppColors.light.ink.withValues(alpha: .5),
            blurRadius: 26,
            spreadRadius: -8,
            offset: const Offset(0, 12),
          ),
        ],
      ),
      child: Glass(
        width: 64,
        height: 64,
        radius: 999,
        kind: GlassKind.lens,
        shadow: false,
        // The map is drawn in light colours in every theme, so the bubble and its ink are the light theme's too (a
        // theme-coloured bubble was black on black in dark mode).
        tint: AppColors.light.paper,
        child: Icon(PhosphorIconsBold.bus, color: AppColors.light.ink, size: 24),
      ),
    ),
  );
}

class _StopsSheet extends StatelessWidget {
  const _StopsSheet({required this.route, required this.controller, this.live = true});

  final TransportInfo route;
  final TransportController controller;

  /// False: the route on a card with its timetable, no arrival time and no stop marked as reached.
  final bool live;

  static const _row = 37.0;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final stops = route.stops;
    final reached = live ? stops.where((s) => s.reached).length : 0;
    final next = live ? stops.indexWhere((s) => !s.reached) : -1;
    final children = [
          if (!live)
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      // A route with no stops yet has nowhere to say it goes.
                      if (stops.isNotEmpty) ...[Overline('transport.to'.trp({'stop': stops.last.name})), const SizedBox(height: 8)],
                      Text(route.routeName, style: context.type.h3),
                      if (route.rides.isNotEmpty) ...[const SizedBox(height: 4), Text(route.rides, style: context.type.s)],
                    ],
                  ),
                ),
                const SizedBox(width: 12),
                Text(route.busNumber, style: context.type.mono.copyWith(color: c.ink)),
              ],
            )
          else
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (stops.isNotEmpty) ...[Overline('transport.to'.trp({'stop': stops.last.name})), const SizedBox(height: 8)],
                    // Without a maps connection the server has no minutes to give: "0 min" would send a family out to an empty road.
                    if (route.etaMinutes > 0)
                      Text.rich(
                        TextSpan(
                          text: '${route.etaMinutes}',
                          children: [TextSpan(text: ' ${'transport.min'.tr}', style: AppText.num())],
                        ),
                        style: context.type.dl,
                      )
                    else
                      Text('driver.running'.tr, style: context.type.h1),
                    if (route.rides.isNotEmpty) Text(route.rides, style: context.type.s),
                  ],
                ),
              ),
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text(
                    route.busNumber,
                    style: context.type.mono.copyWith(color: c.ink),
                  ),
                  const SizedBox(height: 4),
                  Text(route.routeName, style: context.type.cap),
                ],
              ),
            ],
          ),
          const SizedBox(height: 16),
          SizedBox(
            height: stops.length * _row,
            child: Stack(
              children: [
                Positioned(
                  left: 6,
                  top: _row / 2,
                  bottom: _row / 2,
                  child: Container(width: 2, color: c.line2),
                ),
                if (reached > 0)
                  Positioned(
                    left: 6,
                    top: _row / 2,
                    height:
                        _row * (math.min(reached, stops.length - 1) - (reached < stops.length ? .5 : 0)).clamp(0, 99),
                    child: Container(width: 2, color: c.ink),
                  ),
                Column(
                  children: [
                    for (var i = 0; i < stops.length; i++)
                      SizedBox(
                        height: _row,
                        child: _StopRow(stop: stops[i], next: i == next, reached: live && stops[i].reached),
                      ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          // The driver is named; the call goes to the attendant or the office, never to someone driving. With neither a driver
          // nor a bus number set yet, only the call is left (no "?" in place of a name).
          Row(
            children: [
              if (route.driverName.isNotEmpty || route.busNumber.isNotEmpty) ...[
                Avatar(route.driverName.isEmpty ? route.busNumber : route.driverName, background: c.paper2, foreground: c.ink),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(route.driverName.isEmpty ? route.busNumber : route.driverName, style: context.type.t),
                      Text(route.driverName.isEmpty ? 'transport.bus'.tr : 'transport.driver'.tr, style: context.type.cap),
                    ],
                  ),
                ),
              ] else
                const Spacer(),
              if (route.call != null)
                Btn(
                  'transport.call',
                  semanticLabel: 'transport.call_driver'.trp({'name': route.call!.name}),
                  kind: BtnKind.quiet,
                  small: true,
                  icon: PhosphorIconsRegular.phone,
                  onPressed: () => unawaited(controller.callDriver()),
                ),
            ],
          ),
    ];
    if (!live) return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children);
    return Container(
      decoration: BoxDecoration(
        color: c.paper,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(28)),
        border: Border(top: BorderSide(color: c.line)),
      ),
      child: ListView(
        padding: EdgeInsets.fromLTRB(20, 22, 20, MediaQuery.paddingOf(context).bottom + 22),
        children: children,
      ),
    );
  }
}

class _StopRow extends StatelessWidget {
  const _StopRow({required this.stop, required this.next, required this.reached});

  final BusStop stop;
  final bool next;
  final bool reached;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final mine = stop.isMine;
    final Widget dot = reached && !mine
        ? Dot(c.ink, size: 14)
        : Container(
            width: 14,
            height: 14,
            decoration: BoxDecoration(
              color: mine ? context.app.brand : c.paper,
              shape: BoxShape.circle,
              border: Border.all(color: c.ink, width: 3),
            ),
          );
    final name = mine
        ? 'transport.your_stop'.trp({'stop': stop.name})
        : next
        ? 'transport.next_stop'.trp({'stop': stop.name})
        : stop.name;
    final time = stop.time.startsWith('0') ? stop.time.substring(1) : stop.time;
    return Row(
      children: [
        dot,
        const SizedBox(width: 12),
        Expanded(
          child: Text(
            name,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: reached && !mine ? context.type.s : context.type.ts,
          ),
        ),
        Text(time, style: context.type.mono.copyWith(color: c.ink3)),
      ],
    );
  }
}
