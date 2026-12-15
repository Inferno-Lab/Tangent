import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/validators.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/features/profile/controllers/profile_controller.dart';
import 'package:tangent/features/profile/widgets/profile_sections.dart';

/// The words for each field a family may correct (students.correctable).
const _label = {'name': 'correct.field_name', 'nameLocal': 'correct.field_name_local', 'dob': 'correct.field_dob', 'bloodGroup': 'correct.field_blood_group'};
const _status = {'pending': 'correct.status_pending', 'approved': 'correct.status_approved', 'rejected': 'correct.status_rejected'};

/// A row on the profile that opens the sheet, saying how many requests still wait.
class CorrectionLink extends StatelessWidget {
  const CorrectionLink({required this.controller, super.key});

  final ProfileController controller;

  @override
  Widget build(BuildContext context) {
    final waiting = controller.corrections?.asks.where((a) => a.status == 'pending').length ?? 0;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionLabel('correct.section'.tr),
        EduCard(
          child: LinkRow(
            icon: PhosphorIconsRegular.pencilSimpleLine,
            label: 'correct.ask',
            detail: waiting > 0 ? 'correct.waiting'.trn(waiting) : null,
            onTap: () => unawaited(showSheet<void>(_CorrectionSheet(controller: controller))),
          ),
        ),
      ],
    );
  }
}

class _CorrectionSheet extends StatefulWidget {
  const _CorrectionSheet({required this.controller});

  final ProfileController controller;

  @override
  State<_CorrectionSheet> createState() => _CorrectionSheetState();
}

class _CorrectionSheetState extends State<_CorrectionSheet> {
  ProfileController get _c => widget.controller;
  late String _field = _c.corrections!.fields.first.$1;
  final _value = TextEditingController();
  final _note = TextEditingController();
  DateTime? _day;
  bool _busy = false;

  @override
  void dispose() {
    _value.dispose();
    _note.dispose();
    super.dispose();
  }

  String _shown(String field, String v) => v.isEmpty ? '—' : field == 'dob' ? DateFormat('d MMM y').format(DateTime.parse(v)) : v;

  @override
  Widget build(BuildContext context) {
    final view = _c.corrections!;
    final dob = _field == 'dob';
    return SheetBody(
      padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
      footer: Btn('correct.send', expand: true, loading: _busy, onPressed: () async {
        if (!SheetBody.valid()) return;
        if (dob && _day == null) {
          showProblems(const {'value': 'correct.choose_date'});
          return;
        }
        setState(() => _busy = true);
        final value = dob ? DateFormat('yyyy-MM-dd', 'en').format(_day!) : _value.text.trim();
        final ok = await _c.askCorrection(_field, value, _note.text.trim());
        if (mounted) setState(() => _busy = false);
        if (ok) Get.back<void>();
      }),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text('correct.title'.tr, style: context.type.h2),
          const SizedBox(height: 8),
          Text('correct.body'.tr, style: context.type.s),
          const SizedBox(height: kFormGap),
          FormGroup('correct.what', child: Wrap(spacing: 8, runSpacing: 8, children: [
            for (final (key, _) in view.fields) Chip2((_label[key] ?? key).tr, on: key == _field, onTap: () => setState(() => _field = key)),
          ])),
          const SizedBox(height: kFormGap),
          Text('correct.now'.trp({'value': _shown(_field, view.fields.firstWhere((f) => f.$1 == _field).$2)}), style: context.type.s),
          const SizedBox(height: kFormGap),
          if (dob)
            ProblemSpot(const ['value'], watch: _day, child: Pressable(
              label: 'correct.should_be'.tr,
              onTap: () async {
                final now = Clock.now();
                final d = await showDatePicker(context: context, firstDate: DateTime(now.year - 30), lastDate: now.subtract(const Duration(days: 1)), initialDate: _day ?? DateTime(now.year - 8));
                if (d != null) setState(() => _day = d);
              },
              child: EduCard(
                padding: const EdgeInsets.all(16),
                child: Row(children: [
                  Expanded(child: Text('correct.should_be'.tr, style: context.type.ts)),
                  const SizedBox(width: 10),
                  Text(_day == null ? 'correct.choose'.tr : DateFormat('d MMM y').format(_day!), style: context.type.t),
                ]),
              ),
            ))
          else
            Field(controller: _value, name: 'value', label: 'correct.should_be'.tr, maxLength: 80, validator: Validators.text(max: 80)),
          const SizedBox(height: kFormGap),
          Field(controller: _note, name: 'note', label: 'correct.why'.tr, hint: 'correct.why_hint'.tr, maxLines: 2, maxLength: 300, validator: Validators.text(max: 300, optional: true)),
          if (view.asks.isNotEmpty) ...[
            const SizedBox(height: kFormGap),
            SectionLabel('correct.asked'.tr),
            for (final a in view.asks)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('correct.change'.trp({'field': (_label[a.field] ?? a.field).tr, 'from': _shown(a.field, a.from), 'to': _shown(a.field, a.value)}), style: context.type.t),
                  const SizedBox(height: 2),
                  Text(
                    a.answer.isEmpty ? (_status[a.status] ?? a.status).tr : 'correct.declined_because'.trp({'note': a.answer}),
                    style: context.type.cap.copyWith(color: a.status == 'rejected' ? context.app.badText : context.app.ink2),
                  ),
                ]),
              ),
          ],
        ],
      ),
    );
  }
}
