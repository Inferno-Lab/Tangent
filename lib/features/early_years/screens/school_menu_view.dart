import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/utils/act.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/features/early_years/controllers/child_controllers.dart';
import 'package:tangent/features/early_years/widgets/parts.dart';

/// What the school serves this week, day by day.
class SchoolMenuView extends GetView<SchoolMenuController> {
  const SchoolMenuView({super.key});

  @override
  Widget build(BuildContext context) => Obx(() {
    controller.state.value;
    final week = controller.week.value;
    return PageFrame(
      leading: const BackGlass(),
      onRefresh: controller.load,
      children: [
        const Rise(child: PageTitle('meals.title')),
        ViewStateView(
          state: controller.state.value,
          skeleton: Skeleton([
            for (var i = 0; i < 4; i++) ...[const SkeletonLabel(top: 16, width: 120), const EduCard(padding: EdgeInsets.all(16), child: LinesToCome(2))],
          ]),
          onRetry: controller.load,
          errorKey: controller.errorMessage.value,
          emptyArt: EmptyArt.menu,
          emptyTitle: 'meals.empty',
          emptyBody: 'meals.empty_body',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (week != null)
                for (final (i, d) in week.days.where((d) => week.on(d.date).isNotEmpty).indexed) ...[
                  Rise(index: i + 1, child: SectionLabel(dayLabel(d.date), top: 16)),
                  Rise(index: i + 1, child: EduCard(padding: const EdgeInsets.all(16), child: LinesList(week.on(d.date)))),
                ],
              const SizedBox(height: 80),
            ],
          ),
        ),
      ],
    );
  });
}
