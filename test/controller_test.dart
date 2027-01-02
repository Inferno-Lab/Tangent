@Tags(['school'])
library;

import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/utils/schedule.dart';
import 'package:tangent/core/utils/status.dart';
import 'package:tangent/core/utils/view_state.dart';
import 'package:tangent/data/datasources/remote_datasource.dart';
import 'package:tangent/data/models/academics.dart';
import 'package:tangent/data/models/driver.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/data/repositories/academic_repository.dart';
import 'package:tangent/data/repositories/auth_repository.dart';
import 'package:tangent/data/repositories/directory_repository.dart';
import 'package:tangent/features/auth/controllers/login_controller.dart';
import 'package:tangent/features/dashboard/controllers/dashboard_controller.dart';
import 'package:tangent/features/driver/controllers/driver_controller.dart';
import 'package:tangent/features/homework/controllers/homework_controller.dart';
import 'package:tangent/features/teacher_tools/controllers/teacher_controller.dart';
import 'package:tangent/features/teacher_tools/screens/mark_attendance_view.dart';

import 'support/harness.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() async {
    await bootLive();
  });

  tearDown(Get.reset);

  testWidgets('the login controller keeps a wrong password out and says why', (tester) async {
    await tester.pumpWidget(
      testApp(
        pages: [
          GetPage<void>(name: AppRoutes.login, page: () => const SizedBox.shrink()),
          GetPage<void>(name: AppRoutes.shell, page: () => const Scaffold(body: Text('shell'))),
        ],
      ),
    );
    final login = await put(tester, () => LoginController());
    login.email.text = person('classTeacher')['email'] as String;
    login.password.text = 'not-the-password';
    await real(tester, login.submit);
    expect(Get.find<AuthService>().user.value, isNull);
    expect(login.useOtp.value, isFalse);
  });

  testWidgets('the code screen sends the code, with the password screen and its form gone', (tester) async {
    await tester.pumpWidget(testApp(home: const SizedBox.shrink()));
    final sent = _CodeSent(Get.find<RemoteDataSource>());
    Get.replace<AuthRepository>(sent);
    final login = await put(tester, () => LoginController());
    login
      ..useOtp.value = true
      ..otp.text = '123456';
    await real(tester, login.submit);
    expect(sent.code, '123456');
  });

  testWidgets('the dashboard loads the child and what the family owes', (tester) async {
    await tester.pumpWidget(testApp(home: const SizedBox.shrink()));
    await real(tester, () => signIn(UserRole.parent));
    final home = await put(tester, () => DashboardController());
    await real(tester, home.load);
    expect(home.state.value, ViewState.success);
    final names = [for (final c in person('parentOfTwo')['children'] as List) (c as Map)['name']];
    expect(names, contains(home.snapshot?.student.name));
  });

  testWidgets('a driver’s Home says trips are off where the school has no live bus, and runs them where it has', (tester) async {
    await tester.pumpWidget(testApp(home: const SizedBox.shrink()));
    await real(tester, () => signIn(UserRole.driver));
    final trips = await put(tester, DriverController.new);
    await real(tester, trips.load);
    expect(trips.state.value, trips.off ? ViewState.empty : isNot(ViewState.error));
    // Every trip says which way it goes, and each child on it rides that way.
    for (final route in trips.routes) {
      expect(route.sessions.map((s) => s.way), everyElement(isIn(['to', 'from'])));
      expect(route.stops.expand((s) => s.riders).map((r) => r.way), everyElement(isIn(['both', 'to', 'from'])));
    }
    expect(const Rider(id: 'x', name: '', className: '', way: 'to').rides('from'), isFalse);
    expect(const Rider(id: 'x', name: '', className: '').rides('from'), isTrue);
  });

  testWidgets('a student’s Home loads their own day, with no family fees to ask for', (tester) async {
    await tester.pumpWidget(testApp(home: const SizedBox.shrink()));
    final me = await real(tester, () => signIn(UserRole.student));
    final home = await put(tester, () => DashboardController());
    await real(tester, home.load);
    expect(home.state.value, ViewState.success);
    expect(home.snapshot?.student.id, me?.studentId);
  });

  testWidgets('a family hands in homework the class teacher set', (tester) async {
    await tester.pumpWidget(testApp(home: const SizedBox.shrink()));
    await real(tester, () => signIn(UserRole.parent));
    final cls = classId;
    final child = childId;
    // The class teacher sets it in the app, for the class the child is in.
    final teacher = await real(tester, () => signIn(UserRole.teacher));
    final subject = (await real(tester, () => Get.find<DirectoryRepository>().teacher(teacher!.id)))!.subject;
    final title = 'Read chapter ${DateTime.now().millisecondsSinceEpoch % 100000}';
    await real(
      tester,
      () => Get.find<HomeworkRepository>().assign(Homework(
        id: '', classId: cls, subject: subject, title: title, description: '', assignedOn: DateTime.now(),
        dueOn: DateTime.now().add(const Duration(days: 3)), teacherId: teacher!.id, maxMarks: 10, attachments: const [], submissions: const [],
      )),
    );
    await real(tester, () => signIn(UserRole.parent));
    final homework = await put(tester, () => HomeworkController());
    await real(tester, homework.load);
    final set = homework.items.firstWhere((h) => h.title == title);
    // Something has to be handed in: a hand-in with no photo and no answer is refused.
    final refused = await real(tester, () async {
      try {
        await Get.find<HomeworkRepository>().submit(homeworkId: set.id, studentId: child, fileName: '');
        return false;
      } on AppException {
        return true;
      }
    });
    expect(refused, isTrue);
    await real(tester, () => Get.find<HomeworkRepository>().submit(homeworkId: set.id, studentId: child, fileName: '', answer: 'Read it; the summary is in my notebook.'));
    await real(tester, homework.load);
    expect(homework.items.firstWhere((item) => item.id == set.id).forStudent(child)?.status, HomeworkStatus.submitted);
  });

  // Their day done, Home opened with the outline of a lesson's card, and everything under it jumped up when none came.
  testWidgets('a teacher’s Home knows from the last time when their lessons of each day end', (tester) async {
    await tester.pumpWidget(testApp(home: const SizedBox.shrink()));
    await real(tester, () => signIn(UserRole.teacher));
    addTearDown(() => Clock.source = DateTime.now);
    final c = TeacherHomeController();
    expect(c.lastLessonEnds, isNull, reason: 'a phone that never read them');
    await real(tester, c.load);
    final mine = [for (final t in c.taught) for (final d in t.timetable) for (final p in d.periods) if (p.teacherId == c.teacher!.id) (d.day, minutesOf(p.end))];
    for (var day = DateTime(2027, 1, 4); day.day < 11; day = DateTime(2027, 1, day.day + 1)) {
      Clock.source = () => day;
      final ends = [for (final (key, end) in mine) if (key == weekdayKey(day)) end];
      expect(TeacherHomeController().lastLessonEnds, ends.isEmpty ? 0 : ends.reduce(math.max), reason: '$day');
    }
  });

  testWidgets('a teacher sets homework for the subjects the school lets them, their own first', (tester) async {
    await tester.pumpWidget(testApp(home: const SizedBox.shrink()));
    final me = await real(tester, () => signIn(UserRole.teacher));
    final classes = (await real(tester, () => Get.find<DirectoryRepository>().classesForTeacher(me!.id)))!;
    // A class they take a subject in but are not the class teacher of: there the school's homework.setBy decides.
    final cls = classes.firstWhere((c) => c.name != person('classTeacher')['class']).id;
    final mine = {
      for (final d in (await real(tester, () => Get.find<TimetableRepository>().forClass(cls)))!)
        for (final p in d.periods)
          if (p.kind == PeriodKind.klass && p.teacherId == me!.teacherId) p.subject,
    };
    Future<AssignHomeworkController> pick() async {
      final c = await put(tester, AssignHomeworkController.new);
      await real(tester, () => c.pickClass(cls));
      return c;
    }

    final any = await pick();
    expect(mine, contains(any.subject.value));
    expect(any.subjects.length, greaterThan(mine.length), reason: 'any teacher of the class sets any of its subjects');
    Future<void> setBy(String who) async {
      final now = Map<String, dynamic>.from((await admin('GET', '/v1/settings')) as Map);
      await admin('PATCH', '/v1/settings', {'expectedVersion': now['version'], 'changes': {'homework.setBy': who}});
    }

    await real(tester, () => setBy('subject'));
    try {
      await Get.delete<AssignHomeworkController>();
      expect((await pick()).subjects.toSet(), mine);
    } finally {
      await real(tester, () => setBy('teachers'));
    }
  });

  testWidgets('the roll call goes through the school’s own marks, and says “late” only where the school marks it', (tester) async {
    Future<void> use(Object marks) async {
      final now = Map<String, dynamic>.from(await admin('GET', '/v1/settings') as Map);
      await admin('PATCH', '/v1/settings', {'expectedVersion': now['version'], 'changes': {'attendance.statuses': marks}});
      await SchoolConfig.load();
    }

    await tester.pumpWidget(testApp(home: const SizedBox.shrink()));
    final me = await real(tester, () => signIn(UserRole.teacher));
    await real(tester, SchoolConfig.load);
    final cls = (await real(tester, () => Get.find<DirectoryRepository>().classesForTeacher(me!.id)))!.firstWhere((c) => c.name == person('classTeacher')['class']).id;
    const was = [
      {'key': 'present', 'name': 'Present', 'meaning': 'present', 'code': 'P'},
      {'key': 'absent', 'name': 'Absent', 'meaning': 'absent', 'code': 'A'},
      {'key': 'late', 'name': 'Late', 'meaning': 'late', 'code': 'L'},
      {'key': 'leave', 'name': 'On leave', 'meaning': 'leave', 'code': 'V'},
    ];
    final roll = await put(tester, () => MarkAttendanceController(classId: cls));
    List<String> taps(String id, int n) => [for (var i = 0; i < n; i++) (roll..cycle(id)).markOf(id).key];
    try {
      await real(tester, roll.load);
      final id = roll.students.firstWhere((s) => !roll.onLeave.contains(s.id)).id;
      roll.marks.clear();
      expect(taps(id, 3), ['absent', 'late', 'present']);
      await real(tester, () => use([
        {'key': 'here', 'name': 'Here', 'meaning': 'present', 'code': 'H'},
        {'key': 'away', 'name': 'Away', 'meaning': 'absent', 'code': 'A'},
      ]));
      expect(SchoolConfig.marksLate, isFalse);
      expect(roll.here, 'here');
      expect(taps(id, 3), ['away', 'here', 'away']);
      await tester.pumpWidget(testApp(home: const MarkAttendanceView()));
      await tester.pump(const Duration(seconds: 1));
      expect(find.text('Away'), findsWidgets);
      expect(find.text('Late'), findsNothing);
    } finally {
      await real(tester, () => use(was));
    }
  });

  testWidgets('a teacher takes the roll and enters marks for the open exam', (tester) async {
    await tester.pumpWidget(testApp(home: const SizedBox.shrink()));
    final me = await real(tester, () => signIn(UserRole.teacher));
    final classes = (await real(tester, () => Get.find<DirectoryRepository>().classesForTeacher(me!.id)))!;
    final cls = classes.firstWhere((c) => c.name == person('classTeacher')['class']).id;
    final attendance = await put(tester, () => MarkAttendanceController(classId: cls));
    await real(tester, attendance.load);
    expect(attendance.students, isNotEmpty);
    final studentId = attendance.students.first.id;
    attendance
      ..cycle(studentId)
      ..allPresent();
    // Only exceptions are kept; "all present" clears them.
    expect(attendance.marks[studentId], isNull);
    expect(attendance.count('present'), attendance.students.length);
    // A roll is saved once, so the teacher reads its figures back first.
    final saved = attendance.submit();
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));
    if (attendance.savedOnce) await tester.tap(find.text('teacher.save_roll'.tr));
    await settle(tester);
    await saved;

    // The exams officer has put the term's next exam in, with the teacher's subject.
    final subject = (await real(tester, () => Get.find<DirectoryRepository>().teacher(me!.id)))!.subject;
    final subjects = List<Map<String, dynamic>>.from((await real(tester, () => admin('GET', '/v1/subjects'))) as List);
    final subjectId = subjects.firstWhere((s) => (s['id'] as String).replaceFirst('sub_', '') == subject)['id'];
    final day = DateTime.now().add(const Duration(days: 12)).toIso8601String().substring(0, 10);
    await real(tester, () => admin('POST', '/v1/exams', {'name': 'Mid-term exams', 'classId': cls, 'startsOn': day, 'endsOn': day, 'subjects': [{'subjectId': subjectId, 'maxMarks': 100}]}, 'examsOfficer'));
    final marks = await put(tester, () => MarksEntryController(classId: cls));
    await real(tester, marks.load);
    expect(marks.subject.value, subject);
    marks.values[studentId] = 91;
    await real<void>(tester, marks.save);
    final draft = await real(tester, () => Get.find<ExamRepository>().marksDraft(cls, subject));
    expect(draft?.marks[studentId], 91);
  });
}

/// Keeps the code the sign-in sent, and answers as a school does to a wrong one.
class _CodeSent extends AuthRepository {
  _CodeSent(super._remote);

  String? code;

  @override
  Future<AppUser> loginWithOtp({required String email, required String otp}) async {
    code = otp;
    throw const AppException('errors.code_expired');
  }
}
