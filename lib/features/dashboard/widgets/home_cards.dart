import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/routes/day_pages.dart';
import 'package:tangent/core/routes/page_access.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/formatters.dart';
import 'package:tangent/core/utils/status.dart';
import 'package:tangent/core/widgets/app_icons.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/skeleton.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/academics.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/features/dashboard/controllers/dashboard_controller.dart';
import 'package:tangent/features/dashboard/screens/dashboard_view.dart';
import 'package:tangent/features/dashboard/widgets/parent_home.dart' show QuickTiles;
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';

/// The quick buttons under the greeting (console: The app → Quick buttons), for families: one row of
/// four. The server keeps only buttons of modules the school has, and this only what the person may open.
class QuickRow extends StatelessWidget {
  const QuickRow({this.waiting = false, super.key});

  /// Home is loading ([QuickTiles.waiting]).
  final bool waiting;

  static const _buttons = <String, (String, IconData, String, String)>{
    'payFees': ('quick.pay_fees', AppIcons.fees, AppRoutes.fees, 'green'),
    'applyLeave': ('quick.apply_leave', AppIcons.calendar, AppRoutes.leaveApply, 'blue'),
    'messageTeacher': ('quick.message_teacher', AppIcons.messages, AppRoutes.chat, 'indigo'),
    'timetable': ('quick.timetable', AppIcons.timetable, AppRoutes.timetable, 'red'),
    'homework': ('quick.homework', AppIcons.homework, AppRoutes.homework, 'amber'),
    'events': ('quick.events', AppIcons.events, AppRoutes.events, 'teal'),
    'bookMeeting': ('quick.book_meeting', PhosphorIconsRegular.calendarPlus, AppRoutes.meetings, 'violet'),
    'gatePass': ('quick.gate_pass', PhosphorIconsRegular.doorOpen, AppRoutes.gatePass, 'cyan'),
    'certificates': ('quick.certificates', PhosphorIconsRegular.certificate, AppRoutes.certificates, 'lime'),
  };

  static List<(IconData, String, VoidCallback?, String)> get _items {
    final day = {for (final p in dayPages()) p.key: (p.title, p.icon, p.route, p.colour)};
    return [
      for (final k in SchoolConfig.quick)
        if (_buttons[k] ?? day[k] case final b? when mayOpen(b.$3)) (b.$2, b.$1, () => Get.toNamed<void>(b.$3), b.$4),
    ];
  }

  /// One row of four on a phone; every page is also in More, so a button that does not fit is still a tap away.
  static const _shown = 4;

  @override
  Widget build(BuildContext context) => Obx(
    () => QuickTiles(
      items: _items.take(_shown).toList(),
      waiting: waiting,
    ),
  );
}

/// The child's day at school, a line for each of the cards the console puts on Home: the daily report, the diary, what they
/// learn this week, what is on the menu. A card with nothing yet says so; a tap opens its page.
class DayCard extends StatelessWidget {
  const DayCard({required this.lines, super.key});

  /// Null while they load.
  final List<DayLine>? lines;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      // Its place hangs on how much needs the family, above it: not known yet.
      if (lines == null) const SkeletonLabel() else SectionLabel('home.day_at_school'.tr, top: 24),
      if (lines case final lines?) EduCard(
        child: Column(
          children: [
            for (final (i, l) in lines.indexed) ...[
              if (i > 0) const Hr(indent: 68),
              Pressable(
                label: l.title.tr,
                scale: .985,
                onTap: () => Get.toNamed<void>(l.route),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                  child: Row(
                    children: [
                      Container(
                        width: 40,
                        height: 40,
                        decoration: BoxDecoration(color: context.app.mariSoft, borderRadius: BorderRadius.circular(AppRadius.md)),
                        child: Icon(l.icon, size: 20, color: context.app.mariText),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(l.title.tr, style: context.type.ts),
                            Text(l.text.isEmpty ? 'home.day_nothing'.tr : l.text, maxLines: 2, overflow: TextOverflow.ellipsis, style: context.type.cap),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ],
        ),
      ) else SkeletonRows(
        DashboardController.dayCards.length,
        indent: 68,
        (i) => SkeletonRow([context.type.ts, context.type.cap], i: i, lead: const SkeletonBox(width: 40, height: 40, radius: AppRadius.md)),
      ),
    ],
  );
}

/// The latest notices, pinned ones first (console: Home screen cards → Latest notices).
class NoticesCard extends StatelessWidget {
  const NoticesCard({required this.notices, super.key});

  /// Null while they load.
  final List<Notice>? notices;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (notices == null) const SkeletonLabel() else SectionLabel('home.latest_notices'.tr, top: 24, action: 'common.see_all', onAction: () => Get.toNamed<void>(AppRoutes.notices)),
        if (notices case final notices?)
          EduCard(
            child: Column(
              children: [
                for (final (i, n) in notices.indexed) ...[
                  if (i > 0) const Hr(),
                  NoticeLine(notice: n),
                ],
              ],
            ),
          )
        else
          SkeletonRows(3, (i) => SkeletonRow([context.type.t], i: i, lead: const SkeletonBox.stamp(64))),
      ],
    );
  }
}

/// Merged Due stack: fees, homework and replies in one card.
class DueList extends StatelessWidget {
  const DueList({required this.items, this.showChild = false, super.key});

  final List<DueItem> items;
  final bool showChild;

  @override
  Widget build(BuildContext context) {
    return EduCard(
      child: Column(
        children: [
          for (var i = 0; i < items.length; i++) ...[
            if (i > 0) const Hr(indent: 68),
            _DueRow(item: items[i], showChild: showChild),
          ],
        ],
      ),
    );
  }
}

class _DueRow extends StatelessWidget {
  const _DueRow({required this.item, required this.showChild});

  final DueItem item;
  final bool showChild;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final child = showChild && item.childName != null ? ' · ${item.childName}' : '';
    switch (item.kind) {
      case DueKind.fee:
        final fee = item.installment!;
        final overdue = moneyStatus(fee) == MoneyStatus.overdue;
        final late = -Formatters.daysUntil(fee.dueDate);
        return _Row(
          leading: _MoneyCover(overdue: overdue),
          title: '${fee.title}$child',
          subtitle: overdue
              ? 'home.fee_late'.trn(late, {'amount': Formatters.money(fee.due)})
              : 'home.fee_due_on'.trp({
                  'amount': Formatters.money(fee.due),
                  'date': DateFormat('EEE d MMM').format(fee.dueDate),
                }),
          subtitleColor: overdue ? c.badText : null,
          trailing: overdue
              ? Btn('home.pay', small: true, onPressed: () => unawaited(openFees(item, pay: true)))
              : Stamp(daysStamp(fee.dueDate), color: c.lateText),
          onTap: () => unawaited(openFees(item)),
        );
      case DueKind.homework:
        final hw = item.homework!;
        return _Row(
          leading: Cover(subject: hw.subject),
          title: '${hw.title}$child',
          subtitle:
              '${subjectName(hw.subject)} · ${Formatters.countdown(hw.dueOn).trp({'count': '${Formatters.daysUntil(hw.dueOn)}'}).toLowerCase()}',
          trailing: Stamp(daysStamp(hw.dueOn), color: c.lateText),
          onTap: () => Get.toNamed<void>(AppRoutes.homeworkDetail.replaceFirst(':id', hw.id)),
        );
      case DueKind.event:
        final event = item.event!;
        return _Row(
          leading: Cover(subject: eventSubject(event.category)),
          title: 'home.reply_to'.trp({'title': event.title}),
          subtitle: 'home.are_you_going'.trp({'date': DateFormat('EEE d MMM').format(event.date)}),
          trailing: Icon(PhosphorIconsRegular.caretRight, size: 18, color: c.ink3),
          onTap: () => Get.toNamed<void>(AppRoutes.eventDetail.replaceFirst(':id', event.id)),
        );
    }
  }
}


class _MoneyCover extends StatelessWidget {
  const _MoneyCover({required this.overdue});

  final bool overdue;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Container(
      width: 40,
      height: 40,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: overdue ? c.badSoft : c.lateSoft,
        borderRadius: BorderRadius.circular(AppRadius.md),
      ),
      child: Icon(AppIcons.fees, size: 20, color: overdue ? c.badText : c.lateText),
    );
  }
}

class _Row extends StatelessWidget {
  const _Row({
    required this.leading,
    required this.title,
    required this.subtitle,
    this.subtitleColor,
    this.trailing,
    this.onTap,
  });

  final Widget leading;
  final String title;
  final String subtitle;
  final Color? subtitleColor;
  final Widget? trailing;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return Pressable(
      onTap: onTap,
      scale: .985,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        child: Row(
          children: [
            leading,
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.t),
                  const SizedBox(height: 2),
                  Text(
                    subtitle,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: context.type.capB.copyWith(color: subtitleColor),
                  ),
                ],
              ),
            ),
            if (trailing != null) ...[const SizedBox(width: 10), trailing!],
          ],
        ),
      ),
    );
  }
}

/// Parent strip: each child's attendance and current class today.
class ChildrenStrip extends StatelessWidget {
  const ChildrenStrip({required this.children, super.key});

  final List<ChildToday> children;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return EduCard(
      child: Column(
        children: [
          for (var i = 0; i < children.length; i++) ...[
            if (i > 0) const Hr(indent: 66),
            Builder(
              builder: (context) {
                final child = children[i];
                final status = child.status;
                final (label, tone) = switch (status) {
                  AttendanceStatus.present => ('attendance.present', c.okText),
                  AttendanceStatus.absent => ('attendance.absent', c.badText),
                  AttendanceStatus.lateArrival => ('attendance.late', c.lateText),
                  AttendanceStatus.holiday => ('attendance.holiday', AppColors.off),
                  null => ('attendance.not_marked', AppColors.off),
                };
                final period = child.period;
                final now = period == null
                    ? 'home.no_class_now'.tr
                    : period.kind == PeriodKind.klass
                    ? 'home.subject_now'.trp({'subject': subjectName(period.subject)})
                    : subjectName(period.subject);
                return Pressable(
                  onTap: () => Get.toNamed<void>(AppRoutes.attendance),
                  scale: .985,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                    child: Row(
                      children: [
                        Avatar(
                          child.student.name,
                          photo: child.student.avatarUrl,
                          initials: Avatar.siblingInitials(child.student.name, [
                            for (final k in children) k.student.name,
                          ]),
                          background: i.isEven ? AppColors.subject('maths').fill : AppColors.subject('hindi').fill,
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text.rich(
                                TextSpan(
                                  text: child.student.name.split(' ').first,
                                  children: [
                                    TextSpan(
                                      text:
                                          ' · ${child.schoolClass.label}',
                                      style: context.type.cap,
                                    ),
                                  ],
                                ),
                                style: context.type.t,
                              ),
                              const SizedBox(height: 2),
                              Text(
                                '${label.tr} · $now',
                                style: context.type.cap,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ],
                          ),
                        ),
                        Stamp(label.tr, color: tone),
                      ],
                    ),
                  ),
                );
              },
            ),
          ],
        ],
      ),
    );
  }
}

class NoticeLine extends StatelessWidget {
  const NoticeLine({required this.notice, super.key});

  final Notice notice;

  @override
  Widget build(BuildContext context) {
    return Pressable(
      onTap: () => Get.toNamed<void>(AppRoutes.noticeDetail.replaceFirst(':id', notice.id)),
      scale: .985,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        child: Row(
          children: [
            Stamp(noticeLabel(notice.category), color: noticeTone(context, notice.category), size: 10),
            const SizedBox(width: 12),
            Expanded(
              child: Text(notice.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.t),
            ),
          ],
        ),
      ),
    );
  }
}


/// Opens Fees for the child the fee belongs to, optionally straight into paying it.
Future<void> openFees(DueItem item, {bool pay = false}) async {
  final auth = Get.find<AuthService>();
  if (item.studentId != null && item.studentId != auth.activeStudentId.value) {
    await auth.switchChild(item.studentId!);
  }
  await Get.toNamed<void>(AppRoutes.fees, arguments: pay ? {'pay': item.installment!.id} : null);
}
