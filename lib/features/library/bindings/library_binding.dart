import 'package:get/get.dart';
import 'package:tangent/features/library/controllers/library_controller.dart';

class LibraryBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(LibraryController.new, fenix: true);
}
