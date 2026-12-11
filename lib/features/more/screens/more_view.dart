import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/config/app_config.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/translations/app_translations.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/formatters.dart';
import 'package:tangent/core/widgets/app_icons.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/glass.dart';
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
import 'package:tangent/features/shell/controllers/shell_controller.dart';
import 'package:tangent/features/teacher_tools/controllers/teacher_controller.dart';

part 'more_parts.dart';

/// One row of More: a coloured tile, the page's name, a line of its own content, and what sits at its end.
class MoreRow {
  const MoreRow(this.icon, this.colour, this.title, this.line, this.onTap, {this.tag, this.end});

  final IconData icon;

  /// A spectrum colour, or '' for the plain well (Settings, Help) and 'bad' for signing out.
  final String colour;
  final String title;
  final String line;
  final VoidCallback onTap;
  final (String, Color)? tag;
  final Widget? end;
}

/// More, its own tab in the dock (design/hue/src/ParentMore.html, TeacherMore.html, MoreSearch.html): the deep head with
/// its search, who you are, then the school's other pages in groups, each with a line of its own content. A page the
/// console put in this role's dock is not repeated here.
class MoreView extends GetView<MoreController> {
  const MoreView({super.key});

  static bool _open(String module, [String? tab]) => SchoolConfig.has(module) && !SchoolConfig.dock.contains(tab ?? module);

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final inset = MediaQuery.paddingOf(context);
    final side = math.max<double>(0, (MediaQuery.sizeOf(context).width - 720) / 2);
    final headHeight = inset.top + 8 + 44 + 16 + 48 + 48;
    return Scaffold(
      backgroundColor: c.deep,
      body: StatusCover(
        color: c.deep,
        art: true,
        child: Stack(
          children: [
            Positioned(left: 0, right: 0, top: 0, height: headHeight, child: _Head(controller: controller, side: side)),
            Positioned.fill(
              top: headHeight - 28,
              child: ClipRRect(
                borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadius.sheet)),
                child: ColoredBox(
                  color: c.chalk,
                  child: PullToRefresh(
                    onRefresh: controller.reload,
                    top: 12,
                    child: Obx(() {
                      final q = controller.query.value.trim();
                      controller.glance.loading.value;
                      final groups = _groups(context);
                      return ListView(
                        physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
                        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
                        padding: EdgeInsets.fromLTRB(side + 20, 16, side + 20, kDockClearance + inset.bottom),
                        children: q.isEmpty ? _browse(context, groups) : _results(context, groups, q),
                      );
                    }),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  List<Widget> _browse(BuildContext context, List<(String, List<MoreRow>)> groups) => [
    const Rise(child: _ProfileCard()),
    for (final (i, (label, rows)) in groups.indexed) ...[
      const SizedBox(height: 16),
      Rise(index: i + 1, child: _Group(label: label, rows: rows)),
    ],
    const SizedBox(height: 16),
    Text(
      'more.footer'.trp({'school': AppConfig.schoolName, 'version': AppConfig.version.split('.').take(2).join('.')}),
      textAlign: TextAlign.center,
      style: context.type.cap,
    ),
  ];

  /// Each language's words back to their English, for finding a page by its English name.
  static final _inEnglish = <String, Map<String, String>>{};

  /// What the search found: this page's own rows first, then the school's notices, homework, events and chats.
  List<Widget> _results(BuildContext context, List<(String, List<MoreRow>)> groups, String q) {
    final c = context.app;
    final s = controller.search;
    bool has(String text) => text.toLowerCase().contains(q.toLowerCase());
    // A page is found by its English name too: many people type "bus" or "fees" whatever language the app is in.
    final lang = Get.locale?.languageCode ?? 'en';
    final inEnglish = lang == 'en' ? const <String, String>{} : (_inEnglish[lang] ??= {for (final e in english.entries) e.key.tr: e.value});
    final pages = [for (final (_, rows) in groups) ...rows.where((r) => r.colour != 'bad' && (has(r.title) || has(r.line) || has(inEnglish[r.title] ?? '')))];
    final chat = Get.find<ChatListController>();
    final threads = chat.threads.where((t) => has(t.title) || has(t.subtitle) || has(chat.previews[t.id]?.text ?? '')).toList();
    final talked = {for (final t in chat.threads) t.title.split(',').first};
    final people = s.people.where((p) => !talked.contains(p.name)).toList();
    final found = <(String, List<Widget>)>[
      if (pages.isNotEmpty) ('more.found_pages', [for (final r in pages) _RowView(row: r, q: q)]),
      if (s.notices.isNotEmpty)
        ('menu.notices', [
          for (final n in s.notices)
            _Found(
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
            _Found(
              leading: _Tile(AppIcons.homework, c.subjectFor(h.subject)),
              title: h.title,
              line: '${subjectName(h.subject)} · ${DateFormat('EEE d MMM').format(h.dueOn)}',
              q: q,
              onTap: () => Get.toNamed<void>(AppRoutes.homeworkDetail.replaceFirst(':id', h.id)),
            ),
        ]),
      if (s.events.isNotEmpty)
        ('search.scope_events', [
          for (final e in s.events)
            _Found(
              leading: _DateTile(e.date),
              title: e.title,
              line: [DateFormat('EEE d MMM').format(e.date), if (e.venue.isNotEmpty) e.venue].join(' · '),
              q: q,
              onTap: () => Get.toNamed<void>(AppRoutes.eventDetail.replaceFirst(':id', e.id)),
            ),
        ]),
      if (s.fees.isNotEmpty)
        ('nav.fees', [
          for (final f in s.fees)
            _Found(
              leading: _Tile(AppIcons.fees, c.spectrumFor('green')),
              title: f.title,
              line: f.paid
                  ? [Formatters.money(f.amount), if (f.paidOn != null) 'more.paid_date'.trp({'date': DateFormat('d MMMM').format(f.paidOn!)})].join(' · ')
                  : [Formatters.money(f.due), 'fees.due_on'.trp({'date': DateFormat('d MMMM').format(f.dueDate)})].join(' · '),
              trailing: f.paid ? Stamp('fees.paid'.tr, color: c.okText) : null,
              q: q,
              onTap: () => Get.toNamed<void>(AppRoutes.fees),
            ),
        ]),
      if (SchoolConfig.has('chat') && (threads.isNotEmpty || people.isNotEmpty))
        ('nav.chat', [
          for (final t in threads)
            _Found(
              leading: Avatar(t.title, background: c.spectrumFor('cyan').soft, foreground: c.spectrumFor('cyan').ink),
              title: t.title,
              line: chat.previews[t.id]?.text ?? t.subtitle,
              q: q,
              onTap: () => Get.toNamed<void>(AppRoutes.chatThread.replaceFirst(':id', t.id)),
            ),
          for (final p in people)
            _Found(
              leading: Avatar(p.name, background: c.subjectFor(p.subject).soft, foreground: c.subjectFor(p.subject).ink),
              title: p.name,
              line: subjectName(p.subject),
              q: q,
              onTap: () => unawaited(chat.startWith(p)),
            ),
        ]),
    ];
    return [
      if (!s.ready.value && pages.isEmpty)
        const SkeletonList()
      else if (found.isEmpty)
        EmptyState(art: EmptyArt.search, title: 'search.nothing', body: 'search.nothing_body'.trp({'q': q}))
      else
        for (final (i, (label, rows)) in found.indexed) ...[
          if (i > 0) const SizedBox(height: 16),
          _Card(label: label.tr, children: rows),
        ],
      if (SchoolConfig.has('chat')) ...[
        const SizedBox(height: 16),
        Pressable(
          onTap: () => ShellController.showTab('chat'),
          label: 'more.ask_office'.tr,
          child: Container(
            constraints: const BoxConstraints(minHeight: 60),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(borderRadius: BorderRadius.circular(AppRadius.panel), border: Border.all(color: c.line2, width: 1.5)),
            child: Row(
              children: [
                Icon(AppIcons.messages, size: 20, color: c.ink2),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [Text('more.not_found'.tr, style: context.type.ts), Text('more.ask_office'.tr, style: context.type.cap)],
                  ),
                ),
                Icon(PhosphorIconsBold.caretRight, size: 16, color: c.ink3),
              ],
            ),
          ),
        ),
      ],
    ];
  }

  /// The groups for this role, each holding only pages the school has and the dock does not.
  List<(String, List<MoreRow>)> _groups(BuildContext context) {
    final c = context.app;
    final auth = Get.find<AuthService>();
    final role = auth.role;
    final teacher = role == UserRole.teacher;
    final parent = role == UserRole.parent;
    final family = parent || role == UserRole.student;
    final g = controller.glance.glance.value;
    String day(DateTime d) => DateFormat('EEE d MMM').format(d);
    void go(String route) => unawaited(Get.toNamed<void>(route));
    final home = family && Get.isRegistered<DashboardController>() ? Get.find<DashboardController>().snapshot : null;
    final child = home?.student.name.split(' ').first ?? '';
    final staff = teacher && Get.isRegistered<TeacherHomeController>() ? Get.find<TeacherHomeController>() : null;
    final cls = staff?.own ?? staff?.classes.firstOrNull;
    final now = Clock.now();
    String hm(DateTime t) => DateFormat.jm().format(t);

    // The lesson on now, else the next one today.
    String? lesson(Iterable<({String start, String end, String what, String room})> periods) {
      final clock = '${now.hour.toString().padLeft(2, '0')}:${now.minute.toString().padLeft(2, '0')}';
      for (final p in periods) {
        if (p.start.compareTo(clock) <= 0 && p.end.compareTo(clock) > 0) return 'more.now_until'.trp({'what': p.what, 'until': p.end});
        if (p.start.compareTo(clock) > 0) return 'more.next_at'.trp({'what': p.what, 'at': p.start}) + (p.room.isEmpty ? '' : ' · ${p.room}');
      }
      return null;
    }

    final notices = g.newNotices == 0 ? null : ('${g.newNotices}', c.infoText);
    final noticeLine = g.latestNotice?.title ?? 'more.notices_line'.tr;
    final eventLine = g.nextEvent == null ? 'more.events_line'.tr : '${g.nextEvent!.title}, ${day(g.nextEvent!.date)}';
    final galleryLine = g.album == null ? (teacher ? 'more.gallery_add'.tr : 'more.gallery_line'.tr) : g.album!.title;
    final libraryLine = g.book == null
        ? 'more.library_none'.tr
        : g.book!.dueDate == null
        ? g.book!.title
        : 'more.library_due'.trp({'title': g.book!.title, 'date': day(g.book!.dueDate!)});
    final forms = g.formsWaiting == 0 ? null : ('more.forms_tag'.trp({'n': '${g.formsWaiting}'}), c.lateText);
    final formsLine = g.formsWaiting == 0 ? 'school.forms_none'.tr : 'school.forms_waiting'.trn(g.formsWaiting);

    if (teacher) {
      final time = Get.isRegistered<StaffTimeController>() ? Get.find<StaffTimeController>() : null;
      final d = time?.day.value;
      final balance = d?.balances.where((b) => b.available != null).firstOrNull;
      final periods = [
        for (final p in staff?.today ?? const <TeacherPeriod>[])
          if (p.slot.kind == PeriodKind.klass)
            (start: p.slot.start, end: p.slot.end, what: [if (p.schoolClass != null) classLabel(p.schoolClass!), subjectName(p.slot.subject)].join(' '), room: p.slot.room),
      ];
      return [
        ('more.your_day', [
          if (SchoolConfig.has('staffAttendance') && d != null)
            MoreRow(
              AppIcons.staffTime,
              'teal',
              d.checkIn == null ? 'more.not_in'.tr : 'staff.in_at'.trp({'time': hm(d.checkIn!)}),
              d.leave != null && d.leave!.half == null
                  ? 'staff.on_leave_today'.trp({'type': d.leave!.name})
                  : d.checkOut != null
                  ? 'staff.out_at'.trp({'time': hm(d.checkOut!)})
                  : d.checkIn != null
                  ? (d.outWhy.isNotEmpty ? d.outWhy.tr : 'more.out_open'.tr)
                  : d.why.isNotEmpty
                  ? d.why.tr
                  : 'staff.window'.trp({'from': d.opens, 'until': d.closes}),
              () => go(AppRoutes.staffMe),
              end: d.canCheckIn
                  ? Obx(() => Btn('staff.check_in', small: true, loading: time!.busy.value, action: time.checkIn))
                  : d.canCheckOut
                  ? Obx(() => Btn('staff.check_out', small: true, kind: BtnKind.quiet, loading: time!.busy.value, action: time.checkOut))
                  : null,
            ),
          if (_open('timetable'))
            MoreRow(AppIcons.timetable, 'teal', 'quick.timetable'.tr, lesson(periods) ?? 'more.timetable_line'.tr, () => go(AppRoutes.timetable)),
          if (SchoolConfig.has('staffAttendance'))
            MoreRow(
              PhosphorIconsRegular.calendarX,
              'teal',
              'more.your_leave'.tr,
              balance == null ? 'more.leave_ask'.tr : 'more.leave_left'.trp({'n': _days(balance.available!), 'type': balance.name}),
              () => go(AppRoutes.staffMe),
            ),
        ]),
        ('more.teaching', [
          if (SchoolConfig.has('exams') && cls != null)
            MoreRow(AppIcons.exams, 'blue', 'more.marks'.tr, 'more.marks_line'.tr, () => go(AppRoutes.teacherMarks.replaceFirst(':classId', cls.id))),
          if (_open('diary'))
            MoreRow(AppIcons.diary, 'blue', 'menu.diary'.tr, cls == null ? 'school.diary_write'.tr : 'more.diary_write'.trp({'class': classLabel(cls)}), () => go(AppRoutes.teacherDiary)),
          if (SchoolConfig.has('ptm'))
            MoreRow(AppIcons.meetings, 'blue', 'menu.meetings'.tr, 'school.meeting_slots'.tr, () => go(AppRoutes.teacherMeetings)),
          if (cls != null)
            MoreRow(AppIcons.students, 'blue', 'more.students'.tr, 'more.students_line'.tr, () => go(AppRoutes.teacherRoster.replaceFirst(':classId', cls.id))),
        ]),
        ('more.around_school', [
          if (_open('notices')) MoreRow(AppIcons.notices, 'violet', 'menu.notices'.tr, noticeLine, () => go(AppRoutes.notices), tag: notices),
          if (_open('events')) MoreRow(AppIcons.events, 'violet', 'menu.events'.tr, eventLine, () => go(AppRoutes.events)),
          if (SchoolConfig.has('visitors')) MoreRow(AppIcons.visitors, 'violet', 'more.invite'.tr, 'more.invite_line'.tr, () => go(AppRoutes.inviteVisitor)),
          if (_open('gallery')) MoreRow(AppIcons.gallery, 'violet', 'menu.gallery'.tr, galleryLine, () => go(AppRoutes.gallery)),
          if (_open('library')) MoreRow(AppIcons.library, 'violet', 'menu.library'.tr, libraryLine, () => go(AppRoutes.library)),
          MoreRow(AppIcons.forms, 'violet', 'menu.forms'.tr, formsLine, () => go(AppRoutes.forms), tag: forms),
        ]),
        _you(),
      ].where((x) => x.$2.isNotEmpty).toList();
    }

    if (!family) return [_you()];

    final periods = [
      for (final p in home?.periods ?? const <PeriodSlot>[])
        if (p.kind == PeriodKind.klass) (start: p.start, end: p.end, what: subjectName(p.subject), room: ''),
    ];
    final due = home?.due.where((x) => x.kind == DueKind.homework).length ?? 0;
    return [
      ('more.learning', [
        if (_open('timetable')) MoreRow(AppIcons.timetable, 'blue', 'quick.timetable'.tr, lesson(periods) ?? 'more.timetable_line'.tr, () => go(AppRoutes.timetable)),
        if (_open('homework'))
          MoreRow(AppIcons.homework, 'blue', 'quick.homework'.tr, due == 0 ? 'more.homework_none'.tr : 'more.homework_due'.trn(due), () => go(AppRoutes.homework)),
        if (SchoolConfig.has('exams') && !SchoolConfig.dock.contains('academics'))
          MoreRow(AppIcons.exams, 'blue', 'results.title'.tr, home?.nextExam == null ? 'more.results_line'.tr : 'more.next_exam'.trp({'name': home!.nextExam!.name}), () => go(AppRoutes.results)),
        if (SchoolConfig.has('attendance') && !SchoolConfig.dock.contains('academics'))
          MoreRow(AppIcons.attendance, 'blue', 'more.attendance'.tr, 'more.attendance_line'.tr, () => go(AppRoutes.attendance)),
        if (_open('diary'))
          MoreRow(
            AppIcons.diary,
            'blue',
            'menu.diary'.tr,
            g.diary == null ? 'school.diary_none'.tr : (g.diary!.by.isEmpty ? g.diary!.text : 'more.diary_from'.trp({'name': g.diary!.by})),
            () => go(AppRoutes.diary),
          ),
      ]),
      ('more.coming_going', [
        if (_open('transport'))
          MoreRow(
            AppIcons.transport,
            'amber',
            'more.bus'.tr,
            g.bus == null ? 'more.bus_none'.tr : 'school.bus_title'.trp({'route': g.bus!.routeName}),
            () => go(AppRoutes.transport),
          ),
        if (parent && SchoolConfig.has('visitors'))
          MoreRow(PhosphorIconsRegular.doorOpen, 'amber', 'more.pickup'.tr, 'more.pickup_line'.trp({'name': child}), () => go(AppRoutes.gatePass)),
        if (SchoolConfig.has('attendance'))
          MoreRow(PhosphorIconsRegular.calendarX, 'amber', 'menu.leave'.tr, 'more.leave_line'.own.trp({'name': child}), () => go(AppRoutes.leave)),
      ]),
      ('more.school_life', [
        if (_open('notices')) MoreRow(AppIcons.notices, 'violet', 'menu.notices'.tr, noticeLine, () => go(AppRoutes.notices), tag: notices),
        if (_open('events')) MoreRow(AppIcons.events, 'violet', 'menu.events'.tr, eventLine, () => go(AppRoutes.events)),
        if (SchoolConfig.has('ptm'))
          MoreRow(
            AppIcons.meetings,
            'violet',
            'menu.meetings'.tr,
            g.slots.isEmpty ? 'more.meetings_line'.tr : 'more.meeting_next'.trp({'date': day(g.slots.first)}),
            () => go(AppRoutes.meetings),
          ),
        if (parent) MoreRow(AppIcons.forms, 'violet', 'menu.forms'.tr, formsLine, () => go(AppRoutes.forms), tag: forms),
        if (_open('gallery')) MoreRow(AppIcons.gallery, 'violet', 'menu.gallery'.tr, galleryLine, () => go(AppRoutes.gallery)),
        if (_open('library')) MoreRow(AppIcons.library, 'violet', 'menu.library'.tr, libraryLine, () => go(AppRoutes.library)),
        if (parent && SchoolConfig.has('certificates'))
          MoreRow(
            AppIcons.certificates,
            'violet',
            'menu.certificates'.tr,
            g.certificatesOpen == 0 ? 'more.cert_line'.tr : 'school.cert_open'.trn(g.certificatesOpen),
            () => go(AppRoutes.certificates),
          ),
        if (parent && _open('fees')) MoreRow(AppIcons.fees, 'green', 'nav.fees'.tr, 'more.fees_line'.tr, () => go(AppRoutes.fees)),
        if (_open('chat')) MoreRow(AppIcons.messages, 'indigo', 'nav.chat'.tr, 'more.chat_line'.tr, () => go(AppRoutes.chat)),
      ]),
      _you(),
    ].where((x) => x.$2.isNotEmpty).toList();
  }

  static String _days(double n) => n == n.roundToDouble() ? '${n.round()}' : '$n';

  (String, List<MoreRow>) _you() => (
    'more.you',
    [
      MoreRow(PhosphorIconsRegular.gearSix, '', 'menu.settings'.tr, 'more.settings_line'.tr, () => unawaited(Get.toNamed<void>(AppRoutes.settings))),
      MoreRow(PhosphorIconsRegular.lifebuoy, '', 'menu.help'.tr, 'more.help_line'.tr, () => unawaited(Get.toNamed<void>(AppRoutes.help))),
      MoreRow(PhosphorIconsRegular.signOut, 'bad', 'common.logout'.tr, '', () => unawaited(signOut())),
    ],
  );
}
