import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/validators.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/early_years.dart';
import 'package:tangent/features/early_years/controllers/class_controllers.dart';
import 'package:tangent/features/early_years/widgets/parts.dart';

/// A class's progress cards: how far each child is, skill by skill, and what the teacher saw. The office sends them.
class ClassProgressView extends GetView<ClassProgressController> {
  const ClassProgressView({super.key});

  @override
  Widget build(BuildContext context) => Obx(() {
    controller.state.value;
    final p = controller.page.value;
    return PageFrame(
      leading: const BackGlass(),
      onRefresh: controller.load,
      children: [
        const Rise(child: PageTitle('progress.class_title', subtitle: 'progress.class_subtitle')),
        ViewStateView(
          state: controller.state.value,
          skeleton: Skeleton([ClassesToCome(controller.chips), const SizedBox(height: 12), const ChildrenToCome(8, end: SkeletonBox.stamp(44))]),
          onRetry: controller.load,
          errorKey: controller.errorMessage.value,
          emptyArt: EmptyArt.progress,
          emptyTitle: 'early.no_children',
          emptyBody: 'early.no_children_body',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              ClassChips(classes: controller.classes, value: controller.classId.value, onPick: controller.pick),
              if (p != null && p.terms.length > 1) ...[
                const SizedBox(height: 8),
                FormGroup('progress.term', child: ChipPick(p.terms, value: p.termId, onPick: (v) => v == null ? null : unawaited(controller.pickTerm(v)))),
              ],
              const SizedBox(height: 12),
              Rise(
                index: 1,
                child: RowsCard([
                  for (final c in p?.children ?? const <ProgressChild>[])
                    ChildRow(
                      name: c.name,
                      line: ['progress.rated_n'.trp({'n': '${p!.skills.where((s) => (c.ratings[s.key] ?? '').isNotEmpty).length}', 'of': '${p.skills.length}'}), if (c.notes > 0) 'progress.notes'.trn(c.notes)].join(' · '),
                      trailing: c.sentAt != null ? Stamp('daily.is_sent'.tr, color: context.app.okText) : null,
                      onTap: () => unawaited(showSheet<void>(_RateSheet(page: p, child: c))),
                    ),
                ]),
              ),
              const SizedBox(height: 80),
            ],
          ),
        ),
      ],
    );
  });
}

class _RateSheet extends StatefulWidget {
  const _RateSheet({required this.page, required this.child});

  final ProgressPage page;
  final ProgressChild child;

  @override
  State<_RateSheet> createState() => _RateSheetState();
}

class _RateSheetState extends State<_RateSheet> {
  ClassProgressController get _c => Get.find<ClassProgressController>();
  late final _ratings = {...widget.child.ratings};
  late final _remark = TextEditingController(text: widget.child.remark);
  late final Map<String, TextEditingController> _own = {for (final a in widget.page.asks) a.key: TextEditingController(text: widget.child.own[a.key])};

  @override
  void dispose() {
    _remark.dispose();
    for (final o in _own.values) {
      o.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = widget.page;
    final child = widget.child;
    // A card already with the family changes only once the office takes it back.
    final sent = child.sentAt != null;
    final groups = {for (final s in p.skills) s.group};
    final mayNote = SchoolConfig.hasFeature('progress.observations');
    return SheetBody(
      padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
      footer: sent
          ? null
          : Obx(() => Btn('common.save', expand: true, loading: _c.busy.value, onPressed: () async {
              if (!SheetBody.valid()) return;
              if (await _c.rate(child, _ratings, _remark.text.trim(), {for (final o in _own.entries) o.key: o.value.text.trim()})) Get.back<void>();
            })),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(child.name, style: context.type.h2),
          if (sent) ...[const SizedBox(height: 4), Text('progress.already_sent'.tr, style: context.type.s)],
          if (mayNote) ...[
            const SizedBox(height: kFormGap),
            Btn('progress.write_note', kind: BtnKind.quiet, expand: true, icon: PhosphorIconsRegular.notePencil, onPressed: () => unawaited(showSheet<void>(_NoteSheet(page: p, child: child)))),
          ],
          for (final g in groups) ...[
            if (g.isNotEmpty) SectionLabel(g, top: 20),
            for (final s in p.skills.where((s) => s.group == g)) ...[
              const SizedBox(height: 12),
              FormGroup(
                s.name,
                child: Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final l in p.levels)
                      Chip2(l.name, icon: levelIcon(l.picture), on: _ratings[s.key] == l.key, onTap: sent ? null : () => setState(() => _ratings[s.key] = _ratings[s.key] == l.key ? '' : l.key)),
                  ],
                ),
              ),
            ],
          ],
          if (!sent) ...[
            for (final a in p.asks) ...[
              const SizedBox(height: kFormGap),
              Field(controller: _own[a.key], name: a.key, label: a.name, hint: 'progress.own_example', help: 'field.child_words', maxLines: 2, maxLength: 500),
            ],
            const SizedBox(height: kFormGap),
            Field(controller: _remark, name: 'remark', label: 'progress.remark'.tr, hint: 'progress.remark_example', help: 'field.progress_remark', keyboard: TextInputType.multiline, maxLines: 4, maxLength: 1000),
          ],
        ],
      ),
    );
  }
}

/// What a teacher saw a child do today, with photos, tied to a skill where it shows one.
class _NoteSheet extends StatefulWidget {
  const _NoteSheet({required this.page, required this.child});

  final ProgressPage page;
  final ProgressChild child;

  @override
  State<_NoteSheet> createState() => _NoteSheetState();
}

class _NoteSheetState extends State<_NoteSheet> {
  ClassProgressController get _c => Get.find<ClassProgressController>();
  final _text = TextEditingController();
  String? _skill;
  var _photos = <String>[];

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SheetBody(
    padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
    footer: Obx(() => Btn('common.save', expand: true, loading: _c.busy.value, onPressed: () async {
      if (SheetBody.valid() && await _c.observe(widget.child, _skill ?? '', _text.text.trim(), _photos)) Get.back<void>();
    })),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text('progress.note_for'.trp({'name': widget.child.name}), style: context.type.h2),
        const SizedBox(height: kFormGap),
        Field(controller: _text, name: 'text', label: 'progress.saw'.tr, hint: 'progress.saw_example', help: 'field.observation', keyboard: TextInputType.multiline, maxLines: 4, maxLength: 600, validator: Validators.text(min: 3, max: 600)),
        const SizedBox(height: kFormGap),
        PhotoPick(_photos, onChanged: (p) => setState(() => _photos = p)),
        const SizedBox(height: kFormGap),
        FormGroup('progress.shows_skill', child: ChipPick([for (final s in widget.page.skills) (key: s.key, name: s.name)], value: _skill, clear: true, onPick: (v) => setState(() => _skill = v))),
      ],
    ),
  );
}
