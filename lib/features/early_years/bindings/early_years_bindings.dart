import 'package:get/get.dart';
import 'package:tangent/features/early_years/controllers/child_controllers.dart';
import 'package:tangent/features/early_years/controllers/class_controllers.dart';

class TopicWeekBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(TopicWeekController.new, fenix: true);
}

class ClassDailyBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(ClassDailyController.new, fenix: true);
}

class ClassProgressBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(ClassProgressController.new, fenix: true);
}

class ClassHealthBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(ClassHealthController.new, fenix: true);
}

class ClassDaycareBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(ClassDaycareController.new, fenix: true);
}

class HandoverBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(HandoverController.new, fenix: true);
}

class ChildLearningBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(ChildLearningController.new, fenix: true);
}

class ChildDailyBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(ChildDailyController.new, fenix: true);
}

class ChildProgressBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(ChildProgressController.new, fenix: true);
}

class ChildHealthBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(ChildHealthController.new, fenix: true);
}

class ChildDaycareBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(ChildDaycareController.new, fenix: true);
}

class SchoolMenuBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(SchoolMenuController.new, fenix: true);
}
