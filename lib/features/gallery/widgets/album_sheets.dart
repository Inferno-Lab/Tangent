import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/validators.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/data/models/student.dart';
import 'package:tangent/features/gallery/controllers/gallery_controller.dart';
import 'package:tangent/features/gallery/screens/gallery_view.dart';

/// A new album: its name, and the class it is for (the whole school, for a role that shares albums).
class NewAlbumSheet extends StatefulWidget {
  const NewAlbumSheet({super.key});

  @override
  State<NewAlbumSheet> createState() => _NewAlbumSheetState();
}

class _NewAlbumSheetState extends State<NewAlbumSheet> {
  final _title = TextEditingController();
  String? _class;

  GalleryController get _c => Get.find<GalleryController>();

  @override
  void initState() {
    super.initState();
    unawaited(_c.loadClasses());
  }

  @override
  void dispose() {
    _title.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SheetBody(
    padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
    footer: Obx(() => Btn('gallery.make', expand: true, loading: _c.busy.value, onPressed: () async {
      if (!SheetBody.valid()) return;
      final id = await _c.create(title: _title.text.trim(), classId: _class);
      if (id == null) return;
      Get.back<void>();
      unawaited(Get.to<void>(() => AlbumView(albumId: id), transition: Transition.fadeIn));
    })),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text('gallery.new'.tr, style: context.type.h2),
        const SizedBox(height: kFormGap),
        Field(controller: _title, name: 'title', label: 'gallery.album_title'.tr, hint: 'gallery.album_title_hint', help: 'gallery.album_title_help', maxLength: 80, validator: Validators.text(min: 2, max: 80)),
        const SizedBox(height: kFormGap),
        ProblemSpot(const ['classId'], watch: _class, child: FormGroup('gallery.for_whom', child: Obx(() => Wrap(spacing: 8, runSpacing: 8, children: [
          if (_c.canShare) Chip2('gallery.whole_school'.tr, on: _class == null, onTap: () => setState(() => _class = null)),
          for (final k in _c.classes) Chip2(k.label, on: k.id == _class, onTap: () => setState(() => _class = k.id)),
        ])))),
      ],
    ),
  );
}

/// Who is in a photo or a video. Families do not see one of a child whose family has not agreed to photos.
class TagSheet extends StatefulWidget {
  const TagSheet({required this.album, required this.photo, super.key});

  final GalleryAlbum album;
  final GalleryPhoto photo;

  @override
  State<TagSheet> createState() => _TagSheetState();
}

class _TagSheetState extends State<TagSheet> {
  // The photo as it is now: tagged since this page opened, it keeps those tags.
  late final _in = {...(_c.album(widget.album.id)?.photos.firstWhereOrNull((p) => p.id == widget.photo.id) ?? widget.photo).tagged};
  List<Student>? _children;

  GalleryController get _c => Get.find<GalleryController>();

  @override
  void initState() {
    super.initState();
    unawaited(_load());
  }

  Future<void> _load() async {
    try {
      final all = await _c.children(widget.album);
      if (mounted) setState(() => _children = all);
    } on AppException catch (e) {
      showProblem(e);
      if (mounted) Get.back<void>();
    }
  }

  @override
  Widget build(BuildContext context) => SheetBody(
    padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
    footer: Obx(() => Btn('gallery.save_tags', expand: true, loading: _c.busy.value, onPressed: _children == null ? null : () async {
      if (await _c.tag(widget.photo, _in)) Get.back<void>();
    })),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text('gallery.tag'.tr, style: context.type.h2),
        const SizedBox(height: 6),
        Text('gallery.tag_body'.tr, style: context.type.s),
        const SizedBox(height: kFormGap),
        if (_children == null)
          const Skeleton([SkeletonChips([96, 120, 88, 132, 104, 112, 90, 124])])
        else if (_children!.isEmpty)
          Text('gallery.no_children'.tr, style: context.type.s)
        else
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final s in _children!) Chip2(s.name, on: _in.contains(s.id), onTap: () => setState(() => _in.contains(s.id) ? _in.remove(s.id) : _in.add(s.id))),
          ]),
      ],
    ),
  );
}
