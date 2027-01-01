import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/utils/act.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/validators.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/student.dart';
import 'package:tangent/features/early_years/controllers/class_controllers.dart';
import 'package:tangent/features/early_years/widgets/health_parts.dart';
import 'package:tangent/features/early_years/widgets/parts.dart';

/// What a teacher must know and do about health today: the medicine to give, who is allergic to what, and accidents.
class ClassHealthView extends GetView<ClassHealthController> {
  const ClassHealthView({super.key});

  @override
  Widget build(BuildContext context) => Obx(() {
    controller.state.value;
    final h = controller.health.value;
    final due = controller.due;
    return PageFrame(
      leading: const BackGlass(),
      onRefresh: controller.load,
      bottomBarHeight: 56,
      bottomBar: controller.mayWrite ? Btn('health.write_accident', expand: true, icon: PhosphorIconsRegular.firstAidKit, onPressed: controller.isLoading ? null : () => unawaited(showSheet<void>(const _AccidentSheet()))) : null,
      children: [
        const Rise(child: PageTitle('health.class_title')),
        ViewStateView(
          state: controller.state.value,
          skeleton: Skeleton([
            const SkeletonLabel(),
            const ChildrenToCome(3),
            const SkeletonLabel(),
            SkeletonCards(
              1,
              (i) => [
                SkeletonText(context.type.ts, .35),
                SkeletonText(context.type.cap, .6),
                const SizedBox(height: 8),
                SkeletonText(context.type.b, .85),
                const SizedBox(height: 6),
                SkeletonText(context.type.s, .9),
              ],
            ),
          ]),
          emptyArt: EmptyArt.health,
          emptyTitle: 'health.class_empty',
          emptyBody: 'health.class_empty_body',
          onRetry: controller.load,
          errorKey: controller.errorMessage.value,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (due.isNotEmpty) ...[
                Rise(index: 1, child: SectionLabel('health.medicine_today'.tr)),
                Rise(
                  index: 1,
                  child: RowsCard([
                    for (final x in due)
                      ChildRow(
                        name: x.m.child,
                        line: [timeLabel(x.d.time), x.m.name, x.m.dose].where((t) => t.isNotEmpty).join(' · '),
                        trailing: x.d.givenAt != null
                            ? Stamp('health.given_at'.trp({'time': DateFormat.jm().format(x.d.givenAt!)}), color: context.app.okText)
                            : h?.canWrite ?? false
                            ? Btn('health.give', small: true, action: () => controller.give(x.m, x.d.time))
                            : null,
                      ),
                  ]),
                ),
              ],
              if (h != null && h.notes.isNotEmpty) ...[
                Rise(index: 2, child: SectionLabel('health.to_know'.tr)),
                Rise(index: 2, child: RowsCard([for (final n in h.notes) ChildRow(name: n.child, line: n.action, warn: '${n.kind}: ${n.text}')])),
              ],
              if (h != null && h.accidents.isNotEmpty) ...[
                Rise(index: 3, child: SectionLabel('health.accidents'.tr)),
                for (final a in h.accidents) Padding(padding: const EdgeInsets.only(bottom: 10), child: AccidentCard(a, showChild: true)),
              ],
              const SizedBox(height: 80),
            ],
          ),
        ),
      ],
    );
  });
}

class _AccidentSheet extends StatefulWidget {
  const _AccidentSheet();

  @override
  State<_AccidentSheet> createState() => _AccidentSheetState();
}

class _AccidentSheetState extends State<_AccidentSheet> {
  ClassHealthController get _c => Get.find<ClassHealthController>();
  late String? _class = _c.classes.firstOrNull?.key;
  late Future<List<Student>> _children = _load();
  String? _child;
  var _at = TimeOfDay.fromDateTime(Clock.now());
  final _place = TextEditingController();
  final _what = TextEditingController();
  final _done = TextEditingController();
  var _photos = <String>[];

  Future<List<Student>> _load() async => _class == null ? const [] : _c.children(_class!);

  @override
  void dispose() {
    _place.dispose();
    _what.dispose();
    _done.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SheetBody(
    padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
    footer: Obx(() => Btn('common.save', expand: true, loading: _c.busy.value, onPressed: () async {
      if (!SheetBody.valid()) return;
      if (_child == null) return showProblems(const {'studentId': 'health.choose_child'});
      final now = Clock.now();
      if (await _c.accident(_child!, DateTime(now.year, now.month, now.day, _at.hour, _at.minute), _place.text.trim(), _what.text.trim(), _done.text.trim(), _photos)) Get.back<void>();
    })),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text('health.write_accident'.tr, style: context.type.h2),
        const SizedBox(height: 4),
        Text('health.accident_help'.tr, style: context.type.s),
        ClassChips(classes: _c.classes, value: _class, onPick: (v) => setState(() {
          _class = v;
          _child = null;
          _children = _load();
        })),
        const SizedBox(height: 8),
        ProblemSpot(
          const ['studentId'],
          watch: _child,
          child: FormGroup(
            'health.who',
            child: FutureBuilder(
              // Another class starts afresh: never the last one's children while its own are on their way.
              key: ValueKey(_class),
              future: _children,
              initialData: _c.childrenSoFar(_class),
              builder: (context, s) => s.hasError
                  ? Text('errors.generic'.tr, style: context.type.cap)
                  : s.data == null
                  ? const Skeleton([SkeletonChips([112, 96, 128, 104, 120, 92, 116, 100])])
                  : ChipPick([for (final k in s.data!) (key: k.id, name: k.name)], value: _child, onPick: (v) => setState(() => _child = v)),
            ),
          ),
        ),
        const SizedBox(height: kFormGap),
        ProblemSpot(const ['at'], watch: _at, child: PickRow('health.when', value: _at.format(context), onTap: () async {
          final t = await showTimePicker(context: context, initialTime: _at);
          if (t != null) setState(() => _at = t);
        })),
        const SizedBox(height: kFormGap),
        Field(controller: _what, name: 'what', label: 'health.what'.tr, hint: 'health.what_example', help: 'field.accident_what', keyboard: TextInputType.multiline, maxLines: 3, maxLength: 1000, validator: Validators.text(min: 3, max: 1000)),
        const SizedBox(height: kFormGap),
        Field(controller: _done, name: 'done', label: 'health.done'.tr, hint: 'health.done_example', help: 'field.accident_done', keyboard: TextInputType.multiline, maxLines: 3, maxLength: 1000, validator: Validators.text(min: 2, max: 1000)),
        const SizedBox(height: kFormGap),
        Field(controller: _place, name: 'place', label: 'health.place'.tr, hint: 'health.place_example', maxLength: 120),
        const SizedBox(height: kFormGap),
        PhotoPick(_photos, onChanged: (p) => setState(() => _photos = p)),
      ],
    ),
  );
}
