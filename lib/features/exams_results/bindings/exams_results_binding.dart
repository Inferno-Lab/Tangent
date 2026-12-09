import 'package:get/get.dart';
import 'package:tangent/features/exams_results/controllers/exam_timetable_controller.dart';
import 'package:tangent/features/exams_results/controllers/results_controller.dart';

class ResultsBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(ResultsController.new, fenix: true);
}

class ExamTimetableBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(ExamTimetableController.new, fenix: true);
}
