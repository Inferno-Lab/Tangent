// The preschool, as its teacher, a family and the van's driver have it in the app. It reads the second test school:
//   SCHOOL=little-lanterns node tools/dataset/app-sessions.mjs && flutter test test/preschool_test.dart --dart-define=TEST_SCHOOL=little-lanterns
@Tags(['school'])
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/config/app_config.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/data/models/driver.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/data/repositories/campus_repository.dart';
import 'package:tangent/data/repositories/directory_repository.dart';
import 'package:tangent/data/repositories/driver_repository.dart';
import 'package:tangent/data/repositories/early_years_repository.dart';
import 'package:tangent/features/auth/controllers/splash_controller.dart';
import 'package:tangent/features/auth/screens/onboarding_view.dart';
import 'package:tangent/features/dashboard/widgets/home_welcome.dart';
import 'package:tangent/features/driver/controllers/driver_controller.dart';
import 'package:tangent/features/teacher_tools/controllers/teacher_controller.dart';
import 'package:tangent/features/teacher_tools/screens/teacher_classes_view.dart';
import 'package:tangent/core/utils/act.dart';
import 'package:tangent/core/utils/app_exception.dart';

import 'support/harness.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('the preschool', skip: testSchool == 'little-lanterns' ? null : 'needs --dart-define=TEST_SCHOOL=little-lanterns', () {
    setUp(bootLive);
    tearDown(Get.reset);

    test('a teacher works with every class, and only the office and the driver have the van', () async {
      final me = await signIn(UserRole.teacher);
      final classes = await Get.find<DirectoryRepository>().classesForTeacher(me.id);
      expect(classes.map((c) => c.label).toSet(), {'Playgroup', 'Nursery', 'LKG', 'UKG'});
      for (final off in ['transport', 'exams', 'timetable', 'library']) {
        expect(SchoolConfig.has(off), isFalse, reason: off);
      }
      await signIn(UserRole.parent);
      expect(SchoolConfig.has('transport'), isFalse);
      await signIn(UserRole.driver);
      expect(SchoolConfig.has('transport'), isTrue);
      expect(SchoolConfig.hasFeature('transport.liveBus'), isTrue);
      expect(await Get.find<DriverRepository>().day(), hasLength(1));
    });

    testWidgets('the first screens are for the people who use the app, and offer only what the school has', (tester) async {
      expect(AppConfig.appRoles, isNot(contains('student')));
      Get.put(OnboardingController());
      await tester.pumpWidget(testApp(home: const OnboardingView()));
      await tester.pump(const Duration(seconds: 2));
      expect(find.text('onboarding.two_title'.tr), findsOneWidget);
      expect(find.text('onboarding.one_title'.tr), findsNothing);
      await real(tester, () => signIn(UserRole.parent));
      expect(firstSteps().map((s) => s.$2), isNot(contains('home.step_chat')));
      await drain(tester);
    });

    testWidgets('a teacher takes the roll of every class from Classes, which offers no marks or homework', (tester) async {
      await real(tester, () => signIn(UserRole.teacher));
      final home = Get.put(TeacherHomeController());
      await real(tester, home.load);
      tester.view.physicalSize = const Size(390 * 3, 2400 * 3);
      addTearDown(tester.view.reset);
      await tester.pumpWidget(testApp(home: const Scaffold(body: TeacherClassesView())));
      await tester.pump(const Duration(seconds: 2));
      expect(find.text('teacher.attendance'.tr), findsNWidgets(home.classes.length));
      expect(find.text('teacher.roster'.tr), findsNWidgets(home.classes.length));
      expect(find.text('teacher.marks'.tr), findsNothing);
      await drain(tester);
    });

    // A driver's first trip asked for the location twice at once; Android answers one, so the page waited for ever for the
    // other and On, Off, Absent and End did nothing.
    test('a driver marks children while the phone still asks for the location, and it asks once', () async {
      await signIn(UserRole.driver);
      var asked = 0;
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('flutter.baseflow.com/geolocator'), (call) {
        if (call.method == 'requestPermission') {
          asked++;
          return Completer<Object?>().future;
        }
        return Future.value(call.method == 'checkPermission' ? 0 : true);
      });
      final c = Get.put(DriverController());
      await c.load();
      await c.start(c.routes.single).timeout(const Duration(seconds: 20));
      final trip = c.routes.single.running!;
      try {
        final stop = c.routes.single.stops.first;
        final rider = stop.riders.first;
        await c.mark(c.routes.single, trip.id, rider, 'boarded', stop.id);
        expect(c.markOf(c.routes.single, trip.id, rider.id), 'boarded');
        expect(asked, 1);
      } finally {
        await c.end(trip.id);
      }
      expect(c.routes.single.running, isNull);
    });

    test('on the way home a stop reads its drop time', () {
      final stop = DriverStop.fromJson(const {'id': 's', 'name': 'Depot', 'pickup': '08:25', 'dropTime': '12:40'});
      expect((stop.timeFor('to'), stop.timeFor('from')), ('08:25', '12:40'));
      expect(DriverStop.fromJson(const {'id': 's', 'name': 'Depot', 'pickup': '08:25', 'dropTime': ''}).timeFor('from'), '', reason: 'a morning time would mislead');
    });

    // On a phone's first sign-in the driver read "No route yet": the page had loaded before the school's list of
    // features came, took the van for switched off, and never looked again.
    test('a page that opened before the school’s setup came loads again when it does', () async {
      await signIn(UserRole.driver);
      SchoolConfig.lay(const {}, 'driver');
      final trips = Get.put(DriverController());
      await trips.load();
      expect(trips.routes, isEmpty);
      await SchoolConfig.load();
      for (var i = 0; i < 100 && trips.routes.isEmpty; i++) {
        await Future<void>.delayed(const Duration(milliseconds: 100));
      }
      expect(trips.routes.single.name, 'Van');
    });

    test('a teacher makes an album for a class, adds to it and says who is in it; families do not see it until it is shared', () async {
      final me = await signIn(UserRole.teacher);
      final gallery = Get.find<GalleryRepository>();
      final cls = (await Get.find<DirectoryRepository>().classesForTeacher(me.id)).firstWhere((c) => c.label == 'LKG');
      // One album however often this runs.
      const title = 'Clay day';
      final id = (await gallery.all()).firstWhereOrNull((a) => a.title == title)?.id ?? await gallery.create(title: title, classId: cls.id);
      final picture = File('${Directory.systemTemp.path}/tangent-clay.png')
        ..writeAsBytesSync(base64Decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='));
      addTearDown(() => picture.deleteSync());
      Future<GalleryAlbum> album() async => (await gallery.all()).firstWhere((a) => a.id == id);
      if (!(await album()).shared) await gallery.add(id, picture.path);
      if ((await album()).shared) await gallery.share(id, shared: false);
      final made = await album();
      expect((made.shared, made.mayAdd, made.mayShare, made.classId), (false, true, true, cls.id));
      final child = (await Get.find<DirectoryRepository>().studentsIn(cls.id)).first;
      await gallery.tag(made.photos.last.id, [child.id]);
      expect((await album()).photos.firstWhere((p) => p.id == made.photos.last.id).tagged, [child.id]);
      for (final p in made.photos.skip(1)) {
        await gallery.remove(p.id);
      }
      await signIn(UserRole.parent);
      expect((await gallery.all()).any((a) => a.id == id), isFalse);
      await signIn(UserRole.teacher);
      await gallery.tag((await album()).photos.first.id, const []);
      await gallery.share(id, shared: true);
      await signIn(UserRole.parent);
      expect((await gallery.all()).any((a) => a.id == id), isTrue);
    });

    test('what a teacher marks and rates reaches the family: topics, the daily report, the progress card', () async {
      final early = Get.find<EarlyYearsRepository>();
      await signIn(UserRole.parent);
      final child = childId, cls = classId;
      await signIn(UserRole.teacher);
      final topic = (await early.topicWeek()).topics.lastWhere((t) => t.classId == cls);
      await early.markTopic(topic.id, classId: cls, state: 'done', note: '', fileIds: const [], photos: const []);
      final today = dayKey(DateTime.now());
      // A day the school is closed has no report to fill.
      final filled = await early.fillDaily(cls, today, [(studentId: child, values: {'mood': 'Happy'}, note: 'Sang for everyone.', fileIds: null)]).then((_) => true, onError: (Object e) => e is AppException ? false : throw e);
      // Already sent today (the dataset sends one, or an earlier run did): what is written since is read all the same.
      if (filled) await early.sendDaily(cls, today).then((_) {}, onError: (Object e) => e is AppException ? null : throw e);
      final page = await early.progressClass(cls);
      expect((page.children.any((c) => c.id == child), page.skills.isNotEmpty, page.levels.length), (true, true, 3));

      await signIn(UserRole.parent);
      expect((await early.learning(child)).topics.map((t) => t.title), contains(topic.title));
      if (filled) expect((await early.daily(child)).days.firstWhere((d) => d.date == today).note, 'Sang for everyone.', reason: 'the day it was written for, whichever day it is at the school');
      final cards = await early.progress(child);
      expect(cards.cards, hasLength(1));
      expect(cards.cards.first.groups.expand((g) => g.skills).every((s) => s.level.isNotEmpty), isTrue);
    });

    test('health, daycare and the gate: a family asks, a teacher sees every class, and only a named adult takes a child', () async {
      final early = Get.find<EarlyYearsRepository>();
      await signIn(UserRole.parent);
      final health = await early.health(childId);
      expect(health.canAsk, isTrue);
      expect(health.medicine.map((m) => m.name), contains('Cough syrup'));
      expect((await early.daycare(childId)).plans, hasLength(2));
      expect((await early.menu()).meals.map((m) => m.name), ['Snack', 'Lunch']);

      await signIn(UserRole.teacher);
      final class0 = await early.classHealth();
      expect(class0.canWrite, isTrue);
      expect(class0.notes.where((n) => n.alert), isNotEmpty);
      final gate = await early.handover();
      expect(gate.map((c) => c.name).toSet(), {'Playgroup', 'Nursery', 'LKG', 'UKG'});
      final waiting = gate.expand((c) => c.children).firstWhere((c) => c.collectedAt == null);
      // Both parents of every child may collect them, without being written down again.
      expect(waiting.people.length, greaterThanOrEqualTo(2));
      await expectLater(early.handOver(studentId: waiting.id, name: 'Someone nobody named'), throwsA(isA<AppException>()));
    });
  });
}
