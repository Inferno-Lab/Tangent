import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/features/auth/controllers/pin_controller.dart';
import 'package:tangent/features/auth/views/set_pin_view.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/routes/middlewares.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/features/attendance/controllers/attendance_controller.dart';
import 'package:tangent/features/attendance/views/attendance_view.dart';
import 'package:tangent/features/auth/controllers/login_controller.dart';
import 'package:tangent/features/auth/controllers/splash_controller.dart';
import 'package:tangent/features/auth/views/login_view.dart';
import 'package:tangent/features/auth/views/onboarding_view.dart';
import 'package:tangent/features/auth/views/splash_view.dart';
import 'package:tangent/features/chat/controllers/chat_controller.dart';
import 'package:tangent/features/chat/views/chat_list_view.dart';
import 'package:tangent/features/dashboard/controllers/academics_controller.dart';
import 'package:tangent/features/dashboard/controllers/dashboard_controller.dart';
import 'package:tangent/features/events/controllers/events_controller.dart';
import 'package:tangent/features/driver/controllers/driver_controller.dart';
import 'package:tangent/features/events/views/events_view.dart';
import 'package:tangent/features/exams_results/controllers/results_controller.dart';
import 'package:tangent/features/exams_results/views/results_view.dart';
import 'package:tangent/features/exams_results/controllers/exam_timetable_controller.dart';
import 'package:tangent/features/forms/controllers/forms_controller.dart';
import 'package:tangent/features/forms/views/forms_view.dart';
import 'package:tangent/features/school_life/controllers/school_life_controllers.dart';
import 'package:tangent/features/school_life/views/certificates_view.dart';
import 'package:tangent/features/school_life/views/diary_view.dart';
import 'package:tangent/features/school_life/views/gate_pass_view.dart';
import 'package:tangent/features/school_life/views/invite_view.dart';
import 'package:tangent/features/school_life/views/meetings_view.dart';
import 'package:tangent/features/school_life/views/staff_time_view.dart';
import 'package:tangent/features/exams_results/views/exam_timetable_view.dart';
import 'package:tangent/features/teacher_tools/controllers/roster_controller.dart';
import 'package:tangent/features/teacher_tools/views/roster_view.dart';
import 'package:tangent/features/fees/controllers/fees_controller.dart';
import 'package:tangent/features/fees/views/fees_view.dart';
import 'package:tangent/features/gallery/controllers/gallery_controller.dart';
import 'package:tangent/features/gallery/views/gallery_view.dart';
import 'package:tangent/features/homework/controllers/homework_controller.dart';
import 'package:tangent/features/homework/views/homework_scan_view.dart';
import 'package:tangent/features/homework/views/homework_view.dart';
import 'package:tangent/features/leave/controllers/leave_controller.dart';
import 'package:tangent/features/leave/views/leave_view.dart';
import 'package:tangent/features/library/controllers/library_controller.dart';
import 'package:tangent/features/library/views/library_view.dart';
import 'package:tangent/features/notices/controllers/notices_controller.dart';
import 'package:tangent/features/notices/views/notices_view.dart';
import 'package:tangent/features/notifications/controllers/notifications_controller.dart';
import 'package:tangent/features/notifications/views/notifications_view.dart';
import 'package:tangent/features/profile/controllers/profile_controller.dart';
import 'package:tangent/features/search/search_view.dart';
import 'package:tangent/features/dashboard/controllers/around_school_controller.dart';
import 'package:tangent/features/more/controllers/more_controller.dart';
import 'package:tangent/features/profile/views/profile_view.dart';
import 'package:tangent/features/settings/views/design_system_view.dart';
import 'package:tangent/features/settings/views/settings_view.dart';
import 'package:tangent/features/shell/shell_controller.dart';
import 'package:tangent/features/shell/shell_view.dart';
import 'package:tangent/features/teacher_tools/controllers/teacher_controller.dart';
import 'package:tangent/features/teacher_tools/views/teacher_tools_view.dart';
import 'package:tangent/features/timetable/controllers/timetable_controller.dart';
import 'package:tangent/features/timetable/views/timetable_view.dart';
import 'package:tangent/features/transport/controllers/transport_controller.dart';
import 'package:tangent/features/transport/views/transport_view.dart';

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

/// Every page fades in as it settles up into place, and goes back the same way; under Reduce motion, the fade alone.
class _Settle implements CustomTransition {
  const _Settle();

  @override
  Widget buildTransition(BuildContext context, Curve? curve, Alignment? alignment, Animation<double> animation, Animation<double> secondaryAnimation, Widget child) => FadeTransition(
    opacity: animation.drive(CurveTween(curve: kFade)),
    child: SlideTransition(
      position: animation.drive(Tween(begin: Offset(0, context.reduceMotion ? 0 : .03), end: Offset.zero).chain(CurveTween(curve: kEase))),
      child: child,
    ),
  );
}

class AppPages {
  const AppPages._();

  static final pages = <GetPage<dynamic>>[
    GetPage(
      name: AppRoutes.splash,
      page: () => const SplashView(),
      binding: BindingsBuilder<void>(() {
        Get.put<SplashController>(SplashController());
      }),
      customTransition: const _Settle(), transitionDuration: AppMotion.t3,
    ),
    GetPage(name: AppRoutes.onboarding, page: () => const OnboardingView(), binding: BindingsBuilder<void>(() => Get.lazyPut(OnboardingController.new, fenix: true)), customTransition: const _Settle(), transitionDuration: AppMotion.t3),
    GetPage(name: AppRoutes.login, page: () => const LoginView(), binding: BindingsBuilder<void>(() => Get.lazyPut(LoginController.new, fenix: true)), customTransition: const _Settle(), transitionDuration: AppMotion.t3),
    GetPage(name: AppRoutes.setPin, page: () => const SetPinView(), binding: BindingsBuilder<void>(() => Get.lazyPut(PinController.new, fenix: true)), customTransition: const _Settle(), transitionDuration: AppMotion.t3),
    GetPage(name: AppRoutes.shell, page: () => const ShellView(), binding: ShellBinding(), middlewares: [AuthMiddleware()], customTransition: const _Settle(), transitionDuration: AppMotion.t3),
    _page(AppRoutes.attendance, const AttendanceView(), AttendanceController.new),
    _page(AppRoutes.homework, const HomeworkView(), HomeworkController.new),
    GetPage(
      name: AppRoutes.homeworkDetail,
      page: () => const HomeworkDetailView(),
      binding: BindingsBuilder<void>(() {
        Get
          ..lazyPut(HomeworkDetailController.new, fenix: true)
          ..lazyPut(HomeworkController.new, fenix: true);
      }),
      middlewares: [AuthMiddleware()],
      customTransition: const _Settle(),
      transitionDuration: AppMotion.t3,
    ),
    GetPage(name: AppRoutes.homeworkScan, page: () => const HomeworkScanView(), middlewares: [AuthMiddleware()], transition: Transition.downToUp),
    _page(AppRoutes.timetable, const TimetableView(), TimetableController.new),
    _page(AppRoutes.results, const ResultsView(), ResultsController.new),
    _page(AppRoutes.examTimetable, const ExamTimetableView(), ExamTimetableController.new),
    _page(AppRoutes.forms, const FormsView(), FormsController.new),
    _page(AppRoutes.staffMe, const StaffTimeView(), StaffTimeController.new),
    _page(AppRoutes.diary, const DiaryView(), DiaryController.new),
    _page(AppRoutes.teacherDiary, const TeacherDiaryView(), TeacherDiaryController.new),
    _page(AppRoutes.meetings, const MeetingsView(), MeetingsController.new),
    _page(AppRoutes.teacherMeetings, const TeacherMeetingsView(), TeacherMeetingsController.new),
    _page(AppRoutes.gatePass, const GatePassScreen(), GatePassController.new),
    _page(AppRoutes.inviteVisitor, const InviteView(), InviteController.new),
    _page(AppRoutes.certificates, const CertificatesView(), CertificatesController.new),
    _page(AppRoutes.teacherRoster, const RosterView(), RosterController.new),
    _page(AppRoutes.fees, const FeesView(), FeesController.new),
    GetPage(name: AppRoutes.receipt, page: () => const ReceiptView(), middlewares: [AuthMiddleware()], customTransition: const _Settle(), transitionDuration: AppMotion.t3),
    _page(AppRoutes.notices, const NoticesView(), NoticesController.new),
    _page(AppRoutes.noticeDetail, const NoticeDetailView(), NoticeDetailController.new),
    _page(AppRoutes.events, const EventsView(), EventsController.new),
    GetPage(name: AppRoutes.eventDetail, page: () => const EventDetailView(), binding: BindingsBuilder<void>(() => Get.lazyPut(EventsController.new, fenix: true)), middlewares: [AuthMiddleware()], customTransition: const _Settle(), transitionDuration: AppMotion.t3),
    // Chat is a tab, and a page of its own where the school has no chat tab (Home's Message a teacher, the shell's
    // showTab): without this route those taps went nowhere.
    _page(AppRoutes.chat, const ChatListView(), ChatListController.new),
    _page(AppRoutes.chatThread, const ChatThreadView(), ChatThreadController.new),
    _page(AppRoutes.library, const LibraryView(), LibraryController.new),
    _page(AppRoutes.transport, const TransportView(), TransportController.new),
    _page(AppRoutes.gallery, const GalleryView(), GalleryController.new),
    _page(AppRoutes.leave, const LeaveView(), LeaveController.new),
    _page(AppRoutes.leaveApply, const LeaveApplyView(), LeaveApplyController.new),
    GetPage(
      name: AppRoutes.search,
      page: () => const SearchView(),
      binding: BindingsBuilder<void>(() => Get.lazyPut(AppSearchController.new, fenix: true)),
      middlewares: [AuthMiddleware()],
      customTransition: const _Settle(),
      transitionDuration: AppMotion.t3,
    ),
    _page(AppRoutes.notifications, const NotificationsView(), NotificationsController.new),
    _page(AppRoutes.profile, const ProfileView(), ProfileController.new),
    GetPage(name: AppRoutes.settings, page: () => const SettingsView(), middlewares: [AuthMiddleware()], transition: Transition.cupertino, transitionDuration: AppMotion.t3),
    GetPage(name: AppRoutes.about, page: () => const AboutView(), middlewares: [AuthMiddleware()], transition: Transition.cupertino),
    GetPage(name: AppRoutes.help, page: () => const HelpView(), middlewares: [AuthMiddleware(signedOut: true)], transition: Transition.cupertino),
    GetPage(name: AppRoutes.designSystem, page: () => const DesignSystemView(), middlewares: [AuthMiddleware()], customTransition: const _Settle(), transitionDuration: AppMotion.t3),
    _teacher(AppRoutes.teacherAttendance, const MarkAttendanceView(), MarkAttendanceController.new),
    _teacher(AppRoutes.teacherAssign, const AssignHomeworkView(), AssignHomeworkController.new),
    _teacher(AppRoutes.teacherGrade, const GradingView(), GradingController.new),
    _teacher(AppRoutes.teacherMarks, const MarksEntryView(), MarksEntryController.new),
    _teacher(AppRoutes.teacherNotice, const PostNoticeView(), PostNoticeController.new),
  ];

  static GetPage<dynamic> _page<T extends GetxController>(
    String name,
    Widget page,
    InstanceBuilderCallback<T> controller,
  ) {
    return GetPage(
      name: name,
      page: () => page,
      binding: BindingsBuilder<void>(() => Get.lazyPut<T>(controller, fenix: true)),
      middlewares: [AuthMiddleware()],
      customTransition: const _Settle(),
      transitionDuration: AppMotion.t3,
    );
  }

  static GetPage<dynamic> _teacher<T extends GetxController>(
    String name,
    Widget page,
    InstanceBuilderCallback<T> controller,
  ) {
    return GetPage(
      name: name,
      page: () => page,
      binding: BindingsBuilder<void>(() => Get.lazyPut<T>(controller, fenix: true)),
      middlewares: [
        AuthMiddleware(),
        RoleMiddleware([UserRole.teacher]),
      ],
      customTransition: const _Settle(),
      transitionDuration: AppMotion.t3,
    );
  }
}
