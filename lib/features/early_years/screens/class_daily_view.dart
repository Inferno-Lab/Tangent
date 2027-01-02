import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/act.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/early_years.dart';
import 'package:tangent/features/early_years/controllers/class_controllers.dart';
import 'package:tangent/features/early_years/widgets/parts.dart';

/// A class's day, filled for everyone at once and then child by child, and sent to families.
class ClassDailyView extends GetView<ClassDailyController> {
  const ClassDailyView({super.key});

  @override
  Widget build(BuildContext context) => Obx(() {
    controller.state.value;
    final p = controller.page.value;
    final children = p?.children ?? const <DailyChild>[];
    final filled = children.where((c) => c.filled).length;
    final waiting = children.where((c) => c.filled && c.sentAt == null).length;
    String line(DailyChild c) {
      if (c.present == false) return 'daily.away'.tr;
      if (!c.filled) return 'daily.to_fill'.tr;
      final said = [
        for (final i in p!.items)
          if ((c.values[i.key] ?? '').isNotEmpty) _shown(i, c.values[i.key]!),
      ];
      return said.isEmpty ? c.note : said.join(' · ');
    }

    return PageFrame(
      leading: const BackGlass(),
      onRefresh: controller.load,
      bottomBarHeight: 56,
      bottomBar: p == null || waiting == 0 || p.sendAt != null
          ? null
          : Btn('daily.send', expand: true, icon: PhosphorIconsRegular.paperPlaneTilt, loading: controller.busy.value, onPressed: () => unawaited(controller.send())),
      children: [
        Rise(child: PageTitle('daily.title', waiting: controller.isLoading, subtitle: children.isEmpty ? null : 'daily.filled_n'.trp({'n': '$filled', 'of': '${children.length}'}))),
        ViewStateView(
          state: controller.state.value,
          skeleton: Skeleton([
            ClassesToCome(controller.chips),
            const SizedBox(height: 12),
            const SkeletonBox(height: 56, radius: 16),
            const SizedBox(height: 12),
            const ChildrenToCome(7, end: SkeletonBox.stamp(44)),
          ]),
          onRetry: controller.load,
          errorKey: controller.errorMessage.value,
          emptyArt: EmptyArt.daily,
          emptyTitle: 'early.no_children',
          emptyBody: 'early.no_children_body',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              ClassChips(classes: controller.classes, value: controller.classId.value, onPick: controller.pick),
              if (p?.sendAt != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text('daily.goes_at'.trp({'time': timeLabel(p!.sendAt!)}), style: context.type.cap)),
              if (p != null && p.items.isNotEmpty) ...[
                const SizedBox(height: 12),
                Rise(index: 1, child: Btn('daily.everyone', kind: BtnKind.quiet, expand: true, icon: PhosphorIconsRegular.usersThree, onPressed: () => unawaited(showSheet<void>(_FillSheet(items: p.items))))),
              ],
              const SizedBox(height: 12),
              Rise(
                index: 2,
                child: RowsCard([
                  for (final c in children)
                    ChildRow(
                      name: c.name,
                      line: line(c),
                      warn: c.alerts.join(' · '),
                      trailing: c.sentAt != null
                          ? Stamp('daily.is_sent'.tr, color: context.app.okText)
                          : c.filled
                          ? Icon(PhosphorIconsBold.check, size: 18, color: context.app.okText)
                          : null,
                      onTap: c.present == false ? null : () => unawaited(showSheet<void>(_FillSheet(items: p!.items, child: c))),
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

String _shown(DailyItem i, String v) => switch (i.kind) {
  'choice' => i.choices.firstWhereOrNull((c) => c.key == v)?.name ?? v,
  'tick' => i.name,
  'time' => '${i.name} ${timeLabel(v)}',
  'number' => '${i.name} $v',
  _ => v,
};

/// The report's questions for one child, or for everyone here today (no [child]): a tap for a choice or a tick, a time from the clock.
class _FillSheet extends StatefulWidget {
  const _FillSheet({required this.items, this.child});

  final List<DailyItem> items;
  final DailyChild? child;

  @override
  State<_FillSheet> createState() => _FillSheetState();
}

class _FillSheetState extends State<_FillSheet> {
  ClassDailyController get _c => Get.find<ClassDailyController>();
  late final _values = {...?widget.child?.values};
  late final _note = TextEditingController(text: widget.child?.note);
  late final Map<String, TextEditingController> _words = {
    for (final i in widget.items)
      if (i.kind == 'text' || i.kind == 'number') i.key: TextEditingController(text: _values[i.key]),
  };
  var _photos = <String>[];

  @override
  void dispose() {
    _note.dispose();
    for (final w in _words.values) {
      w.dispose();
    }
    super.dispose();
  }

  void _set(String key, String? v) => setState(() => v == null ? _values.remove(key) : _values[key] = v);

  Widget _ask(BuildContext context, DailyItem i) {
    if (_words[i.key] case final field?) {
      final number = i.kind == 'number';
      return Field(
        controller: field,
        name: i.key,
        label: i.name,
        hint: number ? 'daily.number_example' : 'daily.words_example',
        keyboard: number ? TextInputType.number : TextInputType.multiline,
        maxLines: number ? 1 : 2,
        maxLength: number ? 3 : 300,
        validator: number ? (v) => (v ?? '').isEmpty || RegExp(r'^\d{1,3}$').hasMatch(v!) ? null : 'daily.whole_number'.tr : null,
        onChanged: (v) => _values[i.key] = v.trim(),
      );
    }
    return ProblemSpot(
      [i.key],
      watch: _values[i.key],
      child: switch (i.kind) {
        'time' => PickRow(i.name, value: timeLabel(_values[i.key] ?? ''), onTap: () async {
          final had = _values[i.key];
          final t = await showTimePicker(context: context, initialTime: had == null || had.isEmpty ? TimeOfDay.now() : TimeOfDay(hour: int.parse(had.substring(0, 2)), minute: int.parse(had.substring(3))));
          if (t != null) _set(i.key, '${'${t.hour}'.padLeft(2, '0')}:${'${t.minute}'.padLeft(2, '0')}');
        }),
        'tick' => FormGroup(i.name, child: ChipPick([(key: 'yes', name: 'common.yes'.tr)], value: _values[i.key], clear: true, onPick: (v) => _set(i.key, v))),
        _ => FormGroup(i.name, child: ChipPick(i.choices, value: _values[i.key], clear: true, onPick: (v) => _set(i.key, v))),
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final child = widget.child;
    return SheetBody(
      padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
      footer: Obx(() => Btn('common.save', expand: true, loading: _c.busy.value, onPressed: () async {
        if (!SheetBody.valid()) return;
        final ok = child == null ? await _c.fillAll(_values) : await _c.fill(child, _values, _note.text.trim(), [for (final f in child.files) f.id], _photos);
        if (ok) Get.back<void>();
      })),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(child?.name ?? 'daily.everyone'.tr, style: context.type.h2),
          if (child == null) ...[const SizedBox(height: 4), Text('daily.everyone_help'.tr, style: context.type.s)],
          if (child != null && child.alerts.isNotEmpty) ...[
            const SizedBox(height: 6),
            Text(child.alerts.join(' · '), style: context.type.capB.copyWith(color: context.app.badText)),
          ],
          for (final i in widget.items) ...[const SizedBox(height: kFormGap), _ask(context, i)],
          if (child != null) ...[
            const SizedBox(height: kFormGap),
            Field(controller: _note, name: 'note', label: 'daily.note'.tr, hint: 'daily.note_example', help: 'field.daily_note', keyboard: TextInputType.multiline, maxLines: 3, maxLength: 500),
            if (SchoolConfig.dailyPhotos) ...[
              const SizedBox(height: kFormGap),
              Shots(child.files),
              PhotoPick(_photos, had: child.files.length, onChanged: (p) => setState(() => _photos = p)),
            ],
          ],
        ],
      ),
    );
  }
}
