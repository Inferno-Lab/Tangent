import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/utils/act.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/features/early_years/controllers/class_controllers.dart';
import 'package:tangent/features/early_years/widgets/parts.dart';

/// Who stays today, and when each came in and went home.
class ClassDaycareView extends GetView<ClassDaycareController> {
  const ClassDaycareView({super.key});

  @override
  Widget build(BuildContext context) => Obx(() {
    controller.state.value;
    return PageFrame(
      leading: const BackGlass(),
      onRefresh: controller.load,
      children: [
        const Rise(child: PageTitle('daycare.today_title')),
        ViewStateView(
          state: controller.state.value,
          skeleton: const Skeleton([SizedBox(height: 16), ChildrenToCome(5, end: SkeletonBox.button(56))]),
          onRetry: controller.load,
          errorKey: controller.errorMessage.value,
          emptyArt: EmptyArt.daycare,
          emptyTitle: 'daycare.today_empty',
          emptyBody: 'daycare.today_empty_body',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(height: 16),
              Rise(
                index: 1,
                child: RowsCard([
                  for (final c in controller.children)
                    ChildRow(
                      name: c.name,
                      line: [
                        c.className,
                        '${c.plan}, ${'daycare.from_to'.trp({'from': timeLabel(c.from), 'to': timeLabel(c.to)})}',
                        if (c.inAt.isNotEmpty) 'daycare.in_at'.trp({'time': timeLabel(c.inAt)}),
                        if (c.outAt.isNotEmpty) 'daycare.out_at'.trp({'time': timeLabel(c.outAt)}),
                      ].join(' · '),
                      trailing: c.outAt.isNotEmpty
                          ? Stamp('daycare.gone'.tr, color: context.app.okText)
                          : c.inAt.isEmpty
                          ? Btn('daycare.mark_in', small: true, action: () => controller.mark(c, arrived: true))
                          : Btn('daycare.mark_out', small: true, kind: BtnKind.quiet, action: () => controller.mark(c, arrived: false)),
                    ),
                ]),
              ),
              const SizedBox(height: 80),
            ],
          ),
        ),
      ],
    );
  });
}
