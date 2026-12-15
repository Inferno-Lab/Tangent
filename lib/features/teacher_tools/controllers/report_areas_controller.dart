import 'package:get/get.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/utils/loadable.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/core/widgets/ui/problems.dart';
import 'package:tangent/data/models/academics.dart';
import 'package:tangent/data/repositories/academic_repository.dart';

/// A class's report card beside the marks: its teacher rates each child's areas, term by term, and writes their remark.
class ReportAreasController extends GetxController with Loadable {
  ReportAreas? view;

  /// The term being rated; null where the school has no terms.
  final term = RxnString();

  /// Bumped when a save brings the class back, so the list shows what was saved.
  final saved = 0.obs;

  String get classId => Get.parameters['classId'] ?? '';

  @override
  Future<void> load() => run(() async {
    view = await Get.find<ExamRepository>().reportAreas(classId);
    final terms = view!.terms;
    if (term.value == null || !terms.any((t) => t.id == term.value)) term.value = terms.isEmpty ? null : terms.last.id;
  }, isEmpty: () => view == null || view!.students.isEmpty);

  /// How many of a child's areas are rated this term.
  int rated(ReportAreasStudent s) => (s.ratings[term.value ?? ''] ?? const {}).values.where((v) => v.isNotEmpty).length;

  /// Saves one child's ratings this term and their remark; false (the problem shown) when the school refuses it.
  Future<bool> save(ReportAreasStudent s, Map<String, String> ratings, String remark) async {
    final now = s.ratings[term.value ?? ''] ?? const {};
    final changed = [
      for (final e in ratings.entries) if ((now[e.key] ?? '') != e.value) (studentId: s.id, area: e.key, value: e.value),
      if (remark != s.remark) (studentId: s.id, area: '', value: remark),
    ];
    if (changed.isEmpty) return true;
    try {
      view = await Get.find<ExamRepository>().rate(classId, termId: term.value, ratings: changed);
      saved.value++;
      ToastHelper.show('report.saved', kind: ToastKind.success);
      return true;
    } on AppException catch (e) {
      showProblem(e);
      return false;
    }
  }
}
