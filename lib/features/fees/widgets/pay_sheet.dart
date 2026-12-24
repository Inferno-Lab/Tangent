import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';
import 'package:tangent/core/config/app_config.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/formatters.dart';
import 'package:tangent/core/utils/haptics.dart';
import 'package:tangent/core/widgets/glass.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/features/fees/controllers/fees_controller.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';

/// Payment sheet with slide-to-pay so a payment never happens by accident.
class PaySheet extends StatefulWidget {
  const PaySheet({required this.items, super.key});

  /// One installment, or every one still due (paid together on one receipt).
  final List<Installment> items;

  @override
  State<PaySheet> createState() => _PaySheetState();
}

class _PaySheetState extends State<PaySheet> {
  late var _method = _methods.first.$1;
  var _x = 0.0;
  var _drag = false;
  late final Worker _paid;

  final _fees = Get.find<FeesController>();

  /// The bank is at work on this fee (the family is in its checkout, or just back): the slide waits.
  bool get _busy => _fees.away.value && _fees.payingFor.value == payKey(widget.items);

  num get _due => widget.items.fold<num>(0, (a, i) => a + i.due);

  /// The amount the family types instead of what is due; open once they ask for it.
  final _amount = TextEditingController();
  var _typing = false;

  num? get _typed => _typing ? num.tryParse(_amount.text) : null;

  String? _amountProblem(String? v) {
    final n = num.tryParse(v ?? '');
    if (n == null || n <= 0) return 'fees.amount_missing'.tr;
    return n > _fees.mostToPay ? 'fees.amount_most'.trp({'amount': Formatters.money(_fees.mostToPay)}) : null;
  }

  /// Where the typed amount goes: what is left of these fees, or that the rest pays the next ones.
  String? get _amountLine {
    final n = _typed;
    if (n == null || _amountProblem(_amount.text) != null || n == _due) return null;
    return n < _due ? 'fees.amount_left'.trp({'amount': Formatters.money(_due - n)}) : 'fees.amount_rest'.trp({'amount': Formatters.money(n - _due)});
  }

  // The school pays through its payment connection, whose own page offers the ways it takes (cards, bank, the country's wallets).
  // Paid straight to the school's UPI ID, the family picks the app instead.
  static List<(String, String?, String, String)> get _methods => SchoolConfig.payByUpi
      ? const [('gpay', 'G', 'fees.gpay_title', 'fees.gpay_sub'), ('upi', null, 'fees.upi_title', 'fees.upi_sub')]
      : const [('online', null, 'fees.online_title', 'fees.online_sub')];

  final _utr = TextEditingController();

  /// Open once the family says it paid already, or a UPI app closed without an answer.
  var _asksNumber = false;

  /// The number is checked only when it is being sent: the slide pays without one.
  var _sending = false;

  @override
  void initState() {
    super.initState();
    _fees.sheets++;
    // Confirmed while the sheet is open, however the family came back: the sheet closes into the receipt.
    _paid = ever(_fees.confirmed, (p) {
      if (p == null || p.installment != payKey(widget.items) || !mounted) return;
      Get.back<void>();
      unawaited(Get.toNamed<void>(AppRoutes.receipt, arguments: receiptArgs(p.receipt, _fees)));
    });
  }

  @override
  void dispose() {
    _fees.sheets--;
    _paid.dispose();
    _utr.dispose();
    _amount.dispose();
    super.dispose();
  }

  Future<void> _pay() async {
    setState(() => _drag = false);
    _sending = false;
    if (!SheetBody.valid()) return setState(() => _x = 0);
    Haptics.medium();
    // The keyboard would stay over the payment app's answer.
    FocusManager.instance.primaryFocus?.unfocus();
    if (SchoolConfig.payByUpi) {
      final step = await _fees.payUpi(widget.items, googlePay: _method == 'gpay', amount: _typed);
      if (!mounted) return;
      if (step == UpiStep.sent) return Get.back<void>();
      if (step == UpiStep.askNumber) setState(() => _asksNumber = true);
    } else {
      await _fees.pay(widget.items, amount: _typed);
    }
    // Back without a confirmation (or it failed, said already): the slide is ready again.
    if (mounted) setState(() => _x = 0);
  }

  Future<void> _sendNumber() async {
    _sending = true;
    if (!SheetBody.valid()) return;
    if (await _fees.sendUpiNumber(widget.items, _utr.text, amount: _typed) && mounted) Get.back<void>();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final student = Get.find<FeesController>().student?.name.split(' ').first ?? '';
    return SheetBody(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const SizedBox(height: 16),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Overline('${widget.items.length == 1 ? widget.items.first.title : 'fees.n_fees'.trn(widget.items.length)} · $student'),
                    const SizedBox(height: 10),
                    Text(Formatters.money(_due), style: context.type.dl),
                  ],
                ),
              ),
              Pressable(
                label: 'common.close'.tr,
                onTap: () => Get.back<void>(),
                child: Container(
                  width: 44,
                  height: 44,
                  decoration: BoxDecoration(color: c.paper2, shape: BoxShape.circle),
                  child: Icon(PhosphorIconsRegular.x, size: 18, color: c.ink),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text('fees.to_school'.trp({'school': AppConfig.schoolName}), style: context.type.cap),
          if (SchoolConfig.anyAmount) ...[
            const SizedBox(height: 12),
            if (_typing) ...[
              Field(
                name: 'amount',
                controller: _amount,
                label: 'fees.amount',
                hint: Formatters.money(_due),
                keyboard: const TextInputType.numberWithOptions(decimal: true),
                maxLength: 12,
                inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'^\d*\.?\d*'))],
                validator: _amountProblem,
                onChanged: (_) => setState(() {}),
              ),
              if (_amountLine != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(_amountLine!, style: context.type.cap)),
            ] else
              Btn('fees.amount_other', kind: BtnKind.quiet, expand: true, onPressed: _busy ? null : () => setState(() => _typing = true)),
          ],
          SectionLabel('fees.pay_with'.tr, top: 20),
          for (final m in _methods)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Pressable(
                selected: _method == m.$1,
                onTap: _busy ? null : () => setState(() => _method = m.$1),
                scale: .985,
                child: AnimatedContainer(
                  duration: AppMotion.t2,
                  curve: kEase,
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                  decoration: BoxDecoration(
                    color: _method == m.$1 ? c.paper2 : Colors.transparent,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: _method == m.$1 ? c.ink : Colors.transparent, width: 2),
                  ),
                  child: Row(
                    children: [
                      Container(
                        width: 40,
                        height: 40,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: c.paper,
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: c.line),
                        ),
                        child: m.$2 != null
                            ? Text(m.$2!, style: AppText.o(color: c.ink))
                            : Icon(
                                m.$1 == 'card' ? PhosphorIconsRegular.creditCard : m.$1 == 'online' ? PhosphorIconsRegular.globe : m.$1 == 'upi' ? PhosphorIconsRegular.deviceMobile : PhosphorIconsRegular.bank,
                                size: 18,
                                color: c.ink,
                              ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(m.$3.tr, style: context.type.t),
                            Text(m.$4.tr, style: context.type.cap),
                          ],
                        ),
                      ),
                      const SizedBox(width: 12),
                      Container(
                        width: 22,
                        height: 22,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          border: Border.all(
                            color: _method == m.$1 ? c.ink : c.line2,
                            width: _method == m.$1 ? 7 : 2,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          const SizedBox(height: 16),
          Obx(
            () => _SlideToPay(
              x: _x,
              dragging: _drag,
              busy: _busy,
              amount: Formatters.money(_typed ?? _due),
              onStart: () => setState(() => _drag = true),
              onMove: (x) => setState(() => _x = x),
              onEnd: (max, velocity) {
                // Past the middle, or a flick, pays: nobody should have to drag the whole track.
                if (_x > max * .55 || velocity > 600) {
                  setState(() => _x = max);
                  unawaited(_pay());
                } else {
                  setState(() {
                    _drag = false;
                    _x = 0;
                  });
                }
              },
            ),
          ),
          if (SchoolConfig.payByUpi) ...[
            const SizedBox(height: 16),
            if (_asksNumber) ...[
              Field(
                name: 'utr',
                controller: _utr,
                label: 'fees.upi_number',
                help: 'fees.upi_number_help',
                keyboard: TextInputType.number,
                maxLength: 12,
                inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                validator: (v) => !_sending || (v ?? '').length == 12 ? null : 'fees.upi_number_short'.tr,
              ),
              const SizedBox(height: 12),
              Btn('fees.upi_send', kind: BtnKind.quiet, expand: true, action: _sendNumber),
            ] else
              Btn('fees.upi_paid_already', kind: BtnKind.plain, expand: true, onPressed: () => setState(() => _asksNumber = true)),
          ],
          const SizedBox(height: 32),
        ],
      ),
    );
  }
}

class _SlideToPay extends StatelessWidget {
  const _SlideToPay({
    required this.x,
    required this.dragging,
    required this.busy,
    required this.amount,
    required this.onStart,
    required this.onMove,
    required this.onEnd,
  });

  final double x;
  final bool dragging;
  final bool busy;
  final String amount;
  final VoidCallback onStart;
  final ValueChanged<double> onMove;
  final void Function(double max, double velocity) onEnd;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, box) {
        const thumb = 76.0;
        final max = box.maxWidth - thumb - 4;
        final label = busy ? 'fees.processing'.tr : 'fees.slide'.trp({'amount': amount});
        // While the bank is at work the thumb waits at the end, also in a sheet opened again meanwhile.
        final at = busy ? max : x;
        return Semantics(
          slider: true,
          label: 'fees.slide'.trp({'amount': amount}),
          onIncrease: busy ? null : () => onEnd(max, 0),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onHorizontalDragStart: busy ? null : (_) => onStart(),
            onHorizontalDragUpdate: busy ? null : (d) => onMove((x + d.delta.dx).clamp(0, max)),
            onHorizontalDragEnd: busy ? null : (d) => onEnd(max, d.primaryVelocity ?? 0),
            child: AnimatedContainer(
            duration: AppMotion.t3,
            curve: kEase,
            height: 64,
            decoration: BoxDecoration(
              color: AppColors.light.ink,
              borderRadius: BorderRadius.circular(28),
            ),
            clipBehavior: Clip.antiAlias,
            child: Stack(
              children: [
                Positioned(
                  left: 0,
                  top: 0,
                  bottom: 0,
                  width: at + 40,
                  child: ColoredBox(color: context.app.brand.withValues(alpha: 0.35)),
                ),
                // Beside the thumb, never under it: a long amount shrinks rather than losing its first digits.
                Positioned.fill(
                  left: busy ? 16 : thumb + 12,
                  right: busy ? thumb + 12 : 16,
                  child: Center(
                    child: Opacity(
                      opacity: busy ? 1 : (1 - at / 180).clamp(.15, 1),
                      child: FittedBox(fit: BoxFit.scaleDown, child: Text(label, style: AppText.t(color: AppColors.white, height: 1))),
                    ),
                  ),
                ),
                AnimatedPositioned(
                  duration: dragging || context.reduceMotion ? Duration.zero : AppMotion.t4,
                  curve: const Cubic(.3, 1.45, .45, 1),
                  left: 4 + at.clamp(0, max),
                  top: 4,
                  width: thumb,
                  height: 56,
                  child: Glass(
                      kind: GlassKind.lens,
                      radius: 999,
                      tint: AppColors.white,
                      child: Center(
                        child: busy
                            ? SizedBox.square(
                                dimension: 20,
                                child: CircularProgressIndicator(strokeWidth: 2.4, color: AppColors.light.ink),
                              )
                            : Icon(
                                PhosphorIconsBold.caretRight,
                                color: AppColors.light.ink,
                                size: 22,
                              ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
          ),
        );
      },
    );
  }
}

Future<void> openPaySheet(Installment item) => openPaySheetFor([item]);

/// Pays [items] together: one checkout, one receipt.
Future<void> openPaySheetFor(List<Installment> items) async {
  // The school takes fees at the office only: say so instead of opening a payment the server would refuse.
  if (!SchoolConfig.allows('fees.onlinePayment')) return;
  // What the school is already checking is never paid twice.
  final open = [for (final i in items) if (!i.checking) i];
  if (open.isEmpty) return;
  await showSheet<void>(PaySheet(items: open));
}
