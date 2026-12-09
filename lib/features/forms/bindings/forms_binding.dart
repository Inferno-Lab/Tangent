import 'package:get/get.dart';
import 'package:tangent/features/forms/controllers/forms_controller.dart';

class FormsBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(FormsController.new, fenix: true);
}
