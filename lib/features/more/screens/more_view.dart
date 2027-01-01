import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/config/app_config.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/routes/day_pages.dart';
import 'package:tangent/core/routes/page_access.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/translations/app_translations.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/loadable.dart';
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

/// One of More's pages, with a count of what waits there. One with a [line] about today can lead its group; [waiting] keeps the
/// line's place until the school has answered.
class MoreTile {
  const MoreTile(this.icon, this.title, this.onTap, {this.count = 0, this.line, this.waiting = false});

  final IconData icon;
  final String title;
  final VoidCallback onTap;
  final int count;
  final String? line;
  final bool waiting;

  bool get leads => waiting || line != null;
}

/// A group of pages under its name, in one colour of the spectrum.
typedef MoreGroup = ({String name, String colour, List<MoreTile> tiles});

/// More, its own tab in the dock: the title with the child or the bell, the search, then the school's other pages in groups. Each
/// group is led by one or two coloured tiles that say what is on today (the next lesson, the homework due, the latest notice); the
/// rest are a ruled list, two to a row. A member of staff's day leads the same way, and the app's own pages close it. A page the
/// console put in this role's dock is not repeated here, and nor is the account, which has its own button beside the dock.
class MoreView extends GetView<MoreController> {
  const MoreView({super.key});

  /// A page's tile, where this person may open it and the dock does not already have it as [tab].
  static MoreTile? _page(String route, IconData icon, String title, {String? tab, int count = 0, String? line, bool waiting = false}) =>
      mayOpen(route) && !SchoolConfig.dock.contains(tab)
      ? MoreTile(icon, title.tr, () => unawaited(Get.toNamed<void>(route)), count: count, line: waiting ? null : line, waiting: waiting)
      : null;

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
    final days = mayOpen(AppRoutes.staffMe);
    if (!days && !mayOpen(AppRoutes.serviceBook) && !mayOpen(AppRoutes.payslips)) return null;
    final time = Get.isRegistered<StaffTimeController>() ? Get.find<StaffTimeController>() : null;
    final d = time?.day.value;
    final waiting = days && d == null && (time?.isLoading ?? false);
    final balance = d?.balances.where((b) => b.available != null).firstOrNull;
    String hm(DateTime t) => DateFormat.jm().format(t);
    // No check-in now, and the school's reason for it (a holiday, a Sunday).
    final closed = d != null && d.checkIn == null && d.why.isNotEmpty;
    void go(String route) => unawaited(Get.toNamed<void>(route));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionLabel(days ? 'more.your_day' : 'more.your_record'),
        // The day is asked for by itself: its card keeps its place, or the pages under it moved down when it came.
        if (waiting) ...[
          // A day the school is closed says so in one line, and offers no check-in.
          Skeleton([
            _Lead(
              MoreTile(PhosphorIconsRegular.clockUser, '', () {}, waiting: !isClosedDay(Clock.now())),
              'teal',
              wide: true,
              steady: true,
              end: isClosedDay(Clock.now()) ? null : SkeletonBox(width: 92, height: 44, radius: AppRadius.pill, color: context.app.spectrumFor('teal').ink.withValues(alpha: .12)),
            ),
          ]),
          const SizedBox(height: 8),
        ],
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
            steady: true,
            end: d.canCheckIn
                ? Obx(() => Btn('staff.check_in', small: true, height: 44, pill: true, loading: time!.busy.value, action: time.checkIn))
                : d.canCheckOut
                ? Obx(() => Btn('staff.check_out', small: true, height: 44, pill: true, kind: BtnKind.quiet, loading: time!.busy.value, action: time.checkOut))
                : null,
          ),
          const SizedBox(height: 8),
        ],
        _Cells(colour: 'teal', tiles: [
          ?_page(AppRoutes.serviceBook, PhosphorIconsRegular.bookOpenText, 'more.service_book'),
          ?_page(AppRoutes.payslips, AppIcons.payroll, 'more.payslips'),
          ?_page(AppRoutes.staffMe, PhosphorIconsRegular.calendarX, 'more.your_leave', waiting: waiting, line: balance == null ? null : 'more.leave_left'.trp({'n': _days(balance.available!), 'type': balance.name})),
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
              leading: DateLeaf(n.date),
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
              leading: DateLeaf(e.date),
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
    if (!s.ready.value && pages.isEmpty) {
      return [
        const SizedBox(height: 12),
        Skeleton([
          _Card(children: [
            for (var i = 0; i < 4; i++)
              SkeletonRow(
                [context.type.t.copyWith(height: 1.3), context.type.s],
                i: i,
                lead: const SkeletonBox(width: 44, height: 44, radius: AppRadius.md),
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
              ),
          ]),
        ]),
      ];
    }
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
    final family = role == UserRole.parent || role == UserRole.student;
    final g = controller.glance.glance.value;
    // A line that is still being asked for is a bar: "What the school has sent" stood there for a second, then a notice's title.
    final asking = controller.glance.loading.value;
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

    final dash = family ? ifOpen<DashboardController>() : null;
    final home = dash?.snapshot;
    final staff = teacher ? ifOpen<TeacherHomeController>() : null;
    final homeAsking = (dash?.isLoading ?? false) || (staff?.isLoading ?? false);
    final cls = staff?.own ?? staff?.classes.firstOrNull;
    final chat = _page(AppRoutes.chat, AppIcons.messages, 'nav.chat', tab: 'chat', count: Get.find<ChatListController>().unread.value);
    final notices = _page(AppRoutes.notices, AppIcons.notices, 'menu.notices', tab: 'notices', count: g.newNotices, waiting: asking, line: g.latestNotice?.title ?? 'more.notices_line'.tr);
    final events = _page(AppRoutes.events, AppIcons.events, 'menu.events', tab: 'events', waiting: asking,
      line: g.nextEvent == null ? 'more.events_line'.tr : '${g.nextEvent!.title}, ${date(g.nextEvent!.date)}');
    final gallery = _page(AppRoutes.gallery, AppIcons.gallery, 'menu.gallery', tab: 'gallery');
    final library = _page(AppRoutes.library, AppIcons.library, 'menu.library', tab: 'library');
    final forms = _page(AppRoutes.forms, AppIcons.forms, 'menu.forms', count: g.formsWaiting);

    List<MoreTile> day(String place) => [for (final p in dayPages().where((p) => p.place == place)) ?_page(p.route, p.icon, p.title)];

    List<MoreGroup> kept(List<MoreGroup> all) => all.where((x) => x.tiles.isNotEmpty).toList();

    if (teacher) {
      return kept([
        (name: 'more.teaching', colour: 'blue', tiles: [
          ?_page(AppRoutes.teacherClasses, AppIcons.classes, 'teacher.classes', tab: 'classes', waiting: homeAsking, line: staff == null || staff.classes.isEmpty ? null : 'teacher.n_classes'.trn(staff.classes.length)),
          ?_page(AppRoutes.timetable, AppIcons.timetable, 'quick.timetable', tab: 'timetable', waiting: homeAsking,
              line: lesson([for (final p in staff?.today ?? const <TeacherPeriod>[]) if (p.schoolClass != null) (p.slot, classLabel(p.schoolClass!))])),
          ?_page(AppRoutes.teacherGrade, PhosphorIconsRegular.pencilSimple, 'teacher.qa_grade', count: staff?.waitingTotal ?? 0),
          if (cls != null) ?_page(AppRoutes.teacherMarks.replaceFirst(':classId', cls.id), AppIcons.exams, 'more.marks', line: 'more.marks_line'.tr),
          // The report beside the marks is the class teacher's to write: their own class only.
          if (staff?.own case final own?) ?_page(AppRoutes.teacherReport.replaceFirst(':classId', own.id), AppIcons.reportCard, 'more.report'),
          ?_page(AppRoutes.teacherDiary, AppIcons.diary, 'menu.diary', line: cls == null ? null : 'more.diary_write'.trp({'class': classLabel(cls)})),
          ?_page(AppRoutes.teacherMeetings, AppIcons.meetings, 'menu.meetings'),
          ...day('classes'),
          if (cls != null) ?_page(AppRoutes.teacherRoster.replaceFirst(':classId', cls.id), AppIcons.students, 'more.students'),
        ]),
        (name: 'more.around_school', colour: 'violet', tiles: [
          ?notices,
          ?events,
          ?chat,
          ?_page(AppRoutes.inviteVisitor, AppIcons.visitors, 'more.invite'),
          ?gallery,
          ?library,
          ?forms,
        ]),
      ]);
    }

    if (!family) return kept([(name: 'more.around_school', colour: 'violet', tiles: [?chat])]);

    final due = home?.due.where((x) => x.kind == DueKind.homework).length ?? 0;
    return kept([
      (name: 'more.learning', colour: 'blue', tiles: [
        ?_page(AppRoutes.timetable, AppIcons.timetable, 'quick.timetable', tab: 'timetable', waiting: homeAsking,
            line: lesson([for (final p in home?.periods ?? const <PeriodSlot>[]) (p, subjectName(p.subject))])),
        ?_page(AppRoutes.homework, AppIcons.homework, 'quick.homework', tab: 'homework', count: due, waiting: homeAsking, line: due == 0 ? 'more.homework_none'.tr : 'more.homework_due'.trn(due)),
        ?_page(AppRoutes.results, AppIcons.exams, 'results.title', tab: 'academics', waiting: homeAsking, line: home?.nextExam == null ? 'more.results_line'.tr : 'more.next_exam'.trp({'name': home!.nextExam!.name})),
        ?_page(AppRoutes.attendance, AppIcons.attendance, 'more.attendance', tab: 'academics'),
        ?_page(AppRoutes.diary, AppIcons.diary, 'menu.diary', tab: 'diary'),
        ...day('learning'),
        ?_page(AppRoutes.options, AppIcons.options, 'options.title'),
      ]),
      (name: 'more.coming_going', colour: 'amber', tiles: [
        ?_page(AppRoutes.transport, AppIcons.transport, 'more.bus', tab: 'transport', waiting: asking, line: g.bus == null ? 'more.bus_none'.tr : g.bus!.routeName),
        if (SchoolConfig.leavesOrCollects) ?_page(AppRoutes.gatePass, PhosphorIconsRegular.doorOpen, 'more.pickup_short'),
        ?_page(AppRoutes.leave, PhosphorIconsRegular.calendarX, 'menu.leave'),
      ]),
      (name: 'more.school_life', colour: 'violet', tiles: [
        ?notices,
        ?events,
        ?chat,
        ?_page(AppRoutes.fees, AppIcons.fees, 'nav.fees', tab: 'fees'),
        ?_page(AppRoutes.meetings, AppIcons.meetings, 'menu.meetings'),
        ...day('school'),
        ?forms,
        ?gallery,
        ?library,
        ?_page(AppRoutes.certificates, AppIcons.certificates, 'menu.certificates', count: g.certificatesOpen),
      ]),
    ]);
  }

  static String _days(double n) => n == n.roundToDouble() ? '${n.round()}' : '$n';
}

Widget _caret(BuildContext context) => Icon(PhosphorIconsBold.caretRight, size: 16, color: context.app.ink3);
