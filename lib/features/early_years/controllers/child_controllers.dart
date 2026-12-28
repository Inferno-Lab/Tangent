// A family's side of a young child's day, for the child in front: what they learn, their days, their progress card, their
// health, daycare and what is on the menu.
import 'package:get/get.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/utils/act.dart';
import 'package:tangent/core/utils/loadable.dart';
import 'package:tangent/core/utils/open_link.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/data/models/early_years.dart';
import 'package:tangent/data/repositories/early_years_repository.dart';

EarlyYearsRepository get _repo => Get.find<EarlyYearsRepository>();

/// A page about the active child; it loads again when the family turns to another one.
mixin OneChild on GetxController, Loadable {
  final busy = false.obs;

  String? get child => Get.find<AuthService>().activeStudentId.value;

  Future<bool> change(Future<void> Function(String child) fn, {String? done}) async {
    final id = child;
    if (id == null || busy.value) return false;
    busy.value = true;
    final ok = await act(() => fn(id), done: done);
    busy.value = false;
    if (ok) await load();
    return ok;
  }
}

class ChildLearningController extends GetxController with Loadable, OneChild {
  List<Topic> topics = [];

  @override
  Future<void> load() => run(() async => topics = child == null ? [] : (await _repo.learning(child!)).topics, isEmpty: () => topics.isEmpty);
}

class ChildDailyController extends GetxController with Loadable, OneChild {
  List<DailyDay> days = [];

  @override
  Future<void> load() => run(() async => days = child == null ? [] : (await _repo.daily(child!)).days, isEmpty: () => days.isEmpty);
}

class ChildProgressController extends GetxController with Loadable, OneChild {
  List<ProgressCard> cards = [];
  List<Observation> notes = [];
  bool canAnswer = false;
  final shown = 0.obs;

  ProgressCard? get card => cards.elementAtOrNull(shown.value) ?? cards.firstOrNull;

  @override
  Future<void> load() => run(() async {
    if (child == null) return;
    final r = await _repo.progress(child!);
    cards = r.cards;
    notes = r.notes;
    canAnswer = r.canAnswer;
  }, isEmpty: () => cards.isEmpty && notes.isEmpty);

  Future<void> open(ProgressCard c) => openFromServer((r) => r.post('/progress/student/$child/link', const {}, query: {'termId': c.termId}));

  Future<bool> answer(ProgressCard c, Map<String, String> answers) => change((id) => _repo.answerCard(id, c.termId, answers), done: 'progress.answered');
}

class ChildHealthController extends GetxController with Loadable, OneChild {
  final health = Rxn<ChildHealth>();

  @override
  Future<void> load() => run(() async => health.value = child == null ? null : await _repo.health(child!), isEmpty: () => (health.value?.isEmpty ?? true) && !(health.value?.canAsk ?? false));

  Future<bool> addNote(String kind, String text, String action) => change((id) => _repo.addHealthNote(id, kind: kind, text: text, action: action), done: 'health.note_saved');

  Future<bool> askMedicine({required String name, required String dose, required List<String> times, required DateTime from, required DateTime to, required String reason}) =>
      change((id) => _repo.askMedicine(id, name: name, dose: dose, times: times, from: dayKey(from), to: dayKey(to), reason: reason), done: 'health.asked');

  /// Agrees to a medicine the school asks to give, or says no and why.
  Future<void> answer(Medicine m, {required bool yes}) async {
    final note = yes ? '' : await reasonSheet(title: 'health.refuse_title', body: 'health.refuse_body', confirm: 'health.refuse_yes');
    if (note != null) await change((_) => _repo.answerMedicine(m.id, yes: yes, note: note), done: yes ? 'health.agreed' : 'health.refused');
  }

  Future<void> read(Accident a) => change((_) => _repo.readAccident(a.id), done: 'health.read_done');
}

class ChildDaycareController extends GetxController with Loadable, OneChild {
  final daycare = Rxn<ChildDaycare>();

  @override
  Future<void> load() => run(() async => daycare.value = child == null ? null : await _repo.daycare(child!), isEmpty: () {
    final d = daycare.value;
    return d == null || (d.bookings.isEmpty && d.days.isEmpty && !(d.canAsk && d.plans.isNotEmpty));
  });

  Future<bool> ask(String plan, DateTime from, List<String> days, String note) => change((id) => _repo.askDaycare(id, plan: plan, from: dayKey(from), days: days, note: note), done: 'daycare.asked');

  Future<void> end(DaycareBooking b) async {
    if (!await confirmSheet(title: 'daycare.end_title', body: 'daycare.end_body', confirm: 'daycare.end_yes', icon: PhosphorIconsRegular.calendarX)) return;
    await change((_) => _repo.endDaycare(b.id), done: 'daycare.ended');
  }
}

class SchoolMenuController extends GetxController with Loadable {
  final week = Rxn<MenuWeek>();

  @override
  Future<void> load() => run(() async => week.value = await _repo.menu(), isEmpty: () => week.value?.days.every((d) => week.value!.on(d.date).isEmpty) ?? true);
}
