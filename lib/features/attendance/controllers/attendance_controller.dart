import 'package:get/get.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/loadable.dart';
import 'package:tangent/core/utils/schedule.dart';
import 'package:tangent/core/utils/status.dart';
import 'package:tangent/data/models/academics.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/data/models/student.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/data/repositories/academic_repository.dart';
import 'package:tangent/data/repositories/campus_repository.dart';
import 'package:tangent/data/repositories/directory_repository.dart';
import 'package:tangent/core/utils/clock.dart';

class AttendanceController extends GetxController with Loadable {
  List<AttendanceDay> days = [];
  List<TimetableDay> week = [];
  List<LeaveRequest> leaves = [];
  Student? student;
  AttendanceStanding? standing;
  String? classTeacher;
  final focused = Clock.now().obs;
  final picked = Rxn<DateTime>();

  List<AttendanceDay> get monthDays => days.where((day) {
    return day.date.year == focused.value.year && day.date.month == focused.value.month;
  }).toList()..sort((a, b) => a.date.compareTo(b.date));

  AttendanceSummary get summary => AttendanceSummary.from(monthDays);

  /// The closed days of the month on screen, up to today: what the calendar draws as a holiday (the school sends marks alone).
  int get holidays {
    final f = focused.value;
    final now = Clock.now();
    final past = f.year == now.year && f.month == now.month ? now.day : DateTime(f.year, f.month + 1, 0).day;
    return List.generate(past, (i) => DateTime(f.year, f.month, i + 1)).where((d) => isClosedDay(d) && on(d) == null).length;
  }

  int get streak => attendanceStreak(days);

  /// Back to the month of the first mark: one before it has nothing to say but "0 present", which would be untrue.
  bool get canGoBack => days.any((d) => d.date.isBefore(DateTime(focused.value.year, focused.value.month)));

  bool get canGoForward {
    final now = Clock.now();
    return focused.value.year < now.year || (focused.value.year == now.year && focused.value.month < now.month);
  }

  void shiftMonth(int by) {
    final f = focused.value;
    focused.value = DateTime(f.year, f.month + by);
    picked.value = null;
  }

  AttendanceDay? on(DateTime date) {
    for (final day in days) {
      if (day.date.isSameDay(date)) return day;
    }
    return null;
  }

  /// A leave request that covers [date], if one was sent.
  LeaveRequest? leaveFor(DateTime date) {
    final d = date.dateOnly;
    for (final leave in leaves) {
      if (!d.isBefore(leave.from.dateOnly) && !d.isAfter(leave.to.dateOnly)) return leave;
    }
    return null;
  }

  List<PeriodSlot> classesOn(DateTime date) {
    final key = weekdayKey(date);
    return week
        .where((d) => d.day == key)
        .expand((d) => d.periods)
        .where((p) => p.kind == PeriodKind.klass)
        .toList();
  }

  bool get mayAskExcuse => standing?.canAsk == true && Get.find<AuthService>().role == UserRole.parent;

  Future<void> askExcuse(String reason) async {
    await Get.find<AttendanceRepository>().askExcuse(student!.id, reason);
    await load();
  }

  @override
  Future<void> load() async {
    final id = Get.find<AuthService>().activeStudentId.value;
    if (id == null) {
      await run(() async {}, isEmpty: () => true);
      return;
    }
    await run(() async {
      final directory = Get.find<DirectoryRepository>();
      student = await directory.student(id);
      final results = await Future.wait<Object?>([
        Get.find<AttendanceRepository>().forStudent(id),
        Get.find<TimetableRepository>().forClass(student!.classId),
        Get.find<LeaveRepository>().forStudent(id),
        directory.schoolClass(student!.classId),
      ]);
      days = results[0]! as List<AttendanceDay>;
      week = results[1]! as List<TimetableDay>;
      leaves = results[2]! as List<LeaveRequest>;
      final cls = results[3]! as SchoolClass;
      classTeacher = (await directory.teacherOrNull(cls.classTeacherId))?.name;
      // A school with no year yet has no standing to show: the month's days still do.
      standing = await Get.find<AttendanceRepository>().standing(id).then<AttendanceStanding?>((s) => s).catchError((Object _) => null);
    }, isEmpty: () => days.isEmpty);
  }
}
