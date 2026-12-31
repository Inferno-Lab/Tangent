import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/dock.dart';
import 'package:tangent/core/widgets/glass.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/core/widgets/lazy_stack.dart';
import 'package:tangent/features/auth/widgets/welcome_overlay.dart';
import 'package:tangent/features/chat/controllers/chat_controller.dart';
import 'package:tangent/features/chat/screens/chat_list_view.dart';
import 'package:tangent/features/dashboard/screens/academics_view.dart';
import 'package:tangent/features/dashboard/screens/dashboard_view.dart';
import 'package:tangent/features/driver/screens/driver_view.dart';
import 'package:tangent/features/events/screens/events_view.dart';
import 'package:tangent/features/fees/screens/fees_view.dart';
import 'package:tangent/features/gallery/screens/gallery_view.dart';
import 'package:tangent/features/homework/screens/homework_view.dart';
import 'package:tangent/features/library/screens/library_view.dart';
import 'package:tangent/features/notices/screens/notices_view.dart';
import 'package:tangent/features/more/screens/more_view.dart';
import 'package:tangent/features/school_life/screens/diary_view.dart';
import 'package:tangent/features/shell/controllers/shell_controller.dart';
import 'package:tangent/features/teacher_tools/screens/teacher_classes_view.dart';
import 'package:tangent/features/teacher_tools/screens/teacher_home_view.dart';
import 'package:tangent/features/timetable/screens/timetable_view.dart';
import 'package:tangent/features/transport/screens/transport_view.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';

/// The rail's column on a tablet: its 20px gap and its 76px width.
const _railRoom = 96.0;

void _account() => unawaited(Get.toNamed<void>(AppRoutes.profile));

class ShellView extends StatefulWidget {
  const ShellView({super.key});

  @override
  State<ShellView> createState() => _ShellViewState();
}

class _ShellViewState extends State<ShellView> {
  late var _welcome = welcomePending();

  @override
  Widget build(BuildContext context) {
    final controller = Get.find<ShellController>();
    final chat = Get.find<ChatListController>();
    return Obx(() {
      final unread = chat.unread.value;
      final tabs = _tabsFor(controller.isTeacher, driver: controller.isDriver);
      // Each role gets the tabs Tangent set for it at this school (console → The app → What each role sees), More always last:
      // every page the dock leaves out, settings and help. The person's account is the button beside the dock.
      final keys = [...SchoolConfig.dock.where((k) => k != 'more' && tabs.containsKey(k)), 'more'];
      controller.tabs = keys;
      final items = [
        for (final k in keys)
          // Unread messages show where they are read: on Chat, or on More where the dock has no Chat.
          if (k == (keys.contains('chat') ? 'chat' : 'more'))
            DockItem(icon: tabs[k]!.$1.icon, activeIcon: tabs[k]!.$1.activeIcon, label: tabs[k]!.$1.label, badge: unread)
          else
            tabs[k]!.$1,
      ];
      final pages = [for (final k in keys) tabs[k]!.$2];
      final index = controller.index.value.clamp(0, pages.length - 1);
      final wide = context.isWide;
      // The rail takes its own column: every page lays out in what is left of the window, so none reaches under the rail.
      final room = wide && !_welcome ? _railRoom : 0.0;
      final screen = MediaQuery.of(context);
      return PopScope(
        canPop: false,
        onPopInvokedWithResult: (didPop, _) {
          if (!didPop) unawaited(controller.onBack());
        },
        child: Scaffold(
          backgroundColor: context.app.chalk,
          body: Stack(
            children: [
              // On a phone the dock has its own strip at the foot of the screen, so the pages end above it and nothing scrolls
              // underneath it (a floating dock let the page show through the gap below it); the strip keeps the safe area.
              Positioned.fill(
                child: Column(
                  children: [
                    Expanded(
                      child: wide || _welcome
                          ? Padding(
                              padding: EdgeInsets.only(left: room),
                              child: MediaQuery(
                                data: screen.copyWith(size: Size(screen.size.width - room, screen.size.height)),
                                child: LazyIndexedStack(index: index, children: pages),
                              ),
                            )
                          : MediaQuery.removePadding(context: context, removeBottom: true, child: LazyIndexedStack(index: index, children: pages)),
                    ),
                    if (!wide && !_welcome)
                      ColoredBox(
                        color: context.app.chalk,
                        child: Padding(
                          padding: EdgeInsets.fromLTRB(12, 8, 12, 12 + MediaQuery.paddingOf(context).bottom),
                          child: Center(
                            child: ConstrainedBox(
                              constraints: const BoxConstraints(maxWidth: 532),
                              child: Row(
                                children: [
                                  Expanded(child: GlassDock(items: items, index: index, onChanged: controller.go)),
                                  const SizedBox(width: 10),
                                  const GlassAccountButton(onTap: _account),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              if (!_welcome && wide)
                Positioned(
                  left: 20,
                  top: 0,
                  bottom: 0,
                  child: Center(
                    // A phone on its side is wide and short: the column shrinks to fit rather than run off the screen.
                    child: FittedBox(
                      fit: BoxFit.scaleDown,
                      child: Column(
                        children: [
                          GlassRail(items: items, index: index, onChanged: controller.go),
                          const SizedBox(height: 12),
                          const GlassAccountButton(onTap: _account, size: 64, named: false),
                        ],
                      ),
                    ),
                  ),
                ),
              // The school could not be reached: the saved setup shows, and a plain line says so with a way to try again.
              if (!_welcome)
                Positioned(
                  left: 16,
                  right: 16,
                  bottom: 92 + MediaQuery.paddingOf(context).bottom,
                  child: Obx(
                    () => !SchoolConfig.stale.value
                        ? const SizedBox.shrink()
                        : Center(
                            child: ConstrainedBox(
                              constraints: const BoxConstraints(maxWidth: 460),
                              child: Glass(
                                radius: 999,
                                padding: const EdgeInsets.fromLTRB(16, 8, 8, 8),
                                child: Row(
                                  children: [
                                    Expanded(child: Text('common.config_stale'.tr, style: context.type.cap, maxLines: 2, overflow: TextOverflow.ellipsis)),
                                    const SizedBox(width: 8),
                                    Btn('common.retry', kind: BtnKind.quiet, action: () => SchoolConfig.load()),
                                  ],
                                ),
                              ),
                            ),
                          ),
                  ),
                ),
              if (_welcome)
                Positioned.fill(
                  child: WelcomeOverlay(
                    onFinished: () {
                      if (mounted) setState(() => _welcome = false);
                    },
                  ),
                ),
            ],
          ),
        ),
      );
    });
  }
}

/// Every tab the console can put in a role's dock (config-engine APP_CATALOG.dock), keyed as there; More is always last.
Map<String, (DockItem, Widget)> _tabsFor(bool teacher, {bool driver = false}) => {
  'home': (
    const DockItem(icon: PhosphorIconsRegular.house, activeIcon: PhosphorIconsBold.house, label: 'nav.home'),
    // The map; without a Trips tab of their own the driver still starts and ends the trips here.
    driver ? DriverView(map: SchoolConfig.dock.contains('trips')) : teacher ? const TeacherHomeView() : const DashboardView(),
  ),
  'trips': (const DockItem(icon: PhosphorIconsRegular.steeringWheel, activeIcon: PhosphorIconsBold.steeringWheel, label: 'nav.trips'), const DriverView()),
  'academics': (
    const DockItem(icon: PhosphorIconsRegular.bookOpen, activeIcon: PhosphorIconsBold.bookOpen, label: 'nav.academics'),
    const AcademicsView(),
  ),
  'classes': (
    const DockItem(icon: PhosphorIconsRegular.chalkboardTeacher, activeIcon: PhosphorIconsBold.chalkboardTeacher, label: 'nav.classes'),
    const TeacherClassesView(),
  ),
  'homework': (const DockItem(icon: PhosphorIconsRegular.notebook, activeIcon: PhosphorIconsBold.notebook, label: 'nav.homework'), const HomeworkView()),
  'timetable': (const DockItem(icon: PhosphorIconsRegular.clock, activeIcon: PhosphorIconsBold.clock, label: 'nav.timetable'), const TimetableView()),
  'fees': (const DockItem(icon: PhosphorIconsRegular.wallet, activeIcon: PhosphorIconsBold.wallet, label: 'nav.fees'), const FeesView()),
  'notices': (const DockItem(icon: PhosphorIconsRegular.megaphone, activeIcon: PhosphorIconsBold.megaphone, label: 'nav.notices'), const NoticesView()),
  'chat': (const DockItem(icon: PhosphorIconsRegular.chatCircle, activeIcon: PhosphorIconsBold.chatCircle, label: 'nav.chat'), const ChatListView()),
  'events': (const DockItem(icon: PhosphorIconsRegular.calendarBlank, activeIcon: PhosphorIconsBold.calendarBlank, label: 'nav.events'), const EventsView()),
  'transport': (const DockItem(icon: PhosphorIconsRegular.bus, activeIcon: PhosphorIconsBold.bus, label: 'nav.transport'), const TransportView()),
  'library': (const DockItem(icon: PhosphorIconsRegular.books, activeIcon: PhosphorIconsBold.books, label: 'nav.library'), const LibraryView()),
  'gallery': (const DockItem(icon: PhosphorIconsRegular.images, activeIcon: PhosphorIconsBold.images, label: 'nav.gallery'), const GalleryView()),
  'diary': (const DockItem(icon: PhosphorIconsRegular.notePencil, activeIcon: PhosphorIconsBold.notePencil, label: 'nav.diary'), const DiaryView()),
  'more': (const DockItem(icon: PhosphorIconsRegular.squaresFour, activeIcon: PhosphorIconsFill.squaresFour, label: 'nav.more'), const MoreView()),
};
