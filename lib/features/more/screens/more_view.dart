import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/config/app_config.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/routes/day_pages.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/translations/app_translations.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/formatters.dart';
import 'package:tangent/core/utils/schedule.dart';
import 'package:tangent/core/widgets/app_icons.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/academics.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/features/chat/controllers/chat_controller.dart';
import 'package:tangent/features/dashboard/controllers/dashboard_controller.dart';
import 'package:tangent/features/dashboard/widgets/child_switcher.dart';
import 'package:tangent/features/more/controllers/more_controller.dart';
import 'package:tangent/features/notifications/controllers/notifications_controller.dart';
import 'package:tangent/features/school_life/controllers/school_life_controllers.dart';
import 'package:tangent/features/search/screens/search_view.dart' show markMatch;
import 'package:tangent/features/settings/screens/settings_view.dart' show signOut;
import 'package:tangent/features/teacher_tools/controllers/teacher_controller.dart';

part 'more_parts.dart';

/// One of More's pages, with a count of what waits there. One with a [line] about today can lead its group.
class MoreTile {
  const MoreTile(this.icon, this.title, this.onTap, {this.count = 0, this.line});

  final IconData icon;
  final String title;
  final VoidCallback onTap;
  final int count;
  final String? line;
}

/// A group of pages under its name, in one colour of the spectrum.
typedef MoreGroup = ({String name, String colour, List<MoreTile> tiles});

/// More, its own tab in the dock: the title with the child or the bell, the search, then the school's other pages in groups. Each
/// group is led by one or two coloured tiles that say what is on today (the next lesson, the homework due, the latest notice); the
/// rest are a ruled list, two to a row. A member of staff's day leads the same way, and the app's own pages close it. A page the
/// console put in this role's dock is not repeated here, and nor is the account, which has its own button beside the dock.
class MoreView extends GetView<MoreController> {
  const MoreView({super.key});

  static bool _open(String module, [String? tab]) => SchoolConfig.has(module) && !SchoolConfig.dock.contains(tab ?? module);

  @override
  Widget build(BuildContext context) {
    final auth = Get.find<AuthService>();
    final kids = auth.role == UserRole.parent && (auth.user.value?.childIds.length ?? 0) > 1;
    return PageFrame(
      dockPage: true,
      topPadding: MediaQuery.paddingOf(context).top + 14,
      onRefresh: controller.reload,
      children: [
        Row(
          children: [
            const Expanded(child: PageTitle('nav.more')),
            const SizedBox(width: 12),
            if (kids) const ChildCapsule(short: true) else const _Bell(),
          ],
        ),
        const SizedBox(height: 16),
        Obx(() {
          controller.glance.loading.value;
          // Its examples are pages this school has.
          final pages = [for (final g in _groups(context)) ...g.tiles].take(3).map((t) => t.title);
          return _Find(controller: controller, hint: pages.isEmpty ? 'common.search'.tr : pages.join(', '));
        }),
        Obx(() {
          final q = controller.query.value.trim();
          controller.glance.loading.value;
          final groups = _groups(context);
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: q.isEmpty ? _browse(context, groups) : _results(context, groups, q),
          );
        }),
      ],
    );
  }

  List<Widget> _browse(BuildContext context, List<MoreGroup> groups) {
    // Drivers are staff too: their day, leave, service book and pay are theirs as a teacher's are.
    final day = const [UserRole.teacher, UserRole.driver].contains(Get.find<AuthService>().role) ? _day(context) : null;
    return [
      if (day != null) Rise(child: day),
      for (final (i, g) in groups.indexed) Rise(index: i + 1, child: _Group(g)),
      Rise(index: groups.length + 1, child: const _You()),
      const SizedBox(height: 20),
      Text(
        'more.footer'.trp({'school': AppConfig.schoolName, 'version': AppConfig.version.split('.').take(2).join('.')}),
        textAlign: TextAlign.center,
        style: context.type.cap,
      ),
    ];
  }

  /// A member of staff's day (checking in and out, and their leave), service book and payslips, as far as the school keeps them.
  Widget? _day(BuildContext context) {
    final days = SchoolConfig.has('staffAttendance');
    final book = SchoolConfig.hasFeature('people.serviceBook');
    final pay = SchoolConfig.hasFeature('payroll.appSlips');
    if (!days && !book && !pay) return null;
    final time = Get.isRegistered<StaffTimeController>() ? Get.find<StaffTimeController>() : null;
    final d = time?.day.value;
    final balance = d?.balances.where((b) => b.available != null).firstOrNull;
    String hm(DateTime t) => DateFormat.jm().format(t);
    // No check-in now, and the school's reason for it (a holiday, a Sunday).
    final closed = d != null && d.checkIn == null && d.why.isNotEmpty;
    void go(String route) => unawaited(Get.toNamed<void>(route));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionLabel(days ? 'more.your_day' : 'more.your_record'),
        if (days && d != null) ...[
          _Lead(
            MoreTile(
              PhosphorIconsRegular.clockUser,
              d.checkIn == null ? (closed ? d.why.tr : 'more.not_in'.tr) : 'staff.in_at'.trp({'time': hm(d.checkIn!)}),
              () => go(AppRoutes.staffMe),
              line: d.leave != null && d.leave!.half == null
                  ? 'staff.on_leave_today'.trp({'type': d.leave!.name})
                  : d.checkOut != null
                  ? 'staff.out_at'.trp({'time': hm(d.checkOut!)})
                  : d.checkIn != null
                  ? (d.outWhy.isNotEmpty ? d.outWhy.tr : 'more.out_open'.tr)
                  : closed
                  ? null
                  : 'staff.window'.trp({'from': d.opens, 'until': d.closes}),
            ),
            'teal',
            wide: true,
            end: d.canCheckIn
                ? Obx(() => Btn('staff.check_in', small: true, height: 44, pill: true, loading: time!.busy.value, action: time.checkIn))
                : d.canCheckOut
                ? Obx(() => Btn('staff.check_out', small: true, height: 44, pill: true, kind: BtnKind.quiet, loading: time!.busy.value, action: time.checkOut))
                : null,
          ),
          const SizedBox(height: 8),
        ],
        _Cells(colour: 'teal', tiles: [
          if (book) MoreTile(PhosphorIconsRegular.bookOpenText, 'more.service_book'.tr, () => go(AppRoutes.serviceBook)),
          if (pay) MoreTile(AppIcons.payroll, 'more.payslips'.tr, () => go(AppRoutes.payslips)),
          if (days)
            MoreTile(
              PhosphorIconsRegular.calendarX,
              'more.your_leave'.tr,
              () => go(AppRoutes.staffMe),
              line: balance == null ? null : 'more.leave_left'.trp({'n': _days(balance.available!), 'type': balance.name}),
            ),
        ]),
      ],
    );
  }

  /// Each language's words back to their English, for finding a page by its English name.
  static final _inEnglish = <String, Map<String, String>>{};

  /// What the search found: this page's tiles first, then the school's notices, homework, events, fees and chats.
  List<Widget> _results(BuildContext context, List<MoreGroup> groups, String q) {
    final c = context.app;
    final s = controller.search;
    bool has(String text) => text.toLowerCase().contains(q.toLowerCase());
    // A page is found by its English name too: many people type "bus" or "fees" whatever language the app is in.
    final lang = Get.locale?.languageCode ?? 'en';
    final inEnglish = lang == 'en' ? const <String, String>{} : (_inEnglish[lang] ??= {for (final e in english.entries) e.key.tr: e.value});
    final pages = [
      for (final g in groups)
        for (final t in g.tiles)
          if (has(t.title) || has(g.name.tr) || has(inEnglish[t.title] ?? ''))
            _Line(leading: _Square(t.icon, g.colour), title: t.title, line: g.name.tr, q: q, onTap: t.onTap, end: _caret(context)),
    ];
    final chat = Get.find<ChatListController>();
    final threads = chat.threads.where((t) => has(t.title) || has(t.subtitle) || has(chat.previews[t.id]?.text ?? '')).toList();
    final talked = {for (final t in chat.threads) t.title.split(',').first};
    final people = s.people.where((p) => !talked.contains(p.name) && chat.mayWriteTo(p)).toList();
    String day(DateTime d) => DateFormat('EEE d MMM').format(d);
    final found = <(String, List<Widget>)>[
      if (pages.isNotEmpty) ('more.found_pages', pages),
      if (s.notices.isNotEmpty)
        ('menu.notices', [
          for (final n in s.notices)
            _Line(
              leading: _DateTile(n.date),
              title: n.title,
              line: n.author,
              q: q,
              onTap: () => Get.toNamed<void>(AppRoutes.noticeDetail.replaceFirst(':id', n.id)),
            ),
        ]),
      if (s.homework.isNotEmpty)
        ('search.scope_homework', [
          for (final h in s.homework)
            _Line(
              leading: _Square(AppIcons.homework, AppColors.colourOfSubject(h.subject)),
              title: h.title,
              line: '${subjectName(h.subject)} · ${day(h.dueOn)}',
              q: q,
              onTap: () => Get.toNamed<void>(AppRoutes.homeworkDetail.replaceFirst(':id', h.id)),
            ),
        ]),
      if (s.events.isNotEmpty)
        ('search.scope_events', [
          for (final e in s.events)
            _Line(
              leading: _DateTile(e.date),
              title: e.title,
              line: [day(e.date), if (e.venue.isNotEmpty) e.venue].join(' · '),
              q: q,
              onTap: () => Get.toNamed<void>(AppRoutes.eventDetail.replaceFirst(':id', e.id)),
            ),
        ]),
      if (s.fees.isNotEmpty)
        ('nav.fees', [
          for (final f in s.fees)
            _Line(
              leading: const _Square(AppIcons.fees, 'green'),
              title: f.title,
              line: f.paid
                  ? [Formatters.money(f.amount), if (f.paidOn != null) 'more.paid_date'.trp({'date': DateFormat('d MMMM').format(f.paidOn!)})].join(' · ')
                  : [Formatters.money(f.due), 'fees.due_on'.trp({'date': DateFormat('d MMMM').format(f.dueDate)})].join(' · '),
              end: f.paid ? Stamp('fees.paid'.tr, color: c.okText) : null,
              q: q,
              onTap: () => Get.toNamed<void>(AppRoutes.fees),
            ),
        ]),
      if (SchoolConfig.has('chat') && (threads.isNotEmpty || people.isNotEmpty))
        ('nav.chat', [
          for (final t in threads)
            _Line(
              leading: Avatar(t.title, photo: t.avatarUrl, size: 44, background: c.spectrumFor('cyan').soft, foreground: c.spectrumFor('cyan').ink),
              title: t.title,
              line: chat.previews[t.id]?.text ?? t.subtitle,
              q: q,
              onTap: () => Get.toNamed<void>(AppRoutes.chatThread.replaceFirst(':id', t.id)),
            ),
          for (final p in people)
            _Line(
              leading: Avatar(p.name, photo: p.avatarUrl, size: 44, background: c.subjectFor(p.subject).soft, foreground: c.subjectFor(p.subject).ink),
              title: p.name,
              line: subjectName(p.subject),
              q: q,
              onTap: () => unawaited(chat.startWith(p)),
            ),
        ]),
    ];
    if (!s.ready.value && pages.isEmpty) return const [SizedBox(height: 12), SkeletonList()];
    if (found.isEmpty) {
      return [EmptyState(art: EmptyArt.search, title: 'more.nothing_called'.trp({'q': q}), body: 'more.try_another')];
    }
    return [
      for (final (label, rows) in found) ...[
        const SizedBox(height: 12),
        _Card(title: label.tr, children: rows),
      ],
    ];
  }

  /// The groups for this role, each holding only pages the school has and the dock does not.
  List<MoreGroup> _groups(BuildContext context) {
    final auth = Get.find<AuthService>();
    final role = auth.role;
    final teacher = role == UserRole.teacher;
    final parent = role == UserRole.parent;
    final family = parent || role == UserRole.student;
    final g = controller.glance.glance.value;
    void go(String route) => unawaited(Get.toNamed<void>(route));
    String date(DateTime d) => DateFormat('EEE d MMM').format(d);
    // The lesson on now, else the next one today.
    String lesson(Iterable<(PeriodSlot, String)> periods) {
      final now = nowMinutes();
      for (final (p, what) in periods.where((p) => p.$1.kind == PeriodKind.klass)) {
        if (minutesOf(p.start) > now) return 'more.next_at'.trp({'what': what, 'at': p.start});
        if (minutesOf(p.end) > now) return 'more.now_until'.trp({'what': what, 'until': p.end});
      }
      return 'more.timetable_line'.tr;
    }

    final home = family && Get.isRegistered<DashboardController>() ? Get.find<DashboardController>().snapshot : null;
    final staff = teacher && Get.isRegistered<TeacherHomeController>() ? Get.find<TeacherHomeController>() : null;
    final cls = staff?.own ?? staff?.classes.firstOrNull;
    final notices = _open('notices') ? MoreTile(AppIcons.notices, 'menu.notices'.tr, () => go(AppRoutes.notices), count: g.newNotices, line: g.latestNotice?.title ?? 'more.notices_line'.tr) : null;
    final events = _open('events') ? MoreTile(
      AppIcons.events, 'menu.events'.tr, () => go(AppRoutes.events),
      line: g.nextEvent == null ? 'more.events_line'.tr : '${g.nextEvent!.title}, ${date(g.nextEvent!.date)}',
    ) : null;
    final gallery = _open('gallery') ? MoreTile(AppIcons.gallery, 'menu.gallery'.tr, () => go(AppRoutes.gallery)) : null;
    final library = _open('library') ? MoreTile(AppIcons.library, 'menu.library'.tr, () => go(AppRoutes.library)) : null;
    final forms = SchoolConfig.hasFeature('school.forms') ? MoreTile(AppIcons.forms, 'menu.forms'.tr, () => go(AppRoutes.forms), count: g.formsWaiting) : null;

    List<MoreTile> day(String place) => [for (final p in dayPages().where((p) => p.place == place)) MoreTile(p.icon, p.title.tr, () => go(p.route))];

    List<MoreGroup> kept(List<MoreGroup> all) => all.where((x) => x.tiles.isNotEmpty).toList();

    if (teacher) {
      return kept([
        (name: 'more.teaching', colour: 'blue', tiles: [
          if (_open('timetable')) MoreTile(
              AppIcons.timetable, 'quick.timetable'.tr, () => go(AppRoutes.timetable),
              line: lesson([for (final p in staff?.today ?? const <TeacherPeriod>[]) if (p.schoolClass != null) (p.slot, classLabel(p.schoolClass!))]),
            ),
          if (SchoolConfig.has('exams') && cls != null)
            MoreTile(AppIcons.exams, 'more.marks'.tr, () => go(AppRoutes.teacherMarks.replaceFirst(':classId', cls.id)), line: 'more.marks_line'.tr),
          // The report beside the marks is the class teacher's to write: their own class only.
          if (SchoolConfig.hasFeature('exams.reportCards') && staff?.own != null)
            MoreTile(AppIcons.reportCard, 'more.report'.tr, () => go(AppRoutes.teacherReport.replaceFirst(':classId', staff!.own!.id))),
          if (_open('diary')) MoreTile(
              AppIcons.diary, 'menu.diary'.tr, () => go(AppRoutes.teacherDiary),
              line: cls == null ? null : 'more.diary_write'.trp({'class': classLabel(cls)}),
            ),
          if (SchoolConfig.has('ptm')) MoreTile(AppIcons.meetings, 'menu.meetings'.tr, () => go(AppRoutes.teacherMeetings)),
          ...day('classes'),
          if (cls != null) MoreTile(AppIcons.students, 'more.students'.tr, () => go(AppRoutes.teacherRoster.replaceFirst(':classId', cls.id))),
        ]),
        (name: 'more.around_school', colour: 'violet', tiles: [
          ?notices,
          ?events,
          if (SchoolConfig.hasFeature('visitors.invites')) MoreTile(AppIcons.visitors, 'more.invite'.tr, () => go(AppRoutes.inviteVisitor)),
          ?gallery,
          ?library,
          ?forms,
        ]),
      ]);
    }

    if (!family) return const [];

    final due = home?.due.where((x) => x.kind == DueKind.homework).length ?? 0;
    return kept([
      (name: 'more.learning', colour: 'blue', tiles: [
        if (_open('timetable')) MoreTile(
            AppIcons.timetable, 'quick.timetable'.tr, () => go(AppRoutes.timetable),
            line: lesson([for (final p in home?.periods ?? const <PeriodSlot>[]) (p, subjectName(p.subject))]),
          ),
        if (_open('homework')) MoreTile(AppIcons.homework, 'quick.homework'.tr, () => go(AppRoutes.homework), count: due, line: due == 0 ? 'more.homework_none'.tr : 'more.homework_due'.trn(due)),
        if (SchoolConfig.has('exams') && !SchoolConfig.dock.contains('academics')) MoreTile(AppIcons.exams, 'results.title'.tr, () => go(AppRoutes.results), line: home?.nextExam == null ? 'more.results_line'.tr : 'more.next_exam'.trp({'name': home!.nextExam!.name})),
        if (SchoolConfig.has('attendance') && !SchoolConfig.dock.contains('academics'))
          MoreTile(AppIcons.attendance, 'more.attendance'.tr, () => go(AppRoutes.attendance)),
        if (_open('diary')) MoreTile(AppIcons.diary, 'menu.diary'.tr, () => go(AppRoutes.diary)),
        ...day('learning'),
        if (parent && SchoolConfig.hasFeature('school.options')) MoreTile(AppIcons.options, 'options.title'.tr, () => go(AppRoutes.options)),
      ]),
      (name: 'more.coming_going', colour: 'amber', tiles: [
        if (_open('transport')) MoreTile(
            AppIcons.transport, 'more.bus'.tr, () => go(AppRoutes.transport),
            line: g.bus == null ? 'more.bus_none'.tr : g.bus!.routeName,
          ),
        if (parent && SchoolConfig.leavesOrCollects) MoreTile(PhosphorIconsRegular.doorOpen, 'more.pickup_short'.tr, () => go(AppRoutes.gatePass)),
        if (SchoolConfig.hasFeature('attendance.leave')) MoreTile(PhosphorIconsRegular.calendarX, 'menu.leave'.tr, () => go(AppRoutes.leave)),
      ]),
      (name: 'more.school_life', colour: 'violet', tiles: [
        ?notices,
        ?events,
        if (SchoolConfig.has('ptm')) MoreTile(AppIcons.meetings, 'menu.meetings'.tr, () => go(AppRoutes.meetings)),
        ...day('school'),
        if (parent) ?forms,
        ?gallery,
        ?library,
        if (parent && SchoolConfig.has('certificates'))
          MoreTile(AppIcons.certificates, 'menu.certificates'.tr, () => go(AppRoutes.certificates), count: g.certificatesOpen),
        if (parent && _open('fees')) MoreTile(AppIcons.fees, 'nav.fees'.tr, () => go(AppRoutes.fees)),
        if (_open('chat')) MoreTile(AppIcons.messages, 'nav.chat'.tr, () => go(AppRoutes.chat)),
      ]),
    ]);
  }

  static String _days(double n) => n == n.roundToDouble() ? '${n.round()}' : '$n';
}

Widget _caret(BuildContext context) => Icon(PhosphorIconsBold.caretRight, size: 16, color: context.app.ink3);
