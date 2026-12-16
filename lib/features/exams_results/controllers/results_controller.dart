import 'package:get/get.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/loadable.dart';
import 'package:tangent/data/models/academics.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/data/repositories/academic_repository.dart';
import 'package:tangent/data/repositories/directory_repository.dart';

class ResultsController extends GetxController with Loadable {
  final examIndex = 0.obs;

  /// Exams that have a result for this student, newest first.
  List<Exam> exams = [];
  List<ExamResult> results = [];

  /// The results of whole years, as the school sent them.
  List<YearResult> years = [];

  Exam? get exam => exams.isEmpty ? null : exams[examIndex.value.clamp(0, exams.length - 1)];

  ExamResult? resultFor(Exam? e) => e == null ? null : results.where((r) => r.examId == e.id).firstOrNull;

  ExamResult? get result => resultFor(exam);

  Exam? get previousExam {
    final i = examIndex.value + 1;
    return i < exams.length ? exams[i] : null;
  }

  ExamResult? get previous => resultFor(previousExam);

  /// Marks change per subject since the previous exam, biggest moves first.
  List<(SubjectMark, int)> get changes {
    final now = result;
    final before = previous;
    if (now == null || before == null) return const [];
    final out = <(SubjectMark, int)>[];
    for (final mark in now.subjects) {
      final old = before.subjects.where((m) => m.subject == mark.subject).firstOrNull;
      if (old?.marks == null || mark.marks == null) continue;
      // Compare as marks out of the current exam's maximum.
      final delta = (mark.marks! - old!.marks! * mark.maxMarks / old.maxMarks).round();
      out.add((mark, delta));
    }
    out.sort((a, b) => b.$2.abs().compareTo(a.$2.abs()));
    return out;
  }

  /// The subjects of this result a family may still ask to have rechecked: marked, sat, and not asked about yet.
  List<SubjectMark> get recheckable {
    final r = result;
    if (r == null || r.recheckUntil == null || Get.find<AuthService>().role != UserRole.parent) return const [];
    return r.subjects.where((m) => (m.recheck.isEmpty || m.recheck == 'rejected') && !m.absent && (m.marks != null || m.grade.isNotEmpty)).toList();
  }

  /// The subjects whose paper a family may still ask to have marked again, where the school offers it.
  List<SubjectMark> get reevaluable {
    final r = result;
    if (r == null || r.recheckUntil == null || !r.reevaluation || Get.find<AuthService>().role != UserRole.parent) return const [];
    return r.subjects.where((m) => (m.reevaluation.isEmpty || m.reevaluation == 'rejected') && !m.absent && (m.marks != null || m.grade.isNotEmpty)).toList();
  }

  Future<void> askRecheck(String subject, String reason, {bool again = false}) async {
    final r = result!;
    await Get.find<ExamRepository>().askRecheck(examId: r.examId, studentId: r.studentId, subject: subject, reason: reason, again: again);
    await load();
  }

  @override
  Future<void> load() async {
    final id = Get.find<AuthService>().activeStudentId.value;
    if (id == null) {
      await run(() async {}, isEmpty: () => true);
      return;
    }
    await run(() async {
      final student = await Get.find<DirectoryRepository>().student(id);
      final all = await Get.find<ExamRepository>().forClass(student.classId);
      results = await Get.find<ExamRepository>().resultsFor(id);
      years = SchoolConfig.hasFeature('exams.reportCards') ? await Get.find<ExamRepository>().yearsFor(id) : [];
      exams = all.where((e) => results.any((r) => r.examId == e.id)).toList()
        ..sort((a, b) => b.endDate.compareTo(a.endDate));
      if (examIndex.value >= exams.length) examIndex.value = 0;
    }, isEmpty: () => exams.isEmpty && years.isEmpty);
  }
}
