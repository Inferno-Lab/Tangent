import 'dart:async';

import 'package:get/get.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/services/storage_service.dart';
import 'package:tangent/core/widgets/ui/labels.dart';
import 'package:tangent/data/models/academics.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/data/models/student.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/data/repositories/academic_repository.dart';
import 'package:tangent/data/repositories/campus_repository.dart';
import 'package:tangent/data/repositories/directory_repository.dart';

const searchScopes = ['all', 'homework', 'notices', 'people', 'events'];

class AppSearchController extends GetxController {
  final query = ''.obs;
  final scope = 'all'.obs;
  final ready = false.obs;
  final recent = <String>[].obs;

  final List<Homework> _homework = [];
  List<Notice> _notices = [];
  List<Teacher> _people = [];
  List<SchoolEvent> _events = [];
  final List<Installment> _fees = [];
  final Map<String, SchoolClass> _classes = {};
  String? studentId;

  @override
  void onInit() {
    super.onInit();
    final args = Get.arguments;
    if (args is Map && searchScopes.contains(args['scope'])) scope.value = args['scope'] as String;
    recent.assignAll(
      Get.find<StorageService>().read<List<dynamic>>(StorageKeys.recentSearches)?.cast<String>() ?? const [],
    );
    unawaited(_load());
  }

  Future<void> _load() async {
    final auth = Get.find<AuthService>();
    final directory = Get.find<DirectoryRepository>();
    studentId = auth.activeStudentId.value;
    final user = auth.user.value;
    // Whatever fails to load is simply not searchable; the rest still works.
    Future<T?> soft<T>(Future<T> Function() f) async {
      try {
        return await f();
      } on Exception {
        return null;
      }
    }

    final classIds = <String>[];
    if (studentId != null) {
      final s = await soft(() => directory.student(studentId!));
      if (s != null) classIds.add(s.classId);
    } else if (user?.teacherId != null) {
      classIds.addAll((await soft(() => directory.classesForTeacher(user!.teacherId!)) ?? []).map((c) => c.id));
    }
    // Side by side, not one after another: a teacher of many classes waited for two calls per class in turn.
    Future<void> loadClass(String id) async {
      final (homework, cls) = await (soft(() => Get.find<HomeworkRepository>().forClass(id)), soft(() => directory.schoolClass(id))).wait;
      _homework.addAll(homework ?? []);
      if (cls != null) _classes[id] = cls;
    }

    final (_, notices, people, events) = await (
      Future.wait([for (final id in classIds) loadClass(id)]),
      soft(() => Get.find<NoticeRepository>().all()),
      soft(directory.teachers),
      soft(() => Get.find<EventRepository>().all()),
    ).wait;
    _notices = notices ?? [];
    _people = people ?? [];
    _events = events ?? [];
    // A child's fees, where the school bills through Tangent (staff have none of their own here).
    if (studentId != null && user?.role == UserRole.parent && SchoolConfig.has('fees')) _fees.addAll((await soft(() => Get.find<FeeRepository>().forStudent(studentId!)))?.installments ?? []);
    ready.value = true;
  }

  bool _has(String text) => text.toLowerCase().contains(query.value.trim().toLowerCase());

  List<Homework> get homework => query.value.trim().isEmpty
      ? []
      : (_homework.where((h) => _has(h.title) || _has(h.description) || _has(subjectName(h.subject))).toList()
          ..sort((a, b) => b.dueOn.compareTo(a.dueOn)));

  List<Notice> get notices =>
      query.value.trim().isEmpty ? [] : _notices.where((n) => _has(n.title) || _has(n.body)).toList();

  List<Teacher> get people =>
      query.value.trim().isEmpty ? [] : _people.where((t) => _has(t.name) || _has(subjectName(t.subject))).toList();

  List<SchoolEvent> get events => query.value.trim().isEmpty
      ? []
      : _events.where((e) => _has(e.title) || _has(e.description) || _has(e.venue)).toList();

  List<Installment> get fees => query.value.trim().isEmpty ? [] : _fees.where((f) => _has(f.title)).toList();

  String? classLabel(String classId) {
    final c = _classes[classId];
    return c?.label;
  }

  void remember() {
    final q = query.value.trim();
    if (q.length < 2) return;
    recent
      ..remove(q)
      ..insert(0, q);
    if (recent.length > 6) recent.removeRange(6, recent.length);
    unawaited(Get.find<StorageService>().write(StorageKeys.recentSearches, recent.toList()));
  }
}
