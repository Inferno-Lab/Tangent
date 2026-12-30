// Search offers what the school and the person have, at whichever test school this runs against: no Homework for a driver or a
// school without it, a child by name for their teacher, and a message only to a teacher the server lets them write to.
@Tags(['school'])
library;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/data/repositories/directory_repository.dart';
import 'package:tangent/features/chat/controllers/chat_controller.dart';
import 'package:tangent/features/search/controllers/search_controller.dart';
import 'package:tangent/features/search/screens/search_view.dart';
import 'package:tangent/features/teacher_tools/screens/roster_view.dart' show StudentSheet;

import 'support/harness.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(bootLive);
  tearDown(Get.reset);

  Future<ChatListController> open(WidgetTester tester) async {
    final chat = await put(tester, ChatListController.new);
    await real(tester, chat.load);
    final search = await put(tester, AppSearchController.new);
    await real(tester, () async {
      while (!search.ready.value) {
        await Future<void>.delayed(const Duration(milliseconds: 50));
      }
    });
    await tester.pumpWidget(testApp(home: const SearchView()));
    await settle(tester);
    return chat;
  }

  for (final role in UserRole.values) {
    testWidgets('a ${role.name} is offered only what they can search', skip: !inApp(role), (tester) async {
      await real(tester, () => signIn(role));
      await open(tester);
      final homework = SchoolConfig.has('homework') && role != UserRole.driver;
      expect(find.text('Homework'), homework ? findsOneWidget : findsNothing);
      expect(find.text('Notices'), SchoolConfig.has('notices') ? findsOneWidget : findsNothing);
      expect(find.text('Events'), SchoolConfig.has('events') ? findsOneWidget : findsNothing);
    });
  }

  testWidgets('a teacher finds a child of their classes and opens their record, and cannot message a colleague', (tester) async {
    final me = (await real(tester, () => signIn(UserRole.teacher)))!;
    final child = (await real(tester, () async {
      final directory = Get.find<DirectoryRepository>();
      return (await directory.studentsIn((await directory.classesForTeacher(me.id)).first.id)).first;
    }))!;
    final chat = await open(tester);
    await tester.enterText(find.byType(TextField), child.name);
    await settle(tester);
    await tester.tap(find.byIcon(PhosphorIconsRegular.caretRight).first);
    // In short steps: the record's own time limit runs on the test's clock, which settle() moves by half a minute at a time.
    for (var i = 0; i < 100 && find.byType(StudentSheet).evaluate().isEmpty; i++) {
      await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
      await tester.pump(const Duration(milliseconds: 100));
    }
    expect(find.byType(StudentSheet), findsOneWidget);
    final teachers = (await real(tester, () => Get.find<DirectoryRepository>().teachers()))!;
    expect(teachers.where(chat.mayWriteTo), isEmpty, reason: 'the server lets staff start none from the app');
    await settle(tester);
  });

  testWidgets('a parent is offered a message only to a teacher they may write to', (tester) async {
    await real(tester, () => signIn(UserRole.parent));
    final chat = await open(tester);
    expect(chat.contacts, SchoolConfig.hasFeature('chat.familyChat') ? isNotEmpty : isEmpty);
    final teachers = (await real(tester, () => Get.find<DirectoryRepository>().teachers()))!;
    for (final t in {teachers.where(chat.mayWriteTo).firstOrNull, teachers.where((t) => !chat.mayWriteTo(t)).first}.nonNulls) {
      await tester.enterText(find.byType(TextField), t.name);
      await settle(tester);
      expect(find.byIcon(PhosphorIconsRegular.chatCircle), chat.mayWriteTo(t) ? findsWidgets : findsNothing, reason: t.name);
    }
  });
}
