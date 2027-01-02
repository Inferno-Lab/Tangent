import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:intl/intl.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/validators.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/early_years.dart';
import 'package:tangent/features/early_years/controllers/class_controllers.dart';
import 'package:tangent/features/early_years/widgets/parts.dart';

/// Home time at the gate: every child here today, who may collect them, and who already has.
class HandoverView extends GetView<HandoverController> {
  const HandoverView({super.key});

  @override
  Widget build(BuildContext context) => Obx(() {
    controller.state.value;
    final cls = controller.current;
    // Those still here first.
    final children = [...?cls?.children.where((c) => !c.gone), ...?cls?.children.where((c) => c.gone)];
    return PageFrame(
      leading: const BackGlass(),
      onRefresh: controller.load,
      children: [
        Rise(child: PageTitle('handover.title', waiting: controller.isLoading, subtitle: cls == null ? null : 'handover.left_n'.trn(children.where((c) => !c.gone).length))),
        ViewStateView(
          state: controller.state.value,
          skeleton: Skeleton([
            ClassesToCome(controller.chips),
            const SizedBox(height: 8),
            const ChildrenToCome(8, end: SkeletonBox.button(102)),
          ]),
          onRetry: controller.load,
          errorKey: controller.errorMessage.value,
          emptyArt: EmptyArt.handover,
          emptyTitle: 'handover.empty',
          emptyBody: 'handover.empty_body',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              ClassChips(classes: controller.classes, value: controller.classId.value, onPick: (id) => controller.classId.value = id),
              const SizedBox(height: 8),
              Rise(
                index: 1,
                child: RowsCard([
                  for (final c in children)
                    ChildRow(
                      name: c.name,
                      photo: c.photo,
                      line: c.gone ? 'handover.gone_with'.trp({'name': c.collectedBy, 'time': DateFormat.jm().format(c.collectedAt!)}) : 'handover.here'.tr,
                      trailing: c.gone ? null : Btn('handover.hand_over', small: true, onPressed: () => unawaited(showSheet<void>(_HandOverSheet(cls: cls!, child: c)))),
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

class _HandOverSheet extends StatefulWidget {
  const _HandOverSheet({required this.cls, required this.child});

  final HandoverClass cls;
  final HandoverChild child;

  @override
  State<_HandOverSheet> createState() => _HandOverSheetState();
}

class _HandOverSheetState extends State<_HandOverSheet> {
  HandoverController get _c => Get.find<HandoverController>();
  Collector? _person;
  final _name = TextEditingController();
  final _code = TextEditingController();

  @override
  void dispose() {
    _name.dispose();
    _code.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final people = widget.child.people;
    // Someone who is not on the list only where the school lets them, with the family's code if it asks for one.
    final other = !widget.cls.namedOnly;
    final code = widget.cls.needCode;
    return SheetBody(
      padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
      footer: people.isEmpty && !other
          ? null
          : Obx(() => Btn('handover.confirm', expand: true, loading: _c.busy.value, onPressed: _person == null && !other ? null : () async {
              if (!SheetBody.valid()) return;
              final p = _person;
              if (await _c.handOver(widget.child, name: p?.name ?? _name.text.trim(), pickupId: p?.id, code: p == null ? _code.text.trim() : '')) Get.back<void>();
            })),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text('handover.who_takes'.trp({'name': widget.child.name}), style: context.type.h2),
          const SizedBox(height: kFormGap),
          if (people.isEmpty) Text('handover.nobody'.tr, style: context.type.s),
          ProblemSpot(
            const ['pickupId'],
            watch: _person,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (final p in people)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Pressable(
                      label: p.name,
                      selected: _person == p,
                      onTap: () => setState(() => _person = _person == p && other ? null : p),
                      child: EduCard(
                        padding: const EdgeInsets.all(12),
                        ring: _person == p ? context.app.brand : null,
                        child: Row(
                          children: [
                            Avatar(p.name, photo: p.photo, size: 52),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [Text(p.name, style: context.type.ts), if (p.relation.isNotEmpty) Text(p.relation, style: context.type.cap)],
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
          if (other && _person == null) ...[
            SectionLabel('handover.someone_else'.tr, top: 12),
            Field(controller: _name, name: 'name', label: 'gate.their_name'.tr, hint: 'field.name_example', help: 'field.person_name', keyboard: TextInputType.name, maxLength: 80, validator: Validators.name),
            if (code) ...[
              const SizedBox(height: kFormGap),
              Field(controller: _code, name: 'code', label: 'handover.code'.tr, hint: 'handover.code_example', help: 'field.family_code', keyboard: TextInputType.number, maxLength: 10, validator: (v) => (v ?? '').trim().length < 4 ? 'handover.code_needed'.tr : null),
            ],
          ],
        ],
      ),
    );
  }
}
