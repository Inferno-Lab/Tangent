import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/services/theme_service.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/formatters.dart';
import 'package:tangent/core/utils/haptics.dart';
import 'package:tangent/core/widgets/app_icons.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/glass_controls.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/features/fees/controllers/fees_controller.dart';
import 'package:tangent/features/fees/screens/receipt_view.dart' show paymentMethod;
import 'package:tangent/features/fees/widgets/pay_sheet.dart';

String _day(DateTime d) => DateFormat('d MMMM').format(d);

/// What Fees shows under its title: the next payment, the two tabs, the rows of the open tab and the reminder.
class FeesBody extends StatelessWidget {
  const FeesBody({super.key});

  @override
  Widget build(BuildContext context) {
    final controller = Get.find<FeesController>();
    return Obx(() {
      // Each load (a pull, a payment, the other child) ends by setting the state: the body is built again from it.
      controller.state.value;
      final account = controller.account;
      if (account == null) return const SizedBox.shrink();
      final open = account.installments.where((i) => !i.paid).toList()..sort((a, b) => a.dueDate.compareTo(b.dueDate));
      final receipts = [...account.receipts]..sort((a, b) => b.paidOn.compareTo(a.paidOn));
      final next = controller.next;
      final paidTab = controller.showPaid.value;
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const SizedBox(height: 20),
          Rise(child: _NextCard(next: next, open: open, total: controller.total, paid: controller.paid, year: account.academicYear)),
          const SizedBox(height: 24),
          _Tabs(
            index: paidTab ? 1 : 0,
            labels: [('fees.to_pay'.tr, open.length), ('fees.paid'.tr, receipts.length)],
            onChanged: (i) => controller.showPaid.value = i == 1,
          ),
          if (!paidTab) ..._toPay(context, open) else ..._paid(context, receipts),
          if (!paidTab && next != null && !next.checking) ...[const SizedBox(height: 20), Rise(index: 3, child: _Reminder(next: next))],
        ],
      );
    });
  }

  /// What is left, under the day it is due: a day gone by in the bad colour.
  List<Widget> _toPay(BuildContext context, List<Installment> open) {
    if (open.isEmpty) return const [EmptyState(art: EmptyArt.fees, title: 'fees.nothing_to_pay', body: 'fees.nothing_to_pay_body')];
    final c = context.app;
    final groups = <DateTime, List<Installment>>{};
    for (final i in open) {
      groups.putIfAbsent(DateTime(i.dueDate.year, i.dueDate.month, i.dueDate.day), () => []).add(i);
    }
    final online = SchoolConfig.hasFeature('fees.onlinePayment');
    return [
      for (final (n, MapEntry(key: day, value: items)) in groups.entries.indexed) ...[
        const SizedBox(height: 20),
        Rise(
          index: n + 1,
          child: _Group(
            label: (Formatters.daysUntil(day) < 0 ? 'fees.was_due' : 'fees.due_on').trp({'date': _day(day)}),
            colour: Formatters.daysUntil(day) < 0 ? AppPalette.of(c.dark ? 'dark' : 'light', 'bad') : c.ink2,
            rows: [
              for (final i in items)
                _Row(
                  title: i.title,
                  line: i.checking
                      ? 'fees.checking'.trp({'number': i.check!.utr})
                      : i.check != null
                      ? 'fees.not_received'.trp({'reason': i.check!.note})
                      : i.due < i.amount
                      ? 'fees.part_paid'.trp({'paid': Formatters.money(i.amount - i.due), 'total': Formatters.money(i.amount)})
                      : i.full == null
                      ? null
                      : 'fees.after_concession'.trp({'full': Formatters.money(i.full!), 'concession': i.concession}),
                  amount: i.due,
                  say: 'fees.pay_row'.trp({'title': i.title, 'amount': Formatters.money(i.due)}),
                  end: i.checking
                      ? Icon(PhosphorIconsRegular.hourglassMedium, size: 20, color: c.ink3)
                      : online
                      ? Icon(PhosphorIconsBold.caretRight, size: 16, color: c.ink3)
                      : null,
                  onTap: online && !i.checking ? () => unawaited(openPaySheet(i)) : null,
                ),
            ],
          ),
        ),
      ],
    ];
  }

  /// Each payment, newest first, opening its receipt.
  List<Widget> _paid(BuildContext context, List<Receipt> receipts) {
    if (receipts.isEmpty) return const [EmptyState(art: EmptyArt.fees, title: 'fees.nothing_paid', body: 'fees.nothing_paid_body')];
    final c = context.app;
    final controller = Get.find<FeesController>();
    return [
      const SizedBox(height: 20),
      Rise(
        index: 1,
        child: _Group(
          label: 'fees.paid_newest'.tr,
          colour: c.ink2,
          rows: [
            for (final r in receipts)
              _Row(
                title: r.title,
                line: '${_day(r.paidOn)} · ${paymentMethod(r.method)}',
                amount: r.amount,
                say: 'fees.receipt_for'.trp({'title': r.title}),
                end: Icon(PhosphorIconsRegular.receipt, size: 20, color: c.ink3),
                onTap: () => unawaited(Get.toNamed<void>(AppRoutes.receipt, arguments: receiptArgs(r, controller))),
              ),
          ],
        ),
      ),
      if (SchoolConfig.hasFeature('fees.taxStatement')) ...[
        const SizedBox(height: 20),
        Rise(
          index: 2,
          child: _Group(
            label: 'fees.tax_statement'.tr,
            colour: c.ink2,
            rows: [
              for (final y in controller.taxYears)
                _Row(
                  title: 'fees.tax_year'.trp({'year': controller.taxYearLabel(y)}),
                  line: 'fees.tax_statement_line'.tr,
                  say: 'fees.tax_statement_for'.trp({'year': controller.taxYearLabel(y)}),
                  end: Icon(PhosphorIconsRegular.filePdf, size: 20, color: c.ink3),
                  onTap: () => unawaited(controller.openTaxStatement(y)),
                ),
            ],
          ),
        ),
      ],
    ];
  }
}

/// [FeesBody] while it loads: the deep card, the two tabs and what is left to pay, each in its room.
class FeesToCome extends StatelessWidget {
  const FeesToCome({super.key});

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final t = context.type.t.copyWith(height: 1.3);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 20),
        SkeletonBlock(color: c.deep, padding: const EdgeInsets.all(20), [
          Row(children: [Expanded(child: SkeletonText(t, .6)), const SizedBox(width: 12), const SkeletonBox(width: 76, height: 29, radius: 14)]),
          const SizedBox(height: 16),
          SkeletonText(context.type.dl.copyWith(height: 1), .5),
          const SizedBox(height: 8),
          SkeletonText(context.type.b, .4),
          const SizedBox(height: 20),
          SkeletonBox(height: SchoolConfig.hasFeature('fees.onlinePayment') ? 56 : 46, radius: SchoolConfig.hasFeature('fees.onlinePayment') ? 28 : AppRadius.field),
          const SizedBox(height: 20),
          Container(height: 1, color: c.onDeep.withValues(alpha: .16)),
          const SizedBox(height: 16),
          const SkeletonBox(height: 8, radius: 4),
          const SizedBox(height: 10),
          Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [SkeletonText(context.type.s, 104), SkeletonText(context.type.s, 104)]),
        ]),
        const SizedBox(height: 24),
        _Tabs(index: 0, labels: [('fees.to_pay'.tr, null), ('fees.paid'.tr, null)], onChanged: (_) {}),
        const SizedBox(height: 20),
        Padding(padding: const EdgeInsetsDirectional.only(start: 4, bottom: 8), child: SkeletonText(context.type.ts, 120)),
        SkeletonRows(
          2,
          (i) => Container(
            constraints: const BoxConstraints(minHeight: 60),
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            child: Row(children: [Expanded(child: SkeletonText(t, i == 0 ? .6 : .72)), const SizedBox(width: 12), SkeletonText(context.type.t, 64), const SizedBox(width: 12), const SkeletonBox(width: 10)]),
          ),
        ),
      ],
    );
  }
}

/// The deep card: the next fee, its amount, when it was or is due and the Pay button (or the office), then the year's
/// progress; with nothing left, the year paid in full.
class _NextCard extends StatelessWidget {
  const _NextCard({required this.next, required this.open, required this.total, required this.paid, required this.year});

  final Installment? next;
  final List<Installment> open;
  final num total;
  final num paid;
  final String year;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final next = this.next;
    final payable = [for (final i in open) if (!i.checking) i];
    final soft = c.onDeep.withValues(alpha: .78);
    return Semantics(
      container: true,
      label: 'fees.next_payment'.tr,
      child: Container(
        padding: const EdgeInsets.all(20),
        decoration: BoxDecoration(color: c.deep, borderRadius: BorderRadius.circular(AppRadius.card)),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (next == null)
              Row(
                children: [
                  Container(
                    width: 48,
                    height: 48,
                    decoration: BoxDecoration(color: AppPalette.of(c.dark ? 'dark' : 'light', 'ok'), shape: BoxShape.circle),
                    child: Icon(PhosphorIconsBold.check, size: 24, color: c.onDeep),
                  ),
                  const SizedBox(width: 16),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('fees.all_paid_title'.tr, style: context.type.h2.copyWith(color: c.onDeep)),
                        const SizedBox(height: 2),
                        Text('fees.nothing_more'.trp({'year': year.replaceAll('-', '–')}), style: context.type.b.copyWith(color: soft)),
                      ],
                    ),
                  ),
                ],
              )
            else ...[
              _Head(item: next),
              const SizedBox(height: 16),
              Text(Formatters.money(next.due), style: context.type.dl.copyWith(color: c.onDeep, height: 1)),
              const SizedBox(height: 8),
              Text(_when(next), style: context.type.b.copyWith(color: soft)),
              const SizedBox(height: 20),
              if (SchoolConfig.hasFeature('fees.onlinePayment') && !next.checking) ...[
                Btn(
                  'fees.pay_amount'.trp({'amount': Formatters.money(next.due)}),
                  kind: BtnKind.bright,
                  expand: true,
                  height: 56,
                  pill: true,
                  onPressed: () => unawaited(openPaySheet(next)),
                ),
                // Everything still due, in one checkout and on one receipt.
                if (payable.length > 1)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  // The card's own colour: a second, quieter way under the bright one.
                  child: Btn(
                    'fees.pay_all'.trp({'amount': Formatters.money(payable.fold<num>(0, (a, i) => a + i.due))}),
                    kind: BtnKind.ink,
                    expand: true,
                    height: 48,
                    pill: true,
                    onPressed: () => unawaited(openPaySheetFor(payable)),
                  ),
                ),
              ] else
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                  decoration: BoxDecoration(color: c.onDeep.withValues(alpha: .1), borderRadius: BorderRadius.circular(AppRadius.field)),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Icon(next.checking ? PhosphorIconsRegular.hourglassMedium : PhosphorIconsRegular.storefront, size: 20, color: c.onDeep),
                      const SizedBox(width: 12),
                      Expanded(child: Text(next.checking ? 'fees.checking_line'.tr : 'fees.at_office'.tr, style: context.type.b.copyWith(color: c.onDeep))),
                    ],
                  ),
                ),
            ],
            const SizedBox(height: 20),
            Container(height: 1, color: c.onDeep.withValues(alpha: .16)),
            const SizedBox(height: 16),
            Semantics(
              label: 'fees.progress'.trp({'paid': Formatters.money(paid), 'total': Formatters.money(total)}),
              excludeSemantics: true,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  ClipRRect(
                    borderRadius: BorderRadius.circular(AppRadius.pill),
                    child: Container(
                      height: 8,
                      color: c.onDeep.withValues(alpha: .16),
                      alignment: AlignmentDirectional.centerStart,
                      child: TweenAnimationBuilder<double>(
                        tween: Tween(end: total == 0 ? 0 : (paid / total).clamp(0, 1).toDouble()),
                        duration: context.reduceMotion ? Duration.zero : AppMotion.t3,
                        curve: kEase,
                        builder: (context, v, _) => FractionallySizedBox(
                          widthFactor: v,
                          heightFactor: 1,
                          child: DecoratedBox(decoration: BoxDecoration(color: c.onDeep, borderRadius: BorderRadius.circular(AppRadius.pill))),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(child: Text('fees.paid_so_far'.trp({'amount': Formatters.money(paid)}), style: context.type.s.copyWith(color: soft))),
                      const SizedBox(width: 12),
                      Text('fees.this_year'.trp({'amount': Formatters.money(total)}), style: context.type.s.copyWith(color: soft)),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  static String _when(Installment next) {
    final late = Formatters.daysUntil(next.dueDate) < 0;
    final part = next.due < next.amount;
    final key = late ? (part ? 'fees.was_due_part' : 'fees.was_due') : (part ? 'fees.due_on_part' : 'fees.due_on');
    return key.trp({'date': _day(next.dueDate), 'amount': Formatters.money(next.amount - next.due)});
  }
}

/// The next fee's name and its chip: how late it is, or how soon it is due.
class _Head extends StatelessWidget {
  const _Head({required this.item});

  final Installment item;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final days = Formatters.daysUntil(item.dueDate);
    final late = days < 0;
    final tag = late
        ? 'fees.days_late'.trn(-days)
        : days == 0
        ? 'common.today'.tr
        : days == 1
        ? 'common.tomorrow'.tr
        : 'fees.in_days'.trn(days);
    return Row(
      children: [
        Expanded(child: Text(item.title, style: context.type.t.copyWith(color: c.onDeep, height: 1.3))),
        const SizedBox(width: 12),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          decoration: BoxDecoration(
            color: late ? c.badSoft : c.onDeep.withValues(alpha: .14),
            borderRadius: BorderRadius.circular(AppRadius.pill),
          ),
          child: Text(tag, style: context.type.chip.copyWith(color: late ? c.badText : c.onDeep)),
        ),
      ],
    );
  }
}

/// To pay and Paid, each with its count, on a sunken track whose light thumb slides to the open one.
class _Tabs extends StatelessWidget {
  const _Tabs({required this.index, required this.labels, required this.onChanged});

  final int index;
  /// Each tab's name and how many it holds; null until they have loaded.
  final List<(String, int?)> labels;
  final ValueChanged<int> onChanged;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(color: c.paper3, borderRadius: BorderRadius.circular(AppRadius.pill)),
      child: Stack(
        children: [
          AnimatedAlign(
            duration: context.reduceMotion ? Duration.zero : AppMotion.t2,
            curve: kEase,
            alignment: index == 0 ? AlignmentDirectional.centerStart : AlignmentDirectional.centerEnd,
            child: FractionallySizedBox(
              widthFactor: .5,
              child: Container(
                height: 44,
                decoration: BoxDecoration(
                  color: c.dark ? c.deep3 : c.paper,
                  borderRadius: BorderRadius.circular(AppRadius.pill),
                  boxShadow: [BoxShadow(color: c.shadow, blurRadius: 8, offset: const Offset(0, 2))],
                ),
              ),
            ),
          ),
          Row(
            children: [
              for (final (i, (name, n)) in labels.indexed)
                Expanded(
                  child: Pressable(
                    selected: i == index,
                    onTap: () {
                      if (i == index) return;
                      Haptics.selection();
                      onChanged(i);
                    },
                    label: n == null ? name : '$name, $n',
                    scale: 1,
                    child: SizedBox(
                      height: 44,
                      child: Center(
                        child: Text.rich(
                          TextSpan(
                            children: [
                              TextSpan(text: name),
                              const WidgetSpan(child: SizedBox(width: 6)),
                              if (n == null)
                                const WidgetSpan(alignment: PlaceholderAlignment.middle, child: SkeletonBox(width: 8, height: 10, radius: AppRadius.hair))
                              else
                                TextSpan(text: '$n', style: context.type.s.copyWith(color: c.ink3)),
                            ],
                          ),
                          style: context.type.label.copyWith(color: i == index ? c.ink : c.ink2),
                        ),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

/// A label over a card of rows, a hairline between them.
class _Group extends StatelessWidget {
  const _Group({required this.label, required this.colour, required this.rows});

  final String label;
  final Color colour;
  final List<Widget> rows;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Padding(
        padding: const EdgeInsetsDirectional.only(start: 4, bottom: 8),
        child: Text(label, style: context.type.ts.copyWith(color: colour)),
      ),
      EduCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (final (i, r) in rows.indexed)
              DecoratedBox(
                decoration: BoxDecoration(border: i == 0 ? null : Border(top: BorderSide(color: context.app.line))),
                child: r,
              ),
          ],
        ),
      ),
    ],
  );
}

class _Row extends StatelessWidget {
  const _Row({required this.title, required this.say, this.amount, this.line, this.end, this.onTap});

  final String title;
  final String? line;
  /// Null on a row that is not a sum (a certificate to open).
  final num? amount;
  final String say;
  final Widget? end;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => Pressable(
    onTap: onTap,
    label: say,
    scale: .985,
    child: Container(
      constraints: const BoxConstraints(minHeight: 60),
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: context.type.t.copyWith(height: 1.3)),
                if (line != null) Text(line!, style: context.type.s),
              ],
            ),
          ),
          if (amount != null) ...[const SizedBox(width: 12), Text(Formatters.money(amount!), style: context.type.t.copyWith(fontFeatures: const [FontFeature.tabularFigures()]))],
          if (end != null) ...[const SizedBox(width: 12), end!],
        ],
      ),
    ),
  );
}

/// Remind me early: the day of the next reminder, three days before the fee is due.
class _Reminder extends StatelessWidget {
  const _Reminder({required this.next});

  final Installment next;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final theme = Get.find<ThemeService>();
    final early = next.dueDate.subtract(const Duration(days: 3));
    final ahead = early.isAfter(Clock.now());
    final amber = c.spectrumFor('amber');
    return EduCard(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Row(
        children: [
          Container(
            width: 44,
            height: 44,
            decoration: BoxDecoration(color: amber.soft, borderRadius: BorderRadius.circular(AppRadius.md)),
            child: Icon(AppIcons.notifications, size: 22, color: amber.ink),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('fees.remind'.tr, style: context.type.t.copyWith(height: 1.3)),
                Obx(
                  () => Text(
                    !theme.notifyFees.value
                        ? 'fees.remind_off'.tr
                        : ahead
                        ? 'fees.remind_on'.trp({'date': DateFormat('EEE d MMMM').format(early)})
                        : 'fees.next_reminder'.trp({'date': DateFormat('EEE d MMMM').format(Clock.now().add(const Duration(days: 1)))}),
                    style: context.type.s,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(width: 12),
          Obx(
            () => GlassSwitch(
              value: theme.notifyFees.value,
              label: 'fees.remind',
              onColor: AppPalette.of(c.dark ? 'dark' : 'light', 'ok'),
              onChanged: (v) => theme.setNotify(fees: v),
            ),
          ),
        ],
      ),
    );
  }
}
