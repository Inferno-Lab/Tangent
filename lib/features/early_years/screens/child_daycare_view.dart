import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:intl/intl.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/act.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/formatters.dart';
import 'package:tangent/core/utils/schedule.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/early_years.dart';
import 'package:tangent/data/models/school_life.dart' show Named;
import 'package:tangent/features/early_years/controllers/child_controllers.dart';
import 'package:tangent/features/early_years/widgets/parts.dart';

const _week = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/// A weekday by the server's key, short, in the reader's language (1 January 2024 was a Monday).
String _dayName(String key) => DateFormat.E().format(DateTime(2024, 1, 1 + _week.indexOf(key)));

/// The child's daycare: what is booked, the days they stayed, and asking for a place.
class ChildDaycareView extends GetView<ChildDaycareController> {
  const ChildDaycareView({super.key});

  @override
  Widget build(BuildContext context) => Obx(() {
    controller.state.value;
    final c = context.app;
    final d = controller.daycare.value;
    final date = DateFormat('d MMM y');
    return PageFrame(
      leading: const BackGlass(),
      onRefresh: controller.load,
      bottomBarHeight: 56,
      bottomBar: (controller.isLoading ? SchoolConfig.familiesAsk('daycare') : d != null && d.canAsk && d.plans.isNotEmpty)
          ? Btn('daycare.ask', expand: true, onPressed: controller.isLoading ? null : () => unawaited(showSheet<void>(_AskSheet(d!.plans))))
          : null,
      children: [
        const Rise(child: PageTitle('daycare.title')),
        ViewStateView(
          state: controller.state.value,
          skeleton: Skeleton([
            const SizedBox(height: 16),
            SkeletonCards(
              1,
              (i) => [
                SkeletonRow([context.type.ts], end: const SkeletonBox.stamp(56), padding: EdgeInsets.zero),
                const SizedBox(height: 4),
                SkeletonText(context.type.s, .5),
                SkeletonText(context.type.cap, .4),
                const SizedBox(height: 12),
                const SkeletonBox.button(),
              ],
            ),
            const SkeletonLabel(width: 88),
            SkeletonRows(4, (i) => SkeletonRow([context.type.ts], i: i, end: const SkeletonBox(width: 96, height: 10))),
          ]),
          onRetry: controller.load,
          errorKey: controller.errorMessage.value,
          emptyArt: EmptyArt.daycare,
          emptyTitle: 'daycare.empty',
          emptyBody: d != null && d.canAsk && d.plans.isNotEmpty ? 'daycare.empty_ask' : 'daycare.empty_body',
          child: d == null
              ? const SizedBox.shrink()
              : Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const SizedBox(height: 16),
                    for (final b in d.bookings)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: EduCard(
                          padding: const EdgeInsets.all(16),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              Row(
                                children: [
                                  Expanded(child: Text(b.plan, style: context.type.ts)),
                                  const SizedBox(width: 10),
                                  Stamp('daycare.is_${b.status}'.tr, color: switch (b.status) { 'on' => c.okText, 'declined' => c.badText, 'ended' => c.ink2, _ => c.lateText }),
                                ],
                              ),
                              const SizedBox(height: 4),
                              Text(b.days.map(_dayName).join(', '), style: context.type.s),
                              Text(
                                b.to == null ? 'daycare.since'.trp({'date': date.format(DateTime.parse(b.from))}) : 'health.dates'.trp({'from': date.format(DateTime.parse(b.from)), 'to': date.format(DateTime.parse(b.to!))}),
                                style: context.type.cap,
                              ),
                              if (b.note.isNotEmpty) Text(b.note, style: context.type.cap),
                              if (b.status == 'on' || b.status == 'asked') ...[
                                const SizedBox(height: 12),
                                Btn('daycare.end', small: true, kind: BtnKind.quiet, action: () => controller.end(b)),
                              ],
                            ],
                          ),
                        ),
                      ),
                    if (d.days.isNotEmpty) ...[
                      SectionLabel('daycare.days'.tr),
                      RowsCard([
                        for (final x in d.days)
                          Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                            child: Row(
                              children: [
                                Expanded(child: Text(dayLabel(x.date), style: context.type.ts)),
                                const SizedBox(width: 10),
                                Flexible(
                                  child: Text(
                                    [
                                      if (x.inAt.isNotEmpty) x.outAt.isEmpty ? 'daycare.in_at'.trp({'time': timeLabel(x.inAt)}) : 'daycare.from_to'.trp({'from': timeLabel(x.inAt), 'to': timeLabel(x.outAt)}),
                                      if (x.late > 0) 'daycare.late'.trp({'amount': Formatters.money(x.late)}),
                                    ].join(' · '),
                                    textAlign: TextAlign.end,
                                    style: context.type.cap,
                                  ),
                                ),
                              ],
                            ),
                          ),
                      ]),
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
  const _AskSheet(this.plans);

  final List<DaycarePlan> plans;

  @override
  State<_AskSheet> createState() => _AskSheetState();
}

class _AskSheetState extends State<_AskSheet> {
  ChildDaycareController get _c => Get.find<ChildDaycareController>();
  late String _plan = widget.plans.first.key;
  final _open = [for (final (i, d) in _week.indexed) if (!weeklyOffDays.contains(i + 1)) d];
  late final _days = {..._open};
  var _from = Clock.now().add(const Duration(days: 1));
  final _note = TextEditingController();

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SheetBody(
    padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
    footer: Obx(() => Btn('daycare.send', expand: true, loading: _c.busy.value, onPressed: () async {
      if (!SheetBody.valid()) return;
      if (_days.isEmpty) return showProblems(const {'days': 'daycare.choose_days'});
      if (await _c.ask(_plan, _from, _week.where(_days.contains).toList(), _note.text.trim())) Get.back<void>();
    })),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text('daycare.ask'.tr, style: context.type.h2),
        const SizedBox(height: kFormGap),
        ProblemSpot(
          const ['plan'],
          watch: _plan,
          child: FormGroup(
            'daycare.plan',
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (final p in widget.plans)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Pressable(
                      label: p.name,
                      selected: _plan == p.key,
                      onTap: () => setState(() => _plan = p.key),
                      child: EduCard(
                        padding: const EdgeInsets.all(16),
                        ring: _plan == p.key ? context.app.brand : null,
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [Text(p.name, style: context.type.ts), Text('daycare.from_to'.trp({'from': timeLabel(p.from), 'to': timeLabel(p.to)}), style: context.type.cap)],
                              ),
                            ),
                            const SizedBox(width: 12),
                            Text('daycare.per_${p.by}'.trp({'price': Formatters.money(p.price)}), style: context.type.capB),
                          ],
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 8),
        ProblemSpot(
          const ['days'],
          watch: _days.length,
          child: FormGroup(
            'daycare.which_days',
            child: Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final Named d in [for (final k in _open) (key: k, name: _dayName(k))])
                  Chip2(d.name, on: _days.contains(d.key), onTap: () => setState(() => _days.contains(d.key) ? _days.remove(d.key) : _days.add(d.key))),
              ],
            ),
          ),
        ),
        const SizedBox(height: kFormGap),
        ProblemSpot(const ['from'], watch: _from, child: PickRow('daycare.starts', value: dayLabel(dayKey(_from)), onTap: () async {
          final d = await showDatePicker(context: context, firstDate: Clock.now(), lastDate: Clock.now().add(const Duration(days: 365)), initialDate: _from);
          if (d != null) setState(() => _from = d);
        })),
        const SizedBox(height: kFormGap),
        Field(controller: _note, name: 'note', label: 'daycare.note'.tr, hint: 'daycare.note_example', maxLength: 300),
      ],
    ),
  );
}
