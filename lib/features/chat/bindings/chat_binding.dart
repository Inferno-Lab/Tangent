import 'package:get/get.dart';
import 'package:tangent/features/chat/controllers/chat_controller.dart';

class ChatListBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(ChatListController.new, fenix: true);
}

class ChatThreadBinding extends Bindings {
  @override
  void dependencies() => Get.lazyPut(ChatThreadController.new, fenix: true);
}
