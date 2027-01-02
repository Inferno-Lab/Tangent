import 'package:flutter/widgets.dart' show IconData;
import 'package:get/get.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/routes/day_pages.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/act.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/formatters.dart';
import 'package:tangent/core/utils/loadable.dart';
import 'package:tangent/core/utils/schedule.dart';
import 'package:tangent/core/utils/status.dart';
import 'package:tangent/core/widgets/app_icons.dart';
import 'package:tangent/data/models/academics.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/data/models/student.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/data/repositories/academic_repository.dart';
import 'package:tangent/data/repositories/campus_repository.dart';
import 'package:tangent/data/repositories/directory_repository.dart';
import 'package:tangent/data/repositories/early_years_repository.dart';
import 'package:tangent/data/repositories/school_life_repository.dart';
import 'package:tangent/features/events/controllers/events_controller.dart';
import 'package:tangent/core/utils/clock.dart';

enum DueKind { fee, homework, event }

/// One line of the merged "Due" stack: fees, homework and replies together.
class DueItem {
  const DueItem({
    required this.kind,
    required this.when,
    this.installment,
    this.homework,
    this.event,
    this.childName,
    this.studentId,
  });

  final DueKind kind;
  final DateTime when;
  final Installment? installment;
  final Homework? homework;
  final SchoolEvent? event;
  final String? studentId;
  final String? childName;

  bool get overdue => kind == DueKind.fee && moneyStatus(installment!) == MoneyStatus.overdue;
}

/// A child's day at a glance, for the parent strip.
class ChildToday {
  const ChildToday({required this.student, required this.schoolClass, this.status, this.period, this.fees});

  final Student student;
  final SchoolClass schoolClass;
  final AttendanceStatus? status;
  final PeriodSlot? period;

  /// Their fees, where the school bills through Tangent.
  final FeeAccount? fees;
}

/// One date on the parent's "Coming up": an event, the next exam or a meeting the family can book.
class UpcomingItem {
  const UpcomingItem({required this.date, required this.title, required this.sub, required this.subject, required this.route, this.action});

  final DateTime date;
  final String title;
  final String sub;

  /// The subject whose colour the date takes (events and meetings borrow one, as their covers do).
  final String subject;
  final String route;

  /// Translation key of the button on the row ("Book", "Reply"), or none.
  final String? action;
}

/// One line of Home's "Today at school": a page and what it says today (empty: nothing yet).
typedef DayLine = ({IconData icon, String title, String text, String route});

class HomeSnapshot {
  HomeSnapshot({
    required this.student,
    required this.schoolClass,
    required this.summary,
    required this.monthDays,
    required this.today,
    required this.teacherNames,
    required this.due,
    required this.nextExam,
    required this.notices,
    required this.children,
    required this.dueTotal,
    this.upcoming = const [],
    this.birthdays = const [],
    this.day = const [],
    this.week = const [],
  });

  final Student student;
  final SchoolClass schoolClass;
  final AttendanceSummary summary;
  final List<AttendanceDay> monthDays;
  final TimetableDay? today;

  /// Every day of the class's timetable.
  final List<TimetableDay> week;
  final Map<String, String> teacherNames;
  final List<DueItem> due;
  final Exam? nextExam;
  final List<Notice> notices;
  final List<ChildToday> children;

  /// Fees due across every child of a parent (0 for students).
  final num dueTotal;

  /// The next few dates for a family (events, the next exam, meetings to book), soonest first.
  final List<UpcomingItem> upcoming;

  /// The family's children whose birthday is today (first names), for Home's greeting.
  final List<String> birthdays;

  /// What the child did, learns and eats at school today, for the cards the console put on Home.
  final List<DayLine> day;

  List<PeriodSlot> get periods => today?.periods ?? const [];

  String? get classTeacher => teacherNames[schoolClass.classTeacherId];

  /// An event waits for the family's reply.
  bool get asksReply => due.any((d) => d.kind == DueKind.event);

  /// A new school: no timetable, nothing due, no notices, no exam. Home then
  /// welcomes the family and suggests first steps instead of empty sections.
  bool get isNew => periods.isEmpty && due.isEmpty && notices.isEmpty && nextExam == null && day.every((l) => l.text.isEmpty);
}

/// The subject whose colour an event borrows, by its category.
String eventSubject(String category) => switch (category) {
  'sports' => 'pe',
  'academic' => 'maths',
  'cultural' => 'hindi',
  _ => 'science',
};

class DashboardController extends GetxController with Loadable {
  HomeSnapshot? snapshot;

  /// The cards of the child's day the console put on Home, in its order: those this person may open.
  static List<String> get dayCards {
    final pages = {for (final p in dayPages()) p.key};
    return [
      for (final card in SchoolConfig.home)
        if (card == 'diary' ? SchoolConfig.has('diary') : const {'learning', 'dailyReport', 'menuToday'}.contains(card) && pages.contains(card)) card,
    ];
  }

  /// Each of the [dayCards], with what it says today.
  static Future<List<DayLine>> _day(String studentId, DateTime now) async {
    final early = Get.find<EarlyYearsRepository>();
    final today = dayKey(now);
    final pages = {for (final p in dayPages()) p.key: p};
    // A nicety on Home: a line that did not load says nothing; its own page shows the error.
    Future<String> said(Future<String> Function() ask) async {
      try {
        return await ask();
      } on Object {
        return '';
      }
    }

    return Future.wait([
      for (final card in dayCards)
        if (card == 'diary')
          said(() async => [for (final e in await Get.find<SchoolLifeRepository>().diary(studentId)) if (e.date == today) e.text].join(' · '))
              .then((text) => (icon: AppIcons.diary, title: 'menu.diary', text: text, route: AppRoutes.diary))
        else if (pages[card] case final p?)
          said(() async => switch (card) {
            'learning' => [for (final t in (await early.learning(studentId)).topics) t.title].join(', '),
            'menuToday' => [for (final m in (await early.menu()).on(today)) m.value].join(', '),
            _ => [
              for (final d in (await early.daily(studentId)).days)
                if (d.date == today) ...[for (final l in d.lines) num.tryParse(l.value) == null ? l.value : '${l.name}: ${l.value}', if (d.note.isNotEmpty) d.note],
            ].join(' · '),
          }).then((text) => (icon: p.icon, title: p.title, text: text, route: p.route)),
    ]);
  }

  @override
  Future<void> load() async {
    final auth = Get.find<AuthService>();
    final studentId = auth.activeStudentId.value;
    if (studentId == null) {
      await run(() async {}, isEmpty: () => true);
      return;
    }
    await run(() async {
      final directory = Get.find<DirectoryRepository>();
      final user = auth.user.value;
      final now = Clock.now();
      final student = await directory.student(studentId);
      final results = await Future.wait<Object?>([
        directory.schoolClass(student.classId),
        Get.find<AttendanceRepository>().forStudent(studentId),
        Get.find<TimetableRepository>().forClass(student.classId),
        directory.teachers(),
        Get.find<NoticeRepository>().all(),
        Get.find<EventRepository>().all(),
        Get.find<ExamRepository>().forClass(student.classId),
      ]);
      final schoolClass = results[0]! as SchoolClass;
      final attendance = results[1]! as List<AttendanceDay>;
      final days = results[2]! as List<TimetableDay>;
      final teachers = results[3]! as List<Teacher>;
      final notices = results[4]! as List<Notice>;
      final events = results[5]! as List<SchoolEvent>;
      final exams = results[6]! as List<Exam>;

      final monthDays = attendance.where((d) => d.date.year == now.year && d.date.month == now.month).toList()
        ..sort((a, b) => a.date.compareTo(b.date));

      final today = dayOn(days, now);

      final upcoming = exams.where((e) => e.status == ExamStatus.upcoming).toList()
        ..sort((a, b) => a.startDate.compareTo(b.startDate));

      final childIds = user?.role == UserRole.parent ? user!.childIds : [studentId];
      final due = <DueItem>[];
      final children = <ChildToday>[];
      num dueTotal = 0;
      final parent = user?.role == UserRole.parent;
      // Every child's fees, homework, day and lessons at once (one after another, Home waited on each call in turn).
      final loaded = await Future.wait(childIds.map((id) async {
        final child = id == studentId ? student : await directory.student(id);
        final r = await Future.wait<Object?>([
          if (id == studentId) Future<Object?>.value(schoolClass) else directory.schoolClass(child.classId),
          // Fees are the family's, and only where the school bills through Tangent: asking otherwise is refused and blanked Home.
          if (parent && SchoolConfig.has('fees')) Get.find<FeeRepository>().forStudent(id) else Future<Object?>.value(),
          Get.find<HomeworkRepository>().forClass(child.classId),
          if (parent) id == studentId ? Future<Object?>.value(attendance) : Get.find<AttendanceRepository>().forStudent(id),
          if (parent) id == studentId ? Future<Object?>.value(days) : Get.find<TimetableRepository>().forClass(child.classId),
        ]);
        return (id: id, child: child, r: r);
      }));
      for (final l in loaded) {
        final id = l.id;
        final child = l.child;
        final childClass = l.r[0]! as SchoolClass;
        final name = parent ? child.name.split(' ').first : null;
        final fees = l.r[1] as FeeAccount?;
        for (final item in fees?.installments ?? const <Installment>[]) {
          final tone = moneyStatus(item);
          // A payment the school is still checking asks nothing of the family.
          if (!item.checking && (tone == MoneyStatus.due || tone == MoneyStatus.overdue)) {
            due.add(DueItem(kind: DueKind.fee, when: item.dueDate, installment: item, childName: name, studentId: id));
            dueTotal += item.due;
          }
        }
        final work = l.r[2]! as List<Homework>;
        for (final hw in work) {
          final mine = hw.forStudent(id);
          final pending = mine == null || mine.status.toDo;
          final days = Formatters.daysUntil(hw.dueOn);
          if (pending && days >= 0 && days <= 7) {
            due.add(DueItem(kind: DueKind.homework, when: hw.dueOn, homework: hw, childName: name));
          }
        }
        if (parent) {
          final childDays = l.r[3]! as List<AttendanceDay>;
          AttendanceStatus? status;
          for (final d in childDays) {
            if (d.date.isSameDay(now)) status = d.status;
          }
          final table = l.r[4]! as List<TimetableDay>;
          final period = periodAt(dayOn(table, now)?.periods ?? const [], nowMinutes(now));
          children.add(ChildToday(student: child, schoolClass: childClass, status: status, period: period, fees: fees));
        }
      }

      final userId = user?.id;
      for (final event in events) {
        final days = Formatters.daysUntil(event.date);
        final replied = event.rsvps.any((r) => r.userId == userId);
        // Only an event that asks for a reply waits on the family.
        final open = event.rsvpBy == null || Formatters.daysUntil(event.rsvpBy!) >= 0;
        if (event.needsRsvp && open && !replied && days >= 0 && days <= 14) {
          due.add(DueItem(kind: DueKind.event, when: event.date, event: event));
        }
      }
      // Overdue fees first, then whatever is soonest.
      due.sort((a, b) {
        if (a.overdue != b.overdue) return a.overdue ? -1 : 1;
        return a.when.compareTo(b.when);
      });

      final dates = <UpcomingItem>[];
      if (user?.role == UserRole.parent) {
        bool soon(DateTime d) => Formatters.daysUntil(d) >= 0 && Formatters.daysUntil(d) <= 21;
        for (final e in events.where((e) => soon(e.date))) {
          final replied = e.rsvps.any((r) => r.userId == userId);
          dates.add(UpcomingItem(
            date: e.date,
            title: e.title,
            sub: eventWhenWhere(e),
            subject: eventSubject(e.category),
            route: AppRoutes.eventDetail.replaceFirst(':id', e.id),
            action: e.needsRsvp && !replied && (e.rsvpBy == null || Formatters.daysUntil(e.rsvpBy!) >= 0) ? 'home.reply' : null,
          ));
        }
        final exam = upcoming.firstOrNull;
        if (exam != null && soon(exam.startDate)) {
          dates.add(UpcomingItem(date: exam.startDate, title: exam.name, sub: 'home.exam_subjects'.trn(exam.subjects.length), subject: 'maths', route: AppRoutes.examTimetable));
        }
        if (SchoolConfig.has('ptm')) {
          try {
            for (final m in await Get.find<SchoolLifeRepository>().meetings()) {
              final d = DateTime.tryParse(m.date);
              if (d == null || !soon(d)) continue;
              dates.add(UpcomingItem(date: d, title: m.title, sub: m.place, subject: 'english', route: AppRoutes.meetings, action: m.canBook ? 'home.book' : null));
            }
          } on Object {
            // shortcut: meetings are a nicety on Home; their own page shows the error.
          }
        }
        dates.sort((a, b) => a.date.compareTo(b.date));
      }

      final day = await _day(studentId, now);

      final sortedNotices = [...notices]
        ..sort((a, b) {
          if (a.pinned != b.pinned) return a.pinned ? -1 : 1;
          return b.date.compareTo(a.date);
        });

      snapshot = HomeSnapshot(
        student: student,
        schoolClass: schoolClass,
        summary: AttendanceSummary.from(monthDays),
        monthDays: monthDays,
        today: today,
        week: days,
        teacherNames: {for (final t in teachers) t.id: t.name},
        due: due,
        nextExam: upcoming.firstOrNull,
        notices: sortedNotices.take(5).toList(),
        children: children,
        dueTotal: dueTotal,
        upcoming: dates.take(3).toList(),
        // Only a family's own children come back; a nicety, so Home loads without it.
        birthdays: user?.role == UserRole.parent || user?.role == UserRole.student
            ? [
                for (final b in await directory.birthdays().catchError((Object _) => <Birthday>[]))
                  if (b.today) b.name.split(' ').first,
              ]
            : const [],
        day: day,
      );
    }, isEmpty: () => snapshot == null);
  }
}
