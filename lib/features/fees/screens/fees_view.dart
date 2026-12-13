import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/features/dashboard/widgets/child_switcher.dart';
import 'package:tangent/features/fees/controllers/fees_controller.dart';
import 'package:tangent/features/fees/widgets/fees_parts.dart';
import 'package:tangent/features/fees/widgets/pay_sheet.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';

export 'package:tangent/features/fees/widgets/pay_sheet.dart';
export 'package:tangent/features/fees/screens/receipt_view.dart';

/// Fees, as the AppFees, AppFeesPaid and AppFeesLate boards: the next payment on the deep card, then what is left to pay
/// under its due date, or what is paid, newest first.
class FeesView extends StatefulWidget {
  const FeesView({super.key});

  @override
  State<FeesView> createState() => _FeesViewState();
}

class _FeesViewState extends State<FeesView> {
  FeesController get controller => Get.find<FeesController>();

  @override
  void initState() {
    super.initState();
    // Home's "Pay" opens the sheet straight away.
    final args = Get.arguments;
    if (args is Map && args['pay'] is String) {
      WidgetsBinding.instance.addPostFrameCallback((_) async {
        Installment? find() => controller.account?.installments.where((x) => x.id == args['pay']).firstOrNull;
        // The account may still be loading, or reloading for a switched child.
        for (var i = 0; i < 40 && find() == null; i++) {
          await Future<void>.delayed(AppMotion.press);
        }
        final item = find();
        if (item != null && mounted) unawaited(openPaySheet(item));
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final standalone = ModalRoute.of(context)?.settings.name == AppRoutes.fees;
    final parent = Get.find<AuthService>().role == UserRole.parent;
    return Obx(() {
      final state = controller.state.value;
      return PageFrame(
        dockPage: !standalone,
        leading: standalone ? const BackGlass() : null,
        topPadding: standalone ? null : MediaQuery.paddingOf(context).top + 14,
        onRefresh: controller.load,
        children: [
          Row(
            children: [
              const Expanded(child: PageTitle('fees.title')),
              if (parent) ...[const SizedBox(width: 12), const ChildCapsule(short: true)],
            ],
          ),
          ViewStateView(
            skeleton: const SkeletonCards(),
            state: state,
            onRetry: controller.load,
            errorKey: controller.errorMessage.value,
            emptyTitle: 'fees.empty',
            emptyBody: 'fees.empty_body',
            emptyArt: EmptyArt.fees,
            emptyHint: 'fees.empty_hint',
            emptyActions: [EmptyAction('common.ask_office', icon: PhosphorIconsRegular.lifebuoy, onTap: () => Get.toNamed<void>(AppRoutes.help))],
            child: controller.account == null ? const SizedBox.shrink() : const FeesBody(),
          ),
        ],
      );
    });
  }
}
