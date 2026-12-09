import 'package:get/get.dart';
import 'package:tangent/features/transport/controllers/transport_controller.dart';

class TransportBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(TransportController.new, fenix: true);
}
