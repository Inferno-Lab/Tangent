import 'package:get/get.dart';
import 'package:tangent/features/notices/controllers/notices_controller.dart';

class NoticesBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(NoticesController.new, fenix: true);
}

class NoticeDetailBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(NoticeDetailController.new, fenix: true);
}
