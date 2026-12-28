import 'package:flutter/widgets.dart';
import 'package:get/get.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/widgets/app_icons.dart';
import 'package:tangent/data/models/user.dart';

/// A page about a young child's day: its quick button's key (console → The app), the list of links it belongs in
/// (`learning`, `school` or `classes`), and how its tile looks.
typedef DayPage = ({String key, String place, IconData icon, String title, String route, String colour});

/// The pages of the syllabus, daily report, progress, health, daycare, menu and gate this person may open, once: the quick
/// buttons, the lists of links and More all read them here. A teacher's follow what their role may do.
List<DayPage> dayPages() {
  final auth = Get.find<AuthService>();
  final me = auth.user.value;
  final family = auth.role == UserRole.parent || auth.role == UserRole.student;
  final parent = auth.role == UserRole.parent;
  bool may(String module, String permission) => auth.role == UserRole.teacher && SchoolConfig.has(module) && (me?.can(permission) ?? false);
  return [
    if (family && SchoolConfig.has('syllabus')) (key: 'learning', place: 'learning', icon: AppIcons.syllabus, title: 'menu.learning', route: AppRoutes.learning, colour: 'blue'),
    if (parent && SchoolConfig.has('daily')) (key: 'dailyReport', place: 'learning', icon: AppIcons.daily, title: 'menu.daily', route: AppRoutes.daily, colour: 'amber'),
    if (parent && SchoolConfig.has('progress')) (key: 'progressCard', place: 'learning', icon: AppIcons.progress, title: 'menu.progress', route: AppRoutes.progress, colour: 'green'),
    if (parent && SchoolConfig.has('health')) (key: 'health', place: 'school', icon: AppIcons.health, title: 'menu.health', route: AppRoutes.health, colour: 'pink'),
    if (parent && SchoolConfig.has('daycare')) (key: 'daycare', place: 'school', icon: AppIcons.daycare, title: 'menu.daycare', route: AppRoutes.daycare, colour: 'teal'),
    if (family && SchoolConfig.has('menu')) (key: 'menuToday', place: 'school', icon: AppIcons.menu, title: 'menu.meals', route: AppRoutes.meals, colour: 'orange'),
    if (may('syllabus', 'syllabus.mark')) (key: 'syllabusWeek', place: 'classes', icon: AppIcons.syllabus, title: 'menu.topics', route: AppRoutes.teacherTopics, colour: 'blue'),
    if (may('daily', 'daily.write')) (key: 'fillDaily', place: 'classes', icon: AppIcons.daily, title: 'menu.fill_daily', route: AppRoutes.teacherDaily, colour: 'amber'),
    if (may('progress', 'progress.write')) (key: 'rateProgress', place: 'classes', icon: AppIcons.progress, title: 'menu.rate', route: AppRoutes.teacherProgress, colour: 'green'),
    if (may('health', 'health.read')) (key: 'medicineToday', place: 'classes', icon: AppIcons.health, title: 'menu.health', route: AppRoutes.teacherHealth, colour: 'pink'),
    if (may('daycare', 'daycare.mark')) (key: 'daycareToday', place: 'classes', icon: AppIcons.daycare, title: 'menu.daycare', route: AppRoutes.teacherDaycare, colour: 'teal'),
    if (SchoolConfig.hasFeature('visitors.handover') && may('visitors', 'visitors.handover')) (key: 'handover', place: 'classes', icon: PhosphorIconsRegular.handWaving, title: 'menu.handover', route: AppRoutes.teacherHandover, colour: 'violet'),
  ];
}
