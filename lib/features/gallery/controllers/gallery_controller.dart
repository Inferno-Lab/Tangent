import 'dart:async';

import 'package:get/get.dart';
import 'package:image_picker/image_picker.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/utils/loadable.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/data/models/student.dart';
import 'package:tangent/data/repositories/campus_repository.dart';
import 'package:tangent/data/repositories/directory_repository.dart';

class GalleryController extends GetxController with Loadable {
  final onlyChild = false.obs;
  List<GalleryAlbum> albums = [];
  String? childId;
  String? childName;

  /// A family looks at it for the child in front, and can keep to the photos they are in.
  bool get ofChild => Get.find<AuthService>().activeStudentId.value != null;

  /// Albums newest first; with "Only (child)" on, just the photos they are in.
  List<GalleryAlbum> get visible {
    final sorted = [...albums]..sort((a, b) => b.date.compareTo(a.date));
    if (!onlyChild.value || childId == null) return sorted;
    return [
      for (final a in sorted)
        if (a.photos.any((p) => p.tagged.contains(childId)))
          GalleryAlbum(
            id: a.id,
            title: a.title,
            date: a.date,
            blurb: a.blurb,
            photos: a.photos.where((p) => p.tagged.contains(childId)).toList(),
            yearLabel: a.yearLabel,
            downloads: a.downloads,
          ),
    ];
  }

  int withChild(GalleryAlbum album) =>
      childId == null ? 0 : album.photos.where((p) => p.tagged.contains(childId)).length;

  @override
  Future<void> load() => run(() async {
    albums = await _repo.all();
    childId = Get.find<AuthService>().activeStudentId.value;
    childName = childId == null
        ? null
        : (await Get.find<DirectoryRepository>().student(childId!)).name.split(' ').first;
  }, isEmpty: () => albums.isEmpty);

  // A teacher's own work on the gallery, for a role that adds to it (gallery.write); sharing is a role's right too.

  GalleryRepository get _repo => Get.find<GalleryRepository>();
  bool _can(String p) {
    final u = Get.find<AuthService>().user.value;
    return u?.teacherId != null && u!.can(p);
  }

  bool get canAdd => _can('gallery.write');
  bool get canShare => _can('gallery.publish');
  bool get videos => SchoolConfig.hasFeature('gallery.videos');

  /// The classes a new album can be for.
  final classes = <SchoolClass>[].obs;
  final busy = false.obs;

  /// How far a set of photos and videos got: the one going up now, and how many there are (none: 0 of 0).
  final sending = (at: 0, of: 0).obs;

  GalleryAlbum? album(String id) => albums.firstWhereOrNull((a) => a.id == id);

  Future<void> loadClasses() async {
    if (classes.isNotEmpty) return;
    try {
      classes.assignAll(await Get.find<DirectoryRepository>().classesForTeacher(Get.find<AuthService>().user.value!.teacherId!));
    } on AppException catch (e) {
      showProblem(e);
    }
  }

  Future<bool> _act(Future<void> Function() fn, {String? done}) async {
    busy.value = true;
    try {
      await fn();
      await load();
      if (done != null) ToastHelper.show(done, kind: ToastKind.success);
      return true;
    } on AppException catch (e) {
      showProblem(e);
      return false;
    } finally {
      busy.value = false;
    }
  }

  /// Makes an album and answers its id; null when it could not be made (the reason is shown).
  Future<String?> create({required String title, String? classId}) async {
    if (classId == null && !canShare) {
      showProblems(const {'classId': 'gallery.choose_class'});
      return null;
    }
    String? id;
    await _act(() async => id = await _repo.create(title: title, classId: classId));
    return id;
  }

  /// Photos (many at once) or one video, from the phone's gallery or its camera, added one after the other; what fails is said
  /// and the rest stay.
  Future<void> pick(String albumId, {required bool video, required bool camera}) async {
    final picker = ImagePicker();
    final source = camera ? ImageSource.camera : ImageSource.gallery;
    List<XFile> files;
    try {
      files = [
        if (video)
          ?await picker.pickVideo(source: source)
        else if (camera)
          ?await picker.pickImage(source: source, imageQuality: 80, maxWidth: 2000)
        else
          ...await picker.pickMultiImage(imageQuality: 80, maxWidth: 2000),
      ];
    } on Exception {
      return ToastHelper.show('gallery.pick_failed', kind: ToastKind.error);
    }
    if (files.isEmpty) return;
    AppException? failed;
    for (final (i, f) in files.indexed) {
      sending.value = (at: i + 1, of: files.length);
      try {
        await _repo.add(albumId, f.path);
      } on AppException catch (e) {
        failed = e;
      }
    }
    sending.value = (at: 0, of: 0);
    await load();
    if (failed != null) {
      showProblem(failed);
    } else {
      ToastHelper.show('gallery.added', kind: ToastKind.success);
    }
  }

  Future<void> share(GalleryAlbum a) => _act(() => _repo.share(a.id, shared: !a.shared), done: a.shared ? 'gallery.hidden' : 'gallery.now_shared');

  Future<bool> tag(GalleryPhoto p, Set<String> studentIds) => _act(() => _repo.tag(p.id, studentIds.toList()), done: 'gallery.tagged');

  Future<void> remove(GalleryPhoto p) async {
    if (!await confirmSheet(title: 'gallery.remove_title', body: 'gallery.remove_body', confirm: 'gallery.remove_yes', icon: PhosphorIconsRegular.trash)) return;
    await _act(() => _repo.remove(p.id), done: 'gallery.removed');
  }

  /// The children who can be in it: the album's class, or every class this teacher works with for the whole school's.
  Future<List<Student>> children(GalleryAlbum a) async {
    final dir = Get.find<DirectoryRepository>();
    if (a.classId != null) return dir.studentsIn(a.classId!);
    await loadClasses();
    return [for (final c in classes) ...await dir.studentsIn(c.id)];
  }
}
