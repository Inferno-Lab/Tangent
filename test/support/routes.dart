// The routes each app role can reach, for the tests that open them all (screens_smoke_test.dart, tool/crawl_test.dart) and the
// screenshots (tool/shoot_test.dart): one list, so a page that is shot is tested too.
import 'package:get/get.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/routes/day_pages.dart';
import 'package:tangent/core/routes/middlewares.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/data/repositories/academic_repository.dart';
import 'package:tangent/data/repositories/campus_repository.dart';
import 'package:tangent/data/repositories/directory_repository.dart';

import 'harness.dart';

const familyRoutes = [
  AppRoutes.attendance,
  AppRoutes.homework,
  AppRoutes.timetable,
  AppRoutes.results,
  AppRoutes.examTimetable,
  AppRoutes.fees,
  AppRoutes.notices,
  AppRoutes.events,
  AppRoutes.library,
  AppRoutes.transport,
  AppRoutes.gallery,
  AppRoutes.leave,
  AppRoutes.leaveApply,
  AppRoutes.diary,
  AppRoutes.meetings,
  AppRoutes.gatePass,
  AppRoutes.certificates,
  AppRoutes.options,
  AppRoutes.notifications,
  AppRoutes.search,
  AppRoutes.profile,
  AppRoutes.settings,
  AppRoutes.about,
  AppRoutes.help,
  AppRoutes.designSystem,
];

const teacherRoutes = [
  AppRoutes.teacherAssign,
  AppRoutes.teacherGrade,
  AppRoutes.teacherNotice,
  AppRoutes.staffMe,
  AppRoutes.serviceBook,
  AppRoutes.payslips,
  AppRoutes.teacherDiary,
  AppRoutes.teacherMeetings,
  AppRoutes.inviteVisitor,
  AppRoutes.notifications,
  AppRoutes.search,
  AppRoutes.profile,
  AppRoutes.events,
  AppRoutes.gallery,
  AppRoutes.settings,
];

/// A student reads the family's screens, apart from what their family does for them (More's own list).
final studentRoutes = [for (final r in familyRoutes) if (!const [AppRoutes.fees, AppRoutes.leaveApply, AppRoutes.gatePass, AppRoutes.certificates, AppRoutes.options].contains(r)) r];

/// A driver's More: the school's notices, their account and help.
const driverRoutes = [AppRoutes.profile, AppRoutes.notifications, AppRoutes.search, AppRoutes.settings, AppRoutes.about, AppRoutes.help];

/// The routes [role] is offered from its tabs, and the pages of a young child's day this school and role have.
List<String> routesFor(UserRole role) => [
  for (final r in switch (role) { UserRole.teacher => teacherRoutes, UserRole.student => studentRoutes, UserRole.driver => driverRoutes, _ => familyRoutes })
    if (_runs(r)) r,
  for (final p in dayPages()) p.route,
];

bool _runs(String route) {
  final module = moduleOfRoute(route);
  return module == null || SchoolConfig.has(module) || SchoolConfig.hasFeature(module);
}

/// The detail screens of the person's own records, as the app opens them.
Future<List<String>> detailRoutes(UserRole role) async {
  if (role == UserRole.teacher) {
    final me = Get.find<AuthService>().user.value!;
    final classes = await Get.find<DirectoryRepository>().classesForTeacher(me.id);
    return [for (final c in classes.take(1)) ...['/teacher/attendance/${c.id}', if (SchoolConfig.has('exams')) '/teacher/marks/${c.id}']];
  }
  if (role == UserRole.driver) return [];
  final me = Get.find<AuthService>().user.value!;
  final cls = role == UserRole.parent ? classId : (await Get.find<DirectoryRepository>().student(me.studentId!)).classId;
  final homework = await Get.find<HomeworkRepository>().forClass(cls);
  final notices = await Get.find<NoticeRepository>().all();
  final events = await Get.find<EventRepository>().all();
  // Chat may be paused for every school (the console's kill.chat): then there is no conversation to open.
  final threads = <String>[];
  try {
    threads.addAll((await Get.find<ChatRepository>().inbox(Get.find<AuthService>().user.value!.id)).threads.map((t) => t.id));
  } on AppException {
    // Paused: the chat screens say so themselves.
  }
  return [
    for (final h in homework.take(1)) '/homework/${h.id}',
    for (final n in notices.take(1)) '/notices/${n.id}',
    for (final e in events.take(1)) '/events/${e.id}',
    for (final t in threads.take(1)) '/chat/$t',
  ];
}
