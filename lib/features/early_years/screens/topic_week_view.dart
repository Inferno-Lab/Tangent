import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/early_years.dart';
import 'package:tangent/features/early_years/controllers/class_controllers.dart';
import 'package:tangent/features/early_years/widgets/parts.dart';

/// A teacher's topics for the week, class by class: what is planned, what is late, and how far each one is.
class TopicWeekView extends GetView<TopicWeekController> {
  const TopicWeekView({super.key});

  @override
  Widget build(BuildContext context) => Obx(() {
    controller.state.value;
    final c = context.app;
    final bySubject = <String, List<Topic>>{};
    for (final t in controller.topics) {
      bySubject.putIfAbsent(t.subject, () => []).add(t);
    }
    var i = 0;
    return PageFrame(
      leading: const BackGlass(),
      onRefresh: controller.load,
      children: [
        const Rise(child: PageTitle('topics.title', subtitle: 'topics.subtitle')),
        ViewStateView(
          state: controller.state.value,
          skeleton: Skeleton([
            ClassesToCome(controller.chips),
            for (final rows in const [3, 2]) ...[
              const SkeletonLabel(top: 16),
              SkeletonRows(rows, (i) => SkeletonRow([context.type.ts, context.type.cap], i: i, end: const SkeletonBox.stamp(76), padding: const EdgeInsets.all(16))),
            ],
          ]),
          onRetry: controller.load,
          errorKey: controller.errorMessage.value,
          emptyArt: EmptyArt.learning,
          emptyTitle: 'topics.empty',
          emptyBody: 'topics.empty_body',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              ClassChips(classes: controller.classes, value: controller.classId.value, onPick: (id) => controller.classId.value = id),
              for (final s in bySubject.entries) ...[
                Rise(index: ++i, child: SectionLabel(s.key, top: 16)),
                Rise(
                  index: i,
                  child: RowsCard([
                    for (final t in s.value)
                      Pressable(
                        label: t.title,
                        onTap: () => unawaited(showSheet<void>(_MarkSheet(t))),
                        child: Padding(
                          padding: const EdgeInsets.all(16),
                          child: Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(t.title, style: context.type.ts),
                                    if (t.unit.isNotEmpty || t.note.isNotEmpty) Text([t.unit, t.note].where((x) => x.isNotEmpty).join(' · '), style: context.type.cap),
                                  ],
                                ),
                              ),
                              const SizedBox(width: 10),
                              Stamp(t.late ? 'topics.late'.tr : t.stateName, color: t.done ? c.okText : t.late ? c.lateText : c.infoText),
                            ],
                          ),
                        ),
                      ),
                  ]),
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

class _MarkSheet extends StatefulWidget {
  const _MarkSheet(this.topic);

  final Topic topic;

  @override
  State<_MarkSheet> createState() => _MarkSheetState();
}

class _MarkSheetState extends State<_MarkSheet> {
  TopicWeekController get _c => Get.find<TopicWeekController>();
  late String _state = widget.topic.state;
  late final _note = TextEditingController(text: widget.topic.note);
  var _photos = <String>[];

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.topic;
    return SheetBody(
      padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
      footer: Obx(() => Btn('common.save', expand: true, loading: _c.busy.value, onPressed: () async {
        if (SheetBody.valid() && await _c.mark(t, _state, _note.text.trim(), _photos)) Get.back<void>();
      })),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(t.title, style: context.type.h2),
          const SizedBox(height: 4),
          Text([t.className, t.subject, t.unit].where((x) => x.isNotEmpty).join(' · '), style: context.type.cap),
          if (t.detail.isNotEmpty) ...[const SizedBox(height: 10), Text(t.detail, style: context.type.s)],
          const SizedBox(height: kFormGap),
          FormGroup('topics.how_far', child: ChipPick(_c.week.value?.states ?? const [], value: _state, onPick: (v) => setState(() => _state = v ?? _state))),
          const SizedBox(height: kFormGap),
          Field(controller: _note, name: 'note', label: 'topics.note'.tr, hint: 'topics.note_example', help: 'field.topic_note', keyboard: TextInputType.multiline, maxLines: 3, maxLength: 500),
          const SizedBox(height: kFormGap),
          Shots(t.files),
          PhotoPick(_photos, had: t.files.length, onChanged: (p) => setState(() => _photos = p)),
        ],
      ),
    );
  }
}
