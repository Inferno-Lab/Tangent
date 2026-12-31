import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/school_life.dart';
import 'package:tangent/features/school_life/widgets/leave_sheet.dart';

String _days(double n) => n == n.roundToDouble() ? '${n.toInt()}' : n.toStringAsFixed(1);
String _day(String d) => DateFormat('d MMM').format(DateTime.parse(d));

/// What is left of each kind of leave, two to a row; the kinds with no number kept are chips under them. A tap asks for it.
class LeaveLeft extends StatelessWidget {
  const LeaveLeft({required this.day, super.key});

  final MyStaffDay day;

  VoidCallback? _ask(String type) => day.types.any((t) => t.key == type) ? () => unawaited(showSheet<void>(LeaveSheet(day: day, type: type))) : null;

  @override
  Widget build(BuildContext context) {
    final counted = day.balances.where((b) => b.available != null).toList();
    final free = day.balances.where((b) => b.available == null).toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (counted.isNotEmpty) SectionLabel('staff.balances'.tr, top: 24),
        for (var i = 0; i < counted.length; i += 2) ...[
          if (i > 0) const SizedBox(height: 8),
          IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Expanded(child: _tile(context, counted[i])),
                if (i + 1 < counted.length) ...[const SizedBox(width: 8), Expanded(child: _tile(context, counted[i + 1]))],
              ],
            ),
          ),
        ],
        if (free.isNotEmpty) ...[
          SectionLabel('staff.as_needed'.tr, top: 24),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final b in free)
                Chip2(b.used == 0 ? b.name : '${b.name} · ${'staff.taken_n'.trp({'n': _days(b.used)})}', onTap: _ask(b.type)),
            ],
          ),
        ],
      ],
    );
  }

  Widget _tile(BuildContext context, LeaveBalanceRow b) {
    final c = context.app;
    final left = b.available!;
    final all = left + b.used + b.pending;
    final ask = _ask(b.type);
    return Pressable(
      onTap: ask,
      label: '${b.name}, ${'staff.left_n'.trp({'n': _days(left)})}, ${'staff.taken_n'.trp({'n': _days(b.used)})}',
      button: ask != null,
      child: EduCard(
        radius: AppRadius.panel,
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(child: Text(b.name, style: context.type.capB.copyWith(color: c.ink2))),
                if (ask != null) ...[const SizedBox(width: 8), Icon(PhosphorIconsRegular.plus, size: 16, color: c.ink3)],
              ],
            ),
            const Spacer(),
            const SizedBox(height: 12),
            Text('staff.left_n'.trp({'n': _days(left)}), style: context.type.h2.copyWith(color: left > 0 ? c.ink : c.ink3)),
            const SizedBox(height: 8),
            ClipRRect(
              borderRadius: BorderRadius.circular(AppRadius.hair),
              child: LinearProgressIndicator(value: all <= 0 ? 0 : (left / all).clamp(0, 1), minHeight: 4, color: c.spectrumFor('teal').fill, backgroundColor: c.line),
            ),
            const SizedBox(height: 8),
            Text('staff.taken_n'.trp({'n': _days(b.used)}), style: context.type.cap),
          ],
        ),
      ),
    );
  }
}

/// The leave they asked for, one card: its first day, its kind, how long, and where it stands.
class LeaveAsked extends StatelessWidget {
  const LeaveAsked({required this.requests, required this.onWithdraw, super.key});

  final List<StaffLeaveRequest> requests;
  final Future<void> Function(String id) onWithdraw;

  String _when(StaffLeaveRequest r) => [
    r.from == r.to ? _day(r.from) : '${_day(r.from)} – ${_day(r.to)}',
    if (r.halfDay != null) (r.halfDay == 'am' ? 'staff.morning' : 'staff.afternoon').tr,
    'staff.days_n'.trn(r.days, {'n': _days(r.days)}),
  ].join(' · ');

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionLabel('staff.requests'.tr, top: 24),
        EduCard(
          child: Column(
            children: [
              for (final (i, r) in requests.indexed) ...[
                if (i > 0) const Hr(indent: 72),
                Padding(
                  padding: const EdgeInsets.all(16),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      DateLeaf(DateTime.parse(r.from)),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Expanded(child: Text(r.typeName, style: context.type.ts)),
                                const SizedBox(width: 8),
                                Stamp(
                                  'staff.status_${r.status}'.tr,
                                  color: switch (r.status) { 'approved' => c.okText, 'rejected' => c.badText, 'pending' => c.lateText, _ => c.ink2 },
                                ),
                              ],
                            ),
                            Text(_when(r), style: context.type.cap),
                            if (r.note.isNotEmpty) Text(r.note, style: context.type.cap),
                            if (r.status == 'pending') ...[
                              const SizedBox(height: 8),
                              Btn('staff.withdraw', small: true, kind: BtnKind.quiet, action: () => onWithdraw(r.id)),
                            ],
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }
}
