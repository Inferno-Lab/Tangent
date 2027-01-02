import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/validators.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/school_life.dart';
import 'package:tangent/features/school_life/controllers/school_life_controllers.dart';

String _when(DateTime t) => DateFormat('EEE d MMM, HH:mm').format(t);

/// Leaving early and pick-up for a family: today's code for the gate, passes asked for (and the school's own, to agree to),
/// and the people allowed to collect their children.
class GatePassScreen extends GetView<GatePassController> {
  const GatePassScreen({super.key});

  @override
  Widget build(BuildContext context) => Obx(() {
    final v = controller.view.value;
    final names = controller.names;
    // Each half is the school's to switch: leaving early, and who may collect.
    final leaves = SchoolConfig.hasFeature('visitors.gatePass');
    final collects = SchoolConfig.hasFeature('visitors.pickup');
    String first(String id) => (names[id] ?? '').split(' ').first;
    return PageFrame(
      leading: const BackGlass(),
      onRefresh: controller.load,
      bottomBarHeight: 56,
      bottomBar: !leaves || (controller.children.isEmpty && !controller.isLoading) ? null : Btn('gate.leave_early', expand: true, icon: PhosphorIconsRegular.doorOpen, onPressed: controller.isLoading ? null : () => unawaited(showSheet<void>(const _AskSheet()))),
      children: [
        const Rise(child: PageTitle('gate.title')),
        ViewStateView(
          state: controller.state.value,
          skeleton: Skeleton([
            const SizedBox(height: 12),
            EduCard(
              padding: const EdgeInsets.all(20),
              child: Column(
                children: [
                  Text('gate.code_today'.tr, style: context.type.cap),
                  const SizedBox(height: 6),
                  SkeletonText(context.type.h1, 136, align: AlignmentDirectional.center),
                  const SizedBox(height: 6),
                  Text('gate.code_help'.tr, style: context.type.cap, textAlign: TextAlign.center),
                ],
              ),
            ),
            if (leaves) ...[
              const SectionLabel('gate.passes'),
              SkeletonText(context.type.cap, .5),
            ],
            if (collects) ...[
              const SkeletonLabel(width: 120),
              SkeletonRows(
                1,
                (i) => SkeletonRow([context.type.ts, context.type.cap], i: i, end: const SkeletonBox(width: 18, height: 18), padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10)),
              ),
            ],
          ]),
          onRetry: controller.load,
          errorKey: controller.errorMessage.value,
          emptyArt: EmptyArt.gatePass,
          emptyTitle: 'gate.empty',
          emptyBody: 'gate.empty_body',
          child: v == null ? const SizedBox.shrink() : Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(height: 12),
              if (v.code != null)
                Rise(
                  index: 1,
                  child: EduCard(
                    padding: const EdgeInsets.all(20),
                    child: Column(
                      children: [
                        Text('gate.code_today'.tr, style: context.type.cap),
                        const SizedBox(height: 6),
                        Semantics(label: v.code!.split('').join(' '), child: Text(v.code!, style: context.type.h1.copyWith(letterSpacing: 8))),
                        const SizedBox(height: 6),
                        Text('gate.code_help'.tr, style: context.type.cap, textAlign: TextAlign.center),
                      ],
                    ),
                  ),
                ),
              for (final p in v.passes.where((p) => p.state == 'consent'))
                Rise(
                  index: 2,
                  child: Padding(
                    padding: const EdgeInsets.only(top: 12),
                    child: EduCard(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Text('gate.school_asks'.trp({'name': p.studentName.split(' ').first, 'time': _when(p.leaveAt)}), style: context.type.ts),
                          Text(p.reason, style: context.type.s),
                          const SizedBox(height: 12),
                          Row(
                            children: [
                              Expanded(child: Btn('gate.agree', small: true, action: () => controller.answer(p, yes: true))),
                              const SizedBox(width: 10),
                              Expanded(child: Btn('gate.refuse', small: true, kind: BtnKind.quiet, action: () => controller.answer(p, yes: false))),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              if (leaves) ...[
                Rise(index: 3, child: SectionLabel('gate.passes'.tr, top: 24)),
                if (v.passes.where((p) => p.state != 'consent').isEmpty)
                  Text('gate.no_passes'.tr, style: context.type.cap)
                else
                  for (final p in v.passes.where((p) => p.state != 'consent'))
                    Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: EduCard(
                        padding: const EdgeInsets.all(16),
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text('${p.studentName} · ${_when(p.leaveAt)}', style: context.type.ts, maxLines: 1, overflow: TextOverflow.ellipsis),
                                  Text([p.reason, 'gate.collected_by'.trp({'name': p.collector}), ?p.number].join(' · '), style: context.type.cap, maxLines: 2, overflow: TextOverflow.ellipsis),
                                ],
                              ),
                            ),
                            const SizedBox(width: 10),
                            if (p.state == 'pending' || p.state == 'approved')
                              Btn('gate.cancel', small: true, kind: BtnKind.quiet, action: () => controller.cancel(p))
                            else
                              Chip2('gate.state_${p.state}'.tr),
                          ],
                        ),
                      ),
                    ),
              ],
              if (collects) ...[
                Rise(index: 4, child: SectionLabel('gate.who_collects'.tr, top: 24, action: 'gate.add_person', onAction: () => unawaited(showSheet<void>(const _PersonSheet())))),
                EduCard(
                  child: Column(
                    children: [
                      if (v.people.isEmpty)
                        Padding(padding: const EdgeInsets.all(16), child: Text('gate.nobody_named'.tr, style: context.type.cap)),
                      for (final (i, p) in v.people.indexed) ...[
                        if (i > 0) const Hr(),
                        Padding(
                          padding: const EdgeInsets.fromLTRB(16, 10, 8, 10),
                          child: Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(p.name, style: context.type.ts),
                                    Text([p.relation, 'gate.for_child'.trp({'name': first(p.studentId)}), if (p.phone.isNotEmpty) p.phone].join(' · '), style: context.type.cap),
                                  ],
                                ),
                              ),
                              Pressable(
                                label: 'gate.remove'.tr,
                                onTap: () => unawaited(controller.removePerson(p)),
                                child: Padding(padding: const EdgeInsets.all(8), child: Icon(PhosphorIconsRegular.trash, size: 18, color: context.app.ink)),
                              ),
                            ],
                          ),
                        ),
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

class _AskSheet extends StatefulWidget {
  const _AskSheet();

  @override
  State<_AskSheet> createState() => _AskSheetState();
}

class _AskSheetState extends State<_AskSheet> {
  GatePassController get _c => Get.find<GatePassController>();
  late String _child = _c.children.first;
  var _day = Clock.now();
  // No guessed time: the app does not know this school's hours here, and "an hour from now" at night was a time it is shut.
  TimeOfDay? _at;
  String? _person;
  final _reason = TextEditingController();
  final _collector = TextEditingController();

  @override
  void dispose() {
    _reason.dispose();
    _collector.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final people = _c.view.value?.people.where((p) => p.studentId == _child).toList() ?? const <PickupPerson>[];
    final t = _at;
    final at = t == null ? null : DateTime(_day.year, _day.month, _day.day, t.hour, t.minute);
    return SheetBody(
      padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
      footer: Obx(() => Btn('gate.ask', expand: true, loading: _c.busy.value, onPressed: () async {
        if (!SheetBody.valid()) return;
        if (at == null) {
          showProblems(const {'leaveAt': 'gate.choose_time'});
          return;
        }
        final ok = await _c.ask(studentId: _child, leaveAt: at, reason: _reason.text.trim(), pickupId: _person, collector: _collector.text.trim());
        if (ok) Get.back<void>();
      })),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text('gate.leave_early'.tr, style: context.type.h2),
          const SizedBox(height: kFormGap),
          if (_c.children.length > 1) ...[
            FormGroup('common.for_child', child: Wrap(spacing: 8, runSpacing: 8, children: [
              for (final id in _c.children) Chip2((_c.names[id] ?? '').split(' ').first, on: id == _child, onTap: () => setState(() { _child = id; _person = null; })),
            ])),
            const SizedBox(height: kFormGap),
          ],
          ProblemSpot(const ['leaveAt'], watch: at, child: Pressable(
            label: 'gate.when'.tr,
            onTap: () async {
              final d = await showDatePicker(context: context, firstDate: Clock.now(), lastDate: Clock.now().add(const Duration(days: 30)), initialDate: _day);
              if (d == null || !context.mounted) return;
              final t = await showTimePicker(context: context, initialTime: _at ?? TimeOfDay.fromDateTime(Clock.now()));
              if (t != null) setState(() { _day = d; _at = t; });
            },
            child: EduCard(
              padding: const EdgeInsets.all(16),
              child: Row(children: [Expanded(child: Text('gate.when'.tr, style: context.type.ts)), Text(at == null ? 'gate.choose'.tr : _when(at), style: context.type.cap)]),
            ),
          )),
          const SizedBox(height: kFormGap),
          Field(controller: _reason, name: 'reason', label: 'gate.reason'.tr, hint: 'field.gate_reason_example', help: 'field.gate_reason', maxLines: 2, maxLength: 300, validator: Validators.text(min: 3, max: 300)),
          const SizedBox(height: kFormGap),
          FormGroup('gate.who_collects', child: ProblemSpot(const ['pickupId'], watch: _person, child: Wrap(spacing: 8, runSpacing: 8, children: [
            for (final p in people) Chip2(p.name, on: p.id == _person, onTap: () => setState(() => _person = p.id)),
            Chip2('gate.someone_else'.tr, on: _person == null, onTap: () => setState(() => _person = null)),
          ]))),
          if (_person == null) ...[const SizedBox(height: kFormGap), Field(controller: _collector, name: 'collector', label: 'gate.their_name'.tr, hint: 'field.name_example', help: 'field.person_name', keyboard: TextInputType.name, maxLength: 80, validator: Validators.name)],
        ],
      ),
    );
  }
}

class _PersonSheet extends StatefulWidget {
  const _PersonSheet();

  @override
  State<_PersonSheet> createState() => _PersonSheetState();
}

class _PersonSheetState extends State<_PersonSheet> {
  GatePassController get _c => Get.find<GatePassController>();
  late final _for = {..._c.children};
  final _name = TextEditingController();
  final _relation = TextEditingController();
  final _phone = TextEditingController();
  String? _photo;

  @override
  void dispose() {
    _name.dispose();
    _relation.dispose();
    _phone.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SheetBody(
    padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
    // With every child unticked there is nobody to collect: Add waits for one, never presses into nothing.
    footer: Obx(() => Btn('gate.add_person', expand: true, loading: _c.busy.value, onPressed: _for.isEmpty ? null : () async {
      if (!SheetBody.valid()) return;
      final ok = await _c.addPerson(studentIds: _for.toList(), name: _name.text.trim(), relation: _relation.text.trim(), phone: _phone.text.trim(), photoPath: _photo);
      if (ok) Get.back<void>();
    })),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text('gate.add_person'.tr, style: context.type.h2),
        const SizedBox(height: 6),
        Text('gate.add_person_body'.tr, style: context.type.s),
        const SizedBox(height: kFormGap),
        if (_c.children.length > 1) ...[
          FormGroup('gate.may_collect', child: Wrap(spacing: 8, runSpacing: 8, children: [
            for (final id in _c.children)
              Chip2((_c.names[id] ?? '').split(' ').first, on: _for.contains(id), onTap: () => setState(() => _for.contains(id) ? _for.remove(id) : _for.add(id))),
          ])),
          const SizedBox(height: kFormGap),
        ],
        Field(controller: _name, name: 'name', label: 'gate.their_name'.tr, hint: 'field.name_example', help: 'field.person_name', keyboard: TextInputType.name, maxLength: 80, validator: Validators.name),
        const SizedBox(height: kFormGap),
        Field(controller: _relation, name: 'relation', label: 'gate.relation'.tr, hint: 'gate.relation_hint'.tr, help: 'field.relation', maxLength: 40, validator: Validators.text(min: 2, max: 40)),
        const SizedBox(height: kFormGap),
        Field(controller: _phone, name: 'phone', label: 'gate.phone_optional'.tr, help: 'field.phone_optional', keyboard: TextInputType.phone, maxLength: 24, validator: (v) => Validators.phone(v, optional: true)),
        const SizedBox(height: kFormGap),
        // Their photo, for the gate to see it is them: needed where the school asks for one.
        ProblemSpot(const ['photoFileId'], watch: _photo, child: Align(
          alignment: AlignmentDirectional.centerStart,
          child: _photo == null
              ? Btn(_c.view.value?.photoRequired ?? false ? 'gate.take_photo' : 'gate.take_photo_optional', icon: PhosphorIconsRegular.camera, kind: BtnKind.quiet,
                  onPressed: () async { final p = await _c.takePhoto(); if (p != null) setState(() => _photo = p); })
              : Chip2('gate.photo_taken'.tr, icon: PhosphorIconsRegular.x, onTap: () => setState(() => _photo = null)),
        )),
      ],
    ),
  );
}
