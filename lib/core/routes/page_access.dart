import 'package:get/get.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/data/models/user.dart';

const _anyone = UserRole.values;
const _family = [UserRole.parent, UserRole.student];
const _parent = [UserRole.parent];
const _staff = [UserRole.teacher, UserRole.driver];

/// Every member of staff but the bus crew signs in to the app as a teacher: an accountant too, so a page of teaching also
/// names what their role must let them do.
const _teacher = [UserRole.teacher];

/// Whose each page is: where its address starts, the module or feature it belongs to (null: every school has it), who opens
/// it, and what a role must let them do there (each of these; `a|b` is either). It is what the server checks, so nothing is
/// offered that it would refuse. The first that fits counts.
const _pages = <(String, String?, List<UserRole>, List<String>)>[
  ('/chat', 'chat', _anyone, []),
  ('/library', 'library', _anyone, []),
  ('/transport', 'transport', _family, []),
  ('/gallery', 'gallery', _anyone, []),
  ('/events', 'events', _anyone, []),
  ('/notices', 'notices', _anyone, []),
  ('/timetable', 'timetable', _anyone, []),
  ('/fees', 'fees', _parent, []),
  ('/homework', 'homework', _anyone, []),
  ('/scan/homework', 'homework.onlineSubmission', _family, []),
  ('/results', 'exams.resultsInApp', _family, []),
  ('/exams', 'exams', _family, []),
  ('/attendance', 'attendance', _family, []),
  ('/leave/apply', 'attendance.leave', _parent, []),
  ('/leave', 'attendance.leave', _family, []),
  ('/diary', 'diary', _family, []),
  ('/learning', 'syllabus', _family, []),
  ('/daily', 'daily', _parent, []),
  ('/progress', 'progress', _parent, []),
  ('/health', 'health', _parent, []),
  ('/daycare', 'daycare', _parent, []),
  ('/menu', 'menu', _family, []),
  ('/meetings', 'ptm', _family, []),
  ('/gate-pass', 'visitors', _parent, []),
  ('/certificates', 'certificates', _parent, []),
  ('/options', 'school.options', _parent, []),
  ('/forms', 'school.forms', [UserRole.parent, ..._staff], []),
  ('/visitors', 'visitors.invites', _staff, []),
  ('/staff/me', 'staffAttendance', _staff, []),
  ('/staff/service', 'people.serviceBook', _staff, []),
  ('/staff/payslips', 'payroll.appSlips', _staff, []),
  ('/teacher/attendance', 'attendance.teacherApp', _teacher, ['attendance.mark']),
  ('/teacher/homework', 'homework', _teacher, ['homework.write']),
  ('/teacher/grading', 'homework.grading', _teacher, ['homework.write']),
  ('/teacher/marks', 'exams', _teacher, ['exams.read', 'exams.write']),
  ('/teacher/report', 'exams.reportCards', _teacher, ['exams.write']),
  ('/teacher/notice', 'notices.teacherPosts', _teacher, ['notices.write']),
  ('/teacher/diary', 'diary', _teacher, ['diary.read|diary.write']),
  ('/teacher/meetings', 'ptm', _teacher, []),
  ('/teacher/topics', 'syllabus', _teacher, ['syllabus.mark']),
  ('/teacher/daily', 'daily', _teacher, ['daily.write']),
  ('/teacher/progress', 'progress', _teacher, ['progress.write']),
  ('/teacher/health', 'health', _teacher, ['health.read']),
  ('/teacher/daycare', 'daycare', _teacher, ['daycare.mark']),
  ('/teacher/handover', 'visitors.handover', _teacher, ['visitors.handover']),
  ('/teacher/class', null, _teacher, []),
  ('/teacher/classes', null, _teacher, []),
];

(String, String?, List<UserRole>, List<String>)? _pageAt(String? route) {
  final path = (route ?? '').split('?').first;
  return _pages.firstWhereOrNull((p) => path == p.$1 || path.startsWith('${p.$1}/'));
}

/// Whether the list above says whose the page is.
bool pageListed(String route) => _pageAt(route) != null;

/// The module (or a feature of one) a page belongs to, by its address (null: a page every school has).
String? moduleOfRoute(String? route) => _pageAt(route)?.$2;

/// Whether the school has what the page belongs to (before its setup has loaded, nothing is ruled out).
bool schoolHas(String? route) {
  final module = moduleOfRoute(route);
  return module == null || SchoolConfig.modules.isEmpty || SchoolConfig.has(module) || SchoolConfig.hasFeature(module);
}

/// Whether the signed-in person may open a page. Every tile, button and link asks it before it is shown, and the page itself
/// before it opens.
bool mayOpen(String? route) {
  final page = _pageAt(route);
  if (page == null) return true;
  final auth = Get.find<AuthService>();
  final me = auth.user.value;
  if (!schoolHas(route) || !page.$3.contains(auth.role)) return false;
  return auth.role != UserRole.teacher || page.$4.every((all) => all.split('|').any((p) => me?.can(p) ?? false));
}

/// Opens a page asked for from outside a screen (a notification, a link), or says plainly why it does not.
void openIfMine(String route) => mayOpen(route) ? Get.toNamed<void>(route)?.ignore() : sayNotMine(route);

void sayNotMine(String? route) => ToastHelper.show(schoolHas(route) ? 'common.not_yours' : 'common.not_at_school');
