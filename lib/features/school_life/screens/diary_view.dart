import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/utils/validators.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/utils/act.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/glass_controls.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/school_life.dart';
import 'package:tangent/features/early_years/widgets/parts.dart';
import 'package:tangent/features/school_life/controllers/school_life_controllers.dart';

class _EntryCard extends StatelessWidget {
  const _EntryCard({required this.e, this.trailing, this.note});

  final DiaryEntry e;
  final Widget? trailing;

  /// What the teacher's list adds after the writer: the day and who has read it.
  final String? note;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return EduCard(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(child: Text([e.kindName, if (e.subject != null) e.subject!].join(' · '), style: context.type.capB.copyWith(color: c.mariText), maxLines: 1, overflow: TextOverflow.ellipsis)),
              if (trailing != null) ...[const SizedBox(width: 10), trailing!],
            ],
          ),
          const SizedBox(height: 6),
          Text(e.text, style: context.type.b),
          if (e.remark != null) ...[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(color: c.mariSoft, borderRadius: BorderRadius.circular(12)),
              child: Text(e.remark!, style: context.type.s.copyWith(color: c.mariText)),
            ),
          ],
          Shots(e.files),
          const SizedBox(height: 6),
          Text([if (e.by.isNotEmpty) e.by, ?note].join(' · '), style: context.type.cap),
        ],
      ),
    );
  }
}

/// An [_EntryCard]'s inside, to come, with the button a family says it has [read] it by.
List<Widget> _entry(BuildContext context, int i, {bool read = false}) => [
  Row(children: [Expanded(child: SkeletonText(context.type.capB, i.isEven ? .5 : .65)), if (read) const SkeletonBox.button(88)]),
  const SizedBox(height: 6),
  SkeletonText(context.type.b, i.isEven ? .8 : .6),
  const SizedBox(height: 6),
  SkeletonText(context.type.cap, .3),
];

/// The class diary for a family or a student: each day's entries, the remark for this child, and a tick once read.
class DiaryView extends GetView<DiaryController> {
  const DiaryView({super.key});

  @override
  Widget build(BuildContext context) => Obx(() {
    controller.state.value;
    final byDay = <String, List<DiaryEntry>>{};
    for (final e in controller.entries) {
      byDay.putIfAbsent(e.date, () => []).add(e);
    }
    var i = 0;
    return PageFrame(
      leading: Navigator.canPop(context) ? const BackGlass() : null,
      onRefresh: controller.load,
      children: [
        Rise(child: PageTitle('diary.title', waiting: controller.isLoading, subtitle: controller.unread > 0 ? 'diary.to_read_n'.trn(controller.unread) : controller.entries.isEmpty ? null : 'diary.all_read')),
        ViewStateView(
          state: controller.state.value,
          skeleton: Skeleton([
            for (final entries in const [1, 2, 1]) ...[const SkeletonLabel(top: 16), SkeletonCards(entries, (i) => _entry(context, i, read: true))],
          ]),
          onRetry: controller.load,
          errorKey: controller.errorMessage.value,
          emptyArt: EmptyArt.diary,
          emptyTitle: 'diary.empty',
          emptyBody: 'diary.empty_body',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              for (final day in byDay.entries) ...[
                Rise(index: ++i, child: SectionLabel(dayLabel(day.key), top: 16)),
                for (final e in day.value)
                  Rise(
                    index: ++i,
                    child: Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: _EntryCard(
                        e: e,
                        trailing: e.needsAck
                            ? Btn('diary.mark_read', small: true, kind: BtnKind.quiet, icon: PhosphorIconsRegular.check, action: () => controller.acknowledge(e))
                            : e.acknowledged
                            ? Icon(PhosphorIconsBold.checkCircle, size: 18, color: context.app.mariText)
                            : null,
                      ),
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

/// A teacher's diary: their classes, the entries written, and writing one.
class TeacherDiaryView extends GetView<TeacherDiaryController> {
  const TeacherDiaryView({super.key});

  @override
  Widget build(BuildContext context) => Obx(() {
    controller.state.value;
    final cls = controller.current;
    return PageFrame(
      leading: const BackGlass(),
      onRefresh: controller.load,
      bottomBarHeight: 56,
      bottomBar: cls == null && !controller.isLoading ? null : Btn('diary.write', expand: true, icon: PhosphorIconsRegular.pencilSimple, onPressed: controller.isLoading ? null : () => unawaited(showSheet<void>(const _WriteSheet()))),
      children: [
        const Rise(child: PageTitle('diary.class_diary')),
        ViewStateView(
          state: controller.state.value,
          skeleton: Skeleton([
            const SizedBox(height: 12),
            if (controller.chips.isNotEmpty) SkeletonChips(controller.chips),
            const SizedBox(height: 10),
            SkeletonCards(6, (i) => _entry(context, i)),
          ]),
          onRetry: controller.load,
          errorKey: controller.errorMessage.value,
          emptyArt: EmptyArt.diary,
          emptyTitle: 'diary.no_classes',
          emptyBody: 'diary.no_classes_body',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(height: 12),
              if (controller.classes.length > 1)
                Wrap(spacing: 8, runSpacing: 8, children: [for (final c in controller.classes) Chip2(c.name, on: c.id == cls?.id, onTap: () => unawaited(controller.pick(c.id)))]),
              if (controller.entries.isEmpty)
                const EmptyState(art: EmptyArt.diary, title: 'diary.nothing_yet', body: 'diary.nothing_yet_body')
              else
                for (final (i, e) in controller.entries.indexed)
                  Rise(
                    index: i + 1,
                    child: Padding(
                      padding: const EdgeInsets.only(top: 10),
                      child: _EntryCard(
                        e: e,
                        note: '${dayLabel(e.date)} · ${'diary.read_n'.trp({'n': '${e.acks}', 'of': '${e.families}'})}',
                        trailing: e.byId == 'me' || e.byId.isEmpty
                            ? Pressable(
                                label: 'diary.remove'.tr,
                                onTap: () => unawaited(controller.remove(e)),
                                child: Icon(PhosphorIconsRegular.trash, size: 18, color: context.app.ink),
                              )
                            : null,
                      ),
                    ),
                  ),
              const SizedBox(height: 80),
            ],
          ),
        ),
      ],
    );
  });
}

class _WriteSheet extends StatefulWidget {
  const _WriteSheet();

  @override
  State<_WriteSheet> createState() => _WriteSheetState();
}

class _WriteSheetState extends State<_WriteSheet> {
  final _text = TextEditingController();
  late String _kind = _c.kinds.firstOrNull?.key ?? 'classwork';
  late String? _subject = _c.current?.classTeacher ?? true ? null : _c.current?.subjects.firstOrNull?.key;
  var _tomorrow = 0;
  var _photos = <String>[];

  TeacherDiaryController get _c => Get.find<TeacherDiaryController>();

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final cls = _c.current!;
    return SheetBody(
      padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
      footer: Obx(() => Btn('diary.send', expand: true, loading: _c.busy.value, onPressed: () async {
        if (!SheetBody.valid()) return;
        final ok = await _c.write(kind: _kind, subjectId: _subject, text: _text.text.trim(), date: Clock.now().add(Duration(days: _tomorrow)), photos: _photos);
        if (ok) Get.back<void>();
      })),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text('diary.write_for'.trp({'class': cls.name}), style: context.type.h2),
          const SizedBox(height: kFormGap),
          FormGroup('diary.day', child: GlassSegmented(labels: const ['diary.today', 'diary.tomorrow'], index: _tomorrow, flat: true, semanticLabel: 'diary.day'.tr, onChanged: (i) => setState(() => _tomorrow = i))),
          const SizedBox(height: kFormGap),
          FormGroup('diary.kind', child: Wrap(spacing: 8, runSpacing: 8, children: [for (final k in _c.kinds) Chip2(k.name, on: k.key == _kind, onTap: () => setState(() => _kind = k.key))])),
          if (cls.subjects.isNotEmpty) ...[
            const SizedBox(height: kFormGap),
            FormGroup('diary.subject', child: Wrap(spacing: 8, runSpacing: 8, children: [for (final s in cls.subjects) Chip2(s.name, on: s.key == _subject, onTap: () => setState(() => _subject = s.key))])),
          ],
          const SizedBox(height: kFormGap),
          Field(controller: _text, name: 'text', label: 'diary.entry'.tr, hint: 'field.diary_example', help: 'field.diary_entry', keyboard: TextInputType.multiline, maxLines: 5, maxLength: 2000, validator: Validators.text(min: 2, max: 2000)),
          const SizedBox(height: kFormGap),
          PhotoPick(_photos, onChanged: (p) => setState(() => _photos = p)),
        ],
      ),
    );
  }
}
