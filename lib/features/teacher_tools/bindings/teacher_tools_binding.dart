import 'package:get/get.dart';
import 'package:tangent/features/teacher_tools/controllers/report_areas_controller.dart';
import 'package:tangent/features/teacher_tools/controllers/roster_controller.dart';
import 'package:tangent/features/teacher_tools/controllers/teacher_controller.dart';

class RosterBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(RosterController.new, fenix: true);
}

class MarkAttendanceBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(MarkAttendanceController.new, fenix: true);
}

class AssignHomeworkBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(AssignHomeworkController.new, fenix: true);
}

class GradingBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(GradingController.new, fenix: true);
}

class MarksEntryBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(MarksEntryController.new, fenix: true);
}

class ReportAreasBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(ReportAreasController.new, fenix: true);
}

class PostNoticeBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(PostNoticeController.new, fenix: true);
}
