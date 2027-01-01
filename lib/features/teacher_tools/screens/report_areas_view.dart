import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/validators.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/academics.dart';
import 'package:tangent/features/teacher_tools/controllers/report_areas_controller.dart';

/// A class's report card beside the marks, for its teacher: each child's ratings this term and their remark for the year.
class ReportAreasView extends GetView<ReportAreasController> {
  const ReportAreasView({super.key});

  @override
  Widget build(BuildContext context) => Obx(() {
    controller.state.value;
    controller.saved.value;
    final v = controller.view;
    final areas = v?.areas.length ?? 0;
    return PageFrame(
      leading: const BackGlass(),
      onRefresh: controller.load,
      children: [
        Rise(child: PageTitle('report.title', waiting: controller.isLoading, subtitle: v?.className)),
        ViewStateView(
          state: controller.state.value,
          skeleton: Skeleton([
            const SkeletonChips([72, 72, 72]),
            const SizedBox(height: 12),
            SkeletonRows(
              12,
              indent: 56,
              (i) => SkeletonRow(
                [context.type.ts, context.type.cap],
                i: i,
                gap: 2,
                lead: SizedBox(width: 28, child: SkeletonText(context.type.cap, 14)),
                end: const SkeletonBox(width: 8, height: 14),
              ),
            ),
          ]),
          onRetry: controller.load,
          errorKey: controller.errorMessage.value,
          emptyArt: EmptyArt.marks,
          emptyTitle: 'report.empty',
          emptyBody: 'report.empty_body',
          child: v == null
              ? const SizedBox.shrink()
              : Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (v.released) ...[
                      EduCard(padding: const EdgeInsets.all(16), child: Text('report.released'.tr, style: context.type.s)),
                      const SizedBox(height: 12),
                    ],
                    if (v.terms.length > 1) ...[
                      Wrap(spacing: 8, runSpacing: 8, children: [
                        for (final t in v.terms) Chip2(t.name, on: t.id == controller.term.value, onTap: () => controller.term.value = t.id),
                      ]),
                      const SizedBox(height: 12),
                    ],
                    EduCard(
                      child: Column(
                        children: [
                          for (final (i, s) in v.students.indexed) ...[
                            if (i > 0) const Hr(indent: 56),
                            Pressable(
                              onTap: v.released ? null : () => unawaited(showSheet<void>(_RateSheet(student: s))),
                              label: s.name,
                              child: Padding(
                                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                                child: Row(
                                  children: [
                                    SizedBox(width: 32, child: Text(s.rollNo, style: context.type.cap)),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Text(s.name, style: context.type.ts),
                                          const SizedBox(height: 2),
                                          Text(
                                            [
                                              if (areas > 0) 'report.rated'.trp({'n': '${controller.rated(s)}', 'of': '$areas'}),
                                              if (s.remark.isNotEmpty) 'report.remark_written'.tr else 'report.no_remark'.tr,
                                            ].join(' · '),
                                            style: context.type.cap,
                                          ),
                                        ],
                                      ),
                                    ),
                                    if (!v.released) Icon(PhosphorIconsRegular.caretRight, size: 18, color: context.app.ink3),
                                  ],
                                ),
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ],
                ),
        ),
      ],
    );
  });
}

/// One child: a rating for each area this term (its scale, or a sentence), and their remark for the year.
class _RateSheet extends StatefulWidget {
  const _RateSheet({required this.student});

  final ReportAreasStudent student;

  @override
  State<_RateSheet> createState() => _RateSheetState();
}

class _RateSheetState extends State<_RateSheet> {
  ReportAreasController get _c => Get.find<ReportAreasController>();
  late final Map<String, String> _ratings = {...?widget.student.ratings[_c.term.value ?? '']};
  late final _remark = TextEditingController(text: widget.student.remark);
  late final _texts = {
    for (final a in _c.view!.areas)
      if (a.scale.isEmpty) a.key: TextEditingController(text: _ratings[a.key] ?? ''),
  };
  bool _busy = false;

  @override
  void dispose() {
    _remark.dispose();
    for (final t in _texts.values) {
      t.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final areas = _c.view!.areas;
    return SheetBody(
      padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
      footer: Btn('report.save', expand: true, loading: _busy, onPressed: () async {
        if (!SheetBody.valid()) return;
        setState(() => _busy = true);
        for (final e in _texts.entries) {
          _ratings[e.key] = e.value.text.trim();
        }
        final ok = await _c.save(widget.student, {for (final a in areas) a.key: _ratings[a.key] ?? ''}, _remark.text.trim());
        if (mounted) setState(() => _busy = false);
        if (ok) Get.back<void>();
      }),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(widget.student.name, style: context.type.h2),
          for (final a in areas) ...[
            const SizedBox(height: kFormGap),
            if (a.scale.isEmpty)
              Field(controller: _texts[a.key], label: a.name, hint: 'report.area_hint'.tr, maxLines: 2, maxLength: 600, validator: Validators.text(max: 600, optional: true))
            else
              // The area's name is the school's own, already in the reader's language (no key to translate).
              FormGroup(a.name, child: Wrap(spacing: 8, runSpacing: 8, children: [
                for (final v in a.scale)
                  Chip2(v, on: _ratings[a.key] == v, onTap: () => setState(() => _ratings[a.key] = _ratings[a.key] == v ? '' : v)),
              ])),
          ],
          const SizedBox(height: kFormGap),
          Field(controller: _remark, name: 'value', label: 'report.remark'.tr, hint: 'report.remark_hint'.tr, maxLines: 3, maxLength: 600, validator: Validators.text(max: 600, optional: true)),
        ],
      ),
    );
  }
}
