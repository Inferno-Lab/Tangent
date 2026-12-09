import 'package:get/get.dart';
import 'package:tangent/features/attendance/controllers/attendance_controller.dart';

class AttendanceBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(AttendanceController.new, fenix: true);
}
