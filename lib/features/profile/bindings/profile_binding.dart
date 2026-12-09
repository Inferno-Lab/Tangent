import 'package:get/get.dart';
import 'package:tangent/features/profile/controllers/profile_controller.dart';

class ProfileBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(ProfileController.new, fenix: true);
}
