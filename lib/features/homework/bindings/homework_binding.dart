import 'package:get/get.dart';
import 'package:tangent/features/homework/controllers/homework_controller.dart';

class HomeworkBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(HomeworkController.new, fenix: true);
}

class HomeworkDetailBinding extends Bindings {
  @override
  void dependencies() {
    Get
      ..lazyPut(HomeworkDetailController.new, fenix: true)
      ..lazyPut(HomeworkController.new, fenix: true);
  }
}
