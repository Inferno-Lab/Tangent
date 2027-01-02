import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/early_years.dart';
import 'package:tangent/features/early_years/controllers/child_controllers.dart';
import 'package:tangent/features/early_years/widgets/parts.dart';

/// What the child's class learns this week, where the school shows it to families.
class ChildLearningView extends GetView<ChildLearningController> {
  const ChildLearningView({super.key});

  @override
  Widget build(BuildContext context) => Obx(() {
    controller.state.value;
    final bySubject = <String, List<Topic>>{};
    for (final t in controller.topics) {
      bySubject.putIfAbsent(t.subject, () => []).add(t);
    }
    var i = 0;
    return PageFrame(
      leading: const BackGlass(),
      onRefresh: controller.load,
      children: [
        const Rise(child: PageTitle('learning.title')),
        ViewStateView(
          state: controller.state.value,
          skeleton: Skeleton([
            for (final cards in const [1, 2, 1]) ...[
              const SkeletonLabel(top: 16),
              SkeletonCards(cards, (i) => [SkeletonText(context.type.ts, i.isEven ? .45 : .55), SkeletonText(context.type.cap, .35)]),
            ],
          ]),
          onRetry: controller.load,
          errorKey: controller.errorMessage.value,
          emptyArt: EmptyArt.learning,
          emptyTitle: 'learning.empty',
          emptyBody: 'learning.empty_body',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              for (final s in bySubject.entries) ...[
                Rise(index: ++i, child: SectionLabel(s.key, top: 16)),
                for (final t in s.value)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Rise(
                      index: i,
                      child: EduCard(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Row(
                              children: [
                                Expanded(child: Text(t.title, style: context.type.ts)),
                                if (t.done) ...[const SizedBox(width: 10), Stamp('learning.done'.tr, color: context.app.okText)],
                              ],
                            ),
                            if (t.unit.isNotEmpty) Text(t.unit, style: context.type.cap),
                            if (t.detail.isNotEmpty) ...[const SizedBox(height: 6), Text(t.detail, style: context.type.s)],
                            Shots(t.files),
                          ],
                        ),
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
