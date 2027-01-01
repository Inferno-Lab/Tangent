import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:intl/intl.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/formatters.dart';
import 'package:tangent/core/utils/open_link.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/school_life.dart';
import 'package:tangent/features/school_life/controllers/school_life_controllers.dart';

/// A member of staff's own payslips: each month the school has paid, what was earned, taken off and paid in.
class PayslipsView extends GetView<PayslipsController> {
  const PayslipsView({super.key});

  @override
  Widget build(BuildContext context) => Obx(() {
    final state = controller.state.value;
    return PageFrame(
      leading: const BackGlass(),
      onRefresh: controller.load,
      children: [
        const Rise(child: PageTitle('payslips.title')),
        ViewStateView(
          state: state,
          skeleton: Skeleton([
            const SizedBox(height: 12),
            SkeletonCards(
              3,
              (i) => [
                SkeletonText(context.type.ts, .4),
                SkeletonText(context.type.cap, .35),
                const SizedBox(height: 10),
                for (var l = 0; l < 3; l++)
                  SkeletonRow([context.type.cap], i: l + 1, end: const SkeletonBox(width: 56, height: 9), padding: const EdgeInsets.only(bottom: 4)),
                const Hr(),
                const SizedBox(height: 8),
                SkeletonRow([context.type.ts], i: 3, end: const SkeletonBox(width: 64, height: 11), padding: EdgeInsets.zero),
                const SizedBox(height: 12),
                const SkeletonBox(height: 44, radius: 22),
              ],
            ),
          ]),
          onRetry: controller.load,
          errorKey: controller.errorMessage.value,
          emptyArt: EmptyArt.payslips,
          emptyTitle: 'payslips.empty',
          emptyBody: 'payslips.empty_body',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(height: 12),
              for (final (i, s) in controller.slips.indexed)
                Rise(index: i + 1, child: Padding(padding: const EdgeInsets.only(bottom: 10), child: _Slip(s))),
              const SizedBox(height: 80),
            ],
          ),
        ),
      ],
    );
  });
}

class _Slip extends StatelessWidget {
  const _Slip(this.s);

  final Payslip s;

  // A part day off (a half day's leave) shows as 29.5; a whole one without its decimals.
  static String _n(double d) => d == d.roundToDouble() ? '${d.round()}' : '$d';

  @override
  Widget build(BuildContext context) {
    final month = DateFormat('MMMM y').format(DateTime.parse('${s.month}-01'));
    return EduCard(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(month, style: context.type.ts),
          Text('payslips.days'.trp({'paid': _n(s.paidDays), 'days': '${s.days}'}), style: context.type.cap),
          const SizedBox(height: 10),
          for (final l in s.lines)
            Padding(
              padding: const EdgeInsets.only(bottom: 4),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(child: Text(l.kind == 'earning' ? l.name : 'payslips.taken_off'.trp({'name': l.name}), style: context.type.cap)),
                  const SizedBox(width: 12),
                  Text(Formatters.money(l.kind == 'earning' ? l.amount : -l.amount), style: context.type.cap),
                ],
              ),
            ),
          const Hr(),
          const SizedBox(height: 8),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(child: Text('payslips.paid_in'.tr, style: context.type.ts)),
              const SizedBox(width: 12),
              Text(Formatters.money(s.net), style: context.type.ts),
            ],
          ),
          const SizedBox(height: 12),
          Btn(
            'payslips.open',
            small: true,
            height: 44,
            pill: true,
            kind: BtnKind.quiet,
            action: () => openFromServer((r) => r.post('/payslips/${s.id}/link', const {})),
          ),
        ],
      ),
    );
  }
}
