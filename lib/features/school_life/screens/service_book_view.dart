import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:intl/intl.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/formatters.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/school_life.dart';
import 'package:tangent/features/school_life/controllers/school_life_controllers.dart';

/// A member of staff's own service book, as the office keeps it: qualifications, pay changes, transfers and documents.
class ServiceBookView extends GetView<ServiceBookController> {
  const ServiceBookView({super.key});

  @override
  Widget build(BuildContext context) => Obx(() {
    final state = controller.state.value;
    return PageFrame(
      leading: const BackGlass(),
      onRefresh: controller.load,
      children: [
        const Rise(child: PageTitle('service.title')),
        ViewStateView(
          state: state,
          skeleton: Skeleton([
            const SizedBox(height: 12),
            SkeletonCards(4, (i) => [SkeletonRow([context.type.ts, context.type.cap], i: i, padding: EdgeInsets.zero)]),
          ]),
          onRetry: controller.load,
          errorKey: controller.errorMessage.value,
          emptyArt: EmptyArt.service,
          emptyTitle: 'service.empty',
          emptyBody: 'service.empty_body',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(height: 12),
              for (final (i, e) in controller.entries.indexed)
                Rise(index: i + 1, child: Padding(padding: const EdgeInsets.only(bottom: 10), child: _Line(e))),
              const SizedBox(height: 80),
            ],
          ),
        ),
      ],
    );
  });
}

class _Line extends StatelessWidget {
  const _Line(this.e);

  final ServiceEntry e;

  // A day the server keeps (yyyy-MM-dd) in the reader's language, with its year: a service book spans years.
  static String _day(String d) => DateFormat('d MMM y').format(DateTime.parse(d));

  @override
  Widget build(BuildContext context) {
    final until = e.until == null ? null : DateTime.parse(e.until!);
    final today = DateUtils.dateOnly(DateTime.now());
    final left = until?.difference(today).inDays;
    final line = [
      if (e.on != null) _day(e.on!),
      if (e.title.isNotEmpty) e.title,
      if (e.amount != null) 'service.pay_a_month'.trp({'pay': Formatters.money(e.amount!)}),
    ].join(' · ');
    return EduCard(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(['service.kind_${e.kind}'.tr, if (e.typeName.isNotEmpty) e.typeName].join(' · '), style: context.type.ts),
          if (line.isNotEmpty) Text(line, style: context.type.cap),
          if (e.detail.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 4), child: Text(e.detail, style: context.type.cap)),
          if (left != null)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Chip2(left < 0 ? 'service.ran_out'.trp({'date': _day(e.until!)}) : 'service.runs_out'.trp({'date': _day(e.until!)})),
            ),
        ],
      ),
    );
  }
}
