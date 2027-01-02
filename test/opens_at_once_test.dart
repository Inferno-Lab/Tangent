@Tags(['school'])
library;

import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/data/datasources/remote_datasource.dart';
import 'package:tangent/data/models/student.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/features/chat/controllers/chat_controller.dart';
import 'package:tangent/features/dashboard/controllers/dashboard_controller.dart';
import 'package:tangent/features/dashboard/widgets/child_switcher.dart';
import 'package:tangent/features/fees/controllers/fees_controller.dart';
import 'package:tangent/features/homework/controllers/homework_controller.dart';
import 'package:tangent/features/notices/controllers/notices_controller.dart';
import 'package:tangent/features/settings/screens/settings_view.dart';
import 'package:tangent/features/teacher_tools/controllers/teacher_controller.dart';
import 'package:tangent/features/timetable/controllers/timetable_controller.dart';

import 'support/harness.dart';

/// The school, out of reach while [down]; [answers] are its words for what the local one keeps switched off (chat).
class _Reach extends RemoteDataSource {
  _Reach(super.client);

  bool down = false;
  final answers = <String, Object>{};

  @override
  Future<dynamic> get(String path, {Map<String, dynamic>? query, String? language}) async {
    if (down) throw const AppException('errors.offline');
    return answers.containsKey(path) ? await answers[path] : await super.get(path, query: query, language: language);
  }

  @override
  Future<dynamic> post(String path, Map<String, dynamic> body, {Map<String, dynamic>? query}) async =>
      answers.containsKey(path) ? await answers[path] : await super.post(path, body, query: query);
}

/// What the app holds already is on the page when it opens; the school's answer only brings it up to date. A page that waited
/// for what it had drew an empty outline first, and one that could not ask showed a dead button.
void main() {
  setUpAll(loadAppFonts);

  late _Reach school;
  setUp(() => bootLive(wrap: (client) => school = _Reach(client)));
  tearDown(Get.reset);

  Future<T> opened<T extends GetxController>(WidgetTester tester, T Function() make, Future<void> Function(T) load) async {
    final c = await put(tester, make);
    await real(tester, () => load(c));
    return c;
  }

  testWidgets('the child’s capsule keeps its place while it asks, goes when nobody answers, and asks again with Home', (tester) async {
    await real(tester, () => signIn(UserRole.parent));
    final home = await opened(tester, DashboardController.new, (c) => c.load());
    school.down = true;
    await tester.pumpWidget(testApp(home: const Scaffold(body: Align(alignment: Alignment.topLeft, child: ChildCapsule()))));
    final place = tester.getRect(find.byType(ChildCapsule));
    expect(place.width, greaterThan(100));
    await settle(tester);
    expect(tester.getSize(find.byType(ChildCapsule)), Size.zero, reason: 'nobody to name');

    school.down = false;
    home.state.refresh();
    await tester.pump();
    expect(tester.getRect(find.byType(ChildCapsule)), place);
    await settle(tester);
    final named = tester.getRect(find.byType(ChildCapsule));
    expect((named.topLeft, named.height), (place.topLeft, place.height));
    expect(find.textContaining(home.snapshot!.children.first.student.name.split(' ').first), findsWidgets);
  });

  testWidgets('fees, the timetable, homework and a notice open with what a parent’s Home holds', (tester) async {
    await tester.pumpWidget(testApp(home: const SizedBox.shrink()));
    await real(tester, () => signIn(UserRole.parent));
    final home = (await opened(tester, DashboardController.new, (c) => c.load())).snapshot!;
    final work = home.due.map((d) => d.homework).nonNulls.first;
    final said = home.notices.first;
    await real(tester, () async {
      final fees = Get.put(FeesController());
      final week = Get.put(TimetableController());
      Get.parameters = {'id': work.id};
      final homework = Get.put(HomeworkDetailController());
      Get.parameters = {'id': said.id};
      final notice = Get.put(NoticeDetailController());
      final there = {
        'fees': !fees.isLoading && fees.account == home.children.firstWhere((c) => c.student.id == childId).fees,
        'the timetable': !week.isLoading && week.days.isNotEmpty,
        'homework': !homework.isLoading && homework.item == work && homework.teacher != null,
        'a notice': !notice.isLoading && notice.notice == said,
      };
      expect([for (final MapEntry(:key, :value) in there.entries) if (!value) key], isEmpty, reason: 'wait for an answer they had');
    });
    await drain(tester);
  });

  testWidgets('a teacher’s timetable opens with the week their Home read', (tester) async {
    await tester.pumpWidget(testApp(home: const SizedBox.shrink()));
    await real(tester, () => signIn(UserRole.teacher));
    await opened(tester, TeacherHomeController.new, (c) => c.load());
    await real(tester, () async {
      final week = Get.put(TimetableController());
      expect((week.isLoading, week.days.isEmpty), (false, false));
    });
    await drain(tester);
  });

  group('a conversation', () {
    const kavita = Teacher(id: 'usr_k', userId: 'usr_k', name: 'Kavita Iyer', subject: 'science', email: '', phone: '', avatarUrl: '', classIds: []);
    Map<String, Object> message(String id, String text) =>
        {'id': id, 'threadId': 'thr_1', 'senderId': 'usr_k', 'text': text, 'files': const <String>[], 'sentAt': '2026-12-0${id.length}T09:00:00.000Z', 'read': false};

    /// A parent whose list holds one conversation with two messages in it, both new to them.
    Future<ChatListController> listed(WidgetTester tester) async {
      await tester.pumpWidget(
        testApp(pages: [for (final path in ['/', '/chat/:id']) GetPage(name: path, page: () => const SizedBox.shrink())]),
      );
      await real(tester, () => signIn(UserRole.parent));
      SchoolConfig.modules.add('chat');
      SchoolConfig.features.add('chat.familyChat');
      final me = Get.find<AuthService>().user.value!.id;
      final said = [message('m', 'The fair is on Friday.'), message('mm', 'Please send the kit.')];
      school.answers
        ..['/users/$me/threads'] = [
          {'id': 'thr_1', 'title': 'Kavita Iyer', 'subtitle': 'Science fair', 'participantIds': [me, 'usr_k'], 'avatarUrl': '', 'online': false},
        ]
        ..['/users/$me/messages'] = said
        ..['/threads/thr_1/messages'] = said
        ..['/threads/thr_1/read'] = Completer<void>().future
        ..['/contacts'] = const <Object>[]
        ..['/threads'] = {'id': 'thr_2'};
      return opened(tester, ChatListController.new, (c) => c.load());
    }

    testWidgets('opens with who it is with and what was said, as the list holds them', (tester) async {
      await listed(tester);
      school.down = true;
      Get.parameters = {'id': 'thr_1'};
      await real(tester, () async {
        final c = Get.put(ChatThreadController());
        expect((c.isLoading, c.thread?.title, c.messages.map((m) => m.text).join(' ')), (false, 'Kavita Iyer', 'The fair is on Friday. Please send the kit.'));
      });
      await drain(tester);
    });

    testWidgets('just started opens with the teacher’s name and nothing said yet', (tester) async {
      final list = await listed(tester);
      await real(tester, () => list.startWith(kavita));
      school.down = true;
      Get.parameters = {'id': 'thr_2'};
      await real(tester, () async {
        final c = Get.put(ChatThreadController());
        expect((c.isLoading, c.thread?.title, c.messages.length), (false, 'Kavita Iyer', 0));
      });
      await drain(tester);
    });

    testWidgets('shows its messages without waiting to be marked as read', (tester) async {
      await listed(tester);
      Get
        ..delete<ChatListController>()
        ..parameters = {'id': 'thr_1'};
      await real(tester, () async {
        final c = Get.put(ChatThreadController());
        await c.load().timeout(const Duration(seconds: 3), onTimeout: () {});
        expect((c.isLoading, c.messages.length), (false, 2));
      });
      await drain(tester);
    });
  });

  testWidgets('Help calls the school, and About says where it is, with no answer from it', (tester) async {
    final called = <String>[];
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('plugins.flutter.io/url_launcher'), (call) async {
      called.add('${(call.arguments as Map)['url']}');
      return true;
    });
    await real(tester, () => signIn(UserRole.parent));
    school.down = true;
    await tester.pumpWidget(testApp(home: const HelpView()));
    await settle(tester);
    await tester.tap(find.text('Call'));
    await settle(tester);
    expect(called, ['tel:${SchoolConfig.schoolPhone}'.replaceAll(' ', '%20')]);

    await tester.pumpWidget(testApp(home: const AboutView()));
    await tester.pump();
    expect(find.text(SchoolConfig.schoolAddress), findsOneWidget);
    await settle(tester);
    expect(find.text(SchoolConfig.schoolAddress), findsOneWidget, reason: 'it did not answer, and the card stays');
  });
}
