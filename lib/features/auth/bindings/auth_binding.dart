import 'package:get/get.dart';
import 'package:tangent/features/auth/controllers/login_controller.dart';
import 'package:tangent/features/auth/controllers/pin_controller.dart';
import 'package:tangent/features/auth/controllers/splash_controller.dart';

class SplashBinding extends Bindings {
  @override
  void dependencies() => Get.put<SplashController>(SplashController());
}

class OnboardingBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(OnboardingController.new, fenix: true);
}

class LoginBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(LoginController.new, fenix: true);
}

class SetPinBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(PinController.new, fenix: true);
}
