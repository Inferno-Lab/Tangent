import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/features/auth/screens/set_pin_view.dart';
import 'package:tangent/features/attendance/bindings/attendance_binding.dart';
import 'package:tangent/features/auth/bindings/auth_binding.dart';
import 'package:tangent/features/chat/bindings/chat_binding.dart';
import 'package:tangent/features/early_years/bindings/early_years_bindings.dart';
import 'package:tangent/features/early_years/screens/child_daily_view.dart';
import 'package:tangent/features/early_years/screens/child_daycare_view.dart';
import 'package:tangent/features/early_years/screens/child_health_view.dart';
import 'package:tangent/features/early_years/screens/child_learning_view.dart';
import 'package:tangent/features/early_years/screens/child_progress_view.dart';
import 'package:tangent/features/early_years/screens/class_daily_view.dart';
import 'package:tangent/features/early_years/screens/class_daycare_view.dart';
import 'package:tangent/features/early_years/screens/class_health_view.dart';
import 'package:tangent/features/early_years/screens/class_progress_view.dart';
import 'package:tangent/features/early_years/screens/handover_view.dart';
import 'package:tangent/features/early_years/screens/school_menu_view.dart';
import 'package:tangent/features/early_years/screens/topic_week_view.dart';
import 'package:tangent/features/events/bindings/events_binding.dart';
import 'package:tangent/features/exams_results/bindings/exams_results_binding.dart';
import 'package:tangent/features/fees/bindings/fees_binding.dart';
import 'package:tangent/features/forms/bindings/forms_binding.dart';
import 'package:tangent/features/gallery/bindings/gallery_binding.dart';
import 'package:tangent/features/homework/bindings/homework_binding.dart';
import 'package:tangent/features/leave/bindings/leave_binding.dart';
import 'package:tangent/features/library/bindings/library_binding.dart';
import 'package:tangent/features/notices/bindings/notices_binding.dart';
import 'package:tangent/features/notifications/bindings/notifications_binding.dart';
import 'package:tangent/features/profile/bindings/profile_binding.dart';
import 'package:tangent/features/school_life/bindings/school_life_binding.dart';
import 'package:tangent/features/search/bindings/search_binding.dart';
import 'package:tangent/features/shell/bindings/shell_binding.dart';
import 'package:tangent/features/teacher_tools/bindings/teacher_tools_binding.dart';
import 'package:tangent/features/timetable/bindings/timetable_binding.dart';
import 'package:tangent/features/transport/bindings/transport_binding.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/routes/middlewares.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/features/attendance/screens/attendance_view.dart';
import 'package:tangent/features/auth/screens/login_view.dart';
import 'package:tangent/features/auth/screens/onboarding_view.dart';
import 'package:tangent/features/auth/screens/splash_view.dart';
import 'package:tangent/features/chat/screens/chat_list_view.dart';
import 'package:tangent/features/events/screens/events_view.dart';
import 'package:tangent/features/exams_results/screens/results_view.dart';
import 'package:tangent/features/forms/screens/forms_view.dart';
import 'package:tangent/features/school_life/screens/certificates_view.dart';
import 'package:tangent/features/school_life/screens/options_view.dart';
import 'package:tangent/features/school_life/screens/payslips_view.dart';
import 'package:tangent/features/school_life/screens/diary_view.dart';
import 'package:tangent/features/school_life/screens/gate_pass_view.dart';
import 'package:tangent/features/school_life/screens/invite_view.dart';
import 'package:tangent/features/school_life/screens/meetings_view.dart';
import 'package:tangent/features/school_life/screens/service_book_view.dart';
import 'package:tangent/features/school_life/screens/staff_time_view.dart';
import 'package:tangent/features/exams_results/screens/exam_timetable_view.dart';
import 'package:tangent/features/teacher_tools/screens/roster_view.dart';
import 'package:tangent/features/fees/screens/fees_view.dart';
import 'package:tangent/features/gallery/screens/gallery_view.dart';
import 'package:tangent/features/homework/screens/homework_scan_view.dart';
import 'package:tangent/features/homework/screens/homework_view.dart';
import 'package:tangent/features/leave/screens/leave_view.dart';
import 'package:tangent/features/library/screens/library_view.dart';
import 'package:tangent/features/notices/screens/notices_view.dart';
import 'package:tangent/features/notifications/screens/notifications_view.dart';
import 'package:tangent/features/search/screens/search_view.dart';
import 'package:tangent/features/profile/screens/profile_view.dart';
import 'package:tangent/features/settings/screens/design_system_view.dart';
import 'package:tangent/features/settings/screens/settings_view.dart';
import 'package:tangent/features/shell/screens/shell_view.dart';
import 'package:tangent/features/teacher_tools/screens/teacher_tools_view.dart';
import 'package:tangent/features/timetable/screens/timetable_view.dart';
import 'package:tangent/features/transport/screens/transport_view.dart';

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
      binding: SplashBinding(),
      customTransition: const _Settle(), transitionDuration: AppMotion.t3,
    ),
    GetPage(name: AppRoutes.onboarding, page: () => const OnboardingView(), binding: OnboardingBinding(), customTransition: const _Settle(), transitionDuration: AppMotion.t3),
    GetPage(name: AppRoutes.login, page: () => const LoginView(), binding: LoginBinding(), customTransition: const _Settle(), transitionDuration: AppMotion.t3),
    GetPage(name: AppRoutes.setPin, page: () => const SetPinView(), binding: SetPinBinding(), customTransition: const _Settle(), transitionDuration: AppMotion.t3),
    GetPage(name: AppRoutes.shell, page: () => const ShellView(), binding: ShellBinding(), middlewares: [AuthMiddleware()], customTransition: const _Settle(), transitionDuration: AppMotion.t3),
    _page(AppRoutes.attendance, const AttendanceView(), AttendanceBinding()),
    _page(AppRoutes.homework, const HomeworkView(), HomeworkBinding()),
    GetPage(
      name: AppRoutes.homeworkDetail,
      page: () => const HomeworkDetailView(),
      binding: HomeworkDetailBinding(),
      middlewares: [AuthMiddleware()],
      customTransition: const _Settle(),
      transitionDuration: AppMotion.t3,
    ),
    GetPage(name: AppRoutes.homeworkScan, page: () => const HomeworkScanView(), binding: HomeworkBinding(), middlewares: [AuthMiddleware()], transition: Transition.downToUp),
    _page(AppRoutes.timetable, const TimetableView(), TimetableBinding()),
    _page(AppRoutes.results, const ResultsView(), ResultsBinding()),
    _page(AppRoutes.examTimetable, const ExamTimetableView(), ExamTimetableBinding()),
    _page(AppRoutes.forms, const FormsView(), FormsBinding()),
    _page(AppRoutes.staffMe, const StaffTimeView(), StaffTimeBinding()),
    _page(AppRoutes.serviceBook, const ServiceBookView(), ServiceBookBinding()),
    _page(AppRoutes.payslips, const PayslipsView(), PayslipsBinding()),
    _page(AppRoutes.diary, const DiaryView(), DiaryBinding()),
    _page(AppRoutes.teacherDiary, const TeacherDiaryView(), TeacherDiaryBinding()),
    _page(AppRoutes.learning, const ChildLearningView(), ChildLearningBinding()),
    _page(AppRoutes.daily, const ChildDailyView(), ChildDailyBinding()),
    _page(AppRoutes.progress, const ChildProgressView(), ChildProgressBinding()),
    _page(AppRoutes.health, const ChildHealthView(), ChildHealthBinding()),
    _page(AppRoutes.daycare, const ChildDaycareView(), ChildDaycareBinding()),
    _page(AppRoutes.meals, const SchoolMenuView(), SchoolMenuBinding()),
    _page(AppRoutes.meetings, const MeetingsView(), MeetingsBinding()),
    _page(AppRoutes.teacherMeetings, const TeacherMeetingsView(), TeacherMeetingsBinding()),
    _page(AppRoutes.gatePass, const GatePassScreen(), GatePassBinding()),
    _page(AppRoutes.inviteVisitor, const InviteView(), InviteBinding()),
    _page(AppRoutes.certificates, const CertificatesView(), CertificatesBinding()),
    _page(AppRoutes.options, const OptionsView(), OptionsBinding()),
    _page(AppRoutes.teacherRoster, const RosterView(), RosterBinding()),
    _page(AppRoutes.fees, const FeesView(), FeesBinding()),
    GetPage(name: AppRoutes.receipt, page: () => const ReceiptView(), middlewares: [AuthMiddleware()], customTransition: const _Settle(), transitionDuration: AppMotion.t3),
    _page(AppRoutes.notices, const NoticesView(), NoticesBinding()),
    _page(AppRoutes.noticeDetail, const NoticeDetailView(), NoticeDetailBinding()),
    _page(AppRoutes.events, const EventsView(), EventsBinding()),
    GetPage(name: AppRoutes.eventDetail, page: () => const EventDetailView(), binding: EventsBinding(), middlewares: [AuthMiddleware()], customTransition: const _Settle(), transitionDuration: AppMotion.t3),
    // Chat is a tab, and a page of its own where the school has no chat tab (Home's Message a teacher, the shell's
    // showTab): without this route those taps went nowhere.
    _page(AppRoutes.chat, const ChatListView(), ChatListBinding()),
    _page(AppRoutes.chatThread, const ChatThreadView(), ChatThreadBinding()),
    _page(AppRoutes.library, const LibraryView(), LibraryBinding()),
    _page(AppRoutes.transport, const TransportView(), TransportBinding()),
    _page(AppRoutes.gallery, const GalleryView(), GalleryBinding()),
    _page(AppRoutes.leave, const LeaveView(), LeaveBinding()),
    _page(AppRoutes.leaveApply, const LeaveApplyView(), LeaveApplyBinding()),
    GetPage(
      name: AppRoutes.search,
      page: () => const SearchView(),
      binding: SearchBinding(),
      middlewares: [AuthMiddleware()],
      customTransition: const _Settle(),
      transitionDuration: AppMotion.t3,
    ),
    _page(AppRoutes.notifications, const NotificationsView(), NotificationsBinding()),
    _page(AppRoutes.profile, const ProfileView(), ProfileBinding()),
    GetPage(name: AppRoutes.settings, page: () => const SettingsView(), middlewares: [AuthMiddleware()], transition: Transition.cupertino, transitionDuration: AppMotion.t3),
    GetPage(name: AppRoutes.about, page: () => const AboutView(), middlewares: [AuthMiddleware()], transition: Transition.cupertino),
    GetPage(name: AppRoutes.help, page: () => const HelpView(), middlewares: [AuthMiddleware(signedOut: true)], transition: Transition.cupertino),
    GetPage(name: AppRoutes.designSystem, page: () => const DesignSystemView(), middlewares: [AuthMiddleware()], customTransition: const _Settle(), transitionDuration: AppMotion.t3),
    _teacher(AppRoutes.teacherAttendance, const MarkAttendanceView(), MarkAttendanceBinding()),
    _teacher(AppRoutes.teacherAssign, const AssignHomeworkView(), AssignHomeworkBinding()),
    _teacher(AppRoutes.teacherGrade, const GradingView(), GradingBinding()),
    _teacher(AppRoutes.teacherMarks, const MarksEntryView(), MarksEntryBinding()),
    _teacher(AppRoutes.teacherReport, const ReportAreasView(), ReportAreasBinding()),
    _teacher(AppRoutes.teacherNotice, const PostNoticeView(), PostNoticeBinding()),
    _teacher(AppRoutes.teacherTopics, const TopicWeekView(), TopicWeekBinding()),
    _teacher(AppRoutes.teacherDaily, const ClassDailyView(), ClassDailyBinding()),
    _teacher(AppRoutes.teacherProgress, const ClassProgressView(), ClassProgressBinding()),
    _teacher(AppRoutes.teacherHealth, const ClassHealthView(), ClassHealthBinding()),
    _teacher(AppRoutes.teacherDaycare, const ClassDaycareView(), ClassDaycareBinding()),
    _teacher(AppRoutes.teacherHandover, const HandoverView(), HandoverBinding()),
  ];

  static GetPage<dynamic> _page(String name, Widget page, Bindings binding) {
    return GetPage(
      name: name,
      page: () => page,
      binding: binding,
      middlewares: [AuthMiddleware()],
      customTransition: const _Settle(),
      transitionDuration: AppMotion.t3,
    );
  }

  static GetPage<dynamic> _teacher(String name, Widget page, Bindings binding) {
    return GetPage(
      name: name,
      page: () => page,
      binding: binding,
      middlewares: [
        AuthMiddleware(),
        RoleMiddleware([UserRole.teacher]),
      ],
      customTransition: const _Settle(),
      transitionDuration: AppMotion.t3,
    );
  }
}
