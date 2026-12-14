import 'package:get/get.dart';
import 'package:tangent/features/school_life/controllers/school_life_controllers.dart';

class CertificatesBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(CertificatesController.new, fenix: true);
}

class OptionsBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(OptionsController.new, fenix: true);
}

class DiaryBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(DiaryController.new, fenix: true);
}

class GatePassBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(GatePassController.new, fenix: true);
}

class InviteBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(InviteController.new, fenix: true);
}

class MeetingsBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(MeetingsController.new, fenix: true);
}

class StaffTimeBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(StaffTimeController.new, fenix: true);
}

class ServiceBookBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(ServiceBookController.new, fenix: true);
}

class TeacherDiaryBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(TeacherDiaryController.new, fenix: true);
}

class TeacherMeetingsBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(TeacherMeetingsController.new, fenix: true);
}

class PayslipsBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(PayslipsController.new, fenix: true);
}
