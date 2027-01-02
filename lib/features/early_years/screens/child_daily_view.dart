import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/utils/act.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/features/early_years/controllers/child_controllers.dart';
import 'package:tangent/features/early_years/widgets/parts.dart';

/// The child's days at school, newest first: what they ate, slept and did, the teacher's note and photos.
class ChildDailyView extends GetView<ChildDailyController> {
  const ChildDailyView({super.key});

  @override
  Widget build(BuildContext context) => Obx(() {
    controller.state.value;
    return PageFrame(
      leading: const BackGlass(),
      onRefresh: controller.load,
      children: [
        const Rise(child: PageTitle('daily.family_title')),
        ViewStateView(
          state: controller.state.value,
          skeleton: Skeleton([
            for (var i = 0; i < 3; i++) ...[
              const SkeletonLabel(top: 16),
              EduCard(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [const LinesToCome(4), const SizedBox(height: 10), SkeletonText(context.type.cap, .4)],
                ),
              ),
            ],
          ]),
          onRetry: controller.load,
          errorKey: controller.errorMessage.value,
          emptyArt: EmptyArt.daily,
          emptyTitle: 'daily.family_empty',
          emptyBody: 'daily.family_empty_body',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              for (final (i, d) in controller.days.indexed) ...[
                Rise(index: i + 1, child: SectionLabel(dayLabel(d.date), top: 16)),
                Rise(
                  index: i + 1,
                  child: EduCard(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        LinesList(d.lines),
                        if (d.note.isNotEmpty) ...[const SizedBox(height: 8), Text(d.note, style: context.type.b)],
                        Shots(d.files),
                        if (d.by.isNotEmpty) ...[const SizedBox(height: 10), Text('daily.from'.trp({'name': d.by}), style: context.type.cap)],
                      ],
                    ),
                  ),
                ),
              ],
              const SizedBox(height: 80),
            ],
          ),
        ),
      ],
    );
  });
}
