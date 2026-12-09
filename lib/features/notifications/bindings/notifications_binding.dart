import 'package:get/get.dart';
import 'package:tangent/features/notifications/controllers/notifications_controller.dart';

class NotificationsBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(NotificationsController.new, fenix: true);
}
