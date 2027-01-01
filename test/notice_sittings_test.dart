import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/data/models/academics.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/features/notices/controllers/notices_controller.dart';
import 'package:tangent/features/notices/screens/notices_view.dart';

import 'support/harness.dart';

Exam _exam(List<ExamPaper> papers) => Exam(
  id: 'e',
  name: 'Half-Yearly',
  classId: 'c',
  startDate: DateTime(2027, 3),
  endDate: DateTime(2027, 3, 12),
  status: ExamStatus.upcoming,
  subjects: const ['maths', 'science'],
  papers: papers,
);

/// The notice's page with [exam], without asking a school.
class _Shown extends NoticeDetailController {
  _Shown(this._about);

  final Exam _about;

  @override
  Future<void> load() async {
    notice = Notice(id: 'n', title: 'Half-yearly exams', body: 'Be on time.', category: 'exams', audience: 'all', pinned: false, date: DateTime(2027, 2), author: 'Office', attachments: const []);
    exam = _about;
    known();
  }
}

/// A notice about an exam lists the days the school set, each with its paper's own time: never a day or a time nobody gave.
void main() {
  tearDown(Get.reset);

  Future<void> open(WidgetTester tester, List<ExamPaper> papers) async {
    Get.put<NoticeDetailController>(_Shown(_exam(papers)));
    await tester.pumpWidget(testApp(home: const NoticeDetailView()));
    await settle(tester);
  }

  testWidgets('a paper alone on its day says its own time', (tester) async {
    await open(tester, [ExamPaper(subject: 'maths', date: DateTime(2027, 3), startsAt: '10:00', endsAt: '12:30')]);
    expect(find.text('10:00–12:30'), findsOneWidget);
    expect(find.text('8:30–11:00'), findsNothing);
  });

  testWidgets('a paper whose time is not set says none', (tester) async {
    await open(tester, [ExamPaper(subject: 'maths', date: DateTime(2027, 3))]);
    expect(find.text('MON'), findsOneWidget);
    expect(find.textContaining('–'), findsNothing);
  });

  testWidgets('papers without a day are on no day', (tester) async {
    await open(tester, const []);
    expect(find.text('Be on time.'), findsOneWidget);
    expect(find.text('MON'), findsNothing);
  });
}
