import 'package:get/get.dart';
import 'package:tangent/features/leave/controllers/leave_controller.dart';

class LeaveBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(LeaveController.new, fenix: true);
}

class LeaveApplyBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(LeaveApplyController.new, fenix: true);
}
