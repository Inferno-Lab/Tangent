// A teacher's side of a young child's day: the week's topics, the daily report, progress cards, health, daycare and the gate.
import 'package:get/get.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/act.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/loadable.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/data/models/early_years.dart';
import 'package:tangent/data/models/school_life.dart' show Named;
import 'package:tangent/data/models/student.dart';
import 'package:tangent/data/repositories/directory_repository.dart';
import 'package:tangent/data/repositories/early_years_repository.dart';
import 'package:tangent/features/teacher_tools/controllers/teacher_controller.dart';

EarlyYearsRepository get _repo => Get.find<EarlyYearsRepository>();

/// A page about one class at a time: the classes this teacher works with, their own first, and the one shown.
mixin OneClass on GetxController, Loadable {
  List<Named> classes = [];
  final classId = RxnString();
  final busy = false.obs;

  String get className => classes.firstWhereOrNull((c) => c.key == classId.value)?.name ?? '';

  /// The chips to pick one with, before this page's own answer is here: Home has asked already.
  List<double> get chips => ifOpen<TeacherHomeController>()?.classChips ?? const [];

  Future<void> loadClasses() async {
    if (classes.isEmpty) show(await _ownFirst());
  }

  /// These classes, this teacher's own first, keeping the one picked while it is still there.
  void show(List<Named> found) {
    classes = found;
    if (!classes.any((c) => c.key == classId.value)) classId.value = classes.firstOrNull?.key;
  }

  /// A page the server lists by class (the week's topics, the gate): the same order as every other page.
  Future<void> showFound(List<Named> found) async {
    final order = {for (final (i, c) in (await _ownFirst()).indexed) c.key: i};
    show([...found]..sort((a, b) => (order[a.key] ?? order.length).compareTo(order[b.key] ?? order.length)));
  }

  Future<List<Named>> _ownFirst() async {
    final me = Get.find<AuthService>().user.value?.teacherId;
    if (me == null) return [];
    final all = await Get.find<DirectoryRepository>().classesForTeacher(me);
    return [for (final c in [...all.where((c) => c.classTeacherId == me), ...all.where((c) => c.classTeacherId != me)]) (key: c.id, name: c.label)];
  }

  Future<void> pick(String id) async {
    classId.value = id;
    await load();
  }

  /// One change at a time, then the page as it now is.
  Future<bool> change(Future<void> Function() fn, {String? done}) async {
    if (busy.value) return false;
    busy.value = true;
    final ok = await act(fn, done: done);
    busy.value = false;
    if (ok) await load();
    return ok;
  }
}

class TopicWeekController extends GetxController with Loadable, OneClass {
  final week = Rxn<TopicWeek>();

  List<Topic> get topics => [...?week.value?.topics.where((t) => t.classId == classId.value)];

  @override
  Future<void> load() => run(() async {
    final w = await _repo.topicWeek();
    // The classes with something this week; a teacher of one class picks nothing.
    await showFound([for (final t in {for (final t in w.topics) t.classId: t}.values) (key: t.classId, name: t.className)]);
    week.value = w;
  }, isEmpty: () => week.value?.topics.isEmpty ?? true);

  Future<bool> mark(Topic t, String state, String note, List<String> photos) =>
      change(() => _repo.markTopic(t.id, classId: t.classId, state: state, note: note, fileIds: [for (final f in t.files) f.id], photos: photos), done: 'topics.saved');
}

class ClassDailyController extends GetxController with Loadable, OneClass {
  final page = Rxn<DailyPage>();

  String get today => dayKey(Clock.now());

  @override
  Future<void> load() => run(() async {
    await loadClasses();
    final id = classId.value;
    page.value = id == null ? null : await _repo.dailyClass(id, today);
  }, isEmpty: () => page.value?.children.isEmpty ?? true);

  Future<bool> fill(DailyChild child, Map<String, String> values, String note, List<String> kept, List<String> photos) =>
      change(() async => _repo.fillDaily(classId.value!, today, [(studentId: child.id, values: values, note: note, fileIds: kept)], photos: photos), done: 'daily.saved');

  /// The same words for everyone here today; what was already written for a child stays.
  Future<bool> fillAll(Map<String, String> values) => change(() async {
    final here = page.value!.children.where((c) => c.present != false);
    await _repo.fillDaily(classId.value!, today, [for (final c in here) (studentId: c.id, values: {...values, for (final e in c.values.entries) if (e.value.isNotEmpty) e.key: e.value}, note: null, fileIds: null)]);
  }, done: 'daily.saved');

  Future<void> send() async {
    var sent = 0;
    if (await change(() async => sent = await _repo.sendDaily(classId.value!, today))) ToastHelper.show('daily.sent'.trn(sent), kind: ToastKind.success);
  }
}

class ClassProgressController extends GetxController with Loadable, OneClass {
  final page = Rxn<ProgressPage>();
  String? _term;

  @override
  Future<void> load() => run(() async {
    await loadClasses();
    final id = classId.value;
    page.value = id == null ? null : await _repo.progressClass(id, termId: _term);
  }, isEmpty: () => page.value?.children.isEmpty ?? true);

  Future<void> pickTerm(String id) async {
    _term = id;
    await load();
  }

  Future<bool> rate(ProgressChild c, Map<String, String> ratings, String remark, Map<String, String> own) =>
      change(() async => _repo.rate(classId.value!, page.value!.termId, studentId: c.id, ratings: ratings, remark: remark, own: own), done: 'progress.saved');

  Future<bool> observe(ProgressChild c, String skill, String text, List<String> photos) =>
      change(() => _repo.observe(studentId: c.id, on: dayKey(Clock.now()), skill: skill, text: text, photos: photos), done: 'progress.note_saved');
}

class ClassHealthController extends GetxController with Loadable, OneClass {
  final health = Rxn<ClassHealth>();

  @override
  Future<void> load() => run(() async {
    await loadClasses();
    health.value = await _repo.classHealth();
  }, isEmpty: () => (health.value?.notes.isEmpty ?? true) && due.isEmpty && health.value!.accidents.isEmpty);

  /// Whether this person writes down accidents; until the page's answer is here, as their role says.
  bool get mayWrite =>
      SchoolConfig.hasFeature('health.accidents') &&
      (isLoading ? Get.find<AuthService>().user.value?.can('health.write') ?? false : (health.value?.canWrite ?? false) && classes.isNotEmpty);

  /// What is to be given today, by the clock.
  List<({Medicine m, ({String time, DateTime? givenAt, String by}) d})> get due => [
    for (final m in health.value?.medicine ?? const <Medicine>[])
      for (final d in m.today) (m: m, d: d),
  ]..sort((a, b) => a.d.time.compareTo(b.d.time));

  Future<List<Student>> children(String classId) => Get.find<DirectoryRepository>().studentsIn(classId);

  /// The class's children as Home has them, to pick from while the list itself is on its way.
  List<Student>? childrenSoFar(String? classId) => ifOpen<TeacherHomeController>()?.students[classId];

  Future<void> give(Medicine m, String? time) async {
    if (!await confirmSheet(
      title: 'health.give_title'.trp({'medicine': m.name}),
      body: 'health.give_body'.trp({'name': m.child, 'dose': m.dose}),
      confirm: 'health.give_yes',
      icon: PhosphorIconsRegular.pill,
      danger: false,
    )) {
      return;
    }
    await change(() => _repo.give(m.id, time), done: 'health.given');
  }

  Future<bool> accident(String studentId, DateTime at, String place, String what, String done, List<String> photos) =>
      change(() => _repo.accident(studentId: studentId, at: at, place: place, what: what, done: done, photos: photos), done: 'health.accident_saved');
}

class ClassDaycareController extends GetxController with Loadable, OneClass {
  List<DaycareChild> children = [];

  @override
  Future<void> load() => run(() async => children = await _repo.daycareToday(), isEmpty: () => children.isEmpty);

  Future<void> mark(DaycareChild c, {required bool arrived}) => change(() => _repo.daycareMark(c.id, arrived: arrived), done: arrived ? 'daycare.marked_in' : 'daycare.marked_out');
}

class HandoverController extends GetxController with Loadable, OneClass {
  List<HandoverClass> all = [];

  HandoverClass? get current => all.firstWhereOrNull((c) => c.id == classId.value);

  @override
  Future<void> load() => run(() async {
    all = await _repo.handover();
    await showFound([for (final c in all) (key: c.id, name: c.name)]);
  }, isEmpty: () => all.isEmpty);

  Future<bool> handOver(HandoverChild c, {required String name, String? pickupId, String code = ''}) =>
      change(() => _repo.handOver(studentId: c.id, name: name, pickupId: pickupId, code: code), done: 'handover.done');
}
