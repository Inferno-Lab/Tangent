import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/app_icons.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/student.dart';
import 'package:tangent/features/teacher_tools/controllers/teacher_controller.dart';
import 'package:tangent/features/teacher_tools/widgets/teacher_action_bar.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/utils/clock.dart';

/// The avatar colours of the RollCall board: a spectrum colour per name, steady between visits.
const _avatar = ['blue', 'pink', 'amber', 'lime', 'teal', 'violet', 'cyan', 'orange'];

class MarkAttendanceView extends GetView<MarkAttendanceController> {
  const MarkAttendanceView({super.key});

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final mode = c.dark ? 'dark' : 'light';
    return Obx(() {
      controller.marks.length;
      final cls = controller.schoolClass;
      final n = controller.students.length;
      // A count for each thing the school marks; a half day and leave only while someone has one.
      final counts = [
        for (final (meaning, colour) in [
          ('present', c.bright),
          ('absent', AppPalette.of(mode, 'bad-d')),
          ('late', AppPalette.of(mode, 'warn-d')),
          ('half_day', AppPalette.of(mode, 'warn-d')),
          ('leave', AppPalette.of(mode, 'info-d')),
        ])
          if (SchoolConfig.markOf(meaning) case final m? when !const ['half_day', 'leave'].contains(meaning) || controller.count(meaning) > 0)
            (m, controller.count(meaning), colour),
      ];
      return PageFrame(
        leading: const BackGlass(close: true),
        actions: [if (controller.isLoading || n > 0 && !controller.done) Chip2('teacher.all_present'.tr, onTap: controller.isLoading ? null : controller.allPresent)],
        topPadding: MediaQuery.paddingOf(context).top + 60,
        onRefresh: controller.load,
        edgeBar: true,
        bottomBar: controller.isLoading
            ? const TeacherActionBar.waiting('teacher.save_roll')
            : n == 0 || controller.done
            ? null
            : Semantics(
                liveRegion: true,
                child: TeacherActionBar(
                  text: Text('teacher.n_of_n'.trp({'n': '$n', 'total': '$n'})),
                  sub: 'teacher.marked'.tr,
                  action: 'teacher.save_roll',
                  loading: controller.saving.value,
                  onPressed: controller.saving.value ? null : () => unawaited(controller.submit()),
                ),
              ),
        children: [
          // As the RollCall board: the class and the count on the school's deep colour, the names on the sheet.
          Builder(
            builder: (context) => Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (cls == null && controller.isLoading)
                  Sweep(child: SkeletonText(context.type.h2, .4))
                else
                  Text(
                    cls == null ? 'teacher.attendance'.tr : 'teacher.class_n'.trp({'class': classLabel(cls)}),
                    style: context.type.h2,
                  ),
                Text(DateFormat('EEEE d MMMM').format(Clock.now()), style: context.type.s),
              ],
            ),
          ),
          ViewStateView(
            state: controller.state.value,
            skeleton: Skeleton([
              const SizedBox(height: 16),
              Row(
                children: [
                  for (var i = 0; i < 3; i++)
                    Padding(
                      padding: const EdgeInsetsDirectional.only(end: 24),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [SkeletonText(context.type.capB, 48), SkeletonText(context.type.h1, i == 0 ? 40 : 20)]),
                    ),
                ],
              ),
              const SizedBox(height: 12),
              const SkeletonBox(height: 10),
              const SizedBox(height: 12),
              for (final w in const [.94, .7]) SkeletonText(context.type.s, w),
              const SizedBox(height: 8),
              for (var i = 0; i < 10; i++) ...[
                if (i > 0) const Hr(),
                SkeletonRow(
                  [context.type.t, context.type.s],
                  i: i,
                  lead: const SkeletonBox.round(36),
                  end: const SkeletonBox.button(104),
                  padding: const EdgeInsets.symmetric(vertical: 8),
                ),
              ],
            ]),
            onRetry: controller.load,
            errorKey: controller.errorMessage.value,
            emptyArt: EmptyArt.rollCall,
            emptyTitle: 'teacher.no_students',
            emptyBody: 'teacher.no_students_body',
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const SizedBox(height: 16),
                Wrap(
                  spacing: 24,
                  runSpacing: 8,
                  children: [for (final (m, v, colour) in counts) _Count(m.name, v, colour)],
                ),
                const SizedBox(height: 12),
                ClipRRect(
                  borderRadius: BorderRadius.circular(AppRadius.xs),
                  child: SizedBox(
                    height: 10,
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        for (final (_, v, colour) in counts)
                          if (v > 0) Expanded(flex: v, child: ColoredBox(color: colour)),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                if (controller.done)
                  const _Saved()
                else
                  Text(
                    'teacher.attendance_hint'.trp({
                      'first': SchoolConfig.markOf(controller.here)?.name ?? '',
                      'marks': [for (final m in controller.steps) m.name].join(' → '),
                    }),
                    style: context.type.s,
                  ),
                const SizedBox(height: 8),
                for (final (i, s) in controller.students.indexed)
                  _Kid(
                    student: s,
                    first: i == 0,
                    mark: controller.markOf(s.id),
                    onLeave: controller.onLeave.contains(s.id),
                    onTap: controller.fixed.contains(s.id) ? null : () => controller.cycle(s.id),
                  ),
              ],
            ),
          ),
        ],
      );
    });
  }
}

/// A roll that is saved: said at the top of the names, with who puts a mistake right.
class _Saved extends StatelessWidget {
  const _Saved();

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(color: c.okSoft, borderRadius: BorderRadius.circular(AppRadius.panel)),
      child: Row(
        children: [
          Icon(PhosphorIconsFill.checkCircle, size: 24, color: c.okText),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('teacher.attendance_saved'.tr, style: context.type.ts.copyWith(color: c.okText)),
                Text('teacher.saved_body'.tr, style: context.type.s.copyWith(color: c.okText)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Count extends StatelessWidget {
  const _Count(this.label, this.n, this.colour);

  final String label;
  final int n;
  final Color colour;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(label, style: context.type.capB),
      Text('$n', style: context.type.h1.copyWith(color: colour)),
    ],
  );
}

class _Kid extends StatelessWidget {
  const _Kid({required this.student, required this.first, required this.mark, required this.onLeave, required this.onTap});

  final Student student;
  final bool first;
  final AttendanceMark mark;

  /// The office approved leave for the day: said under the name, whatever the school's mark for it is.
  final bool onLeave;

  /// Null for a mark that is saved for good.
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final label = mark.name;
    final (soft, ink, icon) = switch (mark.meaning) {
      'absent' => (c.badSoft, c.badText, AppIcons.absent),
      'late' || 'half_day' => (c.lateSoft, c.lateText, AppIcons.late),
      'leave' => (c.infoSoft, c.infoText, AppIcons.calendar),
      _ => (c.okSoft, c.okText, AppIcons.present),
    };
    final av = c.spectrumFor(_avatar[student.name.hashCode.abs() % _avatar.length]);
    return Pressable(
      label: onTap == null ? '${student.name}, $label' : '${student.name}, $label. ${'teacher.tap_to_change'.tr}',
      excludeSemantics: true,
      onTap: onTap,
      child: Container(
        constraints: const BoxConstraints(minHeight: 56),
        padding: const EdgeInsets.symmetric(vertical: 8),
        decoration: BoxDecoration(border: first ? null : Border(top: BorderSide(color: c.line))),
        child: Row(
          children: [
            Container(
              width: 36,
              height: 36,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: av.soft, shape: BoxShape.circle),
              child: Text(Avatar.initialsOf(student.name), style: context.type.capB.copyWith(color: av.ink)),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(student.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.t),
                  Text(
                    [
                      'teacher.roll'.trp({'n': student.rollNo}),
                      if (onLeave) 'teacher.leave_approved'.tr,
                    ].join(' · '),
                    style: context.type.s,
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            AnimatedContainer(
              duration: AppMotion.t2,
              curve: kEase,
              height: 40,
              constraints: const BoxConstraints(minWidth: 104),
              padding: const EdgeInsets.symmetric(horizontal: 12),
              decoration: BoxDecoration(color: soft, borderRadius: BorderRadius.circular(AppRadius.md)),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Icon(icon, size: 16, color: ink),
                  const SizedBox(width: 6),
                  Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.ts.copyWith(color: ink)),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// ───────────────────────────── Assign homework ─────────────────────────────
