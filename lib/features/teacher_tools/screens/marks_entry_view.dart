import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/glass.dart';
import 'package:tangent/core/utils/view_state.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/student.dart';
import 'package:tangent/features/teacher_tools/controllers/teacher_controller.dart';
import 'package:tangent/features/teacher_tools/widgets/teacher_action_bar.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';

class MarksEntryView extends StatefulWidget {
  const MarksEntryView({super.key});

  @override
  State<MarksEntryView> createState() => _MarksEntryViewState();
}

class _MarksEntryViewState extends State<MarksEntryView> {
  MarksEntryController get controller => Get.find<MarksEntryController>();
  final _input = TextEditingController();
  final _focus = FocusNode();

  @override
  void dispose() {
    _input.dispose();
    _focus.dispose();
    super.dispose();
  }

  void _edit(Student s) {
    controller.active.value = s.id;
    final v = controller.values[s.id];
    _input.text = v == null ? '' : (v == MarksEntryController.absentMark ? 'Ab' : controller.graded ? controller.grades[v.toInt()] : '$v');
    _input.selection = TextSelection(baseOffset: 0, extentOffset: _input.text.length);
    _focus.requestFocus();
  }

  /// Goes up as the mark is typed, so what was wrong with it goes away.
  var _typed = 0;

  /// Keeps what was typed, or says under the row what is wrong with it. While [typing], the start of a grade is not wrong yet.
  bool _commit(String text, {bool typing = false}) {
    final id = controller.active.value;
    if (id == null) return true;
    setState(() => _typed++);
    final t = text.trim().toLowerCase();
    if (t.isEmpty) {
      controller.put(id, null);
    } else if (t == 'ab' || t == 'a') {
      controller.put(id, MarksEntryController.absentMark);
    } else if (controller.graded) {
      // A subject graded without marks takes one of its grades, typed as written.
      final i = controller.grades.indexWhere((g) => g.toLowerCase() == t);
      if (i < 0) {
        if (typing && controller.grades.any((g) => g.toLowerCase().startsWith(t))) return false;
        showProblems({'mark': 'teacher.grade_one_of'.trp({'grades': controller.grades.join(', ')})});
        return false;
      }
      controller.put(id, i);
    } else {
      // A whole mark stays whole ("17", not "17.0"); a half is typed with a point, or a comma where the keyboard has one.
      final n = num.tryParse(t.replaceAll(',', '.'));
      if (n == null || n < 0 || n > controller.maxMarks) {
        showProblems({'mark': 'teacher.marks_range'.trp({'max': '${controller.maxMarks}'})});
        return false;
      }
      // The school keeps two decimals; a third would be rounded away.
      if (RegExp(r'[.,]\d{3}').hasMatch(t)) {
        showProblems({'mark': 'teacher.marks_decimals'.tr});
        return false;
      }
      controller.put(id, n);
    }
    return true;
  }

  void _next() {
    if (!_commit(_input.text)) return _focus.requestFocus();
    final n = controller.nextEmpty;
    if (n == null) {
      _focus.unfocus();
      ToastHelper.show('teacher.marks_complete', kind: ToastKind.success);
      return;
    }
    _edit(n);
  }

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Obx(() {
      controller.values.length;
      final cls = controller.schoolClass;
      final active = controller.active.value;
      final next = controller.nextEmpty;
      final avg = controller.average;
      final high = controller.highest;
      return PageFrame(
        leading: const BackGlass(),
        actions: [
          if (controller.isLoading) const Sweep(child: SkeletonBox(width: 88, height: 36, radius: AppRadius.pill)) else Chip2(controller.graded ? 'teacher.graded_chip'.tr : 'teacher.marks_chip'.trp({'max': '${controller.maxMarks}'})),
        ],
        edgeBar: true,
        // Only with marks to enter: no class list or no exam yet leaves nothing to move on to.
        bottomBar: controller.isLoading
            ? const TeacherActionBar.waiting('teacher.next', icon: PhosphorIconsRegular.arrowBendDownLeft)
            : controller.state.value != ViewState.success
            ? null
            : TeacherActionBar(
                sub: controller.saving.value ? 'teacher.saving'.tr : 'teacher.saved_typing'.tr,
                text: Text(
                  next == null ? 'teacher.all_entered'.tr : 'teacher.next_name'.trp({'name': next.name}),
                ),
                action: 'teacher.next',
                icon: PhosphorIconsRegular.arrowBendDownLeft,
                onPressed: next == null && active == null ? null : _next,
              ),
        children: [
          PageTitle(cls == null ? 'teacher.marks' : 'teacher.marks_title'.trp({'class': classLabel(cls)}), small: true),
          const SizedBox(height: 12),
          ViewStateView(
            state: controller.state.value,
            skeleton: Skeleton([
              const SkeletonBox(height: 48, radius: 24),
              const SizedBox(height: 12),
              EduCard(
                padding: const EdgeInsets.symmetric(vertical: 12),
                child: Row(
                  children: [
                    for (var i = 0; i < 3; i++)
                      Expanded(
                        child: Column(
                          children: [
                            SkeletonText(AppText.num(), 40, align: AlignmentDirectional.center),
                            const SizedBox(height: 2),
                            SkeletonText(context.type.cap, 56, align: AlignmentDirectional.center),
                          ],
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              EduCard(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Column(
                  children: [
                    for (var i = 0; i < 8; i++)
                      SkeletonRow(
                        [context.type.t],
                        i: i,
                        lead: SizedBox(width: 26, child: SkeletonText(context.type.mono, 16)),
                        end: const SkeletonBox(width: 64, height: 44, radius: AppRadius.md),
                        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                      ),
                  ],
                ),
              ),
            ]),
            onRetry: controller.load,
            errorKey: controller.errorMessage.value,
            emptyArt: EmptyArt.marks,
            // A class list but no exam set for it yet is a different wait from a class with no students.
            emptyTitle: controller.students.isNotEmpty ? 'teacher.no_exam' : 'teacher.no_students',
            emptyBody: controller.students.isNotEmpty ? 'teacher.no_exam_body' : 'teacher.no_students_body',
            child: Column(
              children: [
                _ChoiceBar(
                  label: 'teacher.subject'.tr,
                  ids: controller.subjects,
                  selected: controller.subject.value,
                  name: subjectName,
                  colours: (id) => (fill: AppColors.subject(id).fill, on: AppColors.subject(id).on),
                  onPick: (id) {
                    _focus.unfocus();
                    unawaited(controller.pickSubject(id));
                  },
                ),
                // A subject marked in parts (theory, practical) has an exam open for each: the teacher picks which.
                if (controller.exams.length > 1) ...[
                  const SizedBox(height: 8),
                  _ChoiceBar(
                    label: 'teacher.exam'.tr,
                    ids: [for (final e in controller.exams) e.id],
                    selected: controller.examId.value ?? '',
                    name: (id) => controller.exams.firstWhere((e) => e.id == id).name,
                    onPick: (id) {
                      _focus.unfocus();
                      unawaited(controller.pickExam(id));
                    },
                  ),
                ],
                const SizedBox(height: 12),
                EduCard(
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  child: Row(
                    children: [
                      _Stat(value: avg == null ? '—' : avg.toStringAsFixed(1), label: 'teacher.average'),
                      _Stat(value: high == null ? '—' : '$high', label: 'teacher.highest'),
                      _Stat(
                        value: '${controller.missing}',
                        label: 'teacher.to_enter',
                        color: controller.missing > 0 ? (c.dark ? AppColors.blackboard.mariText : AppColors.late) : null,
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                EduCard(
                  padding: const EdgeInsets.symmetric(vertical: 6),
                  child: Column(
                    children: [
                      for (final s in controller.students)
                        _MarkRow(
                          student: s,
                          value: controller.values[s.id],
                          grades: controller.grades,
                          active: active == s.id,
                          input: _input,
                          focus: _focus,
                          onTap: () => _edit(s),
                          onSubmit: (_) => _next(),
                          onChanged: (t) => _commit(t, typing: true),
                          typed: _typed,
                        ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      );
    });
  }
}

/// One choice of a few, in a row that scrolls sideways so every name shows whole: the subject, then the exam (a part of it).
class _ChoiceBar extends StatelessWidget {
  const _ChoiceBar({required this.label, required this.ids, required this.selected, required this.name, required this.onPick, this.colours});

  final String label;
  final List<String> ids;
  final String selected;
  final String Function(String id) name;
  final ValueChanged<String> onPick;

  /// The chosen pill's fill and text; the page's ink when null.
  final ({Color fill, Color on}) Function(String id)? colours;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Semantics(
      label: label,
      container: true,
      // Full width, its pills from the start, like the bar above it (a Column centres a child that shrinks to its content).
      child: Glass(
        width: double.infinity,
        height: 48,
        radius: 24,
        child: SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.all(4),
          child: Row(
            children: [
              for (final id in ids)
                Pressable(
                  selected: selected == id,
                  onTap: () => onPick(id),
                  child: AnimatedContainer(
                    duration: AppMotion.t2,
                    curve: kEase,
                    height: 40,
                    constraints: const BoxConstraints(minWidth: 72),
                    alignment: Alignment.center,
                    padding: const EdgeInsets.symmetric(horizontal: 16),
                    decoration: BoxDecoration(
                      color: selected == id ? (colours?.call(id).fill ?? c.ink) : Colors.transparent,
                      borderRadius: BorderRadius.circular(16),
                    ),
                    child: Text(
                      name(id),
                      style: AppText.chip(height: 1, color: selected == id ? (colours?.call(id).on ?? c.paper) : c.ink3),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Stat extends StatelessWidget {
  const _Stat({required this.value, required this.label, this.color});

  final String value;
  final String label;
  final Color? color;

  @override
  Widget build(BuildContext context) => Expanded(
    child: Column(
      children: [
        Text(value, style: AppText.num(color: color ?? context.app.ink)),
        const SizedBox(height: 2),
        Text(label.tr, style: context.type.cap),
      ],
    ),
  );
}

class _MarkRow extends StatelessWidget {
  const _MarkRow({
    required this.student,
    required this.value,
    required this.active,
    required this.input,
    required this.focus,
    required this.onTap,
    required this.onSubmit,
    required this.onChanged,
    required this.typed,
    this.grades = const [],
  });

  final int typed;

  final Student student;
  final num? value;

  /// A subject graded without marks: [value] is the grade's place in this list.
  final List<String> grades;
  String get shown => grades.isNotEmpty && value != null && value! >= 0 && value! < grades.length ? grades[value!.toInt()] : '$value';
  final bool active;
  final TextEditingController input;
  final FocusNode focus;
  final VoidCallback onTap;
  final ValueChanged<String> onSubmit;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final absent = value == MarksEntryController.absentMark;
    return Pressable(
      label:
          '${student.name}, ${value == null
              ? 'teacher.no_marks'.tr
              : absent
              ? 'teacher.absent'.tr
              : shown}',
      onTap: active ? null : onTap,
      child: AnimatedContainer(
        duration: AppMotion.t2,
        curve: kEase,
        color: active ? c.mariSoft : Colors.transparent,
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
        child: ProblemSpot([if (active) 'mark'], watch: (active, typed), child: Row(
          children: [
            SizedBox(
              width: 26,
              child: Text(student.rollNo, style: context.type.mono.copyWith(color: c.ink3)),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Text(student.name, style: context.type.t, maxLines: 1, overflow: TextOverflow.ellipsis),
            ),
            Container(
              width: 64,
              height: 44,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: active ? c.paper : c.paper2,
                borderRadius: BorderRadius.circular(12),
                border: active ? Border.all(color: c.ink, width: 2) : null,
              ),
              child: active
                  ? TextField(
                      controller: input,
                      focusNode: focus,
                      autofocus: true,
                      textAlign: TextAlign.center,
                      keyboardType: grades.isEmpty ? const TextInputType.numberWithOptions(decimal: true) : TextInputType.text,
                      textInputAction: TextInputAction.next,
                      inputFormatters: [
                        if (grades.isEmpty) FilteringTextInputFormatter.allow(RegExp('[0-9aAbB.,]')),
                        LengthLimitingTextInputFormatter(grades.isEmpty ? 6 : 12),
                      ],
                      onSubmitted: onSubmit,
                      onChanged: onChanged,
                      style: AppText.t(color: c.ink, height: 1),
                      cursorColor: c.ink,
                      decoration: const InputDecoration(
                        isCollapsed: true,
                        filled: false,
                        border: InputBorder.none,
                        enabledBorder: InputBorder.none,
                        focusedBorder: InputBorder.none,
                      ),
                    )
                  : Text(
                      value == null
                          ? '—'
                          : absent
                          ? 'Ab'
                          : shown,
                      style: value == null
                          ? AppText.s(color: c.ink3, height: 1)
                          : AppText.t(color: absent ? c.badText : c.ink, height: 1),
                    ),
            ),
          ],
        )),
      ),
    );
  }
}

// ───────────────────────────── Post a notice ─────────────────────────────
