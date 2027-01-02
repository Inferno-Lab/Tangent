import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/formatters.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/utils/schedule.dart';
import 'package:tangent/core/utils/validators.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/glass.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/academics.dart';
import 'package:tangent/features/attendance/controllers/attendance_controller.dart';
import 'package:tangent/features/dashboard/screens/dashboard_view.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/utils/clock.dart';

class AttendanceView extends GetView<AttendanceController> {
  const AttendanceView({super.key});

  @override
  Widget build(BuildContext context) {
    return Obx(() {
      final month = controller.focused.value;
      controller.picked.value;
      return PageFrame(
        leading: const BackGlass(),
        actions: [
          Glass(
            height: 44,
            // Room for "September 2026" on one line.
            width: 224,
            padding: const EdgeInsets.symmetric(horizontal: 4),
            child: Row(
              children: [
                _MonthArrow(
                  icon: PhosphorIconsBold.caretLeft,
                  label: 'attendance.prev_month',
                  onTap: controller.canGoBack ? () => controller.shiftMonth(-1) : null,
                ),
                Expanded(
                  child: Text(
                    DateFormat('MMMM y').format(month),
                    textAlign: TextAlign.center,
                    style: AppText.ts(color: context.app.ink, height: 1),
                  ),
                ),
                _MonthArrow(
                  icon: PhosphorIconsBold.caretRight,
                  label: 'attendance.next_month',
                  onTap: controller.canGoForward ? () => controller.shiftMonth(1) : null,
                ),
              ],
            ),
          ),
        ],
        onRefresh: controller.load,
        children: [
          ViewStateView(
            skeleton: Skeleton([_Body(controller: controller, waiting: true)]),
            state: controller.state.value,
            onRetry: controller.load,
            errorKey: controller.errorMessage.value,
            emptyTitle: 'attendance.empty',
            emptyBody: 'attendance.empty_body',
            emptyArt: EmptyArt.attendance,
            child: _Body(controller: controller),
          ),
        ],
      );
    });
  }
}

class _MonthArrow extends StatelessWidget {
  const _MonthArrow({required this.icon, required this.label, required this.onTap});

  final IconData icon;
  final String label;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => Pressable(
    label: label.tr,
    button: true,
    onTap: onTap,
    child: SizedBox(
      width: 40,
      height: 44,
      child: Icon(icon, size: 16, color: context.app.ink.withValues(alpha: onTap == null ? .35 : 1)),
    ),
  );
}

class _Body extends StatelessWidget {
  const _Body({required this.controller, this.waiting = false});

  final AttendanceController controller;

  /// The month as the calendar has it, the child's marks still to come.
  final bool waiting;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final s = controller.summary;
    final now = Clock.now();
    final thisMonth = controller.focused.value.month == now.month && controller.focused.value.year == now.year;
    final marked = controller.monthDays;
    final begun = !thisMonth || List.generate(now.day, (i) => DateTime(now.year, now.month, i + 1)).any((d) => !isClosedDay(d));
    final problems =
        marked.where((d) => d.status == AttendanceStatus.absent || d.status == AttendanceStatus.lateArrival).toList()
          ..sort((a, b) => b.date.compareTo(a.date));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Rise(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Expanded(
                // Nothing marked yet this month (its first school day) is not 0%: a dash until there is a day to count.
                child: waiting && begun
                    ? SkeletonText(context.type.dx, 132)
                    : s.marked == 0
                    ? const BigNumber(value: '—', size: 68)
                    : BigNumber(value: '${s.percent.round()}', unit: '%', size: 68),
              ),
              if (waiting && thisMonth)
                const Padding(padding: EdgeInsets.only(bottom: 6), child: SkeletonBox(width: 128, height: 36, radius: AppRadius.pill))
              else if (thisMonth && controller.streak > 0)
                Padding(
                  padding: const EdgeInsets.only(bottom: 6),
                  child: Chip2(
                    'academics.streak'.trn(controller.streak),
                    icon: PhosphorIconsRegular.flame,
                    background: c.mariSoft,
                    foreground: c.mariText,
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: 10),
        Rise(
          index: 1,
          child: waiting
              ? SkeletonText(context.type.s, .8)
              : Text(
                  (SchoolConfig.marksLate || s.lateCount > 0 ? 'attendance.summary_late' : 'attendance.summary_line').trn(controller.holidays, {
                        'p': '${s.present}',
                        'a': '${s.absent}',
                        'l': '${s.lateCount}',
                        'h': '${controller.holidays}',
                      }) +
                      (thisMonth ? ' ${'attendance.so_far'.tr}' : ''),
                  style: context.type.s,
                ),
        ),
        const SizedBox(height: 16),
        Rise(index: 2, child: _Calendar(controller: controller)),
        const SizedBox(height: 12),
        Rise(
          index: 3,
          child: Wrap(
            spacing: 12,
            runSpacing: 8,
            children: [
              _Legend(
                tile: const _Tile(status: AttendanceStatus.present, small: true),
                label: 'attendance.present'.tr,
              ),
              _Legend(
                tile: const _Tile(status: AttendanceStatus.absent, small: true),
                label: 'attendance.absent'.tr,
              ),
              if (SchoolConfig.marksLate || s.lateCount > 0)
                _Legend(
                  tile: const _Tile(status: AttendanceStatus.lateArrival, small: true),
                  label: 'attendance.late'.tr,
                ),
              _Legend(
                tile: const _Tile(status: AttendanceStatus.holiday, small: true),
                label: 'attendance.holiday'.tr,
              ),
            ],
          ),
        ),
        if (waiting) ...[
          const SizedBox(height: 16),
          EduCard(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(children: [Expanded(child: Text('attendance.this_year'.tr, style: context.type.t)), SkeletonText(context.type.t, 52)]),
                for (var i = 0; i < 2; i++)
                  Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Row(children: [Expanded(child: SkeletonText(context.type.s, .3)), SkeletonText(context.type.s, 104)]),
                  ),
                const SizedBox(height: 8),
                SkeletonText(context.type.cap, .8),
              ],
            ),
          ),
        ] else if (controller.standing case final st? when st.workingDays > 0) ...[
          const SizedBox(height: 16),
          Rise(index: 4, child: _YearCard(standing: st, controller: controller)),
        ],
        const SizedBox(height: 16),
        if (waiting)
          EduCard(child: SkeletonRow([context.type.t], lead: const SkeletonBox.round(24), padding: const EdgeInsets.all(16)))
        else if (problems.isEmpty)
          EduCard(
            padding: const EdgeInsets.all(16),
            child: Row(
              children: [
                Icon(PhosphorIconsRegular.checkCircle, color: AppColors.ok),
                const SizedBox(width: 12),
                Expanded(child: Text('attendance.none'.tr, style: context.type.t)),
              ],
            ),
          ),
        for (var i = 0; i < problems.length; i++)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Rise(
              index: 4 + i,
              child: _ProblemCard(day: problems[i], controller: controller),
            ),
          ),
      ],
    );
  }
}

/// The year so far, term by term, against the minimum the school asks to sit the finals; a parent may ask to excuse a shortfall.
class _YearCard extends StatelessWidget {
  const _YearCard({required this.standing, required this.controller});

  final AttendanceStanding standing;
  final AttendanceController controller;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final st = standing;
    final status = !st.short
        ? null
        : st.excused
            ? ('attendance.excused'.tr, c.okText)
            : switch (st.request) {
                'pending' => ('attendance.excuse_waiting'.tr, c.ink2),
                'rejected' => ('attendance.excuse_declined'.trp({'note': st.note}), c.badText),
                _ => ('attendance.short'.trp({'min': '${st.minPct}'}), c.badText),
              };
    return EduCard(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(child: Text('attendance.this_year'.tr, style: context.type.t)),
              if (st.pct != null) Text('${st.pct}%', style: context.type.t),
            ],
          ),
          for (final t in st.terms)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Row(
                children: [
                  Expanded(child: Text(t.name, style: context.type.s)),
                  Text('attendance.days_of'.trp({'n': '${t.present}', 'of': '${t.workingDays}'}), style: context.type.s),
                ],
              ),
            ),
          if (st.minPct > 0) ...[
            const SizedBox(height: 8),
            Text('attendance.min_to_sit'.trp({'min': '${st.minPct}'}), style: context.type.cap),
          ],
          if (status != null) ...[
            const SizedBox(height: 8),
            Text(status.$1, style: context.type.s.copyWith(color: status.$2)),
          ],
          if (controller.mayAskExcuse) ...[
            const SizedBox(height: 12),
            Btn('attendance.ask_excuse', kind: BtnKind.quiet, expand: true, onPressed: () => unawaited(_ask(context))),
          ],
        ],
      ),
    );
  }

  Future<void> _ask(BuildContext context) async {
    final why = TextEditingController();
    final send = await showSheet<bool>(
      SheetBody(
        padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
        footer: Btn('attendance.send_excuse', expand: true, onPressed: () {
          if (SheetBody.valid()) Get.back<bool>(result: true);
        }),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text('attendance.ask_excuse'.tr, style: context.type.h2),
            const SizedBox(height: 8),
            Text('attendance.excuse_body'.trp({'min': '${standing.minPct}', 'pct': '${standing.pct ?? 0}'}), style: context.type.s),
            const SizedBox(height: 16),
            Field(controller: why, name: 'reason', label: 'attendance.excuse_why'.tr, keyboard: TextInputType.multiline, maxLines: 3, maxLength: 300, validator: Validators.text(max: 300)),
          ],
        ),
      ),
    );
    if (send != true) return;
    try {
      await controller.askExcuse(why.text.trim());
      ToastHelper.show('attendance.excuse_sent', kind: ToastKind.success);
    } on AppException catch (e) {
      showProblem(e);
    }
  }
}

class _Legend extends StatelessWidget {
  const _Legend({required this.tile, required this.label});

  final Widget tile;
  final String label;

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      tile,
      const SizedBox(width: 6),
      Text(label, style: context.type.cap),
    ],
  );
}

/// Status tile: tint for present, solid for absent, notch for late, hatch for holidays.
class _Tile extends StatelessWidget {
  const _Tile({required this.status, this.small = false, this.day, this.future = false, this.today = false});

  final AttendanceStatus? status;
  final bool small;
  final int? day;
  final bool future;
  final bool today;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final size = small ? 12.0 : null;
    final radius = BorderRadius.circular(small ? 4 : 12);
    final label = day == null
        ? null
        : Text(
            '$day',
            style: (future ? AppText.b : AppText.ts)(
              height: 1,
              tabular: true,
              color: switch (status) {
                AttendanceStatus.present => AppColors.ok,
                AttendanceStatus.absent => AppColors.white,
                AttendanceStatus.lateArrival => c.lateText,
                _ => c.ink3,
              },
            ),
          );
    final todayRing = today ? Border.all(color: c.ink, width: 2) : null;
    switch (status) {
      case AttendanceStatus.holiday:
        return SizedBox(
          width: size,
          height: size ?? 44,
          child: Hatch(
            radius: radius,
            child: DecoratedBox(
              decoration: BoxDecoration(
                borderRadius: radius,
                border: small ? Border.all(color: c.line2) : todayRing,
              ),
              child: Center(child: label),
            ),
          ),
        );
      case AttendanceStatus.lateArrival:
        return Container(
          width: size,
          height: size ?? 44,
          decoration: BoxDecoration(
            borderRadius: radius,
            border: todayRing,
            gradient: LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: [AppColors.late, AppColors.late, c.lateSoft, c.lateSoft],
              stops: small ? const [0, .35, .35, 1] : const [0, .26, .26, 1],
            ),
          ),
          alignment: Alignment.center,
          child: label,
        );
      case null:
        return Container(
          width: size,
          height: size ?? 44,
          decoration: BoxDecoration(
            borderRadius: radius,
            border: todayRing ?? Border.all(color: c.line),
          ),
          alignment: Alignment.center,
          child: label,
        );
      case AttendanceStatus.present || AttendanceStatus.absent:
        final absent = status == AttendanceStatus.absent;
        return Container(
          width: size,
          height: size ?? 44,
          decoration: BoxDecoration(
            color: absent ? AppColors.bad : c.okSoft,
            borderRadius: radius,
            border: todayRing ?? (small && !absent ? Border.all(color: AppColors.ok, width: 1.5) : null),
          ),
          alignment: Alignment.center,
          child: label,
        );
    }
  }
}

class _Calendar extends StatelessWidget {
  const _Calendar({required this.controller});

  final AttendanceController controller;

  @override
  Widget build(BuildContext context) {
    final month = controller.focused.value;
    final first = DateTime(month.year, month.month);
    final daysIn = DateTime(month.year, month.month + 1, 0).day;
    final lead = SchoolConfig.dayOfWeek(first);
    final today = Clock.now().dateOnly;
    final cells = lead + daysIn;
    final rows = (cells / 7).ceil();
    final picked = controller.picked.value;
    final weekdays = Formatters.weekdayLetters();
    return LayoutBuilder(
      builder: (context, box) {
        const gap = 6.0;
        final cell = (box.maxWidth - gap * 6) / 7;
        final pickedIndex = picked == null ? null : lead + picked.day - 1;
        return Column(
          children: [
            Row(
              children: [
                for (var i = 0; i < 7; i++)
                  SizedBox(
                    width: cell + (i < 6 ? gap : 0),
                    child: Padding(
                      padding: EdgeInsets.only(right: i < 6 ? gap : 0),
                      child: Text(
                        weekdays[i],
                        textAlign: TextAlign.center,
                        style: AppText.o(color: context.app.ink3),
                      ),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 6),
            SizedBox(
              height: rows * 44 + (rows - 1) * gap,
              child: Stack(
                clipBehavior: Clip.none,
                children: [
                  for (var i = 0; i < cells; i++)
                    if (i >= lead)
                      Positioned(
                        left: (i % 7) * (cell + gap),
                        top: (i ~/ 7) * (44 + gap),
                        width: cell,
                        height: 44,
                        child: _DayCell(
                          date: DateTime(month.year, month.month, i - lead + 1),
                          today: today,
                          controller: controller,
                        ),
                      ),
                  if (pickedIndex != null)
                    AnimatedPositioned(
                      duration: context.reduceMotion ? Duration.zero : AppMotion.spring,
                      curve: kSpring,
                      left: (pickedIndex % 7) * (cell + gap) + cell / 2 - 28,
                      top: (pickedIndex ~/ 7) * (44 + gap) - 6,
                      width: 56,
                      height: 56,
                      child: IgnorePointer(
                        child: DecoratedBox(
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(16),
                            border: Border.all(color: context.app.ink, width: 2),
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ],
        );
      },
    );
  }
}

class _DayCell extends StatelessWidget {
  const _DayCell({required this.date, required this.today, required this.controller});

  final DateTime date;
  final DateTime today;
  final AttendanceController controller;

  @override
  Widget build(BuildContext context) {
    final record = controller.on(date);
    final future = date.isAfter(today);
    final off = isClosedDay(date);
    final status = record?.status ?? (off ? AttendanceStatus.holiday : null);
    final label =
        '${DateFormat('d MMMM').format(date)}, ${record?.label?.isNotEmpty ?? false ? record!.label : switch (status) {
          AttendanceStatus.present => 'attendance.present'.tr,
          AttendanceStatus.absent => 'attendance.absent'.tr,
          AttendanceStatus.lateArrival => 'attendance.late'.tr,
          AttendanceStatus.holiday => 'attendance.holiday'.tr,
          null => future ? 'attendance.upcoming'.tr : 'attendance.not_marked'.tr,
        }}';
    return Pressable(
      label: label,
      onTap: () {
        controller.picked.value = date;
        if (record != null && record.status != AttendanceStatus.holiday) unawaited(_openDay(record));
      },
      child: Opacity(
        opacity: future && off ? .6 : 1,
        child: _Tile(
          status: future && !off ? null : status,
          day: date.day,
          future: future,
          today: date.isSameDay(today),
        ),
      ),
    );
  }

  Future<void> _openDay(AttendanceDay record) =>
      showSheet<void>(AttendanceDaySheet(day: record, controller: controller));
}

class _ProblemCard extends StatelessWidget {
  const _ProblemCard({required this.day, required this.controller});

  final AttendanceDay day;
  final AttendanceController controller;

  @override
  Widget build(BuildContext context) {
    final absent = day.status == AttendanceStatus.absent;
    final leave = controller.leaveFor(day.date);
    final weekday = DateFormat('EEEE').format(day.date);
    return EduCard(
      padding: const EdgeInsets.all(16),
      onTap: () => showSheet<void>(AttendanceDaySheet(day: day, controller: controller)),
      child: Row(
        children: [
          SizedBox(
            width: 44,
            child: _Tile(status: day.status, day: day.date.day),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  (absent ? 'attendance.absent_on' : 'attendance.late_on').trp({'day': weekday}),
                  style: context.type.t,
                ),
                // Without leave requests nobody sends a reason, so none is missing.
                if (!absent || leave != null || SchoolConfig.hasFeature('attendance.leave')) const SizedBox(height: 2),
                if (!absent || leave != null || SchoolConfig.hasFeature('attendance.leave')) Text(
                  absent
                      ? (leave == null
                            ? 'attendance.no_reason'.tr
                            : 'attendance.leave_sent'.trp({'reason': leave.reason}))
                      : 'attendance.late_note'.tr,
                  style: context.type.cap,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ],
            ),
          ),
          if (absent && leave == null && Get.find<AuthService>().asksLeave)
            Btn('attendance.explain', kind: BtnKind.quiet, small: true, onPressed: () => _explain(day.date)),
        ],
      ),
    );
  }
}

void _explain(DateTime date) {
  unawaited(Get.toNamed<void>(AppRoutes.leaveApply, arguments: {'past': date}));
}

/// Sheet for one marked day: what happened, classes missed, what to do next.
class AttendanceDaySheet extends StatelessWidget {
  const AttendanceDaySheet({required this.day, required this.controller, super.key});

  final AttendanceDay day;
  final AttendanceController controller;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final absent = day.status == AttendanceStatus.absent;
    final leave = controller.leaveFor(day.date);
    final explains = leave == null && Get.find<AuthService>().asksLeave;
    final missed = absent ? controller.classesOn(day.date) : const <PeriodSlot>[];
    final name = controller.student?.name.split(' ').first ?? '';
    return SheetBody(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const SizedBox(height: 16),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Overline(DateFormat('EEEE · d MMMM').format(day.date)),
                    const SizedBox(height: 8),
                    Text(
                      (absent ? 'attendance.absent_all_day' : 'attendance.late_arrival').tr,
                      style: context.type.h2,
                    ),
                  ],
                ),
              ),
              if (absent)
                Stamp(
                  leave == null ? 'attendance.no_reason_stamp'.tr : 'leave.status_${leave.status.name}'.tr,
                  color: leave == null ? c.badText : AppColors.ok,
                ),
            ],
          ),
          const SizedBox(height: 12),
          Text(
            (absent ? 'attendance.absent_body' : 'attendance.late_body').trp({
              'teacher': controller.classTeacher ?? 'attendance.class_teacher'.tr,
              'name': name,
            }),
            style: context.type.s,
          ),
          if (missed.isNotEmpty) ...[
            SectionLabel('attendance.classes_missed'.trp({'n': '${missed.length}'}), top: 20),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
              decoration: BoxDecoration(color: c.paper2, borderRadius: BorderRadius.circular(AppRadius.card)),
              child: Column(
                children: [
                  for (final p in missed.take(3))
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 10),
                      child: Row(
                        children: [
                          Cover(subject: p.subject),
                          const SizedBox(width: 12),
                          Expanded(child: Text(subjectName(p.subject), style: context.type.t)),
                          Text(clockOf(minutesOf(p.start)), style: context.type.mono),
                        ],
                      ),
                    ),
                  if (missed.length > 3)
                    Align(
                      alignment: Alignment.centerLeft,
                      child: Padding(
                        padding: const EdgeInsets.fromLTRB(0, 4, 0, 10),
                        child: Text(
                          '+ ${missed.skip(3).map((p) => subjectName(p.subject)).join(', ')}',
                          style: context.type.cap,
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ],
          const SizedBox(height: 24),
          // Asking for notes goes through chat, so it is offered only where the school has chat.
          if (absent && (SchoolConfig.has('chat') || explains))
            Row(
              children: [
                if (SchoolConfig.has('chat'))
                  Expanded(
                    child: Btn(
                      'attendance.ask_notes',
                      kind: BtnKind.quiet,
                      expand: true,
                      onPressed: () {
                        Get.back<void>();
                        unawaited(Get.toNamed<void>(AppRoutes.chat));
                      },
                    ),
                  ),
                if (explains) ...[
                  if (SchoolConfig.has('chat')) const SizedBox(width: 10),
                  Expanded(
                    flex: 13,
                    child: Btn(
                      'attendance.explain_absence',
                      expand: true,
                      onPressed: () {
                        Get.back<void>();
                        _explain(day.date);
                      },
                    ),
                  ),
                ],
              ],
            ),
          const SizedBox(height: 12),
        ],
      ),
    );
  }
}
