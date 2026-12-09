import 'package:get/get.dart';
import 'package:tangent/features/timetable/controllers/timetable_controller.dart';

class TimetableBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(TimetableController.new, fenix: true);
}
