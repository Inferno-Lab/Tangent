import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/utils/act.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/early_years.dart';
import 'package:tangent/features/early_years/controllers/child_controllers.dart';
import 'package:tangent/features/early_years/widgets/parts.dart';

/// The child's progress cards: each skill with the picture of how far they are, the teacher's words, and the family's own.
class ChildProgressView extends GetView<ChildProgressController> {
  const ChildProgressView({super.key});

  @override
  Widget build(BuildContext context) => Obx(() {
    controller.state.value;
    controller.shown.value;
    final card = controller.card;
    final notes = card?.notes.isNotEmpty ?? false ? card!.notes : controller.notes;
    return PageFrame(
      leading: const BackGlass(),
      onRefresh: controller.load,
      bottomBarHeight: 56,
      bottomBar: card == null && !controller.isLoading ? null : Btn('progress.pdf', expand: true, kind: BtnKind.quiet, icon: PhosphorIconsRegular.filePdf, action: card == null || controller.isLoading ? null : () => controller.open(card)),
      children: [
        Rise(child: PageTitle('progress.title', waiting: controller.isLoading, subtitle: card == null ? null : {card.term, card.year}.join(' · '))),
        ViewStateView(
          state: controller.state.value,
          skeleton: Skeleton([
            for (var i = 0; i < 3; i++) ...[
              const SkeletonLabel(top: 16, width: 160),
              SkeletonRows(
                3,
                (i) => SkeletonRow([context.type.ts, context.type.ts], i: i, end: const Row(children: [SkeletonBox(width: 20, height: 20), SizedBox(width: 6), SkeletonBox(width: 76, height: 10)])),
              ),
            ],
          ]),
          onRetry: controller.load,
          errorKey: controller.errorMessage.value,
          emptyArt: EmptyArt.progress,
          emptyTitle: 'progress.empty',
          emptyBody: 'progress.empty_body',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (controller.cards.length > 1)
                Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: ChipPick([for (final (i, c) in controller.cards.indexed) (key: '$i', name: c.term)], value: '${controller.shown.value}', onPick: (v) => controller.shown.value = int.parse(v ?? '0')),
                ),
              if (card != null) ...[
                for (final (i, g) in card.groups.indexed) ...[
                  Rise(index: i + 1, child: SectionLabel(g.name, top: 16)),
                  Rise(
                    index: i + 1,
                    child: RowsCard([
                      for (final s in g.skills)
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                          child: Row(
                            children: [
                              Expanded(child: Text(s.name, style: context.type.ts)),
                              const SizedBox(width: 12),
                              if (s.level.isNotEmpty) ...[
                                Icon(levelIcon(s.picture), size: 20, color: context.app.brand),
                                const SizedBox(width: 6),
                                Flexible(child: Text(s.level, style: context.type.capB)),
                              ],
                            ],
                          ),
                        ),
                    ]),
                  ),
                ],
                if (card.remark.isNotEmpty) ...[
                  SectionLabel('progress.teacher_says'.tr),
                  EduCard(padding: const EdgeInsets.all(16), child: Text(card.remark, style: context.type.b)),
                ],
                if (card.child.isNotEmpty) ...[
                  SectionLabel('progress.child_says'.tr),
                  EduCard(padding: const EdgeInsets.all(16), child: LinesList(card.child)),
                ],
                if (card.measures.isNotEmpty || card.attendance != null) ...[
                  SectionLabel('progress.facts'.tr),
                  EduCard(
                    padding: const EdgeInsets.all(16),
                    child: LinesList([
                      if (card.attendance case final a?) (name: 'progress.days_here'.tr, value: 'progress.days_of'.trp({'n': '${a.present}', 'of': '${a.days}'})),
                      ...card.measures,
                    ]),
                  ),
                ],
              ],
              if (notes.isNotEmpty) ...[
                SectionLabel('progress.what_seen'.tr),
                for (final n in notes)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: EduCard(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Text([dayLabel(n.on), if (n.skill.isNotEmpty) n.skill].join(' · '), style: context.type.cap),
                          const SizedBox(height: 6),
                          Text(n.text, style: context.type.b),
                          Shots(n.files),
                        ],
                      ),
                    ),
                  ),
              ],
              if (card != null && card.parent.isNotEmpty) ...[
                SectionLabel('progress.you_say'.tr),
                EduCard(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      LinesList([for (final p in card.parent) (name: p.ask, value: p.answer.isEmpty ? '–' : p.answer)]),
                      if (controller.canAnswer) ...[
                        const SizedBox(height: 12),
                        Btn('progress.answer', kind: BtnKind.quiet, icon: PhosphorIconsRegular.pencilSimple, onPressed: () => unawaited(showSheet<void>(_AnswerSheet(card)))),
                      ],
                    ],
                  ),
                ),
              ],
              const SizedBox(height: 80),
            ],
          ),
        ),
      ],
    );
  });
}

class _AnswerSheet extends StatefulWidget {
  const _AnswerSheet(this.card);

  final ProgressCard card;

  @override
  State<_AnswerSheet> createState() => _AnswerSheetState();
}

class _AnswerSheetState extends State<_AnswerSheet> {
  ChildProgressController get _c => Get.find<ChildProgressController>();
  late final Map<String, TextEditingController> _said = {for (final p in widget.card.parent) p.key: TextEditingController(text: p.answer)};

  @override
  void dispose() {
    for (final s in _said.values) {
      s.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SheetBody(
    padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
    footer: Obx(() => Btn('common.save', expand: true, loading: _c.busy.value, onPressed: () async {
      if (SheetBody.valid() && await _c.answer(widget.card, {for (final s in _said.entries) s.key: s.value.text.trim()})) Get.back<void>();
    })),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text('progress.you_say'.tr, style: context.type.h2),
        for (final p in widget.card.parent) ...[
          const SizedBox(height: kFormGap),
          Field(controller: _said[p.key], name: p.key, label: p.ask, hint: 'progress.answer_example', help: 'field.parent_words', keyboard: TextInputType.multiline, maxLines: 3, maxLength: 500),
        ],
      ],
    ),
  );
}
