@Tags(['school'])
library;

import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/data/repositories/campus_repository.dart';
import 'package:tangent/features/notifications/controllers/notifications_controller.dart';
import 'package:tangent/features/dashboard/controllers/dashboard_controller.dart';
import 'package:tangent/features/dashboard/screens/dashboard_view.dart';
import 'package:tangent/features/dashboard/widgets/live_strip.dart';
import 'package:tangent/features/dashboard/widgets/parent_home.dart';
import 'package:tangent/features/settings/screens/settings_view.dart';
import 'package:tangent/features/chat/controllers/chat_controller.dart';
import 'package:tangent/features/dashboard/controllers/around_school_controller.dart';
import 'package:tangent/features/more/controllers/more_controller.dart';
import 'package:tangent/features/more/screens/more_view.dart';

import 'support/harness.dart';

/// What the console sets for a school (modules, Home cards, quick buttons, languages) is what a family sees.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() async {
    await bootLive();
    Get.testMode = false;
  });

  tearDown(() {
    SchoolConfig.modules.clear();
    SchoolConfig.home.assignAll(['dayRibbon', 'dueStack', 'attendance', 'nextExam', 'notices', 'events']);
    SchoolConfig.quick.assignAll(['payFees', 'applyLeave', 'messageTeacher', 'timetable']);
    SchoolConfig.languages.assignAll(['en', 'hi', 'gu', 'mr']);
    Get.reset();
  });

  Future<void> home(WidgetTester tester) async {
    // What the test set for the school stands in for what the console sets: signing in reads the school's own setup.
    final quick = [...SchoolConfig.quick], cards = [...SchoolConfig.home], modules = [...SchoolConfig.modules];
    final user = (await real(tester, () => signIn(UserRole.parent)))!;
    SchoolConfig.quick.assignAll(quick);
    SchoolConfig.home.assignAll(cards);
    if (modules.isNotEmpty) SchoolConfig.modules.assignAll(modules);
    await real(tester, () => Get.find<AuthService>().setSession(user.copyWith(avatarUrl: '')));
    final c = await put(tester, DashboardController.new);
    // Home's bell reads the shell's notifications list (ShellBinding registers it in the app).
    await put(tester, NotificationsController.new);
    await real(tester, c.load);
    await tester.pumpWidget(testApp(home: const Scaffold(body: DashboardView())));
    await settle(tester);
  }

  testWidgets('home shows the quick buttons the school chose, in its order (every other page is in More)', (tester) async {
    SchoolConfig.quick.assignAll(['timetable', 'payFees']);
    await home(tester);
    expect(find.text('Apply for leave'), findsNothing);
    final quick = find.byType(QuickTiles);
    Finder inQuick(String t) => find.descendant(of: quick, matching: find.text(t));
    expect(tester.getTopLeft(inQuick('Pay fees')).dx, greaterThan(tester.getTopLeft(inQuick('Timetable')).dx));
    expect(inQuick('Around school'), findsNothing);
  });

  testWidgets('more quick buttons than fit keep Home to one row of four', (tester) async {
    SchoolConfig.quick.assignAll(['payFees', 'applyLeave', 'timetable', 'bookMeeting', 'events']);
    await home(tester);
    final quick = find.byType(QuickTiles);
    final tops = {for (final t in ['Pay fees', 'Apply for leave', 'Timetable', 'Book a meeting']) tester.getTopLeft(find.descendant(of: quick, matching: find.text(t))).dy};
    expect(tops, hasLength(1), reason: 'one row');
    expect(find.descendant(of: quick, matching: find.text('Events')), findsNothing);
  });

  // Two to a row: the odd last one has the whole row, and stood at its left end with the rest of it empty.
  for (final role in [UserRole.parent, UserRole.teacher, UserRole.driver]) {
    testWidgets('in More a button alone in its row is in the middle of it (${role.name})', (tester) async {
      final user = (await real(tester, () => signIn(role)))!;
      await real(tester, () => Get.find<AuthService>().setSession(user.copyWith(avatarUrl: '')));
      await put(tester, NotificationsController.new);
      await put(tester, ChatListController.new);
      await put(tester, AroundSchoolController.new);
      final more = await put(tester, MoreController.new);
      await real(tester, more.glance.load);
      await tester.pumpWidget(testApp(home: const MoreView()));
      await settle(tester);
      final cells = find.byWidgetPredicate((w) => '${w.runtimeType}' == '_Cell', skipOffstage: false);
      final wide = tester.widget<MediaQuery>(find.byType(MediaQuery).first).data.size.width / 2;
      var alone = 0;
      for (final e in cells.evaluate()) {
        final cell = find.byElementPredicate((x) => x == e, skipOffstage: false);
        final row = tester.getRect(cell);
        if (row.width < wide) continue;
        alone++;
        final icon = tester.getRect(find.descendant(of: cell, matching: find.byType(Icon, skipOffstage: false), skipOffstage: false).first);
        // The words themselves, and a count's badge: what holds them may be as wide as the row.
        final says = find.byWidgetPredicate((w) => w is Text || '${w.runtimeType}' == '_Count', skipOffstage: false);
        final end = [
          for (final t in find.descendant(of: cell, matching: says, skipOffstage: false).evaluate())
            tester.getRect(find.byElementPredicate((x) => x == t, skipOffstage: false)).right,
        ].reduce(max);
        expect((icon.left + end) / 2, moreOrLessEquals(row.center.dx, epsilon: 1));
      }
      expect(alone, greaterThan(0), reason: 'Sign out at least');
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pump(const Duration(seconds: 5));
    });
  }

  testWidgets('More lists the pages the dock leaves out, never one the dock has, then You', (tester) async {
    await home(tester);
    SchoolConfig.dock.assignAll(['home', 'timetable', 'fees']);
    await put(tester, ChatListController.new);
    await put(tester, AroundSchoolController.new);
    final more = await put(tester, MoreController.new);
    await real(tester, more.glance.load);
    await tester.pumpWidget(testApp(home: const MoreView()));
    await settle(tester);
    expect(find.text('More'), findsOneWidget);
    expect(find.text('Learning'), findsOneWidget);
    expect(find.text('Homework'), findsOneWidget, reason: 'not in the dock, so in More');
    expect(find.text('Timetable'), findsNothing, reason: 'in the dock, so not repeated');
    await tester.scrollUntilVisible(find.text('Sign out'), 300, scrollable: find.byType(Scrollable).last);
    expect(find.text('Settings'), findsOneWidget);
    // Searching keeps the page's own rows that match, its words marked. (The search reads the school in real time.)
    await real(tester, () async {
      while (!more.search.ready.value) {
        await Future<void>.delayed(const Duration(milliseconds: 100));
      }
    });
    await tester.enterText(find.byType(TextField), 'homew');
    await settle(tester);
    expect(find.text('Pages'), findsOneWidget);
    expect(find.text('Bus'), findsNothing, reason: 'the tiles that do not match are gone');
    // The child's fees are found by their name, under Fees.
    final fees = await real(tester, () => Get.find<FeeRepository>().forStudent(Get.find<AuthService>().activeStudentId.value!));
    final first = fees!.installments.first;
    await tester.enterText(find.byType(TextField), first.title);
    await settle(tester);
    expect(find.text('Fees'), findsOneWidget);
    expect(find.text(first.title), findsWidgets);
    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump(const Duration(seconds: 5));
  });

  testWidgets('the live strip follows the Home cards the console set', (tester) async {
    SchoolConfig.home.assignAll(['dueStack']);
    await home(tester);
    expect(find.byType(LiveStrip), findsNothing);
    expect(find.text('Needs you'), findsOneWidget);
  });

  testWidgets('what needs the parent comes before what is coming up', (tester) async {
    await home(tester);
    expect(find.byType(LiveStrip), findsOneWidget);
    final coming = find.text('Coming up');
    if (coming.evaluate().isNotEmpty) {
      expect(tester.getTopLeft(find.text('Needs you')).dy, lessThan(tester.getTopLeft(coming).dy));
    }
  });

  testWidgets('a module switched off takes its button and what is due from it', (tester) async {
    SchoolConfig.modules.assignAll(['people', 'attendance', 'timetable', 'homework']);
    // The server keeps only buttons of modules the school has.
    SchoolConfig.quick.assignAll(['timetable']);
    await home(tester);
    expect(find.text('Pay fees'), findsNothing);
    expect(find.textContaining('Pay ₹'), findsNothing);
  });

  testWidgets('settings offers only the languages the school offers', (tester) async {
    SchoolConfig.languages.assignAll(['en', 'mr']);
    await tester.pumpWidget(testApp(home: const SettingsView()));
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('मराठी'), findsOneWidget);
    expect(find.text('हिंदी'), findsNothing);
    SchoolConfig.languages.assignAll(['en']);
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('मराठी'), findsNothing);
  });
}
