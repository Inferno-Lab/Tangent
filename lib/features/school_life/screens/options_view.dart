import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:intl/intl.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/school_life.dart';
import 'package:tangent/features/school_life/controllers/school_life_controllers.dart';

/// What a child chooses between: a second language, a stream, a club. The family picks while choosing is open.
class OptionsView extends GetView<OptionsController> {
  const OptionsView({super.key});

  @override
  Widget build(BuildContext context) => Obx(() {
    final options = controller.options.toList();
    return PageFrame(
      leading: const BackGlass(),
      onRefresh: controller.load,
      children: [
        const Rise(child: PageTitle('options.title')),
        ViewStateView(
          state: controller.state.value,
          skeleton: Skeleton([
            const SizedBox(height: 12),
            SkeletonCards(
              1,
              gap: 12,
              (i) => [
                SkeletonText(context.type.ts, i.isEven ? .5 : .4),
                SkeletonText(context.type.cap, .55),
                const SizedBox(height: 12),
                const SkeletonChips([96, 76, 118, 88]),
                const SizedBox(height: 12),
                const SkeletonBox(height: 56, radius: 16),
              ],
            ),
          ]),
          onRetry: controller.load,
          errorKey: controller.errorMessage.value,
          emptyArt: EmptyArt.options,
          emptyTitle: 'options.empty',
          emptyBody: 'options.empty_body',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(height: 12),
              for (final (i, o) in options.indexed) Rise(index: i + 1, child: Padding(padding: const EdgeInsets.only(bottom: 12), child: _OptionCard(o))),
            ],
          ),
        ),
      ],
    );
  });
}

class _OptionCard extends GetView<OptionsController> {
  const _OptionCard(this.option);

  final SubjectOption option;

  @override
  Widget build(BuildContext context) {
    final closes = DateTime.tryParse(option.closesOn ?? '');
    return EduCard(
      padding: const EdgeInsets.all(16),
      child: Obx(() {
        final picked = controller.picked[option.id] ?? const <String>{};
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(option.name, style: context.type.ts),
            Text(
              option.open
                  ? ['options.choose'.trn(option.choose), if (closes != null) 'options.until'.trp({'date': DateFormat('d MMM').format(closes)})].join(' · ')
                  : 'options.closed'.tr,
              style: context.type.cap,
            ),
            const SizedBox(height: 12),
            if (!option.open && picked.isEmpty) Text('options.none_chosen'.tr, style: context.type.s),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final c in option.choices)
                  if (option.open || picked.contains(c.id))
                    Chip2(
                      _label(c),
                      on: picked.contains(c.id),
                      onTap: !option.open || (c.left == 0 && !c.chosen) ? null : () => controller.toggle(option, c.id),
                    ),
              ],
            ),
            if (option.open) ...[
              const SizedBox(height: 12),
              Btn('options.save', expand: true, loading: controller.busy.value == option.id, onPressed: controller.ready(option) ? () => unawaited(controller.save(option)) : null),
            ],
          ],
        );
      }),
    );
  }

  /// The choice's name, its subjects where the name does not say them, and how many places are left.
  String _label(({String id, String name, List<String> subjects, int? left, bool chosen}) c) => [
    c.name,
    if (c.subjects.isNotEmpty && c.subjects.join() != c.name) c.subjects.join(', '),
    if (option.open && c.left != null) c.left == 0 ? 'options.full'.tr : 'options.left'.trn(c.left!),
  ].join(' · ');
}
