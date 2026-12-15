import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:intl/intl.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/utils/haptics.dart';
import 'package:tangent/core/utils/loadable.dart';
import 'package:tangent/core/utils/schedule.dart';
import 'package:tangent/core/utils/status.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/core/widgets/ui/problems.dart';
import 'package:tangent/data/models/academics.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/data/models/student.dart';
import 'package:tangent/data/repositories/academic_repository.dart';
import 'package:tangent/data/repositories/campus_repository.dart';
import 'package:tangent/data/repositories/directory_repository.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/utils/extensions.dart';

/// "8 A" from a class.
String classLabel(SchoolClass c) => c.label;

/// A teacher's period today, with the class it is in.
class TeacherPeriod {
  const TeacherPeriod(this.slot, this.schoolClass);

  final PeriodSlot slot;
  final SchoolClass? schoolClass;
}

/// A homework with work waiting to be graded.
class GradingItem {
  const GradingItem(this.homework, this.schoolClass, this.waiting);

  final Homework homework;
  final SchoolClass? schoolClass;
  final List<HomeworkSubmission> waiting;

  int get graded => homework.submissions.where((s) => s.status == HomeworkStatus.graded).length;
  int get submitted => homework.submissions.where((s) => s.status != HomeworkStatus.pending).length;
}

/// Everything a teacher's day needs, loaded once and shared by Home and Classes.
class TeacherHomeController extends GetxController with Loadable {
  Teacher? teacher;
  List<SchoolClass> classes = [];

  /// The class they are class teacher of, if any.
  SchoolClass? own;
  List<TeacherPeriod> today = [];
  final students = <String, List<Student>>{};
  final attendance = <String, Map<String, AttendanceStatus>>{};
  List<GradingItem> grading = [];
  /// What waits for this teacher to decide (the school's steps send it: as class teacher, line manager, or named).
  List<WaitingRequest> requests = [];
  final names = <String, String>{};

  /// Marks typed so far for the teacher's subject, per class.
  final entered = <String, int>{};

  /// Birthdays in the teacher's classes today and this week (with the weekend's on a Monday).
  List<Birthday> birthdays = [];

  @override
  Future<void> load() async {
    final teacherId = Get.find<AuthService>().user.value?.teacherId;
    if (teacherId == null) {
      await run(() async {}, isEmpty: () => true);
      return;
    }
    await run(() async {
      final directory = Get.find<DirectoryRepository>();
      teacher = await directory.teacher(teacherId);
      classes = await directory.classesForTeacher(teacherId);
      AppColors.setTeacherClasses([for (final c in classes) (id: c.id, name: c.label)]);
      own = classes.where((c) => c.classTeacherId == teacherId).firstOrNull;
      final key = weekdayKey(Clock.now());
      final periods = <TeacherPeriod>[];
      grading = [];
      for (final c in classes) {
        final days = await Get.find<TimetableRepository>().forClass(c.id);
        final day = days.where((d) => d.day == key).firstOrNull;
        for (final p in day?.periods ?? const <PeriodSlot>[]) {
          if (p.teacherId == teacherId) periods.add(TeacherPeriod(p, c));
        }
        final roster = await directory.studentsIn(c.id);
        students[c.id] = roster;
        for (final s in roster) {
          names[s.id] = s.name;
        }
        attendance[c.id] = await Get.find<AttendanceRepository>().todayForClass(roster.map((s) => s.id).toList());
        final work = await Get.find<HomeworkRepository>().forClass(c.id);
        for (final h in work.where((h) => h.teacherId == teacherId)) {
          final waiting = h.submissions.where((s) => s.status == HomeworkStatus.submitted).toList()
            ..sort((a, b) => (a.submittedAt ?? h.dueOn).compareTo(b.submittedAt ?? h.dueOn));
          if (waiting.isNotEmpty) grading.add(GradingItem(h, c, waiting));
        }
        entered[c.id] = (await Get.find<ExamRepository>().marksDraft(c.id, teacher!.subject)).marks.length;
      }
      today = _withFree(periods..sort((a, b) => minutesOf(a.slot.start).compareTo(minutesOf(b.slot.start))));
      grading.sort(
        (a, b) => (a.waiting.first.submittedAt ?? a.homework.dueOn).compareTo(
          b.waiting.first.submittedAt ?? b.homework.dueOn,
        ),
      );
      requests = await Get.find<RequestsRepository>().waiting();
      // A nicety: Home works without them.
      birthdays = await directory.birthdays().catchError((Object _) => <Birthday>[]);
    }, isEmpty: () => teacher == null);
  }

  /// Fills gaps between a teacher's periods with free blocks.
  static List<TeacherPeriod> _withFree(List<TeacherPeriod> periods) {
    final out = <TeacherPeriod>[];
    for (final p in periods) {
      if (out.isNotEmpty) {
        final gapStart = out.last.slot.end;
        if (minutesOf(p.slot.start) - minutesOf(gapStart) >= 10) {
          out.add(
            TeacherPeriod(
              PeriodSlot(
                id: 'free_${p.slot.id}',
                subject: 'free',
                start: gapStart,
                end: p.slot.start,
                room: '',
                kind: PeriodKind.breakTime,
              ),
              null,
            ),
          );
        }
      }
      out.add(p);
    }
    return out;
  }

  TeacherPeriod? get current {
    final now = nowMinutes();
    return today
        .where((p) => p.schoolClass != null && minutesOf(p.slot.start) <= now && minutesOf(p.slot.end) > now)
        .firstOrNull;
  }

  TeacherPeriod? get next {
    final now = nowMinutes();
    return today.where((p) => p.schoolClass != null && minutesOf(p.slot.start) > now).firstOrNull;
  }

  int get waitingTotal => grading.fold(0, (sum, g) => sum + g.waiting.length);

  /// Present (incl. late) / marked, for a class today; null when not taken.
  (int, int)? taken(String classId) {
    final marks = attendance[classId];
    if (marks == null || marks.isEmpty) return null;
    final present = marks.values
        .where((m) => m == AttendanceStatus.present || m == AttendanceStatus.lateArrival)
        .length;
    return (present, students[classId]?.length ?? marks.length);
  }

  /// Answers one request; Home reloads after the write (Loadable), so the answered one leaves the list.
  Future<void> decide(WaitingRequest request, {required bool approve, String? note}) async {
    try {
      await Get.find<RequestsRepository>()
          .decide(request.id, approve: approve, note: note == null || note.trim().isEmpty ? null : note.trim(), step: request.step);
      ToastHelper.show(approve ? 'teacher.request_approved' : 'teacher.request_declined', kind: ToastKind.success);
    } on AppException catch (error) {
      showProblem(error);
    }
  }
}

class MarkAttendanceController extends GetxController with Loadable {
  MarkAttendanceController({this.classId});

  /// Class to mark; defaults to the route's :classId.
  final String? classId;

  @override
  bool get watchRevision => false;

  SchoolClass? schoolClass;
  List<Student> students = [];

  /// Only the exceptions; everyone else is present.
  final marks = <String, AttendanceStatus>{}.obs;

  /// Marks the school keeps that the roll call does not cycle through (leave it approved, a half day, its own codes), by their
  /// key: kept as they are when the register is saved, unless the teacher taps the child.
  final kept = <String, String>{}.obs;

  /// The day being marked, as the school writes it: marks queued without signal still go to this day.
  String date = '';
  final saving = false.obs;

  @override
  Future<void> load() async {
    final id = classId ?? Get.parameters['classId'];
    if (id == null) {
      await run(() async {}, isEmpty: () => true);
      return;
    }
    await run(() async {
      final directory = Get.find<DirectoryRepository>();
      schoolClass = await directory.schoolClass(id);
      students = await directory.studentsIn(id); // in roll order from the server (roll_no sorts as numbers)
      final now = Clock.now();
      date = '${now.year.toString().padLeft(4, '0')}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
      final roll = await Get.find<AttendanceRepository>().rollCall(id, date);
      marks.clear();
      kept.clear();
      for (final MapEntry(key: sid, value: key) in roll.entries) {
        switch (key) {
          case null || 'present':
            break;
          case 'absent':
            marks[sid] = AttendanceStatus.absent;
          case 'late':
            marks[sid] = AttendanceStatus.lateArrival;
          default:
            kept[sid] = key;
        }
      }
    }, isEmpty: () => students.isEmpty);
  }

  /// Present → absent → late → present. A child on leave (or another of the school's marks) who is tapped is here after all.
  void cycle(String id) {
    Haptics.selection();
    if (kept.remove(id) != null) {
      marks.remove(id);
      return;
    }
    marks[id] = switch (marks[id]) {
      null => AttendanceStatus.absent,
      AttendanceStatus.absent => AttendanceStatus.lateArrival,
      _ => AttendanceStatus.present,
    };
    if (marks[id] == AttendanceStatus.present) marks.remove(id);
  }

  void allPresent() {
    Haptics.medium();
    marks.clear();
  }

  int get absent => marks.values.where((m) => m == AttendanceStatus.absent).length;
  int get late => marks.values.where((m) => m == AttendanceStatus.lateArrival).length;
  int get away => kept.length;
  int get present => students.length - absent - late - away;

  Future<void> submit() async {
    if (!SchoolConfig.allows('attendance.teacherApp')) return;
    if (saving.value) return;
    saving.value = true;
    try {
      final queued = await Get.find<AttendanceRepository>().markDay(date, {
        for (final s in students)
          s.id: kept[s.id] ?? switch (marks[s.id]) {
            AttendanceStatus.absent => 'absent',
            AttendanceStatus.lateArrival => 'late',
            _ => 'present',
          },
      });
      Get.back<void>();
      ToastHelper.show(queued ? 'teacher.attendance_queued' : 'teacher.attendance_saved', kind: ToastKind.success);
    } on AppException catch (error) {
      showProblem(error);
    } finally {
      saving.value = false;
    }
  }
}

class AssignHomeworkController extends GetxController {
  final form = GlobalKey<FormState>();
  final title = TextEditingController();
  final body = TextEditingController();
  final classId = RxnString();
  final due = Rxn<DateTime>();
  /// Marked out of [marks], or only checked when handed in (the school's default, changed per homework).
  final graded = SchoolConfig.homeworkMarked.obs;
  final marks = SchoolConfig.homeworkMarks.obs;
  final saving = false.obs;
  final draftSaved = false.obs;
  /// Photos picked for the homework (paths on the phone): uploaded and sent with it. Keeping only their names lost them.
  final attachments = <String>[].obs;

  List<SchoolClass> classes = [];
  /// The subject the homework is for: one the teacher teaches the chosen class (they pick when there are several).
  final subject = ''.obs;
  final subjects = <String>[].obs;

  /// The teacher's own subject, for a class where the timetable names none of theirs.
  String _own = '';

  /// Homework already due per day for the chosen class, by subject.
  final dueByDay = <DateTime, List<String>>{}.obs;
  /// The chosen day's exam papers for the class, and whether the school counts that day as busy (homework.busyDay).
  final duePapers = <({String subject, String exam})>[].obs;
  final dueBusy = false.obs;
  /// How many hear of it; null until the class is counted, so the bar never reads "0 students" while it loads.
  final roster = RxnInt();

  Timer? _draftTimer;
  Worker? _dueWatch;

  @override
  void onInit() {
    super.onInit();
    void touched() {
      draftSaved.value = false;
      _draftTimer?.cancel();
      // shortcut: the draft lives in this controller only; persist it once drafts sync with the server.
      _draftTimer = Timer(const Duration(milliseconds: 700), () => draftSaved.value = title.text.isNotEmpty);
    }

    title.addListener(touched);
    body.addListener(touched);
    _dueWatch = ever(due, (_) => unawaited(_loadDay()));
    unawaited(_load());
  }

  /// What the chosen class has on the chosen day; an answer for a day or class no longer chosen is dropped.
  Future<void> _loadDay() async {
    final id = classId.value;
    final day = due.value;
    if (id == null || day == null) return;
    try {
      final l = await Get.find<HomeworkRepository>().dayLoad(id, DateFormat('yyyy-MM-dd', 'en').format(day));
      if (classId.value != id || due.value != day) return;
      duePapers.assignAll(l.papers);
      dueBusy.value = l.busy;
    } on AppException {
      duePapers.clear();
      dueBusy.value = false;
    }
  }

  Future<void> _load() async {
    final teacherId = Get.find<AuthService>().user.value?.teacherId;
    if (teacherId == null) return;
    try {
      final directory = Get.find<DirectoryRepository>();
      _own = (await directory.teacher(teacherId)).subject;
      classes = await directory.classesForTeacher(teacherId);
      final args = Get.arguments;
      final preferred = args is Map ? args['classId'] as String? : null;
      // A class the teacher chose while this loaded stays chosen.
      if (classId.value == null) await pickClass(preferred ?? classes.firstOrNull?.id);
    } on AppException catch (error) {
      showProblem(error);
    }
  }

  /// The next five school days, starting tomorrow.
  List<DateTime> get days {
    final out = <DateTime>[];
    var d = DateUtils.dateOnly(Clock.now());
    while (out.length < 5) {
      d = DateTime(d.year, d.month, d.day + 1);
      if (!isClosedDay(d)) out.add(d);
    }
    return out;
  }

  Future<void> pickClass(String? id) async {
    classId.value = id;
    roster.value = null;
    if (id == null) return;
    due.value ??= days[1 < days.length ? 1 : 0];
    try {
      final repo = Get.find<HomeworkRepository>();
      final work = await repo.forClass(id);
      final map = <DateTime, List<String>>{};
      for (final h in work) {
        map.putIfAbsent(DateUtils.dateOnly(h.dueOn), () => []).add(h.subject);
      }
      final me = Get.find<AuthService>().user.value?.teacherId;
      // The school says whose subjects a teacher may set homework for (null: any the class has); their own comes first.
      final mine = await repo.subjectsFor(id);
      final lessons = [
        for (final d in await Get.find<TimetableRepository>().forClass(id))
          for (final p in d.periods)
            if (p.kind == PeriodKind.klass) p,
      ];
      final own = {for (final p in lessons) if (p.teacherId == me) p.subject};
      final taught = {for (final p in lessons) if (mine?.contains(p.subject) ?? true) p.subject}.toList()..sort();
      final count = (await Get.find<DirectoryRepository>().studentsIn(id)).length;
      // Another class was chosen while this one loaded: its answers are not this class's.
      if (classId.value != id) return;
      dueByDay.assignAll(map);
      subjects.assignAll(taught.isEmpty && _own.isNotEmpty && (mine?.contains(_own) ?? true) ? [_own] : taught);
      if (!subjects.contains(subject.value)) subject.value = subjects.firstWhereOrNull(own.contains) ?? subjects.firstOrNull ?? '';
      roster.value = count;
      await _loadDay();
    } on AppException {
      if (classId.value == id) dueByDay.clear();
    }
  }

  void step(int delta) {
    Haptics.selection();
    marks.value = (marks.value + delta).clamp(1, 100);
  }

  Future<void> submit() async {
    if (saving.value) return;
    final teacherId = Get.find<AuthService>().user.value?.teacherId;
    final id = classId.value;
    final date = due.value;
    if (!(form.currentState?.validate() ?? true)) return;
    if (title.text.trim().isEmpty) {
      showProblems(const {'title': 'teacher.need_title'});
      return;
    }
    if (teacherId == null || id == null || date == null) return;
    if (subject.value.isEmpty) {
      showProblems(const {'subjectId': 'teacher.need_subject'});
      return;
    }
    saving.value = true;
    try {
      final students = await Get.find<DirectoryRepository>().studentsIn(id);
      await Get.find<HomeworkRepository>().assign(
        Homework(
          id: 'hw_${Clock.now().microsecondsSinceEpoch}',
          classId: id,
          subject: subject.value,
          title: title.text.trim(),
          description: body.text.trim(),
          assignedOn: Clock.now(),
          dueOn: DateTime(date.year, date.month, date.day, 20),
          teacherId: teacherId,
          maxMarks: marks.value,
          graded: graded.value,
          attachments: [for (final a in attachments) fileName(a)],
          submissions: [
            for (final s in students) HomeworkSubmission(studentId: s.id, status: HomeworkStatus.pending),
          ],
        ),
        photos: attachments.toList(),
      );
      Get.back<void>();
      ToastHelper.show('teacher.homework_sent', kind: ToastKind.success);
    } on AppException catch (error) {
      showProblem(error);
    } finally {
      saving.value = false;
    }
  }

  @override
  void onClose() {
    _draftTimer?.cancel();
    _dueWatch?.dispose();
    title.dispose();
    body.dispose();
    super.onClose();
  }
}

class GradingController extends GetxController with Loadable {
  List<GradingItem> items = [];
  final names = <String, String>{};

  int get total => items.fold(0, (sum, g) => sum + g.waiting.length);

  @override
  Future<void> load() async {
    final teacherId = Get.find<AuthService>().user.value?.teacherId;
    if (teacherId == null) {
      await run(() async {}, isEmpty: () => true);
      return;
    }
    await run(() async {
      final directory = Get.find<DirectoryRepository>();
      final classes = await directory.classesForTeacher(teacherId);
      items = [];
      for (final c in classes) {
        for (final s in await directory.studentsIn(c.id)) {
          names[s.id] = s.name;
        }
        final work = await Get.find<HomeworkRepository>().forClass(c.id);
        for (final h in work.where((h) => h.teacherId == teacherId)) {
          final waiting = h.submissions.where((s) => s.status == HomeworkStatus.submitted).toList()
            ..sort((a, b) => (a.submittedAt ?? h.dueOn).compareTo(b.submittedAt ?? h.dueOn));
          if (waiting.isNotEmpty) items.add(GradingItem(h, c, waiting));
        }
      }
      items.sort(
        (a, b) => (a.waiting.first.submittedAt ?? a.homework.dueOn).compareTo(
          b.waiting.first.submittedAt ?? b.homework.dueOn,
        ),
      );
    }, isEmpty: () => items.isEmpty);
  }

  /// Every waiting submission across homework, oldest first.
  List<(GradingItem, HomeworkSubmission)> get queue => [
    for (final g in items)
      for (final s in g.waiting) (g, s),
  ];

  static String gradeFor(int marks, int max) {
    final r = max == 0 ? 0 : marks / max;
    return r >= .9
        ? 'A+'
        : r >= .8
        ? 'A'
        : r >= .7
        ? 'B+'
        : r >= .6
        ? 'B'
        : r >= .5
        ? 'C'
        : 'D';
  }

  Future<bool> grade({
    required Homework homework,
    required String studentId,
    required int? marks,
    required String feedback,
  }) async {
    if (!SchoolConfig.allows('homework.grading')) return false;
    try {
      await Get.find<HomeworkRepository>().grade(
        homeworkId: homework.id,
        studentId: studentId,
        marks: marks,
        grade: marks == null ? '' : gradeFor(marks, homework.maxMarks),
        feedback: feedback,
      );
      return true;
    } on AppException catch (error) {
      showProblem(error);
      return false;
    }
  }
}

/// Marks entry: one class, one subject at a time; saves as you type.
class MarksEntryController extends GetxController with Loadable {
  MarksEntryController({this.classId});

  /// Class to enter; defaults to the route's :classId.
  final String? classId;

  /// Marks for an absent student.
  static const absentMark = -1;

  /// What the open exam marks this subject out of (sent with the draft).
  var maxMarks = SchoolConfig.defaultMaxMarks;

  /// The grades a subject graded without marks takes (empty when it takes marks). A grade is kept in [values] as its place
  /// in this list, so the rest of the screen works the same.
  final grades = <String>[].obs;
  bool get graded => grades.isNotEmpty;

  @override
  bool get watchRevision => false;

  SchoolClass? schoolClass;

  /// The class, and those of it who take the subject being marked.
  List<Student> _class = [];
  List<Student> students = [];
  List<String> subjects = [];
  final subject = 'maths'.obs;

  /// The exams open in the subject, one for each part it is marked in, and the one being entered.
  final exams = <({String id, String name})>[].obs;
  final examId = RxnString();
  final values = <String, num>{}.obs;
  final active = RxnString();
  final saving = false.obs;
  Timer? _save;

  String? get _classId => classId ?? Get.parameters['classId'];

  @override
  Future<void> load() async {
    final id = _classId;
    if (id == null) {
      await run(() async {}, isEmpty: () => true);
      return;
    }
    await run(() async {
      final directory = Get.find<DirectoryRepository>();
      schoolClass = await directory.schoolClass(id);
      students = _class = await directory.studentsIn(id); // in roll order from the server (roll_no sorts as numbers)
      final exams = await Get.find<ExamRepository>().forClass(id);
      final set = <String>{for (final e in exams) ...e.subjects};
      subjects = set.toList();
      final teacherId = Get.find<AuthService>().user.value?.teacherId;
      if (teacherId != null) {
        final mine = (await directory.teacher(teacherId)).subject;
        if (subjects.contains(mine)) subject.value = mine;
      }
      // No exam set for the class yet: nothing to enter marks for (the screen's empty state says so).
      if (subjects.isEmpty) return;
      if (!subjects.contains(subject.value)) subject.value = subjects.first;
      final markable = await _draft();
      // Where the school has a subject's own teacher enter its marks, offer only theirs.
      if (markable != null) {
        subjects = [for (final s in subjects) if (markable.contains(s)) s];
        if (subjects.isNotEmpty && !subjects.contains(subject.value)) {
          subject.value = subjects.first;
          await _draft();
        }
      }
    }, isEmpty: () => _class.isEmpty || subjects.isEmpty);
  }

  /// Loads the chosen subject's marks (of the chosen exam, else the soonest open) and says which subjects may be marked.
  Future<List<String>?> _draft({String? exam}) async {
    final id = _classId;
    if (id == null) return null;
    final draft = await Get.find<ExamRepository>().marksDraft(id, subject.value, examId: exam);
    exams.assignAll(draft.exams);
    examId.value = draft.examId;
    maxMarks = draft.maxMarks;
    students = [for (final s in _class) if (!draft.skips.contains(s.id)) s];
    grades.assignAll(draft.grades);
    values
      ..clear()
      ..addAll(draft.marks);
    for (final e in draft.gradeMarks.entries) {
      final i = draft.grades.indexWhere((g) => g.toLowerCase() == e.value.toLowerCase());
      if (i >= 0) values[e.key] = i;
    }
    active.value = students.where((s) => !values.containsKey(s.id)).firstOrNull?.id;
    return draft.markable;
  }

  Future<void> pickExam(String id) async {
    if (examId.value == id) return;
    await save();
    try {
      await _draft(exam: id);
    } on AppException catch (error) {
      showProblem(error);
    }
  }

  Future<void> pickSubject(String id) async {
    if (subject.value == id) return;
    await save();
    subject.value = id;
    try {
      await _draft();
    } on AppException catch (error) {
      showProblem(error);
    }
  }

  void put(String studentId, num? value) {
    if (value == null) {
      values.remove(studentId);
    } else {
      values[studentId] = value;
    }
    _save?.cancel();
    _save = Timer(const Duration(milliseconds: 600), () => unawaited(save()));
  }

  Future<void> save() async {
    _save?.cancel();
    final id = _classId;
    if (id == null) return;
    saving.value = true;
    try {
      final repo = Get.find<ExamRepository>();
      if (graded) {
        // Graded: absences as marks, everything else as the grade itself.
        await repo.saveMarks(
          classId: id,
          subject: subject.value,
          examId: examId.value,
          values: {for (final e in values.entries) if (e.value < 0) e.key: e.value},
          grades: {for (final e in values.entries) if (e.value >= 0 && e.value < grades.length) e.key: grades[e.value.toInt()]},
        );
      } else {
        await repo.saveMarks(classId: id, subject: subject.value, examId: examId.value, values: Map.of(values));
      }
    } on AppException catch (error) {
      showProblem(error);
    } finally {
      saving.value = false;
    }
  }

  /// The next student without marks after the active one, wrapping round.
  Student? get nextEmpty {
    final i = students.indexWhere((s) => s.id == active.value);
    for (var k = 1; k <= students.length; k++) {
      final s = students[(i + k) % students.length];
      if (!values.containsKey(s.id)) return s;
    }
    return null;
  }

  Iterable<num> get _scored => values.values.where((v) => v >= 0);

  double? get average => graded || _scored.isEmpty ? null : _scored.reduce((a, b) => a + b) / _scored.length;

  num? get highest => graded || _scored.isEmpty ? null : _scored.reduce((a, b) => a > b ? a : b);

  int get missing => students.where((s) => !values.containsKey(s.id)).length;

  @override
  void onClose() {
    if (_save?.isActive ?? false) unawaited(save());
    super.onClose();
  }
}

class PostNoticeController extends GetxController {
  /// The school's own notice categories this teacher may post in (Notices → Settings: names, colours, who uses each).
  final categories = <({String key, String name, String tone})>[].obs;

  /// Who a teacher writes to: a class they teach (its families and students, or only one of them); the whole school only
  /// when their role publishes to it. The server checks the same.
  List<String> get audiences => ['class', 'parents', 'students', if (_can('notices.publish')) 'school'];

  /// Pinning to the top is a role's right too.
  bool get canPin => _can('notices.pin');

  bool _can(String p) => Get.find<AuthService>().user.value?.can(p) ?? false;

  final form = GlobalKey<FormState>();

  final title = TextEditingController();
  final body = TextEditingController();
  final audience = 'class'.obs;

  /// The classes the teacher teaches, and the one the notice is for.
  final classes = <SchoolClass>[].obs;
  final classId = RxnString();

  /// Photos picked for the notice (paths on the phone), sent with it.
  final photos = <String>[].obs;
  final category = ''.obs;
  final pinned = false.obs;
  final saving = false.obs;
  final preview = ''.obs;

  SchoolClass? own;
  int families = 0;
  int students = 0;
  int school = 0;

  @override
  void onInit() {
    super.onInit();
    void touched() => preview.value = '${title.text}\n${body.text}';
    title.addListener(touched);
    body.addListener(touched);
    unawaited(_load());
  }

  Future<void> _load() async {
    final teacherId = Get.find<AuthService>().user.value?.teacherId;
    if (teacherId == null) return;
    try {
      categories.assignAll(await Get.find<NoticeRepository>().categories());
      if (categories.isNotEmpty && !categories.any((c) => c.key == category.value)) category.value = categories.first.key;
      final directory = Get.find<DirectoryRepository>();
      final taught = await directory.classesForTeacher(teacherId);
      classes.assignAll(taught);
      // Their own class first; a class the teacher chose while this loaded stays chosen.
      if (classId.value == null) await pickClass((taught.where((c) => c.classTeacherId == teacherId).firstOrNull ?? taught.firstOrNull)?.id);
    } on AppException {
      // Counts are a nicety; posting still works without them.
    }
  }

  final counted = false.obs;

  /// The class the notice is for, and how many it reaches.
  Future<void> pickClass(String? id) async {
    classId.value = id;
    own = classes.firstWhereOrNull((c) => c.id == id);
    counted.value = false;
    if (id == null) return;
    try {
      final count = (await Get.find<DirectoryRepository>().studentsIn(id)).length;
      // Another class was chosen while this one was counted.
      if (classId.value != id) return;
      students = families = count;
      counted.value = true;
    } on AppException {
      // Counts are a nicety; posting still works without them.
    }
  }

  /// Who hears of the notice: the class's count once it is known, never a 0 while it loads; the whole school by name,
  /// since a teacher's own classes are not all of it.
  String get reachLine => switch (audience.value) {
    'school' => 'teacher.notified_school'.tr,
    _ when !counted.value => '',
    'students' => 'teacher.notified_students'.trn(students),
    'class' => 'teacher.notified_class'.trp({'families': '$families', 'students': '$students'}),
    _ => 'teacher.notified'.trn(families),
  };

  Future<void> submit() async {
    if (!SchoolConfig.allows('notices.teacherPosts')) return;
    if (saving.value) return;
    if (!(form.currentState?.validate() ?? true)) return;
    if (title.text.trim().isEmpty) {
      showProblems(const {'title': 'teacher.need_title'});
      return;
    }
    final school = audience.value == 'school';
    if (!school && classId.value == null) {
      showProblems(const {'classId': 'teacher.need_class'});
      return;
    }
    saving.value = true;
    try {
      final cls = own == null ? '' : classLabel(own!);
      final user = Get.find<AuthService>().user.value;
      final status = await Get.find<NoticeRepository>().post(
        Notice(
          id: 'nt_${Clock.now().microsecondsSinceEpoch}',
          title: title.text.trim(),
          body: body.text.trim(),
          category: category.value,
          audience: school ? 'all' : '${audience.value}:$cls',
          pinned: canPin && pinned.value,
          date: Clock.now(),
          author: user?.name ?? '',
          attachments: const [],
        ),
        by: user?.id ?? '',
        classId: school ? null : classId.value,
        who: audience.value,
        photos: photos.toList(),
      );
      Get.back<void>();
      ToastHelper.show(status == 'pending' ? 'teacher.notice_pending' : 'teacher.notice_sent', kind: ToastKind.success);
    } on AppException catch (error) {
      showProblem(error);
    } finally {
      saving.value = false;
    }
  }

  @override
  void onClose() {
    title.dispose();
    body.dispose();
    super.onClose();
  }
}

/// The last part of a path on the phone, to show a picked file by its name.
String fileName(String path) => path.split(RegExp(r'[\\/]')).last;
