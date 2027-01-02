import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/utils/open_link.dart';
import 'package:tangent/core/utils/copy.dart';
import 'package:tangent/core/utils/calendar.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/formatters.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/glass.dart';
import 'package:tangent/core/widgets/glass_controls.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/academics.dart';
import 'package:tangent/features/dashboard/screens/dashboard_view.dart';
import 'package:tangent/features/homework/controllers/homework_controller.dart';
import 'package:tangent/features/shell/controllers/shell_controller.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/utils/clock.dart';

class HomeworkView extends GetView<HomeworkController> {
  const HomeworkView({super.key});

  @override
  Widget build(BuildContext context) {
    return Obx(() {
      final tab = controller.tab.value;
      final groups = _groups(controller.visible, tab);
      final counts = [
        controller.count(HomeworkStatus.pending),
        controller.count(HomeworkStatus.submitted),
        controller.count(HomeworkStatus.graded),
      ];
      return PageFrame(
        leading: const BackGlass(),
        actions: [
          GlassIconButton(
            icon: PhosphorIconsRegular.magnifyingGlass,
            label: 'common.search'.tr,
            onTap: () => Get.toNamed<void>(AppRoutes.search),
          ),
        ],
        onRefresh: controller.load,
        children: [
          PageTitle('homework.title', waiting: controller.isLoading, subtitle: _summary(controller, tab, counts)),
          // The filter sits under the title (AGENTS.md, any day of the week): the bottom of the screen belongs to the dock and the one action.
          Padding(
            padding: const EdgeInsets.fromLTRB(0, 8, 0, 16),
            child: GlassSegmented(
              // Until they are counted, the tabs by name alone: never "Due · 0".
              labels: [
                for (final (i, key) in const ['homework.tab_due', 'homework.tab_sent', 'homework.tab_graded'].indexed)
                  tidySeparators(key.trp({'n': controller.isLoading ? '' : '${counts[i]}'})),
              ],
              index: tab,
              height: 44,
              semanticLabel: 'homework.status'.tr,
              onChanged: (i) => controller.tab.value = i,
            ),
          ),
          ViewStateView(
            skeleton: Skeleton([
              const SkeletonLabel(top: 20),
              SkeletonCards(
                6,
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                (i) => [
                  SkeletonRow(
                    [context.type.t, context.type.cap],
                    i: i,
                    gap: 2,
                    lead: const SkeletonBox(width: 40, height: 40, radius: AppRadius.md),
                    end: const SkeletonBox.stamp(44),
                    padding: EdgeInsets.zero,
                  ),
                ],
              ),
            ]),
            state: controller.state.value,
            onRetry: controller.load,
            errorKey: controller.errorMessage.value,
            child: groups.isEmpty
                ? _empty(controller, tab)
                : Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      for (final group in groups) ...[
                        SectionLabel(group.$1, top: 20),
                        for (var i = 0; i < group.$2.length; i++)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 10),
                            child: Rise(index: i, child: _HomeworkRow(item: group.$2[i], tab: tab)),
                          ),
                      ],
                    ],
                  ),
          ),
        ],
      );
    });
  }

  /// Nothing at all yet reads differently from a tab that is simply clear.
  Widget _empty(HomeworkController controller, int tab) {
    if (controller.items.isEmpty) {
      return EmptyState(
        art: EmptyArt.homework,
        title: 'homework.none_yet',
        body: 'homework.none_yet_body',
        actions: [
          if (SchoolConfig.has('chat'))
            EmptyAction('homework.ask_teacher', icon: PhosphorIconsRegular.chatCircle, onTap: () => ShellController.showTab('chat')),
        ],
      );
    }
    return switch (tab) {
      0 => EmptyState(
        art: EmptyArt.homework,
        title: 'homework.all_done',
        body: 'homework.all_done_body',
        actions: [EmptyAction('homework.see_graded', icon: PhosphorIconsRegular.checks, onTap: () => controller.tab.value = 2)],
      ),
      1 => const EmptyState(art: EmptyArt.homework, title: 'homework.none_sent', body: 'homework.none_sent_body'),
      _ => const EmptyState(art: EmptyArt.grading, title: 'homework.none_graded', body: 'homework.none_graded_body'),
    };
  }

  String _summary(HomeworkController controller, int tab, List<int> counts) {
    final items = controller.visible;
    switch (tab) {
      case 0:
        if (controller.items.isEmpty) return 'homework.summary_new'.tr;
        if (items.isEmpty) return 'homework.summary_none'.tr;
        final soonest = [...items]..sort((a, b) => a.dueOn.compareTo(b.dueOn));
        return 'homework.summary_due'.trp({
          'n': '${counts[0]}',
          'when': Formatters.countdown(soonest.first.dueOn).trp({'count': '${Formatters.daysUntil(soonest.first.dueOn)}'}).toLowerCase(),
        });
      case 1:
        return 'homework.summary_sent'.trp({'n': '${counts[1]}'});
      default:
        return 'homework.summary_graded'.trp({'n': '${counts[2]}'});
    }
  }

  List<(String, List<Homework>)> _groups(List<Homework> items, int tab) {
    if (items.isEmpty) return const [];
    if (tab == 1) return [('homework.waiting'.tr, items)];
    if (tab == 2) {
      final byMonth = <String, List<Homework>>{};
      final sorted = [...items]..sort((a, b) => b.dueOn.compareTo(a.dueOn));
      for (final hw in sorted) {
        byMonth.putIfAbsent(DateFormat('MMMM').format(hw.dueOn), () => []).add(hw);
      }
      return byMonth.entries.map((e) => (e.key, e.value)).toList();
    }
    final sorted = [...items]..sort((a, b) => a.dueOn.compareTo(b.dueOn));
    final buckets = <String, List<Homework>>{};
    for (final hw in sorted) {
      final d = Formatters.daysUntil(hw.dueOn);
      final key = d < 0
          ? 'homework.overdue'
          : d == 0
          ? 'time.today_cap'
          : d == 1
          ? 'homework.tomorrow'
          : d <= 6 - SchoolConfig.dayOfWeek(Clock.now())
          ? 'homework.this_week'
          : d <= 13 - SchoolConfig.dayOfWeek(Clock.now())
          ? 'homework.next_week'
          : 'homework.later';
      buckets.putIfAbsent(key.tr, () => []).add(hw);
    }
    return buckets.entries.map((e) => (e.key, e.value)).toList();
  }
}

class _HomeworkRow extends StatelessWidget {
  const _HomeworkRow({required this.item, required this.tab});

  final Homework item;
  final int tab;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final controller = Get.find<HomeworkController>();
    final mine = controller.studentId == null ? null : item.forStudent(controller.studentId!);
    final teacher = controller.teachers[item.teacherId] ?? '';
    final days = Formatters.daysUntil(item.dueOn);
    late final String meta;
    late final String stamp;
    late final Color tone;
    switch (tab) {
      case 1:
        meta = 'homework.sent_meta'.trp({
          'date': DateFormat('d MMM').format(mine?.submittedAt ?? item.dueOn),
          'file': mine?.fileName ?? '',
        });
        stamp = 'homework.stamp_sent'.tr;
        tone = AppColors.ok;
      case 2 when !item.graded:
        // Homework without marks: checked, with the teacher's words if any.
        meta = (mine?.feedback ?? '').isEmpty ? 'homework.checked_meta'.tr : '“${mine!.feedback}”';
        stamp = 'homework.checked'.tr;
        tone = AppColors.ok;
      case 2:
        meta = '${mine?.marks ?? 0}/${item.maxMarks}${(mine?.feedback ?? '').isEmpty ? '' : ' · “${mine!.feedback}”'}';
        stamp = mine?.grade ?? '—';
        // Green when the mark reaches the school's pass mark, whatever its grades are called.
        final passed = item.maxMarks > 0 && (mine?.marks ?? 0) * 100 / item.maxMarks >= SchoolConfig.passPct;
        tone = passed ? AppColors.ok : (c.dark ? AppColors.blackboard.mariText : AppColors.late);
      default:
        meta = [
          if (teacher.isNotEmpty) teacher,
          if (item.attachments.isNotEmpty) 'homework.n_files'.trn(item.attachments.length),
          if (item.graded) 'homework.n_marks'.trn(item.maxMarks) else 'homework.not_marked'.tr,
        ].join(' · ');
        if (days < 0) {
          stamp = 'homework.stamp_late'.tr;
          tone = c.badText;
        } else if (days <= 1) {
          stamp = daysStamp(item.dueOn);
          tone = c.dark ? AppColors.blackboard.mariText : AppColors.late;
        } else {
          stamp = DateFormat('EEE').format(item.dueOn);
          tone = AppColors.off;
        }
    }
    return EduCard(
      onTap: () => Get.toNamed<void>(AppRoutes.homeworkDetail.replaceFirst(':id', item.id)),
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Row(
        children: [
          Cover(subject: item.subject),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(item.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.t),
                const SizedBox(height: 2),
                // Holiday homework says which holiday it is for.
                Text(item.breakName == null ? meta : '${item.breakName} · $meta', maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.cap),
              ],
            ),
          ),
          const SizedBox(width: 10),
          Stamp(stamp, color: tone),
        ],
      ),
    );
  }
}

class HomeworkDetailView extends GetView<HomeworkDetailController> {
  const HomeworkDetailView({super.key});

  @override
  Widget build(BuildContext context) {
    return Obx(() {
      final item = controller.item;
      final state = controller.state.value;
      final inset = MediaQuery.paddingOf(context);
      final heroH = 221 + inset.top;
      final mine = controller.mine;
      final pending = mine == null || mine.status.toDo;
      final pigment = item == null ? null : AppColors.subject(item.subject);
      return PageFrame(
        leading: BackGlass(color: pigment?.on),
        onRefresh: controller.load,
        actions: [
          GlassIconButton(
            icon: PhosphorIconsRegular.bell,
            label: 'homework.remind'.tr,
            color: pigment?.on,
            onTap: item == null
                ? null
                : () => unawaited(
                    addToCalendar(title: 'homework.due_title'.trp({'title': item.title}), first: item.dueOn, details: item.description, remindMinutes: 18 * 60),
                  ),
          ),
          GlassIconButton(
            icon: PhosphorIconsRegular.export,
            label: 'common.share'.tr,
            color: pigment?.on,
            onTap: item == null ? null : () => unawaited(copyText('${item.title}\n${item.description}')),
          ),
        ],
        topPadding: 0,
        padContent: false,
        bottomBar: item != null && pending ? _ActionBar(item: item) : null,
        children: [
          ViewStateView(
            inset: EdgeInsets.fromLTRB(20, inset.top + 70, 20, 0),
            skeleton: Skeleton([
              SkeletonBlock(height: heroH, radius: BorderRadius.zero, padding: const EdgeInsets.fromLTRB(24, 0, 24, 24), align: MainAxisAlignment.end, [
                SkeletonText(context.type.capB, .5),
                const SizedBox(height: 10),
                SkeletonText(context.type.h1, .9),
                SkeletonText(context.type.h1, .5),
              ]),
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 20, 20, 0),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const SkeletonChips([120, 80, 76], height: 30),
                    const SizedBox(height: 16),
                    for (final w in const [1.0, .6]) SkeletonText(context.type.b, w),
                    const SizedBox(height: 12),
                    SkeletonText(context.type.cap, .7),
                  ],
                ),
              ),
            ]),
            state: state,
            onRetry: controller.load,
            errorKey: controller.errorMessage.value,
            emptyArt: EmptyArt.search,
            emptyTitle: 'homework.not_found',
            child: item == null
                ? const SizedBox.shrink()
                : Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      _Hero(item: item, height: heroH, teacher: controller.teacher),
                      Padding(
                        padding: const EdgeInsets.fromLTRB(20, 20, 20, 0),
                        child: _DetailBody(item: item, mine: mine),
                      ),
                    ],
                  ),
          ),
        ],
      );
    });
  }
}

class _Hero extends StatelessWidget {
  const _Hero({required this.item, required this.height, required this.teacher});

  final Homework item;
  final double height;
  final String? teacher;

  @override
  Widget build(BuildContext context) {
    final hw = item;
    final pigment = AppColors.subject(hw.subject);
    // It stands where its outline stood: no reveal, which pushed the page under it down.
    return BarsOver(ink: pigment.on, child: Container(
      height: height,
      padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
      alignment: Alignment.bottomLeft,
      decoration: BoxDecoration(color: pigment.fill),
      foregroundDecoration: BoxDecoration(
        border: Border(left: BorderSide(color: AppColors.amoled.chalk.withValues(alpha: 0.18), width: 10)),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Overline(
            [?hw.breakName, subjectName(hw.subject), ?teacher].join(' · '),
            color: pigment.on.withValues(alpha: .8),
          ),
          const SizedBox(height: 10),
          Text(hw.title, style: context.type.h1.copyWith(color: pigment.on), maxLines: 3),
        ],
      ),
    ));
  }
}

class _DetailBody extends StatelessWidget {
  const _DetailBody({required this.item, required this.mine});

  final Homework item;
  final HomeworkSubmission? mine;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final days = Formatters.daysUntil(item.dueOn);
    final submitted = item.submissions.where((s) => !s.status.toDo).length;
    final status = mine?.status ?? HomeworkStatus.pending;
    final dueLabel = '${Formatters.countdown(item.dueOn).trp({'count': '$days'})} · ${DateFormat('EEE d MMM').format(item.dueOn)}';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Rise(
          child: Wrap(
            spacing: 8,
            runSpacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Stamp(dueLabel, color: days < 0 ? c.badText : (c.dark ? AppColors.blackboard.mariText : AppColors.late)),
              Chip2(item.graded ? 'homework.n_marks'.trn(item.maxMarks) : 'homework.not_marked'.tr, height: 30),
              Chip2(status == HomeworkStatus.graded && !item.graded ? 'homework.checked' : 'status.${status.name}', height: 30),
            ],
          ),
        ),
        if (item.description.trim().isNotEmpty) ...[
          const SizedBox(height: 16),
          Rise(index: 1, child: Text(item.description, style: context.type.b)),
        ],
        // Sent back by the teacher: why, so it can be done again.
        if (status == HomeworkStatus.returned && (mine?.returnNote ?? '').isNotEmpty) ...[
          const SizedBox(height: 16),
          Rise(index: 2, child: EduCard(padding: const EdgeInsets.all(16), child: Text('homework.returned_note'.trp({'note': mine!.returnNote!}), style: context.type.b))),
        ],
        if (!status.toDo && mine != null) ...[
          const SizedBox(height: 16),
          Rise(
            index: 2,
            child: EduCard(
              padding: const EdgeInsets.all(16),
              color: status == HomeworkStatus.graded ? c.okSoft : null,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(child: Overline('homework.your_work'.tr)),
                      if (status == HomeworkStatus.graded && !item.graded)
                        Stamp('homework.checked'.tr, color: AppColors.ok)
                      else if (status == HomeworkStatus.graded)
                        Stamp(tidySeparators('${mine!.grade ?? ''} · ${mine!.marks ?? 0}/${item.maxMarks}'), color: AppColors.ok)
                      else
                        Stamp('homework.stamp_sent'.tr, color: AppColors.ok),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Text(
                    'homework.sent_meta'.trp({
                      'date': DateFormat('d MMM').format(mine!.submittedAt ?? Clock.now()),
                      'file': mine!.fileName ?? '',
                    }),
                    style: context.type.t,
                  ),
                  if ((mine!.answer ?? '').isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Text(mine!.answer!, style: context.type.b),
                  ],
                  if ((mine!.feedback ?? '').isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Text('“${mine!.feedback}”', style: context.type.s),
                  ],
                ],
              ),
            ),
          ),
        ],
        if (item.attachments.isNotEmpty) ...[
          Rise(index: 2, child: SectionLabel('homework.attached'.trp({'n': '${item.attachments.length}'}))),
          Rise(
            index: 3,
            child: EduCard(
              child: Column(
                children: [
                  for (var i = 0; i < item.attachments.length; i++) ...[
                    if (i > 0) const Hr(indent: 66),
                    _FileRow(name: item.attachments[i], fileId: item.fileId(item.attachments[i])),
                  ],
                ],
              ),
            ),
          ),
        ],
        const SizedBox(height: 12),
        Rise(
          index: 4,
          child: Text(
            'homework.assigned_line'.trp({
              'date': DateFormat('EEE d MMM').format(item.assignedOn),
              'n': '$submitted',
              'total': '${item.submissions.length}',
            }),
            style: context.type.cap,
          ),
        ),
      ],
    );
  }
}

class _FileRow extends StatelessWidget {
  const _FileRow({required this.name, this.fileId});

  final String name;

  /// The file's id on the school's server (none in sample data).
  final String? fileId;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final ext = name.contains('.') ? name.split('.').last.toUpperCase() : 'FILE';
    return Pressable(
      onTap: () => unawaited(openFile(fileId)),
      scale: .985,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        child: Row(
          children: [
            Container(
              width: 40,
              height: 46,
              alignment: Alignment.bottomCenter,
              padding: const EdgeInsets.only(bottom: 6),
              decoration: BoxDecoration(
                color: c.paper2,
                borderRadius: const BorderRadius.only(
                  topLeft: Radius.circular(7),
                  topRight: Radius.circular(10),
                  bottomLeft: Radius.circular(7),
                  bottomRight: Radius.circular(7),
                ),
                border: Border.all(color: c.line2),
              ),
              child: Text(ext, style: AppText.o(color: c.ink2)),
            ),
            const SizedBox(width: 12),
            Expanded(child: Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.t)),
            Icon(PhosphorIconsRegular.downloadSimple, size: 18, color: c.ink3),
          ],
        ),
      ),
    );
  }
}

class _ActionBar extends StatelessWidget {
  const _ActionBar({required this.item});

  final Homework item;

  @override
  Widget build(BuildContext context) {
    final ways = SchoolConfig.handInWith;
    final photo = ways.contains('photo');
    final text = ways.contains('text');
    return Glass(
      height: 64,
      radius: 999,
      padding: const EdgeInsets.symmetric(horizontal: 8),
      child: Row(
        children: [
          if (text) ...[
            Expanded(
              flex: 5,
              child: Btn(
                'homework.write',
                kind: photo ? BtnKind.plain : BtnKind.primary,
                icon: PhosphorIconsRegular.pencilSimpleLine,
                expand: true,
                height: 48,
                onPressed: () => unawaited(_writeAnswer(item)),
              ),
            ),
            if (photo) const SizedBox(width: 8),
          ],
          if (photo) ...[
          Expanded(
            flex: 5,
            child: Btn(
              'homework.upload',
              kind: BtnKind.plain,
              icon: PhosphorIconsRegular.uploadSimple,
              expand: true,
              height: 48,
              action: () => _homework().upload(item),
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            flex: 6,
            child: Btn(
              'homework.scan',
              icon: PhosphorIconsRegular.camera,
              expand: true,
              height: 48,
              onPressed: () => Get.toNamed<void>(AppRoutes.homeworkScan, arguments: item),
            ),
          ),
          ],
        ],
      ),
    );
  }
}

/// The written answer: typed in a sheet and handed in, the way the school takes homework when it allows writing.
Future<void> _writeAnswer(Homework item) async {
  final answer = TextEditingController();
  await showSheet<void>(
    StatefulBuilder(
      builder: (context, setState) => SheetBody(
        padding: const EdgeInsets.fromLTRB(24, 16, 24, 0),
        footer: Btn(
          'homework.hand_in',
          expand: true,
          onPressed: answer.text.trim().isEmpty
              ? null
              : () async {
                  if (await _homework().sendAnswer(item, answer.text)) Get.back<void>();
                },
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('homework.write_title'.tr, style: context.type.h2),
            const SizedBox(height: 4),
            Text(item.title, style: context.type.b.copyWith(color: context.app.ink2)),
            const SizedBox(height: 16),
            Field(
              controller: answer,
              hint: 'homework.write_hint',
              keyboard: TextInputType.multiline,
              minHeight: 160,
              maxLines: 12,
              maxLength: 5000,
              onChanged: (_) => setState(() {}),
            ),
          ],
        ),
      ),
    ),
  );
  answer.dispose();
}

HomeworkController _homework() => Get.find<HomeworkController>();
