// Renders screens of the running school (test/support/harness.dart) to PNG for visual review. Not part of the normal suite:
//   flutter test test/tool/shoot_test.dart --dart-define=SHOOT_DIR=out --dart-define=SHOOT_ROLE=teacher
// Glass uses its blur fallback here (no GPU shader in tests).
@Tags(['school'])
library;

import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/routes/app_pages.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/routes/day_pages.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/services/storage_service.dart';
import 'package:tangent/core/services/theme_service.dart';
import 'package:tangent/core/theme/app_theme.dart';
import 'package:tangent/core/translations/app_translations.dart';
import 'package:tangent/core/utils/app_locale.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/widgets/ui/controls.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/data/datasources/remote_datasource.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/data/repositories/directory_repository.dart';
import 'package:tangent/features/auth/controllers/splash_controller.dart';
import 'package:tangent/features/auth/widgets/welcome_overlay.dart';
import 'package:tangent/features/dashboard/widgets/child_switcher.dart';
import 'package:tangent/features/early_years/widgets/parts.dart';
import 'package:tangent/features/fees/controllers/fees_controller.dart';
import 'package:tangent/features/shell/controllers/shell_controller.dart';
import 'package:tangent/features/teacher_tools/controllers/report_areas_controller.dart';

import '../support/harness.dart';

const _enabled = String.fromEnvironment('SHOOT_DIR') != '';
const _dir = String.fromEnvironment('SHOOT_DIR', defaultValue: 'build/shots');
const _roleName = String.fromEnvironment('SHOOT_ROLE', defaultValue: 'parent');
const _dark = bool.fromEnvironment('SHOOT_DARK');
const _width = int.fromEnvironment('SHOOT_W', defaultValue: 390);
const _height = int.fromEnvironment('SHOOT_H', defaultValue: 844);
const _lang = String.fromEnvironment('SHOOT_LANG', defaultValue: 'en');
// SHOOT_SCROLL=true: each screen again, scrolled, to see that nothing runs under the status bar.
const _scroll = bool.fromEnvironment('SHOOT_SCROLL');
// SHOOT_AT=14:10: the time of day the screens are shot at, today (a lesson on now looks different from the evening).
const _at = String.fromEnvironment('SHOOT_AT');
// SHOOT_TABS=true: only the tabs, with More searching (the screens a redesign of a tab reaches).
const _tabsOnly = bool.fromEnvironment('SHOOT_TABS');
// SHOOT_DAY=true: Home and the pages of a young child's day (topics, daily report, progress, health, daycare, menu, the gate) with
// their sheets; run it with TEST_SCHOOL=little-lanterns, which has them all.
const _dayOnly = bool.fromEnvironment('SHOOT_DAY');

const _family = [
  AppRoutes.attendance,
  AppRoutes.homework,
  AppRoutes.timetable,
  AppRoutes.results,
  AppRoutes.examTimetable,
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

const _teacher = [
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

// A driver's day is the bus (its Home); the rest is their account.
const _driver = [AppRoutes.notifications, AppRoutes.profile, AppRoutes.settings, AppRoutes.help];

final _key = GlobalKey();

Future<void> _save(WidgetTester tester, String name) async {
  await tester.runAsync(() async {
    final boundary = _key.currentContext!.findRenderObject()! as RenderRepaintBoundary;
    final image = await boundary.toImage(pixelRatio: 1.5);
    final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
    final file = File('$_dir/$name.png')..createSync(recursive: true);
    file.writeAsBytesSync(bytes!.buffer.asUint8List());
  });
}

/// Opens a popup the way a person does (a tap on its button), shoots it, then, when it holds a field, shoots it again with
/// the field focused and a 300 pt keyboard up; then closes it back to [home]. A button it cannot find is printed, never
/// passed over in silence.
Future<void> _popup(WidgetTester tester, String name, Finder open, {required String home, bool type = true}) async {
  if (open.evaluate().isEmpty) {
    // ignore: avoid_print
    print('POPUP MISSING $name: nothing to tap');
    return;
  }
  await tester.ensureVisible(open.first);
  await tester.pump();
  await tester.tap(open.first, warnIfMissed: false);
  await _settle(tester);
  await _save(tester, name);
  final fields = find.byType(EditableText);
  if (type && fields.evaluate().isNotEmpty) {
    await tester.showKeyboard(fields.last);
    await tester.pump();
    tester.view.viewInsets = FakeViewPadding(bottom: 300 * tester.view.devicePixelRatio);
    await _settle(tester);
    await _save(tester, '${name}_keyboard');
    tester.view.resetViewInsets();
    FocusManager.instance.primaryFocus?.unfocus();
    await _settle(tester);
  }
  Get.until((r) => r.settings.name == home || r.isFirst);
  await _settle(tester);
}

/// Every sheet, dialog, picker and confirmation a role can open, from the page that opens it.
Future<void> _popups(WidgetTester tester, UserRole role) async {
  Future<void> on(String route, List<(String, Finder, bool)> steps) async {
    if (route != AppRoutes.shell) {
      Get.toNamed<void>(route)?.ignore();
      await _settle(tester);
    }
    for (final (name, open, type) in steps) {
      await _popup(tester, '${_roleName}_p_$name', open, home: route, type: type);
    }
    if (route != AppRoutes.shell) {
      Get.until((r) => r.settings.name == AppRoutes.shell);
      await _settle(tester);
    }
  }

  Finder text(String key) => find.text(key.tr);
  Finder label(String key) => find.bySemanticsLabel(RegExp(RegExp.escape(key.tr.split('@').first)));
  final open = {for (final p in dayPages()) p.route};
  for (final (route, steps) in [
    (AppRoutes.teacherTopics, [('topic', find.byType(Pressable).last, true)]),
    (AppRoutes.teacherDaily, [('daily_all', text('daily.everyone'), true), ('daily_child', find.byType(ChildRow), true)]),
    (AppRoutes.teacherProgress, [('rate', find.byType(ChildRow), true)]),
    (AppRoutes.teacherHealth, [('give', text('health.give'), false), ('accident', text('health.write_accident'), true)]),
    (AppRoutes.teacherHandover, [('hand_over', text('handover.hand_over'), true)]),
    (AppRoutes.progress, [('answer', text('progress.answer'), true)]),
    (AppRoutes.health, [('tell_school', text('health.tell'), true), ('ask_medicine', text('health.ask_medicine'), true)]),
    (AppRoutes.daycare, [('ask_daycare', text('daycare.ask'), true), ('end_daycare', text('daycare.end'), false)]),
  ]) {
    if (open.contains(route)) await on(route, steps);
  }
  if (_dayOnly) return;
  final shell = Get.find<ShellController>();
  // Toasts: a short one, a long one, an error after a success (the error waits its turn).
  ToastHelper.show('fees.payment_done', kind: ToastKind.success);
  await _settle(tester);
  await _save(tester, '${_roleName}_p_toast');
  ToastHelper.show('errors.network', kind: ToastKind.error, body: 'errors.generic');
  await _settle(tester);
  await _save(tester, '${_roleName}_p_toast_error');
  ToastHelper.clear();
  await _settle(tester);
  if (role == UserRole.teacher) {
    shell.go(0);
    await _settle(tester);
    await on(AppRoutes.shell, [('requests', text('teacher.requests_one'), false)]);
    await on(AppRoutes.staffMe, [('staff_leave', text('staff.ask_for_leave'), true)]);
    await on(AppRoutes.teacherDiary, [('diary_write', text('diary.write'), true)]);
    await on(AppRoutes.inviteVisitor, [('invite', text('visitors.invite'), true)]);
    await on(AppRoutes.teacherNotice, [('notice_keyboard', find.byType(EditableText), true)]);
    await on(AppRoutes.teacherAssign, [('assign_keyboard', find.byType(EditableText), true)]);
    await on(AppRoutes.teacherGrade, [('grade_keyboard', find.byType(EditableText), true)]);
    await on(AppRoutes.profile, [
      ('password', text('auth.change_password'), true),
      ('contact', text('account.phone_email'), true),
      ('devices', text('account.devices'), false),
      ('privacy', text('privacy.title'), false),
      ('sign_out', text('common.logout'), false),
    ]);
  } else if (role == UserRole.driver) {
    await on(AppRoutes.profile, [
      ('password', text('auth.change_password'), true),
      ('contact', text('account.phone_email'), true),
      ('devices', text('account.devices'), false),
      ('privacy', text('privacy.title'), false),
      ('sign_out', text('common.logout'), false),
    ]);
  } else {
    shell.go(0);
    await _settle(tester);
    // A student is one child: there is no one to switch to.
    if (role == UserRole.parent) await on(AppRoutes.shell, [('child_switcher', find.byType(ChildCapsule), false)]);
    await on(AppRoutes.gatePass, [('gate_pass', text('gate.leave_early'), true), ('pickup_person', text('gate.add_person'), true)]);
    await on(AppRoutes.certificates, [('certificate', text('certificates.ask'), true)]);
    // Offered only while the school takes rechecks (exams.recheckDays) on results just out.
    if (role == UserRole.parent) await on(AppRoutes.results, [('recheck', text('results.ask_recheck'), true), ('reevaluation', text('results.ask_reevaluation'), true)]);
    await on(AppRoutes.leaveApply, [('leave_note', find.byType(EditableText), true)]);
    await on(AppRoutes.events, [('month', label('events.month'), false)]);
    await on(AppRoutes.fees, [('pay', find.textContaining(RegExp('^Pay ')), false)]);
    await on(AppRoutes.attendance, [('explain', text('attendance.explain'), true)]);
    await on(AppRoutes.profile, [
      // Where the school takes corrections from families (people.corrections).
      if (role == UserRole.parent) ('correction', text('correct.ask'), true),
      ('contact', text('account.phone_email'), true),
      ('devices', text('account.devices'), false),
      ('privacy', text('privacy.title'), false),
      ('sign_out', text('common.logout'), false),
    ]);
  }
}

/// With SHOOT_SCROLL, the screen again after a long swipe up from its middle.
Future<void> _scrolled(WidgetTester tester, String name) async {
  if (!_scroll) return;
  await tester.dragFrom(const Offset(_width / 2, _height * .7), const Offset(0, -480));
  await _settle(tester);
  await _save(tester, name);
  // Back to the top: what comes next finds the screen as it opened (More's search box leaves a lazy list scrolled past it).
  await tester.dragFrom(const Offset(_width / 2, _height * .3), const Offset(0, 480));
  await _settle(tester);
}

/// Lets the screen's calls to the school come back (real time) and draws its frames (the test's time).
Future<void> _settle(WidgetTester tester) async {
  for (var i = 0; i < 14; i++) {
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 40)));
    await tester.pump(const Duration(milliseconds: 120));
  }
  // A screen that loads from several calls (a teacher's Home reads every class) is shot once it has loaded, not while its
  // skeleton still shows: up to about 20 s more.
  for (var i = 0; i < 100 && find.byType(Sweep).evaluate().isNotEmpty; i++) {
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 80)));
    await tester.pump(const Duration(milliseconds: 120));
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(loadAppFonts);

  testWidgets('shoot $_roleName', skip: !_enabled, (tester) async {
    final guest = _roleName == 'guest';
    final role = guest ? UserRole.parent : UserRole.values.byName(_roleName);
    await bootLive();
    Get.testMode = false;
    tester.view.physicalSize = Size(_width * 1.5, _height * 1.5);
    tester.view.devicePixelRatio = 1.5;
    // A phone's status bar, as the screens meet it on a device.
    tester.view.padding = const FakeViewPadding(top: 47 * 1.5);
    addTearDown(tester.view.reset);
    if (_at.isNotEmpty) {
      final [h, m] = _at.split(':').map(int.parse).toList();
      final d = DateTime.now();
      Clock.source = () => DateTime(d.year, d.month, d.day, h, m);
      addTearDown(() => Clock.source = DateTime.now);
    }
    if (!guest) await real(tester, () => signIn(role));
    // Home itself, not the one-time welcome or the privacy notice over it (the notice is shot from Profile).
    if (!guest) await real(tester, markWelcomeSeen);
    if (_lang != 'en') {
      await real(tester, () async {
        Get.find<ThemeService>().locale.value = const Locale(_lang);
        AppLocale.apply(_lang);
        await Get.find<StorageService>().write(StorageKeys.locale, _lang);
        final pack = Map<String, dynamic>.from(await Get.find<RemoteDataSource>().get('/v1/i18n/app/$_lang') as Map);
        Get.addTranslations({_lang: pack.map((k, v) => MapEntry(k, '$v'))});
        await SchoolConfig.load();
      });
    }
    if (!guest && role == UserRole.parent) await real(tester, () => Get.find<RemoteDataSource>().post('/v1/f/consent', <String, dynamic>{}));

    await tester.pumpWidget(
      RepaintBoundary(
        key: _key,
        child: GetMaterialApp(
          debugShowCheckedModeBanner: false,
          translations: AppTranslations(),
          locale: const Locale(_lang),
          fallbackLocale: const Locale('en'),
          theme: AppTheme.resolve(mode: _dark ? AppThemeMode.amoled : AppThemeMode.light, platformBrightness: Brightness.light),
          initialRoute: guest ? AppRoutes.login : AppRoutes.shell,
          getPages: AppPages.pages,
          builder: (context, child) => ToastHost(child: child ?? const SizedBox.shrink()),
        ),
      ),
    );
    await _settle(tester);
    await _save(tester, '${_roleName}_tab0');
    if (!guest) await _scrolled(tester, '${_roleName}_tab0_scrolled');
    if (guest) {
      // The first-run steps, one by one (each plays its drawing as it arrives).
      Get.offAllNamed<void>(AppRoutes.onboarding)?.ignore();
      await _settle(tester);
      for (var p = 0; p < Get.find<OnboardingController>().steps.length; p++) {
        if (p > 0) {
          await tester.drag(find.byType(PageView), const Offset(-_width * 1.0, 0));
          await _settle(tester);
        }
        await tester.pump(const Duration(seconds: 3));
        await _save(tester, 'guest_onboard$p');
      }
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pump(const Duration(seconds: 10));
      return;
    }
    final tabs = Get.find<ShellController>().tabs.length;
    for (var tab = 1; tab < tabs && !_dayOnly; tab++) {
      Get.find<ShellController>().go(tab);
      await _settle(tester);
      await _save(tester, '${_roleName}_tab$tab');
      await _scrolled(tester, '${_roleName}_tab${tab}_scrolled');
    }
    // More (the last tab) searching, as the board MoreSearch.html: a word that finds a page, a notice and a chat.
    if (!_dayOnly) {
      await tester.enterText(find.byType(TextField).last, 'bus');
      await _settle(tester);
      await _save(tester, '${_roleName}_more_search');
      await tester.enterText(find.byType(TextField).last, '');
      FocusManager.instance.primaryFocus?.unfocus();
      await _settle(tester);
    }
    if (_tabsOnly) {
      // Fees as its three boards: the Paid tab, then (a parent of two) the other child, who has a fee gone late.
      final shell = Get.find<ShellController>();
      if (shell.tabs.contains('fees')) {
        shell.go(shell.tabs.indexOf('fees'));
        await _settle(tester);
        await tester.tap(find.textContaining('fees.paid'.tr).first);
        await _settle(tester);
        await _save(tester, '${_roleName}_fees_paid');
        await tester.tap(find.textContaining('fees.to_pay'.tr).first);
        await _settle(tester);
        final auth = Get.find<AuthService>();
        final kids = auth.user.value?.childIds ?? const <String>[];
        if (kids.length > 1) {
          await real(tester, () => auth.switchChild(kids.firstWhere((k) => k != auth.activeStudentId.value)));
          // The reload the switch starts runs in the test's fake time; this one waits for the server.
          await real(tester, Get.find<FeesController>().load);
          await _settle(tester);
          await _save(tester, '${_roleName}_fees_child2');
          await _scrolled(tester, '${_roleName}_fees_child2_scrolled');
        }
      }
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pump(const Duration(seconds: 30));
      return;
    }
    var i = 0;
    for (final route in [if (!_dayOnly) ...(role == UserRole.teacher ? _teacher : role == UserRole.driver ? _driver : _family), for (final p in dayPages()) p.route]) {
      Get.toNamed<void>(route)?.ignore();
      await _settle(tester);
      final name = '${_roleName}_r${(i++).toString().padLeft(2, '0')}_${route.replaceAll(RegExp('[^a-z0-9]+'), '_')}';
      await _save(tester, name);
      await _scrolled(tester, '${name}_scrolled');
      Get.back<void>();
      await _settle(tester);
    }
    // Marks entry opens for one of the teacher's classes, so it needs the class from the school.
    final teacherId = role == UserRole.teacher ? Get.find<AuthService>().user.value?.teacherId : null;
    final mine = teacherId == null || _dayOnly ? null : await real(tester, () => Get.find<DirectoryRepository>().classesForTeacher(teacherId));
    if (mine != null && mine.isNotEmpty) {
      Get.toNamed<void>(AppRoutes.teacherMarks.replaceFirst(':classId', mine.first.id))?.ignore();
      await _settle(tester);
      await _save(tester, '${_roleName}_r${(i++).toString().padLeft(2, '0')}_teacher_marks');
      Get.back<void>();
      await _settle(tester);
      // The report beside the marks, and one child's ratings and remark (exams.reportCards).
      Get.toNamed<void>(AppRoutes.teacherReport.replaceFirst(':classId', mine.first.id))?.ignore();
      await _settle(tester);
      await _save(tester, '${_roleName}_r${(i++).toString().padLeft(2, '0')}_teacher_report');
      final first = Get.isRegistered<ReportAreasController>() ? Get.find<ReportAreasController>().view?.students.firstOrNull?.name : null;
      if (const bool.fromEnvironment('SHOOT_POPUPS') && first != null && find.text(first).evaluate().isNotEmpty) {
        await tester.tap(find.text(first).first);
        await _settle(tester);
        await _save(tester, '${_roleName}_popup_report_rate');
        Get.back<void>();
        await _settle(tester);
      }
      Get.back<void>();
      await _settle(tester);
    }
    if (const bool.fromEnvironment('SHOOT_POPUPS')) await _popups(tester, role);
    // Let screens' delayed work (toasts, autosave) finish, so the run ends without pending timers.
    await tester.pumpWidget(const SizedBox.shrink());
    await drain(tester);
  });
}
