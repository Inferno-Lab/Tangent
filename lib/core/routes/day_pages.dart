import 'package:flutter/widgets.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/routes/page_access.dart';
import 'package:tangent/core/widgets/app_icons.dart';

/// A page about a young child's day: its quick button's key (console → The app), the list of links it belongs in
/// (`learning`, `school` or `classes`), and how its tile looks.
typedef DayPage = ({String key, String place, IconData icon, String title, String route, String colour});

/// The pages of the syllabus, daily report, progress, health, daycare, menu and gate this person may open, once: the quick
/// buttons, the lists of links and More all read them here. A teacher's follow what their role may do.
List<DayPage> dayPages() => [
  for (final DayPage p in const [
    (key: 'learning', place: 'learning', icon: AppIcons.syllabus, title: 'menu.learning', route: AppRoutes.learning, colour: 'blue'),
    (key: 'dailyReport', place: 'learning', icon: AppIcons.daily, title: 'menu.daily', route: AppRoutes.daily, colour: 'amber'),
    (key: 'progressCard', place: 'learning', icon: AppIcons.progress, title: 'menu.progress', route: AppRoutes.progress, colour: 'green'),
    (key: 'health', place: 'school', icon: AppIcons.health, title: 'menu.health', route: AppRoutes.health, colour: 'pink'),
    (key: 'daycare', place: 'school', icon: AppIcons.daycare, title: 'menu.daycare', route: AppRoutes.daycare, colour: 'teal'),
    (key: 'menuToday', place: 'school', icon: AppIcons.menu, title: 'menu.meals', route: AppRoutes.meals, colour: 'orange'),
    (key: 'syllabusWeek', place: 'classes', icon: AppIcons.syllabus, title: 'menu.topics', route: AppRoutes.teacherTopics, colour: 'blue'),
    (key: 'fillDaily', place: 'classes', icon: AppIcons.daily, title: 'menu.fill_daily', route: AppRoutes.teacherDaily, colour: 'amber'),
    (key: 'rateProgress', place: 'classes', icon: AppIcons.progress, title: 'menu.rate', route: AppRoutes.teacherProgress, colour: 'green'),
    (key: 'medicineToday', place: 'classes', icon: AppIcons.health, title: 'menu.health', route: AppRoutes.teacherHealth, colour: 'pink'),
    (key: 'daycareToday', place: 'classes', icon: AppIcons.daycare, title: 'menu.daycare', route: AppRoutes.teacherDaycare, colour: 'teal'),
    (key: 'handover', place: 'classes', icon: PhosphorIconsRegular.handWaving, title: 'menu.handover', route: AppRoutes.teacherHandover, colour: 'violet'),
  ])
    if (mayOpen(p.route)) p,
];
