import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/formatters.dart';
import 'package:tangent/core/utils/open_link.dart';
import 'package:tangent/core/utils/validators.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/glass.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/academics.dart';
import 'package:tangent/features/exams_results/controllers/results_controller.dart';
import 'package:tangent/features/exams_results/widgets/year_result_card.dart';

class ResultsView extends GetView<ResultsController> {
  const ResultsView({super.key});

  @override
  Widget build(BuildContext context) {
    return Obx(() {
      controller.examIndex.value;
      final result = controller.result;
      return PageFrame(
        leading: const BackGlass(),
        actions: [
          if (controller.exams.isNotEmpty || controller.isLoading)
            // An exam's name can be long ("Half-Yearly Examination"): it shortens before the row runs off a small phone.
            Flexible(
              child: GlassPress(
                onTap: controller.isLoading ? null : () => unawaited(_pickExam(context)),
                child: Glass(
                  height: 44,
                  radius: 22,
                  onPigment: true,
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (controller.isLoading)
                        Sweep(child: SkeletonText(AppText.ts(height: 1), 136, color: context.app.onDeep.withValues(alpha: .2)))
                      else
                        Flexible(child: Text(controller.exam?.name ?? '', maxLines: 1, overflow: TextOverflow.ellipsis, style: AppText.ts(color: context.app.onDeep, height: 1))),
                      const SizedBox(width: 6),
                      Icon(PhosphorIconsBold.caretDown, size: 13, color: context.app.onDeep),
                    ],
                  ),
                ),
              ),
            ),
          // Offered only with a report card to download: never a button that does nothing.
          if (result != null || controller.isLoading)
            GlassIconButton(
              icon: PhosphorIconsRegular.downloadSimple,
              label: 'results.download'.tr,
              onTap: result == null ? null : () => unawaited(openFromServer((s) => s.post('/results/${result.examId}/${result.studentId}/link', {}))),
            ),
        ],
        onRefresh: controller.load,
        children: [
          const PageTitle('results.title'),
          ViewStateView(
            skeleton: Skeleton([
              const SizedBox(height: 16),
              Row(
                children: [
                  const SkeletonBox.round(104),
                  const SizedBox(width: 16),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        SkeletonText(context.type.capB, .5),
                        const SizedBox(height: 4),
                        SkeletonText(context.type.h2, .8),
                        const SizedBox(height: 8),
                        const SkeletonChips([96, 64], height: 29, gap: 6),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 20),
              EduCard(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text('results.by_subject'.tr, style: context.type.h3),
                    for (var i = 0; i < 6; i++) ...[
                      const SizedBox(height: 12),
                      Row(
                        children: [
                          SizedBox(width: 116, child: SkeletonText(context.type.b, i.isEven ? .7 : .5)),
                          const SizedBox(width: 12),
                          const Expanded(child: SkeletonBox(height: 10)),
                          const SizedBox(width: 12),
                          SizedBox(width: 64, child: SkeletonText(context.type.ts, .7, align: AlignmentDirectional.centerEnd)),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
            ]),
            state: controller.state.value,
            onRetry: controller.load,
            errorKey: controller.errorMessage.value,
            emptyArt: EmptyArt.results,
            emptyTitle: 'results.none_title',
            emptyBody: 'results.none',
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const SizedBox(height: 16),
                // As the ParentResults board: the score as a ring with marks and rank on the school's deep colour.
                if (result != null) ...[_Score(controller: controller, result: result), const SizedBox(height: 20)],
                for (final y in controller.years) Padding(padding: const EdgeInsets.only(bottom: 12), child: YearResultCard(year: y)),
                if (result != null) _Body(controller: controller, result: result),
              ],
            ),
          ),
        ],
      );
    });
  }

  Future<void> _pickExam(BuildContext context) => showSheet<void>(
    SheetBody(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const SizedBox(height: 16),
          Text('results.pick_exam'.tr, style: context.type.h2),
          const SizedBox(height: 12),
          for (var i = 0; i < controller.exams.length; i++)
            Pressable(
              onTap: () {
                controller.examIndex.value = i;
                Get.back<void>();
              },
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 16),
                child: Row(
                  children: [
                    Expanded(child: Text(controller.exams[i].name, style: context.type.t)),
                    Text(
                      '${controller.resultFor(controller.exams[i])?.overallPercent.round() ?? 0}%',
                      style: context.type.cap,
                    ),
                    const SizedBox(width: 12),
                    if (i == controller.examIndex.value)
                      Icon(PhosphorIconsBold.check, size: 18, color: context.app.ink),
                  ],
                ),
              ),
            ),
          const SizedBox(height: 16),
        ],
      ),
    ),
  );
}

class _Score extends StatelessWidget {
  const _Score({required this.controller, required this.result});

  final ResultsController controller;
  final ExamResult result;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final marks = result.subjects.fold<num>(0, (s, m) => s + (m.marks ?? 0));
    // A subject graded without marks adds nothing to either side; one the student missed still counts.
    final max = result.subjects.where((m) => m.marks != null || m.absent).fold<int>(0, (s, m) => s + m.maxMarks);
    final trend = result.trend;
    final change = trend.length > 1 ? (trend.last.percent - trend[trend.length - 2].percent).round() : null;
    final pct = result.overallPercent;
    return Row(
      children: [
        Semantics(
          label: '${pct.round()}%',
          child: SizedBox.square(
            dimension: 104,
            child: CustomPaint(
              painter: _Ring(pct / 100, track: c.deep3, fill: c.bright),
              child: Center(child: Text('${pct.round()}%', style: context.type.h3)),
            ),
          ),
        ),
        const SizedBox(width: 16),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(controller.exam?.name ?? '', maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.capB),
              const SizedBox(height: 4),
              Text('results.of_marks'.trp({'n': '$marks', 'max': '$max'}), style: context.type.h2),
              const SizedBox(height: 8),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [
                  // A school that does not rank (or an exam not ranked yet) sends 0: no "Rank 0 of 0".
                  if (result.rank > 0 && result.totalStudents > 0)
                    _Tag('results.rank'.trp({'rank': '${result.rank}', 'total': '${result.totalStudents}'}), color: c.ink),
                  if (change != null && change != 0)
                    _Tag(
                      (change > 0 ? 'results.up_n' : 'results.down_n').trp({'n': '${change.abs()}'}),
                      color: change > 0 ? c.bright : c.ink2,
                      icon: change > 0 ? PhosphorIconsBold.trendUp : PhosphorIconsBold.trendDown,
                    ),
                ],
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _Tag extends StatelessWidget {
  const _Tag(this.text, {required this.color, this.icon});

  final String text;
  final Color color;
  final IconData? icon;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
    decoration: BoxDecoration(color: context.app.deep2, borderRadius: BorderRadius.circular(AppRadius.xs)),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (icon != null) ...[Icon(icon, size: 14, color: color), const SizedBox(width: 4)],
        Text(text, style: context.type.capB.copyWith(color: color)),
      ],
    ),
  );
}

class _Ring extends CustomPainter {
  _Ring(this.value, {required this.track, required this.fill});

  final double value;
  final Color track;
  final Color fill;

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Rect.fromCircle(center: size.center(Offset.zero), radius: size.width / 2 - 10);
    final paint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 10
      ..strokeCap = StrokeCap.round;
    canvas
      ..drawArc(rect, 0, math.pi * 2, false, paint..color = track)
      ..drawArc(rect, -math.pi / 2, math.pi * 2 * value.clamp(0, 1), false, paint..color = fill);
  }

  @override
  bool shouldRepaint(_Ring old) => old.value != value || old.fill != fill || old.track != track;
}

class _Body extends StatelessWidget {
  const _Body({required this.controller, required this.result});

  final ResultsController controller;
  final ExamResult result;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final prev = controller.previous;
    final changes = controller.changes.take(3).toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Rise(
          child: EduCard(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text('results.by_subject'.tr, style: context.type.h3),
                for (final m in result.subjects) ...[
                  const SizedBox(height: 12),
                  Semantics(
                    label: '${subjectName(m.subject)} ${m.shown}',
                    excludeSemantics: true,
                    child: Row(
                      children: [
                        SizedBox(
                          width: 116,
                          child: Text(subjectName(m.subject), style: context.type.b),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(AppRadius.xs),
                            child: SizedBox(
                              height: 10,
                              child: Stack(
                                children: [
                                  Positioned.fill(child: ColoredBox(color: c.paper3)),
                                  FractionallySizedBox(
                                    alignment: Alignment.centerLeft,
                                    heightFactor: 1,
                                    widthFactor: ((m.marks ?? 0) / m.maxMarks).clamp(0, 1).toDouble(),
                                    child: DecoratedBox(
                                      decoration: BoxDecoration(
                                        color: c.subjectFor(m.subject).fill,
                                        borderRadius: BorderRadius.circular(AppRadius.xs),
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 12),
                        SizedBox(
                          width: 64,
                          child: Text(m.shown, textAlign: TextAlign.right, style: context.type.ts),
                        ),
                      ],
                    ),
                  ),
                  // A recheck the family asked for says where it stands, under its subject.
                  if (m.recheck.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Padding(
                      padding: const EdgeInsets.only(left: 128),
                      child: Text('results.recheck_${m.recheck}'.tr, style: context.type.cap.copyWith(color: m.recheck == 'rejected' ? c.badText : c.ink2)),
                    ),
                  ],
                  if (m.reevaluation.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Padding(
                      padding: const EdgeInsets.only(left: 128),
                      child: Text('results.reevaluation_${m.reevaluation}'.tr, style: context.type.cap.copyWith(color: m.reevaluation == 'rejected' ? c.badText : c.ink2)),
                    ),
                  ],
                ],
                if (controller.recheckable.isNotEmpty || controller.reevaluable.isNotEmpty) ...[
                  const SizedBox(height: 16),
                  if (controller.recheckable.isNotEmpty) Btn('results.ask_recheck', kind: BtnKind.quiet, expand: true, onPressed: () => unawaited(_askRecheck(context))),
                  if (controller.recheckable.isNotEmpty && controller.reevaluable.isNotEmpty) const SizedBox(height: 8),
                  if (controller.reevaluable.isNotEmpty)
                    Btn('results.ask_reevaluation', kind: BtnKind.quiet, expand: true, onPressed: () => unawaited(_askRecheck(context, again: true))),
                  const SizedBox(height: 6),
                  Text('results.recheck_until'.trp({'date': DateFormat('d MMMM').format(DateTime.parse(result.recheckUntil!))}), textAlign: TextAlign.center, style: context.type.cap),
                ],
              ],
            ),
          ),
        ),
        if (changes.isNotEmpty && prev != null) ...[
          Rise(index: 1, child: SectionLabel('results.changed_since'.trp({'exam': controller.previousExam?.name ?? ''}))),
          Rise(
            index: 2,
            child: EduCard(
              child: Column(
                children: [
                  for (var i = 0; i < changes.length; i++) ...[
                    if (i > 0) const Hr(indent: 68),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                      child: Row(
                        children: [
                          Cover(subject: changes[i].$1.subject),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  subjectName(changes[i].$1.subject) +
                                      (i == 0 && changes[i].$2 > 0
                                          ? ' · ${'results.biggest_gain'.tr}'
                                          : changes[i].$2 < 0 && changes.where((x) => x.$2 < 0).length == 1
                                          ? ' · ${'results.only_dip'.tr}'
                                          : ''),
                                  style: context.type.t,
                                ),
                                Text(
                                  '${changes[i].$1.marks} / ${changes[i].$1.maxMarks} · ${changes[i].$1.grade}',
                                  style: context.type.s,
                                ),
                              ],
                            ),
                          ),
                          Text(
                            changes[i].$2 > 0
                                ? '+${changes[i].$2}'
                                : changes[i].$2 == 0
                                ? '0'
                                : '−${changes[i].$2.abs()}',
                            style: AppText.t(color: changes[i].$2 >= 0 ? c.okText : c.badText, height: 1),
                          ),
                        ],
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],
      ],
    );
  }

  /// One subject at a time, with why if the family wants to say; the school's fee for it is shown before they send.
  /// [again]: the paper marked again (a re-evaluation) rather than its totals checked.
  Future<void> _askRecheck(BuildContext context, {bool again = false}) async {
    final subjects = again ? controller.reevaluable : controller.recheckable;
    final fee = again ? result.reevaluationFee : result.recheckFee;
    final picked = subjects.first.subject.obs;
    final why = TextEditingController();
    final send = await showSheet<bool>(
      SheetBody(
        padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
        footer: Btn('results.send_recheck', expand: true, onPressed: () {
          if (SheetBody.valid()) Get.back<bool>(result: true);
        }),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text((again ? 'results.ask_reevaluation' : 'results.ask_recheck').tr, style: context.type.h2),
            const SizedBox(height: 8),
            Text(
              fee > 0
                  ? (again ? 'results.reevaluation_fee' : 'results.recheck_fee').trp({'amount': Formatters.money(fee)})
                  : (again ? 'results.reevaluation_free' : 'results.recheck_free').tr,
              style: context.type.s,
            ),
            const SizedBox(height: 8),
            for (final m in subjects)
              Pressable(
                onTap: () => picked.value = m.subject,
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 16),
                  child: Row(
                    children: [
                      Expanded(child: Text(subjectName(m.subject), style: context.type.t)),
                      Text(m.shown, style: context.type.cap),
                      const SizedBox(width: 12),
                      Obx(() => Opacity(opacity: picked.value == m.subject ? 1 : 0, child: Icon(PhosphorIconsBold.check, size: 18, color: context.app.ink))),
                    ],
                  ),
                ),
              ),
            const SizedBox(height: 8),
            Field(controller: why, name: 'reason', label: 'results.recheck_why'.tr, keyboard: TextInputType.multiline, maxLines: 3, maxLength: 300, validator: Validators.text(max: 300, optional: true)),
          ],
        ),
      ),
    );
    if (send != true) return;
    try {
      await controller.askRecheck(picked.value, why.text.trim(), again: again);
      ToastHelper.show('results.recheck_sent', kind: ToastKind.success);
    } on AppException catch (e) {
      showProblem(e);
    }
  }
}
