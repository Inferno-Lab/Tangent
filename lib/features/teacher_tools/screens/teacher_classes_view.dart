import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/routes/page_access.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/schedule.dart';
import 'package:tangent/core/widgets/app_icons.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/glass.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/student.dart';
import 'package:tangent/features/teacher_tools/controllers/teacher_controller.dart';
import 'package:tangent/features/teacher_tools/widgets/ground_pill.dart';

/// A teacher's classes: their own first, then the others as their lessons come today. A tab, or a page of its own where the
/// school keeps Classes out of the dock.
class TeacherClassesView extends GetView<TeacherHomeController> {
  const TeacherClassesView({super.key});

  @override
  Widget build(BuildContext context) {
    final tab = ModalRoute.of(context)?.settings.name != AppRoutes.teacherClasses;
    return Obx(() {
      controller.state.value;
      final own = controller.classes.where((c) => c.id == controller.own?.id).toList();
      final others = controller.classes.where((c) => c.id != controller.own?.id).toList()..sort((a, b) => _firstPeriod(a).compareTo(_firstPeriod(b)));
      final total = controller.students.values.fold<int>(0, (s, l) => s + l.length);
      return PageFrame(
        dockPage: tab,
        leading: tab ? null : const BackGlass(),
        topPadding: tab ? MediaQuery.paddingOf(context).top + 14 : null,
        onRefresh: controller.load,
        actions: tab ? const [] : [_search],
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: PageTitle(
                  'teacher.classes',
                  waiting: controller.isLoading,
                  subtitle: controller.classes.isEmpty
                      ? null
                      : 'teacher.classes_sub'.trp({
                          // Each count reads in its own singular or plural ("1 class · 28 students").
                          'classes': 'teacher.n_classes'.trn(controller.classes.length),
                          'students': 'teacher.n_students'.trn(total),
                          'day': DateFormat('EEEE').format(Clock.now()),
                        }),
                ),
              ),
              if (tab) _search,
            ],
          ),
          const SizedBox(height: 16),
          ViewStateView(
            skeleton: Skeleton([
              for (var i = 0; i < 3; i++) ...[
                if (i == 1) const SkeletonLabel() else if (i > 1) const SizedBox(height: 12),
                const _ClassToCome(),
              ],
            ]),
            state: controller.state.value,
            onRetry: controller.load,
            errorKey: controller.errorMessage.value,
            emptyArt: EmptyArt.classes,
            emptyTitle: 'teacher.no_classes',
            emptyBody: 'teacher.no_classes_body',
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (final cls in own) Rise(child: _ClassCard(cls: cls, controller: controller)),
                if (own.isNotEmpty && others.isNotEmpty) Rise(index: 1, child: SectionLabel('teacher.also_teach'.tr, top: 24)),
                for (final (i, cls) in others.indexed) ...[
                  if (i > 0) const SizedBox(height: 12),
                  Rise(index: 2 + i, child: _ClassCard(cls: cls, controller: controller)),
                ],
              ],
            ),
          ),
        ],
      );
    });
  }

  Widget get _search => GlassIconButton(
    icon: PhosphorIconsRegular.magnifyingGlass,
    label: 'teacher.search_students'.tr,
    onTap: () => Get.toNamed<void>(AppRoutes.search, arguments: {'scope': 'people'}),
  );

  int _firstPeriod(SchoolClass c) {
    final p = controller.today.where((p) => p.schoolClass?.id == c.id).firstOrNull;
    return p == null ? 9999 : minutesOf(p.slot.start);
  }
}

/// One class: who it is and how its day stands on the class's colour (filled for the teacher's own), and under it, as equal
/// keys, everything they do for it.
class _ClassCard extends StatelessWidget {
  const _ClassCard({required this.cls, required this.controller});

  final SchoolClass cls;
  final TeacherHomeController controller;

  String _to(String route) => route.replaceFirst(':classId', cls.id);

  /// Where the class's lessons stand today. Without a timetable no lesson was missed: there is nothing to say.
  (String, bool) _lesson(bool mine, String subject) {
    final periods = controller.today.where((p) => p.schoolClass?.id == cls.id).toList();
    final now = nowMinutes();
    final live = periods.where((p) => minutesOf(p.slot.start) <= now && minutesOf(p.slot.end) > now).firstOrNull;
    if (live != null) return (toBeginningOfSentenceCase('teacher.now_until'.trp({'time': clockOf(minutesOf(live.slot.end))})), true);
    final next = periods.where((p) => minutesOf(p.slot.start) > now).firstOrNull;
    if (next != null) return ('teacher.subject_at'.trp({'subject': subjectName(subject), 'time': clockOf(minutesOf(next.slot.start))}), false);
    if (periods.isNotEmpty) return (toBeginningOfSentenceCase('teacher.done_at'.trp({'time': clockOf(minutesOf(periods.last.slot.end))})), false);
    return (SchoolConfig.has('timetable') && !isClosedDay(Clock.now()) ? toBeginningOfSentenceCase('teacher.not_today'.tr) : '', false);
  }

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final mine = cls.id == controller.own?.id;
    final subject = controller.teacher?.subject ?? '';
    final tone = c.classFor(cls.id);
    final (ground, ink) = mine ? (tone.fill, tone.on) : (tone.soft, tone.ink);
    final room = controller.today.where((p) => p.schoolClass?.id == cls.id).firstOrNull?.slot.room ?? '';
    final count = controller.students[cls.id]?.length ?? cls.studentIds.length;
    final (lesson, live) = _lesson(mine, subject);
    final attendance = _to(AppRoutes.teacherAttendance);
    final rolls = controller.rolls.contains(cls.id) && mayOpen(attendance);
    final taken = controller.taken(cls.id);
    // A closed day has no roll to take.
    final open = rolls && taken == null && !isClosedDay(Clock.now());
    final facts = [
      if (!mine && subject.isNotEmpty) subjectName(subject),
      if (count > 0) 'teacher.n_students'.trn(count),
      if ((room.isEmpty ? cls.room : room).isNotEmpty) roomLabel(room.isEmpty ? cls.room : room),
    ].join(' · ');
    final keys = [
      if (rolls) (AppIcons.attendance, 'teacher.attendance', () => Get.toNamed<void>(attendance)),
      if (mayOpen(_to(AppRoutes.teacherMarks))) (AppIcons.exams, 'teacher.marks', () => Get.toNamed<void>(_to(AppRoutes.teacherMarks))),
      if (mayOpen(AppRoutes.teacherAssign)) (AppIcons.homework, 'teacher.homework', () => Get.toNamed<void>(AppRoutes.teacherAssign, arguments: {'classId': cls.id})),
      (AppIcons.students, 'teacher.roster', () => Get.toNamed<void>(_to(AppRoutes.teacherRoster))),
    ];
    return EduCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          ColoredBox(
            color: ground,
            child: Stack(
              children: [
                PositionedDirectional(end: -18, bottom: -22, child: Icon(AppIcons.classes, size: 108, color: ink.withValues(alpha: .08))),
                Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(child: Text('teacher.class_n'.trp({'class': classLabel(cls)}), style: context.type.h2.copyWith(color: ink))),
                          if (mine) ...[const SizedBox(width: 12), _Tag('teacher.your_class'.tr, ink)],
                        ],
                      ),
                      if (facts.isNotEmpty) Text(facts, style: context.type.cap.copyWith(color: ink.withValues(alpha: .88))),
                      if (lesson.isNotEmpty || (rolls && (open || taken != null))) ...[
                        const SizedBox(height: 12),
                        Wrap(
                          spacing: 16,
                          runSpacing: 8,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            if (lesson.isNotEmpty) _Fact(live ? PhosphorIconsFill.circle : AppIcons.time, lesson, ink),
                            if (rolls && taken != null) _Fact(AppIcons.checkCircle, 'teacher.attendance_done'.trp({'n': '${taken.$1}'}), ink),
                            if (open) GroundPill(label: 'teacher.take_roll_call'.tr, ground: ink, ink: ground, onTap: () => Get.toNamed<void>(attendance)),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
              ],
            ),
          ),
          IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (final (i, k) in keys.indexed)
                  Expanded(
                    child: DecoratedBox(
                      decoration: BoxDecoration(border: i == 0 ? null : BorderDirectional(start: BorderSide(color: c.line))),
                      child: Pressable(
                        onTap: k.$3,
                        label: '${k.$2.tr}, ${classLabel(cls)}',
                        button: true,
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 12),
                          child: Column(
                            children: [
                              Icon(k.$1, size: 22, color: tone.ink),
                              const SizedBox(height: 6),
                              Text(k.$2.tr, textAlign: TextAlign.center, style: context.type.capB.copyWith(color: c.ink)),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// A [_ClassCard] to come: its head with the class, its facts and its day, and its keys under it.
class _ClassToCome extends StatelessWidget {
  const _ClassToCome();

  @override
  Widget build(BuildContext context) => EduCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SkeletonBlock(radius: BorderRadius.zero, [
          SkeletonText(context.type.h2, .4),
          SkeletonText(context.type.cap, .6),
          const SizedBox(height: 12),
          SkeletonText(context.type.capB, .5),
        ]),
        Row(
          children: [
            for (var i = 0; i < 4; i++)
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 12),
                  child: Column(
                    children: [const SkeletonBox(width: 22, height: 22), const SizedBox(height: 6), SkeletonText(context.type.capB, 52, align: AlignmentDirectional.center)],
                  ),
                ),
              ),
          ],
        ),
      ],
    ),
  );
}

class _Tag extends StatelessWidget {
  const _Tag(this.text, this.ink);

  final String text;
  final Color ink;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
    decoration: BoxDecoration(color: ink.withValues(alpha: .16), borderRadius: BorderRadius.circular(AppRadius.pill)),
    child: Text(text, style: context.type.capB.copyWith(color: ink)),
  );
}

class _Fact extends StatelessWidget {
  const _Fact(this.icon, this.text, this.ink);

  final IconData icon;
  final String text;
  final Color ink;

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Icon(icon, size: 16, color: ink),
      const SizedBox(width: 6),
      Flexible(child: Text(text, style: context.type.capB.copyWith(color: ink))),
    ],
  );
}
