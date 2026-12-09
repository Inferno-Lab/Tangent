import 'package:get/get.dart';
import 'package:tangent/features/chat/controllers/chat_controller.dart';
import 'package:tangent/features/dashboard/controllers/academics_controller.dart';
import 'package:tangent/features/dashboard/controllers/around_school_controller.dart';
import 'package:tangent/features/dashboard/controllers/dashboard_controller.dart';
import 'package:tangent/features/driver/controllers/driver_controller.dart';
import 'package:tangent/features/events/controllers/events_controller.dart';
import 'package:tangent/features/fees/controllers/fees_controller.dart';
import 'package:tangent/features/gallery/controllers/gallery_controller.dart';
import 'package:tangent/features/homework/controllers/homework_controller.dart';
import 'package:tangent/features/library/controllers/library_controller.dart';
import 'package:tangent/features/more/controllers/more_controller.dart';
import 'package:tangent/features/notices/controllers/notices_controller.dart';
import 'package:tangent/features/notifications/controllers/notifications_controller.dart';
import 'package:tangent/features/profile/controllers/profile_controller.dart';
import 'package:tangent/features/school_life/controllers/school_life_controllers.dart';
import 'package:tangent/features/shell/controllers/shell_controller.dart';
import 'package:tangent/features/teacher_tools/controllers/teacher_controller.dart';
import 'package:tangent/features/timetable/controllers/timetable_controller.dart';
import 'package:tangent/features/transport/controllers/transport_controller.dart';

class ShellBinding extends Bindings {
  @override
  void dependencies() {
    // Every screen the school may put in a role's tabs (console: The app → what each role sees); lazy, so only opened ones are made.
    Get
      ..lazyPut(ShellController.new, fenix: true)
      ..lazyPut(ChatListController.new, fenix: true)
      // Home's bell reads the unread count; the notifications page shares the same list.
      ..lazyPut(NotificationsController.new, fenix: true)
      ..lazyPut(ProfileController.new, fenix: true)
      ..lazyPut(MoreController.new, fenix: true)
      ..lazyPut(AroundSchoolController.new, fenix: true)
      ..lazyPut(NoticesController.new, fenix: true)
      ..lazyPut(TeacherHomeController.new, fenix: true)
      ..lazyPut(DashboardController.new, fenix: true)
      ..lazyPut(AcademicsController.new, fenix: true)
      ..lazyPut(FeesController.new, fenix: true)
      ..lazyPut(HomeworkController.new, fenix: true)
      ..lazyPut(TimetableController.new, fenix: true)
      ..lazyPut(EventsController.new, fenix: true)
      ..lazyPut(LibraryController.new, fenix: true)
      ..lazyPut(TransportController.new, fenix: true)
      ..lazyPut(GalleryController.new, fenix: true)
      ..lazyPut(DiaryController.new, fenix: true)
      ..lazyPut(StaffTimeController.new, fenix: true)
      ..lazyPut(DriverController.new, fenix: true);
  }
}
