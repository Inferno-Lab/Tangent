import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:intl/intl.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/validators.dart';
import 'package:tangent/core/widgets/glass_controls.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/school_life.dart';
import 'package:tangent/features/school_life/controllers/school_life_controllers.dart';

/// Asks for leave: its kind, the days (or half of one) and why.
class LeaveSheet extends StatefulWidget {
  const LeaveSheet({required this.day, this.type, super.key});

  final MyStaffDay day;

  /// The kind chosen to begin with (its tile was tapped).
  final String? type;

  @override
  State<LeaveSheet> createState() => _LeaveSheetState();
}

class _LeaveSheetState extends State<LeaveSheet> {
  late var _type = widget.day.types.firstWhere((t) => t.key == widget.type, orElse: () => widget.day.types.first);
  var _from = Clock.now();
  var _to = Clock.now();
  var _half = 0;
  final _reason = TextEditingController();

  StaffTimeController get _c => Get.find<StaffTimeController>();

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  Future<DateTime?> _pick(DateTime at, {DateTime? first}) {
    final now = Clock.now();
    return showDatePicker(context: context, firstDate: first ?? now.subtract(const Duration(days: 30)), lastDate: now.add(const Duration(days: 365)), initialDate: at);
  }

  Widget _date(String label, DateTime v, ValueChanged<DateTime> set, {DateTime? first}) => ProblemSpot([label == 'staff.from' ? 'from' : 'to'], watch: v, child: Pressable(
    label: label.tr,
    onTap: () async {
      final d = await _pick(v, first: first);
      if (d != null) setState(() => set(d));
    },
    child: EduCard(
      padding: const EdgeInsets.all(16),
      child: Row(
        children: [
          Expanded(child: Text(label.tr, style: context.type.ts)),
          Text(DateFormat('d MMM y').format(v), style: context.type.cap),
        ],
      ),
    ),
  ));

  @override
  Widget build(BuildContext context) {
    final halves = _type.halfDays;
    return SheetBody(
      padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
      footer: Obx(() => Btn('staff.send', expand: true, loading: _c.busy.value, onPressed: () async {
        if ((_to.isBefore(_from) && _half == 0) || !SheetBody.valid()) return;
        final ok = await _c.askLeave(type: _type.key, from: _from, to: _to, halfDay: halves && _half > 0 ? (_half == 1 ? 'am' : 'pm') : null, reason: _reason.text.trim());
        if (ok) Get.back<void>();
      })),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text('staff.ask_for_leave'.tr, style: context.type.h2),
          const SizedBox(height: kFormGap),
          FormGroup('staff.leave_kind', child: ProblemSpot(const ['type'], watch: _type, child: Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [for (final t in widget.day.types) Chip2(t.name, on: t.key == _type.key, onTap: () => setState(() => _type = t))],
          ))),
          if (halves) ...[
            const SizedBox(height: kFormGap),
            FormGroup('staff.how_long', child: GlassSegmented(labels: const ['staff.whole_days', 'staff.morning', 'staff.afternoon'], index: _half, flat: true, semanticLabel: 'staff.how_long'.tr, onChanged: (i) => setState(() => _half = i))),
          ],
          const SizedBox(height: kFormGap),
          _date('staff.from', _from, (d) {
            _from = d;
            if (_to.isBefore(d)) _to = d;
          }),
          // A half day has no end date; its row keeps its room so the sheet does not jump as the choice changes.
          if (halves)
            Visibility(
              visible: _half == 0,
              maintainSize: true,
              maintainAnimation: true,
              maintainState: true,
              child: Padding(padding: const EdgeInsets.only(top: 8), child: _date('staff.to', _to, (d) => _to = d, first: _from)),
            )
          else ...[const SizedBox(height: 8), _date('staff.to', _to, (d) => _to = d, first: _from)],
          const SizedBox(height: kFormGap),
          Field(controller: _reason, name: 'reason', label: 'staff.reason_optional'.tr, hint: 'field.staff_reason_example', help: 'field.staff_reason', maxLines: 2, maxLength: 500, validator: Validators.text(max: 500, optional: true)),
        ],
      ),
    );
  }
}
