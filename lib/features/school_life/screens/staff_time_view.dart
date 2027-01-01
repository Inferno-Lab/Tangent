import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/app_icons.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/school_life.dart';
import 'package:tangent/features/school_life/controllers/school_life_controllers.dart';
import 'package:tangent/features/school_life/widgets/leave_left.dart';
import 'package:tangent/features/school_life/widgets/leave_sheet.dart';

String _time(DateTime? t) => t == null ? '–' : DateFormat.Hm().format(t);

String _line(MyStaffDay d) => d.leave != null && d.leave!.half == null
    ? 'staff.on_leave_today'.trp({'type': d.leave!.name})
    : d.checkIn != null
    ? 'staff.in_at'.trp({'time': _time(d.checkIn)}) + (d.checkOut != null ? ' · ${'staff.out_at'.trp({'time': _time(d.checkOut)})}' : '') + (d.late ? ' · ${'staff.late'.tr}' : '')
        + (d.outWhy.isNotEmpty ? ' · ${d.outWhy.tr}' : '')
    : d.why.isNotEmpty
    ? d.why.tr
    : (d.needsPlace ? 'staff.window_place' : 'staff.window').trp({'from': d.opens, 'until': d.closes});

/// A member of staff's day: today's check in and out, what is left of each kind of leave (a tap asks for it), and what they
/// asked for.
class StaffTimeView extends GetView<StaffTimeController> {
  const StaffTimeView({super.key});

  @override
  Widget build(BuildContext context) => Obx(() {
    final d = controller.day.value;
    return PageFrame(
      leading: const BackGlass(),
      onRefresh: controller.load,
      bottomBarHeight: 56,
      bottomBar: !controller.isLoading && (d?.types.isEmpty ?? true) ? null : Btn('staff.ask_for_leave', expand: true, icon: PhosphorIconsRegular.calendarPlus, onPressed: controller.isLoading ? null : () => unawaited(showSheet<void>(LeaveSheet(day: d!)))),
      children: [
        const Rise(child: PageTitle('staff.my_day')),
        ViewStateView(
          state: controller.state.value,
          skeleton: Skeleton([
            const SizedBox(height: 12),
            SkeletonBlock(color: context.app.spectrumFor('teal').soft, padding: const EdgeInsets.all(20), [
              SkeletonText(context.type.cap, .5),
              const SizedBox(height: 8),
              SkeletonText(context.type.h3, .75),
            ]),
            const SkeletonLabel(),
            for (var row = 0; row < 2; row++) ...[
              if (row > 0) const SizedBox(height: 8),
              Row(
                children: [
                  for (var i = 0; i < 2; i++) ...[
                    if (i > 0) const SizedBox(width: 8),
                    Expanded(
                      child: EduCard(
                        radius: AppRadius.panel,
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            SkeletonText(context.type.capB, i == row ? .7 : .55),
                            const SizedBox(height: 12),
                            SkeletonText(context.type.h2, .65),
                            const SizedBox(height: 8),
                            const SkeletonBox(height: 4, radius: AppRadius.hair),
                            const SizedBox(height: 8),
                            SkeletonText(context.type.cap, .45),
                          ],
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ],
            const SkeletonLabel(width: 120),
            SkeletonRows(
              2,
              indent: 72,
              (i) => SkeletonRow([context.type.ts, context.type.cap], i: i, lead: const SkeletonBox(width: 44, height: 44, radius: AppRadius.md), end: const SkeletonBox.stamp(64), padding: const EdgeInsets.all(16)),
            ),
          ]),
          onRetry: controller.load,
          errorKey: controller.errorMessage.value,
          emptyArt: EmptyArt.staffDay,
          emptyTitle: 'staff.empty',
          emptyBody: 'staff.empty_body',
          child: d == null ? const SizedBox.shrink() : Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(height: 12),
              Rise(index: 1, child: _Today(day: d, controller: controller)),
              if (d.balances.isNotEmpty) Rise(index: 2, child: LeaveLeft(day: d)),
              if (d.requests.isNotEmpty) Rise(index: 3, child: LeaveAsked(requests: d.requests, onWithdraw: controller.withdraw)),
              const SizedBox(height: 80),
            ],
          ),
        ),
      ],
    );
  });
}

/// Today, in the colour More gives a person's own day: when they came and left once they are in, else what the day asks of
/// them, with the button that does it.
class _Today extends StatelessWidget {
  const _Today({required this.day, required this.controller});

  final MyStaffDay day;
  final StaffTimeController controller;

  @override
  Widget build(BuildContext context) {
    final tone = context.app.spectrumFor('teal');
    final quiet = context.type.cap.copyWith(color: tone.ink.withValues(alpha: .88));
    final away = day.leave != null && day.leave!.half == null;
    Widget time(String label, DateTime? at) => Expanded(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [Text(label.tr, style: quiet), Text(_time(at), style: context.type.h1.copyWith(color: tone.ink))],
      ),
    );
    return Container(
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(color: tone.soft, borderRadius: BorderRadius.circular(AppRadius.card)),
      child: Stack(
        children: [
          PositionedDirectional(end: -22, bottom: -26, child: Icon(AppIcons.staffTime, size: 128, color: tone.ink.withValues(alpha: .07))),
          Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(child: Text(DateFormat('EEEE · d MMMM').format(Clock.now()), style: quiet)),
                    if (day.late && !away) Stamp(toBeginningOfSentenceCase('staff.late'.tr), color: context.app.lateText),
                  ],
                ),
                const SizedBox(height: 8),
                if (day.checkIn != null && !away) ...[
                  Row(children: [time('staff.in', day.checkIn), time('staff.out', day.checkOut)]),
                  if (day.outWhy.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 4), child: Text(day.outWhy.tr, style: quiet)),
                ] else
                  Text(_line(day), style: context.type.h3.copyWith(color: tone.ink)),
                if (day.canCheckIn || day.canCheckOut) ...[
                  const SizedBox(height: 16),
                  if (day.canCheckIn)
                    Btn('staff.check_in', expand: true, icon: PhosphorIconsRegular.signIn, loading: controller.busy.value, action: () => controller.checkIn())
                  else
                    Btn('staff.check_out', expand: true, icon: PhosphorIconsRegular.signOut, loading: controller.busy.value, action: () => controller.checkOut()),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Today's check-in: the button while the window is open, the times once in, or why not (closed, on leave, outside the hours).
/// The first card of a teacher's or driver's Home; it opens My day.
class CheckInCard extends StatelessWidget {
  const CheckInCard({super.key});

  @override
  Widget build(BuildContext context) {
    final c = Get.find<StaffTimeController>();
    return Obx(() {
      final d = c.day.value;
      // Its own answer comes after Home's: the card keeps its place until then, or everything under it moved down.
      if (d == null) {
        return c.isLoading
            ? Skeleton([EduCard(child: SkeletonRow([context.type.cap, context.type.ts], gap: 2, padding: const EdgeInsets.all(16)))])
            : const SizedBox.shrink();
      }
      return EduCard(
        onTap: () => Get.toNamed<void>(AppRoutes.staffMe),
        padding: const EdgeInsets.all(16),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(DateFormat('EEEE · d MMMM').format(Clock.now()), style: context.type.cap),
                  const SizedBox(height: 2),
                  Text(_line(d), style: context.type.ts, maxLines: 2, overflow: TextOverflow.ellipsis),
                ],
              ),
            ),
            const SizedBox(width: 12),
            if (d.canCheckIn)
              Btn('staff.check_in', small: true, icon: PhosphorIconsRegular.signIn, loading: c.busy.value, action: () => c.checkIn())
            else if (d.canCheckOut)
              Btn('staff.check_out', small: true, kind: BtnKind.quiet, icon: PhosphorIconsRegular.signOut, loading: c.busy.value, action: () => c.checkOut()),
          ],
        ),
      );
    });
  }
}
