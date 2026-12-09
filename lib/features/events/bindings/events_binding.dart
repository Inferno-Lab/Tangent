import 'package:get/get.dart';
import 'package:tangent/features/events/controllers/events_controller.dart';

class EventsBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(EventsController.new, fenix: true);
}
