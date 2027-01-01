import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';
import 'package:tangent/core/utils/pick_photos.dart';
import 'package:tangent/core/utils/validators.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/haptics.dart';
import 'package:tangent/core/utils/schedule.dart';
import 'package:tangent/core/widgets/glass_controls.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/skeleton.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/features/teacher_tools/controllers/teacher_controller.dart';
import 'package:tangent/features/teacher_tools/widgets/teacher_action_bar.dart';
import 'package:image_picker/image_picker.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';

class AssignHomeworkView extends GetView<AssignHomeworkController> {
  const AssignHomeworkView({super.key});

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Obx(() {
      final classId = controller.classId.value;
      final due = controller.due.value;
      final days = controller.days;
      final clash = due == null ? const <String>[] : controller.dueByDay[DateUtils.dateOnly(due)] ?? const <String>[];
      final cls = controller.classes.where((x) => x.id == classId).firstOrNull;
      final asking = controller.asking.value;
      return PageFrame(
        formKey: controller.form,
        leading: const BackGlass(close: true),
        actions: [
          AnimatedOpacity(
            opacity: controller.draftSaved.value ? 1 : 0,
            duration: AppMotion.t3,
            child: Text('teacher.draft_saved'.tr, style: AppText.capB(color: c.ink3)),
          ),
        ],
        topPadding: MediaQuery.paddingOf(context).top + 56,
        edgeBar: true,
        bottomBar: TeacherActionBar(
          text: Text(
            controller.roster.value == null ? '' : 'teacher.reach'.trn(controller.roster.value!),
          ),
          action: 'teacher.assign',
          loading: controller.saving.value,
          onPressed: controller.saving.value ? null : () => unawaited(controller.submit()),
        ),
        children: [
          Builder(builder: (context) => Text('teacher.new_homework'.tr, style: context.type.h2)),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final x in controller.classes)
                      Chip2(classLabel(x), on: x.id == classId, onTap: () => unawaited(controller.pickClass(x.id))),
                  ],
                ),
              ),
              if (controller.subject.value.isNotEmpty)
                Cover(subject: controller.subject.value, width: 30, height: 38)
              else if (asking)
                const Sweep(child: SkeletonBox(width: 30, height: 38)),
            ],
          ),
          // Which subject the homework is for: said when it is the teacher's only one in this class, picked when there are more.
          if (asking && controller.subjects.isEmpty) ...[
            const SizedBox(height: 12),
            Skeleton([SkeletonShelf([for (final w in const [88.0, 104.0, 76.0, 120.0, 88.0, 104.0, 76.0]) SkeletonBox(width: w, height: 36, radius: AppRadius.pill)])]),
          ] else if (controller.subjects.isNotEmpty) ...[
            const SizedBox(height: 12),
            // One row that scrolls: how many a class has is not known while it loads, and the fields under it keep their place.
            ProblemSpot(const ['subjectId'], watch: controller.subject.value, child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              clipBehavior: Clip.none,
              child: Row(
                spacing: 8,
                children: [
                  for (final x in controller.subjects)
                    Chip2(subjectName(x), on: x == controller.subject.value, onTap: () => controller.subject.value = x),
                ],
              ),
            )),
          ],
          const SizedBox(height: 16),
          Field(
            controller: controller.title,
            name: 'title',
            label: 'teacher.title',
            hint: 'teacher.title_hint',
            help: 'field.hw_title',
            textInputAction: TextInputAction.next,
            maxLength: 120,
            validator: Validators.text(min: 3, max: 120),
          ),
          const SizedBox(height: 12),
          Field(
            controller: controller.body,
            name: 'description',
            label: 'teacher.instructions',
            hint: 'teacher.instructions_hint',
            help: 'field.hw_instructions',
            maxLines: 4,
            minHeight: 70,
            keyboard: TextInputType.multiline,
            maxLength: 1000,
            validator: Validators.text(max: 1000, optional: true),
          ),
          const SizedBox(height: 12),
          Padding(
            padding: const EdgeInsets.only(left: 4, bottom: 8),
            child: Text('teacher.due'.tr, style: AppText.capB(color: c.ink2, height: 1.2)),
          ),
          Row(
            children: [
              for (final (i, d) in days.indexed) ...[
                if (i > 0) const SizedBox(width: 6),
                Expanded(
                  child: Pressable(
                    selected: due != null && DateUtils.isSameDay(d, due),
                    label: DateFormat('EEEE d MMMM').format(d),
                    excludeSemantics: true,
                    onTap: () => controller.due.value = d,
                    child: AnimatedContainer(
                      duration: AppMotion.t2,
                      curve: kEase,
                      height: 58,
                      decoration: BoxDecoration(
                        color: due != null && DateUtils.isSameDay(d, due) ? c.ink : c.paper,
                        borderRadius: BorderRadius.circular(12),
                        border: due != null && DateUtils.isSameDay(d, due) ? null : Border.all(color: c.line),
                      ),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Text(
                            '${d.day}',
                            style: AppText.t(color: due != null && DateUtils.isSameDay(d, due) ? c.chalk : c.ink, height: 1.1),
                          ),
                          Text(
                            DateFormat('EEE').format(d).toUpperCase(),
                            style: AppText.tiny(color: due != null && DateUtils.isSameDay(d, due)
                                  ? c.chalk.withValues(alpha: .7)
                                  : c.ink3, height: 1.1),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ],
            ],
          ),
          const SizedBox(height: 8),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: Chip2(
              due != null && !days.any((d) => DateUtils.isSameDay(d, due)) ? DateFormat('EEE d MMM').format(due) : 'teacher.due_other'.tr,
              on: due != null && !days.any((d) => DateUtils.isSameDay(d, due)),
              icon: PhosphorIconsRegular.calendarBlank,
              onTap: () => unawaited(_pickDue(context)),
            ),
          ),
          if (cls != null && due != null) ...[
            const SizedBox(height: 6),
            // Never "nothing else due" before the class has answered.
            if (asking) Skeleton([SkeletonText(context.type.cap, .6)]) else Text(
              clash.contains(controller.subject.value)
                  ? 'teacher.clash_same'.trp({
                      'subject': subjectName(controller.subject.value),
                      'class': classLabel(cls),
                    })
                  : clash.isEmpty
                  ? 'teacher.clash_none'.trp({'class': classLabel(cls)})
                  : 'teacher.clash_other'.trp({
                      'subject': subjectName(controller.subject.value),
                      'class': classLabel(cls),
                      'others': clash.toSet().map(subjectName).join(', '),
                    }),
              // A day the school counts as busy (much already due, or an exam paper) reads as a warning.
              style: controller.dueBusy.value ? context.type.cap.copyWith(color: c.badText) : context.type.cap,
            ),
            if (!asking && controller.duePapers.isNotEmpty)
              Text(
                'teacher.clash_papers'.trp({
                  'class': classLabel(cls),
                  'papers': controller.duePapers.map((p) => '${subjectName(p.subject)} (${p.exam})').join(', '),
                }),
                style: context.type.cap.copyWith(color: c.badText),
              ),
          ],
          const SizedBox(height: 12),
          // Marks are optional: off, the homework is only checked when handed in.
          EduCard(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('teacher.marks'.tr, style: context.type.t),
                          Text(
                            controller.graded.value ? 'teacher.marks_on_hint'.tr : 'teacher.marks_off_hint'.tr,
                            style: context.type.cap,
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 12),
                    GlassSwitch(
                      value: controller.graded.value,
                      label: 'teacher.marks'.tr,
                      onChanged: (v) {
                        Haptics.selection();
                        controller.graded.value = v;
                      },
                    ),
                  ],
                ),
                if (controller.graded.value) ...[
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(child: Text('teacher.marks_out_of'.tr, style: context.type.b)),
                      _Step(icon: PhosphorIconsRegular.minus, label: 'teacher.fewer', onTap: () => controller.step(-5)),
                      SizedBox(
                        width: 44,
                        child: Text(
                          '${controller.marks.value}',
                          textAlign: TextAlign.center,
                          style: context.type.h3.copyWith(fontFeatures: const [FontFeature.tabularFigures()]),
                        ),
                      ),
                      _Step(icon: PhosphorIconsRegular.plus, label: 'teacher.more', onTap: () => controller.step(5)),
                    ],
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 16,
            runSpacing: 8,
            children: [
              _Link(
                icon: PhosphorIconsRegular.camera,
                label: 'teacher.photo_board',
                onTap: () => unawaited(_pick(ImageSource.camera)),
              ),
              _Link(
                icon: PhosphorIconsRegular.paperclip,
                label: 'teacher.attach',
                onTap: () => unawaited(_pick(ImageSource.gallery)),
              ),
              for (final a in controller.attachments)
                Chip2(fileName(a), icon: PhosphorIconsRegular.x, height: 32, onTap: () => controller.attachments.remove(a)),
            ],
          ),
        ],
      );
    });
  }

  /// A due day further off than the next five school days (a project), from today on.
  Future<void> _pickDue(BuildContext context) async {
    final today = DateUtils.dateOnly(Clock.now());
    final picked = await showDatePicker(
      context: context,
      initialDate: controller.due.value ?? today,
      firstDate: today,
      lastDate: DateTime(today.year + 1, today.month, today.day),
      selectableDayPredicate: (d) => !isClosedDay(d),
    );
    if (picked != null) controller.due.value = picked;
  }

  Future<void> _pick(ImageSource source) async {
    controller.attachments.addAll(await pickPhotos(source, room: 5 - controller.attachments.length));
  }
}

class _Step extends StatelessWidget {
  const _Step({required this.icon, required this.label, required this.onTap});

  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Pressable(
    label: label.tr,
    excludeSemantics: true,
    onTap: onTap,
    child: Container(
      width: 40,
      height: 40,
      decoration: BoxDecoration(color: context.app.paper2, shape: BoxShape.circle),
      child: Icon(icon, size: 18, color: context.app.ink),
    ),
  );
}

class _Link extends StatelessWidget {
  const _Link({required this.icon, required this.label, required this.onTap});

  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Pressable(
    onTap: onTap,
    child: Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 18, color: context.app.ink2),
          const SizedBox(width: 6),
          Text(label.tr, style: AppText.capB(color: context.app.ink2)),
        ],
      ),
    ),
  );
}
