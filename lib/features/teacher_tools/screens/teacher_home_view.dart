import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/routes/day_pages.dart';
import 'package:tangent/core/routes/page_access.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/formatters.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/schedule.dart';
import 'package:tangent/core/utils/view_state.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/glass.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/student.dart';
import 'package:tangent/features/dashboard/screens/dashboard_view.dart' show todayLine;
import 'package:tangent/features/dashboard/widgets/parent_home.dart' show HomeHeading, QuickTiles;
import 'package:tangent/features/teacher_tools/widgets/day_ribbon.dart';
import 'package:tangent/features/teacher_tools/widgets/ground_pill.dart';
import 'package:tangent/features/teacher_tools/controllers/teacher_controller.dart';
import 'package:tangent/features/school_life/screens/staff_time_view.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/utils/open_link.dart';
import 'package:tangent/features/notifications/controllers/notifications_controller.dart';

String _attendanceRoute(String classId) => AppRoutes.teacherAttendance.replaceFirst(':classId', classId);
String _marksRoute(String classId) => AppRoutes.teacherMarks.replaceFirst(':classId', classId);

class TeacherHomeView extends GetView<TeacherHomeController> {
  const TeacherHomeView({super.key});

  @override
  Widget build(BuildContext context) {
    final inset = MediaQuery.paddingOf(context);
    return Obx(() {
      controller.state.value;
      final c = context.app;
      final t = controller.teacher;
      final ready = controller.state.value == ViewState.success && t != null;
      final periods = controller.today.map((p) => p.slot).toList();
      final classOf = {for (final p in controller.today) p.slot.id: p.schoolClass};
      final hasDay = ready && periods.isNotEmpty;
      // A day with lessons keeps the ribbon's room until they come, and who is signed in is known before anything loads.
      final dayToCome = controller.isLoading && SchoolConfig.has('timetable') && !isClosedDay(Clock.now()) && controller.lastLessonEnds != 0;
      final me = Get.find<AuthService>().user.value;
      final name = t?.name ?? me?.name ?? '';
      final own = controller.own;
      // As the approved canvas: the day as the old ribbon from the top of the screen, the teacher's capsule and bell over it,
      // then the greeting, the lesson on now, the check-in, the quick buttons and what needs the teacher.
      return Scaffold(
        backgroundColor: c.chalk,
        body: StatusCover(art: true, child: PullToRefresh(
          onRefresh: controller.load,
          top: inset.top + 14,
          child: ListView(
          physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
          padding: EdgeInsets.only(bottom: kDockClearance + inset.bottom),
          children: [
            Stack(
              children: [
                if (hasDay || dayToCome)
                  CrossFade(
                    child: !hasDay
                        ? Sweep(key: const ValueKey('to come'), child: DayRibbonToCome(height: inset.top + 230))
                        : DayRibbon(
                            key: const ValueKey('day'),
                            periods: periods,
                            subject: t.subject,
                            colourOf: (p) => classOf[p.id] == null ? c.subjectFor(p.subject) : c.classFor(classOf[p.id]!.id),
                            height: inset.top + 230,
                            label: (p) => [
                              if (classOf[p.id] == null) subjectName(p.subject) else classLabel(classOf[p.id]!),
                              if (p.covering) 'teacher.covering'.tr,
                            ].join(' · '),
                          ),
                  )
                else
                  SizedBox(height: inset.top + 64),
                PositionedDirectional(
                  start: 16,
                  end: 16,
                  top: inset.top + 8,
                  // The capsule takes what the buttons leave, so Search stays beside the bell.
                  child: Row(
                    children: [
                      Expanded(
                        child: Align(
                          alignment: AlignmentDirectional.centerStart,
                          child: Pressable(
                            onTap: () => Get.toNamed<void>(AppRoutes.profile),
                            label: name,
                            child: Container(
                              height: 48,
                              padding: const EdgeInsetsDirectional.only(start: 6, end: 16),
                              decoration: BoxDecoration(
                                color: c.paper,
                                borderRadius: BorderRadius.circular(AppRadius.pill),
                                border: Border.all(color: c.line),
                                boxShadow: [BoxShadow(color: c.ink.withValues(alpha: .1), blurRadius: 20, offset: const Offset(0, 6))],
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  // Their colour is their subject's, which comes with the day.
                                  if (t == null && controller.isLoading)
                                    const Sweep(child: SkeletonBox.round(36))
                                  else
                                    Avatar(name, photo: t?.avatarUrl ?? me?.avatarUrl ?? '', size: 36, background: c.subjectFor(t?.subject ?? '').fill, foreground: c.subjectFor(t?.subject ?? '').on),
                                  const SizedBox(width: 10),
                                  Flexible(
                                    child: Column(
                                      mainAxisSize: MainAxisSize.min,
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(name.split(' ').first, maxLines: 1, overflow: TextOverflow.ellipsis, style: AppText.t(color: c.ink, height: 1.1)),
                                        if (t == null && controller.isLoading)
                                          Sweep(child: SkeletonText(AppText.tiny(height: 1.2), 104))
                                        else if (t != null)
                                          Text(
                                            own == null
                                                ? subjectName(t.subject)
                                                : 'teacher.capsule_line'.trp({'subject': subjectName(t.subject), 'class': classLabel(own)}),
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: AppText.tiny(color: c.ink3, height: 1.2),
                                          ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      GlassIconButton(
                        icon: PhosphorIconsRegular.magnifyingGlass,
                        label: 'common.search'.tr,
                        onTap: () => Get.toNamed<void>(AppRoutes.search),
                      ),
                      const SizedBox(width: 10),
                      Obx(
                        () => GlassIconButton(
                          icon: PhosphorIconsRegular.bell,
                          label: 'menu.notifications'.tr,
                          badge: Get.find<NotificationsController>().unread > 0,
                          onTap: () => Get.toNamed<void>(AppRoutes.notifications),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            Padding(
              padding: EdgeInsets.fromLTRB(20, hasDay || dayToCome ? 20 : 24, 20, 0),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Rise(child: Text(todayLine().toUpperCase(), style: context.type.o)),
                  const SizedBox(height: 6),
                  Rise(index: 1, child: Text('${Formatters.greetingKey(Clock.now()).tr}, ${name.split(' ').first}', style: context.type.h1)),
                  const SizedBox(height: 20),
                  ViewStateView(
                    skeleton: Skeleton([_Body(controller: controller, teacher: null)]),
                    state: controller.state.value,
                    onRetry: controller.load,
                    errorKey: controller.errorMessage.value,
                    child: t == null ? const SizedBox.shrink() : _Body(controller: controller, teacher: t),
                  ),
                ],
              ),
            ),
          ],
          ),
        )),
      );
    });
  }
}

/// The lesson on now (or the next one) in the teacher's subject colour, with roll call and the class list a tap away.
class _NowLesson extends StatelessWidget {
  const _NowLesson({required this.period, required this.live});

  final TeacherPeriod period;
  final bool live;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final cls = period.schoolClass!;
    final pigment = c.classFor(cls.id);
    final a = minutesOf(period.slot.start);
    final b = minutesOf(period.slot.end);
    final room = period.slot.room.isEmpty ? cls.room : period.slot.room;
    final ground = live ? pigment.fill : pigment.soft;
    final ink = live ? pigment.on : pigment.ink;
    final left = b - nowMinutes();
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(color: ground, borderRadius: BorderRadius.circular(AppRadius.panel)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                height: 24,
                padding: const EdgeInsets.symmetric(horizontal: 8),
                decoration: BoxDecoration(color: ink.withValues(alpha: .18), borderRadius: BorderRadius.circular(AppRadius.pill)),
                child: Center(
                  widthFactor: 1,
                  child: Text(
                    [(live ? 'home.now' : 'teacher.next').tr, if (period.slot.covering) 'teacher.covering'.tr].join(' · '),
                    style: AppText.tiny(color: ink),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  live ? 'teacher.until_left'.trp({'time': clockOf(b), 'n': '$left'}) : 'teacher.at_time'.trp({'time': clockOf(a)}),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: AppText.cap(color: ink.withValues(alpha: .86)),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Text(
            [classLabel(cls), subjectName(period.slot.subject), if (room.isNotEmpty) roomLabel(room)].join(' · '),
            style: AppText.h3(color: ink),
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              if (mayOpen(_attendanceRoute(cls.id))) GroundPill(
                label: 'teacher.take_roll_call'.tr,
                ground: ink,
                ink: ground,
                onTap: () => Get.toNamed<void>(_attendanceRoute(cls.id)),
              ),
              GroundPill(
                label: 'teacher.class_list'.tr,
                ground: ink.withValues(alpha: .16),
                ink: ink,
                onTap: () => Get.toNamed<void>(AppRoutes.teacherRoster.replaceFirst(':classId', cls.id)),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _Body extends StatelessWidget {
  const _Body({required this.controller, required this.teacher});

  final TeacherHomeController controller;

  /// Null while Home loads: each part is its outline, in the order and the room it will have.
  final Teacher? teacher;

  @override
  Widget build(BuildContext context) {
    final waiting = teacher == null;
    final now = controller.current;
    final next = controller.next;
    final focus = now?.schoolClass ?? next?.schoolClass ?? controller.own ?? controller.classes.firstOrNull;
    final ownTaken = controller.own == null ? null : controller.taken(controller.own!.id);
    final tasks = <Widget>[
      if (controller.waitingTotal > 0 && mayOpen(AppRoutes.teacherGrade))
        _Task(
          big: '${controller.waitingTotal}',
          title: 'teacher.to_grade'.tr,
          sub: _gradingLine(controller.grading.first),
          onTap: () => Get.toNamed<void>(AppRoutes.teacherGrade),
        ),
      for (final cls in controller.classes)
        if (mayOpen(_marksRoute(cls.id)) &&
            (controller.students[cls.id]?.length ?? 0) > (controller.entered[cls.id] ?? 0) &&
            (controller.entered[cls.id] ?? 0) > 0)
          _Task(
            big: '${(controller.students[cls.id]?.length ?? 0) - (controller.entered[cls.id] ?? 0)}',
            title: 'teacher.marks_due'.tr,
            sub: 'teacher.marks_line'.trp({
              'class': classLabel(cls),
              'n': '${controller.entered[cls.id]}',
              'total': '${controller.students[cls.id]?.length ?? 0}',
            }),
            onTap: () => Get.toNamed<void>(_marksRoute(cls.id)),
          ),
      if (controller.requests.isNotEmpty)
        _Task(
          big: '${controller.requests.length}',
          title: controller.requests.length == 1 ? 'teacher.requests_one'.tr : 'teacher.requests_many'.tr,
          sub: tidySeparators('${controller.requests.first.title} · ${controller.requests.first.subtitle}'),
          onTap: () => unawaited(showSheet<void>(_RequestsSheet(controller: controller))),
        ),
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (now?.schoolClass != null || next?.schoolClass != null) ...[
          Rise(child: _NowLesson(period: (now ?? next)!, live: now != null)),
          const SizedBox(height: 16),
        ] else if (waiting && SchoolConfig.has('timetable') && !isClosedDay(Clock.now()) && nowMinutes() < (controller.lastLessonEnds ?? 1440)) ...[
          SkeletonBlock(radius: BorderRadius.circular(AppRadius.panel), [
            Row(children: [const SkeletonBox(width: 52, height: 24, radius: 12), const SizedBox(width: 8), Expanded(child: SkeletonText(AppText.cap(), .5))]),
            const SizedBox(height: 10),
            SkeletonText(AppText.h3(), .8),
            const SizedBox(height: 12),
            const SkeletonChips([136, 96], height: 40),
          ]),
          const SizedBox(height: 16),
        ] else if (SchoolConfig.has('timetable')) ...[
          Rise(child: Text('teacher.day_done'.tr, style: context.type.s)),
          const SizedBox(height: 16),
        ],
        // Today's check-in, where the school keeps staff attendance and puts it on staff's Home (console: The app).
        if (SchoolConfig.has('staffAttendance') && SchoolConfig.home.contains('checkIn')) ...[
          const Rise(index: 1, child: CheckInCard()),
          const SizedBox(height: 16),
        ],
        // The console's quick buttons for staff (The app → Quick buttons); the server keeps only those of modules the
        // school has. Roll call and marks open the class in front of the teacher now, or their own.
        Rise(
          index: 2,
          child: Obx(() {
            final cls = controller.own ?? focus;
            (IconData, String, VoidCallback?, String)? to(String route, IconData icon, String name, String colour, {Object? arguments}) =>
                mayOpen(route) ? (icon, name, () => Get.toNamed<void>(route, arguments: arguments), colour) : null;
            // Roll call and marks need a class; without one the button waits, greyed.
            (IconData, String, VoidCallback?, String)? ofClass(String Function(String) route, IconData icon, String name, String colour) =>
                mayOpen(route('')) ? (icon, name, cls == null ? null : () => Get.toNamed<void>(route(cls.id)), colour) : null;
            final buttons = <String, (IconData, String, VoidCallback?, String)?>{
              'markAttendance': ofClass(_attendanceRoute, PhosphorIconsBold.check, 'teacher.qa_attendance', 'green'),
              'assignHomework': to(AppRoutes.teacherAssign, PhosphorIconsRegular.fileText, 'teacher.qa_assign', 'blue', arguments: {'classId': focus?.id}),
              'grade': to(AppRoutes.teacherGrade, PhosphorIconsRegular.pencilSimple, 'teacher.qa_grade', 'violet'),
              'enterMarks': ofClass(_marksRoute, PhosphorIconsRegular.exam, 'teacher.qa_marks', 'indigo'),
              'postNotice': to(AppRoutes.teacherNotice, PhosphorIconsRegular.megaphone, 'teacher.qa_notice', 'orange'),
              'staffLeave': to(AppRoutes.staffMe, PhosphorIconsRegular.calendarPlus, 'teacher.qa_leave', 'teal'),
              'writeDiary': to(AppRoutes.teacherDiary, PhosphorIconsRegular.notebook, 'teacher.qa_diary', 'amber'),
              'mySlots': to(AppRoutes.teacherMeetings, PhosphorIconsRegular.calendarDots, 'teacher.qa_slots', 'cyan'),
              'inviteVisitor': to(AppRoutes.inviteVisitor, PhosphorIconsRegular.userPlus, 'teacher.qa_visitor', 'pink'),
              'payslips': to(AppRoutes.payslips, PhosphorIconsRegular.moneyWavy, 'teacher.qa_payslips', 'teal'),
              for (final p in dayPages()) p.key: to(p.route, p.icon, p.title, p.colour),
            };
            return QuickTiles(
              waiting: waiting,
              items: [
                for (final k in SchoolConfig.quick) ?buttons[k],
              ],
            );
          }),
        ),
        if (waiting) ...[
          Padding(padding: const EdgeInsets.only(top: 24, bottom: 12), child: SkeletonText(context.type.h3, .4)),
          SkeletonRows(
            2,
            indent: 70,
            (i) => SkeletonRow(
              [context.type.t, context.type.cap, context.type.cap],
              i: i,
              lead: SizedBox(width: 44, child: SkeletonText(context.type.h2, 28)),
              end: const SkeletonBox(width: 8, height: 14),
            ),
          ),
        ] else if (tasks.isNotEmpty) ...[
          Rise(index: 3, child: HomeHeading('teacher.needs_you'.trp({'n': '${tasks.length}'}))),
          Rise(
            index: 4,
            child: EduCard(
              child: Column(
                children: [
                  for (final (i, t) in tasks.indexed) ...[if (i > 0) const Hr(indent: 70), t],
                ],
              ),
            ),
          ),
        ] else ...[
          const SizedBox(height: 20),
          EmptyState(art: SchoolConfig.has('homework') ? EmptyArt.grading : EmptyArt.notifications, title: 'teacher.all_clear', body: 'teacher.all_clear_body'),
        ],
        // Whose birthday it is, so the class can wish them: names and the day, nothing more.
        if (controller.birthdays.isNotEmpty) ...[
          Rise(index: 5, child: HomeHeading('teacher.birthdays'.tr)),
          Rise(
            index: 5,
            child: EduCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  for (final (i, b) in controller.birthdays.indexed) ...[
                    if (i > 0) const Hr(indent: 54),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                      child: Row(
                        children: [
                          Icon(PhosphorIconsRegular.cake, size: 22, color: b.today ? context.app.brand : context.app.ink3),
                          const SizedBox(width: 16),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(b.name, style: context.type.ts),
                                Text(
                                  [
                                    if (b.className.isNotEmpty) b.className,
                                    if (b.today) 'teacher.birthday_today'.tr else DateFormat('EEEE').format(b.date),
                                  ].join(' · '),
                                  style: context.type.cap,
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],
        if (controller.own != null) ...[
          const SizedBox(height: 10),
          Rise(
            index: 5,
            child: Text(
              ownTaken == null
                  ? 'teacher.attendance_open'.trp({'class': classLabel(controller.own!)})
                  : 'teacher.attendance_taken'.trp({
                      'class': classLabel(controller.own!),
                      'n': '${ownTaken.$1}',
                      'total': '${ownTaken.$2}',
                    }),
              style: context.type.cap,
            ),
          ),
        ],
      ],
    );
  }

  static String _gradingLine(GradingItem g) {
    final oldest = g.waiting.first.submittedAt;
    final days = oldest == null ? 0 : DateUtils.dateOnly(Clock.now()).difference(DateUtils.dateOnly(oldest)).inDays;
    return [
      g.homework.title,
      if (g.schoolClass != null) classLabel(g.schoolClass!),
      if (days > 0) 'teacher.oldest'.trn(days),
    ].join(' · ');
  }
}

class _Task extends StatelessWidget {
  const _Task({required this.big, required this.title, required this.sub, required this.onTap});

  final String big;
  final String title;
  final String sub;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Pressable(
    onTap: onTap,
    scale: .985,
    child: Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Row(
        children: [
          SizedBox(
            width: 44,
            child: Text(big, maxLines: 1, style: context.type.h2),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: context.type.t),
                Text(sub, style: context.type.cap, maxLines: 2, overflow: TextOverflow.ellipsis),
              ],
            ),
          ),
          Icon(PhosphorIconsRegular.caretRight, size: 16, color: context.app.ink3),
        ],
      ),
    ),
  );
}

class _RequestsSheet extends StatelessWidget {
  const _RequestsSheet({required this.controller});

  final TeacherHomeController controller;

  @override
  Widget build(BuildContext context) => SheetBody(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const SizedBox(height: 16),
        Text('teacher.requests_title'.tr, style: context.type.h2),
        const SizedBox(height: 4),
        for (final r in controller.requests)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(r.title, style: context.type.t),
                Text(tidySeparators('${r.subtitle} · ${r.from}'), style: context.type.cap),
                if (r.note.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text('“${r.note}”', style: context.type.s),
                ],
                for (final f in r.files)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Btn(f.name, kind: BtnKind.quiet, small: true, icon: PhosphorIconsRegular.paperclip, onPressed: () => unawaited(openFile(f.id))),
                  ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: Btn(
                        'teacher.decline',
                        kind: BtnKind.quiet,
                        small: true,
                        expand: true,
                        onPressed: () async {
                          // Whoever asked is told why, so a decline always says.
                          final why = await reasonSheet(title: 'teacher.decline_request_title', body: 'teacher.decline_request_body', confirm: 'teacher.decline');
                          if (why == null) return;
                          Get.back<void>();
                          unawaited(controller.decide(r, approve: false, note: why));
                        },
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Btn(
                        'teacher.approve',
                        kind: BtnKind.primary,
                        small: true,
                        expand: true,
                        onPressed: () {
                          Get.back<void>();
                          unawaited(controller.decide(r, approve: true));
                        },
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        const SizedBox(height: 12),
      ],
    ),
  );
}
