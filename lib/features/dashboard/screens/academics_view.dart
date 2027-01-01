import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/formatters.dart';
import 'package:tangent/core/utils/schedule.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/glass.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/features/dashboard/controllers/academics_controller.dart';
import 'package:tangent/features/shell/controllers/shell_controller.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/utils/clock.dart';

class AcademicsView extends GetView<AcademicsController> {
  const AcademicsView({super.key});

  @override
  Widget build(BuildContext context) {
    return Obx(() {
      final state = controller.state.value;
      final selected = controller.selected.value;
      return PageFrame(
        dockPage: true,
        onRefresh: controller.load,
        topPadding: MediaQuery.paddingOf(context).top + 14,
        children: [
          // The title stays put (PageFrame pins it); the subjects scroll with the page.
          Row(
            children: [
              const Expanded(child: PageTitle('nav.academics')),
              GlassIconButton(
                icon: PhosphorIconsRegular.magnifyingGlass,
                label: 'common.search'.tr,
                onTap: () => Get.toNamed<void>(AppRoutes.search),
              ),
            ],
          ),
          ViewStateView(
            skeleton: Skeleton([
              // Subjects come from the exams, the timetable or the homework: a school with none of them shows only its records.
              if (SchoolConfig.has('exams') || SchoolConfig.has('timetable') || SchoolConfig.has('homework')) ...[
                const SizedBox(height: 8),
                SkeletonShelf([for (var i = 0; i < 7; i++) const _TileToCome()]),
                const SizedBox(height: 16),
                EduCard(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(children: [Expanded(child: SkeletonText(context.type.capB, .6)), const SkeletonBox.stamp(112)]),
                      const SizedBox(height: 10),
                      SkeletonText(context.type.h3, .5),
                      const SizedBox(height: 12),
                      const SkeletonChips([180, 72]),
                    ],
                  ),
                ),
              ],
              SectionLabel('academics.records'.tr),
              _Records(controller: controller, waiting: true),
            ]),
            state: state,
            onRetry: controller.load,
            errorKey: controller.errorMessage.value,
            emptyTitle: 'academics.empty',
            emptyBody: 'academics.empty_body',
            emptyArt: EmptyArt.subjects,
            emptyActions: [if (SchoolConfig.has('chat')) EmptyAction('common.ask_teacher', icon: PhosphorIconsRegular.chatCircle, onTap: () => ShellController.showTab('chat'))],
            // A school with neither exams, a timetable nor homework has no subjects to show, only its records.
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (controller.shelf.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  _Shelf(controller: controller, selected: selected),
                  // 16 between parts (the spacing rule): the shelf sat right on top of this card.
                  const SizedBox(height: 16),
                  Rise(
                    child: _SubjectCard(item: controller.shelf[selected], examName: controller.latestExam?.name),
                  ),
                ],
                Rise(index: 2, child: SectionLabel('academics.records'.tr)),
                Rise(index: 3, child: _Records(controller: controller)),
              ],
            ),
          ),
        ],
      );
    });
  }
}

class _Shelf extends StatelessWidget {
  const _Shelf({required this.controller, required this.selected});

  final AcademicsController controller;
  final int selected;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return SizedBox(
      height: 112,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        clipBehavior: Clip.none,
        itemCount: controller.shelf.length,
        separatorBuilder: (_, _) => const SizedBox(width: 8),
        itemBuilder: (context, i) {
          final item = controller.shelf[i];
          final on = i == selected;
          final ink = on ? c.onBright : c.ink;
          return Pressable(
            selected: on,
            label: subjectName(item.subject),
            onTap: () => controller.selected.value = i,
            child: AnimatedContainer(
              duration: AppMotion.t2,
              curve: kEase,
              width: 120,
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(color: on ? c.bright : c.paper, borderRadius: BorderRadius.circular(AppRadius.field)),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(item.mark?.grade ?? '—', style: context.type.h2.copyWith(color: ink)),
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(subjectName(item.subject), maxLines: 2, style: context.type.capB.copyWith(color: ink)),
                      Text(
                        item.pending.isEmpty ? ' ' : 'academics.n_due'.trp({'n': '${item.pending.length}'}),
                        maxLines: 1,
                        style: context.type.tiny.copyWith(color: on ? ink : c.ink2),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}

/// A subject's tile on the [_Shelf] to come.
class _TileToCome extends StatelessWidget {
  const _TileToCome();

  @override
  Widget build(BuildContext context) => Container(
    width: 120,
    height: 112,
    padding: const EdgeInsets.all(12),
    decoration: BoxDecoration(color: context.app.paper, borderRadius: BorderRadius.circular(AppRadius.field)),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        SkeletonText(context.type.h2, .4),
        Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [SkeletonText(context.type.capB, .8), SkeletonText(context.type.tiny, .5)]),
      ],
    ),
  );
}

class _SubjectCard extends StatelessWidget {
  const _SubjectCard({required this.item, required this.examName});

  final SubjectShelf item;
  final String? examName;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final pigment = AppColors.subject(item.subject).fill;
    final next = item.nextToday;
    final line = next != null
        ? 'academics.next_today'.trp({'time': clockOf(minutesOf(next.start)), 'room': roomLabel(next.room)})
        : item.nextDay != null
        ? 'academics.next_on'.trp({'day': 'day.${item.nextDay}'.tr})
        : 'academics.no_class'.tr;
    final hw = item.pending.firstOrNull;
    return EduCard(
      padding: const EdgeInsets.all(16),
      onTap: SchoolConfig.hasFeature('exams.resultsInApp') ? () => Get.toNamed<void>(AppRoutes.results) : null,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Overline(
                  item.teacher == null ? subjectName(item.subject) : '${subjectName(item.subject)} · ${item.teacher}',
                  color: c.dark ? Color.lerp(pigment, AppColors.white, .45) : pigment,
                ),
              ),
              if (item.mark != null && examName != null)
                Stamp(
                  'academics.grade_in'.trp({'grade': item.mark!.grade, 'exam': examName!}),
                  color: AppColors.ok,
                ),
            ],
          ),
          const SizedBox(height: 10),
          Text(line, style: context.type.h3),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              if (hw != null)
                Chip2(
                  '${hw.title} · ${Formatters.countdown(hw.dueOn).trp({'count': '${Formatters.daysUntil(hw.dueOn)}'}).toLowerCase()}',
                  dot: AppColors.late,
                  onTap: () => Get.toNamed<void>(AppRoutes.homeworkDetail.replaceFirst(':id', hw.id)),
                ),
              if (item.mark != null) Chip2(item.mark!.shown),
            ],
          ),
        ],
      ),
    );
  }
}

class _Records extends StatelessWidget {
  const _Records({required this.controller, this.waiting = false});

  final AcademicsController controller;

  /// The records by name, their figures still to come.
  final bool waiting;

  @override
  Widget build(BuildContext context) {
    final summary = controller.summary;
    final latest = controller.latest;
    final prev = controller.previous;
    final delta = latest != null && prev != null ? (latest.overallPercent - prev.overallPercent).round() : null;
    final now = controller.now;
    final next = controller.next;
    final rows = [
      if (SchoolConfig.has('attendance')) (
        summary?.shown ?? '—',
        'attendance.title'.tr,
        '${DateFormat('MMMM').format(Clock.now())} · ${'academics.streak'.trn(controller.streak)}',
        AppRoutes.attendance,
      ),
      if (SchoolConfig.has('homework')) (
        '${controller.due.length}',
        'home.homework'.tr,
        controller.due.isEmpty
            ? 'home.nothing_due'.tr
            : 'academics.next_hw'.trp({
                'title': controller.due.first.title,
                'when': Formatters.countdown(
                  controller.due.first.dueOn,
                ).trp({'count': '${Formatters.daysUntil(controller.due.first.dueOn)}'}).toLowerCase(),
              }),
        AppRoutes.homework,
      ),
      if (SchoolConfig.has('timetable')) (
        now == null ? '—' : clockOf(minutesOf(now.start)),
        'timetable.title'.tr,
        now == null
            ? 'academics.no_class_now'.tr
            : '${'home.subject_now'.trp({'subject': subjectName(now.subject)})}${next == null ? '' : ' · ${'academics.at'.trp({'subject': subjectName(next.subject), 'time': clockOf(minutesOf(next.start))})}'}',
        AppRoutes.timetable,
      ),
      if (SchoolConfig.hasFeature('exams.resultsInApp')) (
        latest == null ? '—' : '${latest.overallPercent.round()}%',
        'results.title'.tr,
        latest == null
            ? 'results.none'.tr
            : (latest.rank > 0 && latest.totalStudents > 0
                      ? 'academics.results_line'.trp({
                          'exam': controller.latestExam?.name ?? '',
                          'rank': '${latest.rank}',
                          'total': '${latest.totalStudents}',
                        })
                      : controller.latestExam?.name ?? '') +
                  (delta == null || delta == 0
                      ? ''
                      : ' · ${(delta > 0 ? 'academics.up' : 'academics.down').trp({'n': '${delta.abs()}'})}'),
        AppRoutes.results,
      ),
    ];
    return EduCard(
      child: Column(
        children: [
          for (var i = 0; i < rows.length; i++) ...[
            if (i > 0) const Hr(indent: 104),
            Pressable(
              onTap: () => Get.toNamed<void>(rows[i].$4),
              scale: .985,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                child: Row(
                  children: [
                    SizedBox(
                      width: 76,
                      child: waiting
                          ? SkeletonText(AppText.h2(height: 1), .6)
                          : Text(
                              rows[i].$1,
                              maxLines: 1,
                              style: rows[i].$1.length > 4 ? AppText.h3(height: 1, color: context.app.ink) : AppText.h2(height: 1, color: context.app.ink),
                            ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(rows[i].$2, style: context.type.t),
                          if (waiting)
                            SkeletonText(context.type.cap, .8)
                          else
                            Text(rows[i].$3, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.cap),
                        ],
                      ),
                    ),
                    Icon(PhosphorIconsRegular.caretRight, size: 18, color: context.app.ink3),
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
