import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/act.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/validators.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/early_years.dart';
import 'package:tangent/features/early_years/controllers/child_controllers.dart';
import 'package:tangent/features/early_years/widgets/health_parts.dart';
import 'package:tangent/features/early_years/widgets/parts.dart';

/// The child's health at school as the school shares it, and what the family can tell or ask.
class ChildHealthView extends GetView<ChildHealthController> {
  const ChildHealthView({super.key});

  @override
  Widget build(BuildContext context) => Obx(() {
    controller.state.value;
    final h = controller.health.value;
    final loading = controller.isLoading;
    final ask = loading ? SchoolConfig.familiesAsk('health') : h?.canAsk ?? false;
    final medicine = ask && SchoolConfig.hasFeature('health.medicine');
    return PageFrame(
      leading: const BackGlass(),
      onRefresh: controller.load,
      bottomBarHeight: 56,
      bottomBar: ask
          ? Row(
              children: [
                Expanded(child: Btn('health.tell', kind: BtnKind.quiet, expand: true, onPressed: loading ? null : () => unawaited(showSheet<void>(const _NoteSheet())))),
                if (medicine) ...[const SizedBox(width: 10), Expanded(child: Btn('health.give_medicine', expand: true, onPressed: loading ? null : () => unawaited(showSheet<void>(const _MedicineSheet()))))],
              ],
            )
          : null,
      children: [
        const Rise(child: PageTitle('health.title')),
        ViewStateView(
          state: controller.state.value,
          skeleton: Skeleton([
            const SkeletonLabel(width: 72),
            SkeletonCards(
              1,
              (i) => [
                SkeletonRow([context.type.ts], end: const SkeletonBox.stamp(56), padding: EdgeInsets.zero),
                const SizedBox(height: 4),
                SkeletonText(context.type.s, .6),
                SkeletonText(context.type.cap, .4),
                const SizedBox(height: 12),
                const SkeletonBox.button(),
              ],
            ),
            const SkeletonLabel(width: 128),
            SkeletonRows(1, (i) => SkeletonRow([context.type.cap, context.type.ts], i: i, padding: const EdgeInsets.all(16))),
            const SkeletonLabel(width: 120),
            const EduCard(padding: EdgeInsets.all(16), child: LinesToCome(2)),
          ]),
          onRetry: controller.load,
          errorKey: controller.errorMessage.value,
          emptyArt: EmptyArt.health,
          emptyTitle: 'health.empty',
          emptyBody: 'health.empty_body',
          child: h == null
              ? const SizedBox.shrink()
              : Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (h.accidents.isNotEmpty) ...[
                      Rise(index: 1, child: SectionLabel('health.accidents'.tr)),
                      for (final a in h.accidents)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 10),
                          child: AccidentCard(a, footer: a.read ? null : Btn('health.i_read', small: true, action: () => controller.read(a))),
                        ),
                    ],
                    if (h.medicine.isNotEmpty) ...[
                      Rise(index: 2, child: SectionLabel('health.medicine'.tr)),
                      for (final m in h.medicine) Padding(padding: const EdgeInsets.only(bottom: 10), child: _MedicineCard(m)),
                    ],
                    if (h.notes.isNotEmpty) ...[
                      Rise(index: 3, child: SectionLabel('health.known'.tr)),
                      RowsCard([
                        for (final n in h.notes)
                          Padding(
                            padding: const EdgeInsets.all(16),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                Text(n.kind, style: context.type.cap),
                                Text(n.text, style: context.type.ts),
                                if (n.action.isNotEmpty) Text(n.action, style: context.type.s),
                              ],
                            ),
                          ),
                      ]),
                    ],
                    for (final c in h.checkups) ...[
                      SectionLabel('health.checkup_on'.trp({'date': DateFormat('d MMM y').format(DateTime.parse(c.on))})),
                      EduCard(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [LinesList(c.lines), if (c.note.isNotEmpty) ...[const SizedBox(height: 8), Text(c.note, style: context.type.s)]],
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

class _MedicineCard extends GetView<ChildHealthController> {
  const _MedicineCard(this.m);

  final Medicine m;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final date = DateFormat('d MMM');
    return EduCard(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(child: Text(m.name, style: context.type.ts)),
              const SizedBox(width: 10),
              Stamp('health.is_${m.status}'.tr, color: switch (m.status) { 'agreed' => c.okText, 'declined' => c.badText, 'stopped' => c.ink2, _ => c.lateText }),
            ],
          ),
          const SizedBox(height: 4),
          Text('${m.dose} · ${m.times.map(timeLabel).join(', ')}', style: context.type.s),
          Text('health.dates'.trp({'from': date.format(DateTime.parse(m.from)), 'to': date.format(DateTime.parse(m.to))}), style: context.type.cap),
          if (m.reason.isNotEmpty) Text(m.reason, style: context.type.cap),
          if (m.note.isNotEmpty) Text(m.note, style: context.type.cap),
          for (final d in m.today)
            if (d.givenAt != null) Text('health.given_today'.trp({'time': DateFormat.jm().format(d.givenAt!), 'name': d.by}), style: context.type.capB.copyWith(color: c.okText)),
          if (m.status == 'waiting') ...[
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(child: Btn('health.no', small: true, kind: BtnKind.quiet, expand: true, action: () => controller.answer(m, yes: false))),
                const SizedBox(width: 10),
                Expanded(child: Btn('health.yes', small: true, expand: true, action: () => controller.answer(m, yes: true))),
              ],
            ),
          ] else if (m.status == 'asked' || m.status == 'agreed') ...[
            const SizedBox(height: 12),
            Btn('health.stop', small: true, kind: BtnKind.quiet, action: () => controller.answer(m, yes: false)),
          ],
        ],
      ),
    );
  }
}

/// Something the school must know: an allergy, a condition, what to do in an emergency.
class _NoteSheet extends StatefulWidget {
  const _NoteSheet();

  @override
  State<_NoteSheet> createState() => _NoteSheetState();
}

class _NoteSheetState extends State<_NoteSheet> {
  ChildHealthController get _c => Get.find<ChildHealthController>();
  String? _kind;
  final _text = TextEditingController();
  final _action = TextEditingController();

  @override
  void dispose() {
    _text.dispose();
    _action.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SheetBody(
    padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
    footer: Obx(() => Btn('common.save', expand: true, loading: _c.busy.value, onPressed: () async {
      if (!SheetBody.valid()) return;
      if (_kind == null) return showProblems(const {'kind': 'health.choose_kind'});
      if (await _c.addNote(_kind!, _text.text.trim(), _action.text.trim())) Get.back<void>();
    })),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text('health.tell_title'.tr, style: context.type.h2),
        const SizedBox(height: kFormGap),
        ProblemSpot(const ['kind'], watch: _kind, child: FormGroup('health.kind', child: ChipPick(_c.health.value?.kinds ?? const [], value: _kind, onPick: (v) => setState(() => _kind = v)))),
        const SizedBox(height: kFormGap),
        Field(controller: _text, name: 'text', label: 'health.text'.tr, hint: 'health.text_example', help: 'field.health_text', maxLength: 200, validator: Validators.text(min: 2, max: 200)),
        const SizedBox(height: kFormGap),
        Field(controller: _action, name: 'action', label: 'health.action'.tr, hint: 'health.action_example', help: 'field.health_action', keyboard: TextInputType.multiline, maxLines: 3, maxLength: 500),
      ],
    ),
  );
}

class _MedicineSheet extends StatefulWidget {
  const _MedicineSheet();

  @override
  State<_MedicineSheet> createState() => _MedicineSheetState();
}

class _MedicineSheetState extends State<_MedicineSheet> {
  ChildHealthController get _c => Get.find<ChildHealthController>();
  final _name = TextEditingController();
  final _dose = TextEditingController();
  final _reason = TextEditingController();
  final _times = <String>[];
  var _from = Clock.now();
  var _to = Clock.now();

  @override
  void dispose() {
    _name.dispose();
    _dose.dispose();
    _reason.dispose();
    super.dispose();
  }

  Future<void> _addTime() async {
    final t = await showTimePicker(context: context, initialTime: const TimeOfDay(hour: 11, minute: 0));
    if (t == null) return;
    final at = '${'${t.hour}'.padLeft(2, '0')}:${'${t.minute}'.padLeft(2, '0')}';
    if (!_times.contains(at)) setState(() => _times..add(at)..sort());
  }

  Future<void> _pickDay({required bool first}) async {
    final d = await showDatePicker(context: context, firstDate: first ? Clock.now() : _from, lastDate: Clock.now().add(const Duration(days: 365)), initialDate: first ? _from : _to);
    if (d == null) return;
    setState(() {
      if (first) _from = d;
      if (!first || _to.isBefore(d)) _to = d;
    });
  }

  @override
  Widget build(BuildContext context) => SheetBody(
    padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
    footer: Obx(() => Btn('health.ask_send', expand: true, loading: _c.busy.value, onPressed: () async {
      if (!SheetBody.valid()) return;
      if (_times.isEmpty) return showProblems(const {'times': 'health.choose_time'});
      if (await _c.askMedicine(name: _name.text.trim(), dose: _dose.text.trim(), times: _times, from: _from, to: _to, reason: _reason.text.trim())) Get.back<void>();
    })),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text('health.ask_medicine'.tr, style: context.type.h2),
        const SizedBox(height: 4),
        Text('health.ask_help'.tr, style: context.type.s),
        const SizedBox(height: kFormGap),
        Field(controller: _name, name: 'name', label: 'health.medicine_name'.tr, hint: 'health.medicine_example', help: 'field.medicine', textInputAction: TextInputAction.next, maxLength: 120, validator: Validators.text(min: 2, max: 120)),
        const SizedBox(height: kFormGap),
        Field(controller: _dose, name: 'dose', label: 'health.dose'.tr, hint: 'health.dose_example', help: 'field.dose', textInputAction: TextInputAction.next, maxLength: 120, validator: Validators.text(max: 120)),
        const SizedBox(height: kFormGap),
        ProblemSpot(
          const ['times'],
          watch: _times.length,
          child: FormGroup(
            'health.times',
            child: Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final t in _times) Chip2(timeLabel(t), icon: PhosphorIconsRegular.x, onTap: () => setState(() => _times.remove(t))),
                if (_times.length < 6) Chip2('health.add_time', icon: PhosphorIconsRegular.plus, onTap: () => unawaited(_addTime())),
              ],
            ),
          ),
        ),
        const SizedBox(height: kFormGap),
        ProblemSpot(const ['from'], watch: _from, child: PickRow('common.from', value: dayLabel(dayKey(_from)), onTap: () => unawaited(_pickDay(first: true)))),
        const SizedBox(height: 8),
        ProblemSpot(const ['to'], watch: _to, child: PickRow('common.to', value: dayLabel(dayKey(_to)), onTap: () => unawaited(_pickDay(first: false)))),
        const SizedBox(height: kFormGap),
        Field(controller: _reason, name: 'reason', label: 'health.reason'.tr, hint: 'health.reason_example', maxLength: 300),
      ],
    ),
  );
}
