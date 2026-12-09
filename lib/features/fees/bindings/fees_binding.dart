import 'package:get/get.dart';
import 'package:tangent/features/fees/controllers/fees_controller.dart';

class FeesBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(FeesController.new, fenix: true);
}
