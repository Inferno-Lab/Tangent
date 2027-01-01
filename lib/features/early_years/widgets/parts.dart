import 'dart:async';
import 'dart:io';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:image_picker/image_picker.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/open_link.dart';
import 'package:tangent/core/utils/pick_photos.dart';
import 'package:tangent/core/widgets/skeleton.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/early_years.dart';
import 'package:tangent/data/models/school_life.dart' show Named, ShownFile;

const _shot = 92.0;

Widget _framed(BuildContext context, Widget child) => ClipRRect(
  borderRadius: BorderRadius.circular(AppRadius.md),
  child: SizedBox.square(dimension: _shot, child: child),
);

final _isPhoto = RegExp(r'\.(jpe?g|png|webp|heic)$', caseSensitive: false);

/// Photos kept with a record, small, and any other paper by its name; a tap opens one.
class Shots extends StatelessWidget {
  const Shots(this.files, {super.key});

  final List<ShownFile> files;

  @override
  Widget build(BuildContext context) {
    if (files.isEmpty) return const SizedBox.shrink();
    final c = context.app;
    return Padding(
      padding: const EdgeInsets.only(top: 10),
      child: Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          for (final f in files)
            if (f.url.isEmpty || !_isPhoto.hasMatch(f.name))
              Chip2(f.name, icon: PhosphorIconsRegular.paperclip, onTap: () => unawaited(openFile(f.id)))
            else
              Pressable(
              label: f.name,
              onTap: () => unawaited(openFile(f.id)),
              child: _framed(
                context,
                CachedNetworkImage(
                  imageUrl: f.url,
                  // The address changes each time the page loads; the file does not.
                  cacheKey: f.id,
                  fit: BoxFit.cover,
                  fadeInDuration: AppMotion.t2,
                  placeholder: (_, _) => ColoredBox(color: c.paper2),
                  errorWidget: (_, _, _) => ColoredBox(color: c.paper2, child: Center(child: Icon(PhosphorIconsRegular.imageBroken, color: c.ink3))),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Photos picked in a sheet, shown as they will go, each with a way to take it out; up to five with what is there already.
class PhotoPick extends StatelessWidget {
  const PhotoPick(this.photos, {required this.onChanged, this.had = 0, super.key});

  final List<String> photos;
  final ValueChanged<List<String>> onChanged;
  final int had;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final room = 5 - had - photos.length;
    Future<void> pick(ImageSource s) async => onChanged([...photos, ...await pickPhotos(s, room: room)]);
    return FormGroup(
      'early.photos',
      child: Wrap(
        spacing: 8,
        runSpacing: 8,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          for (final p in photos)
            Pressable(
              label: 'early.remove_photo'.tr,
              onTap: () => onChanged([...photos]..remove(p)),
              child: Stack(
                children: [
                  _framed(context, Image.file(File(p), fit: BoxFit.cover)),
                  PositionedDirectional(
                    top: 4,
                    end: 4,
                    child: Container(
                      padding: const EdgeInsets.all(4),
                      decoration: BoxDecoration(color: c.paper, shape: BoxShape.circle),
                      child: Icon(PhosphorIconsBold.x, size: 12, color: c.ink),
                    ),
                  ),
                ],
              ),
            ),
          if (room > 0) ...[
            Chip2('teacher.notice_photo', icon: PhosphorIconsRegular.camera, onTap: () => unawaited(pick(ImageSource.camera))),
            Chip2('teacher.notice_photos', icon: PhosphorIconsRegular.image, onTap: () => unawaited(pick(ImageSource.gallery))),
          ],
        ],
      ),
    );
  }
}

/// One of a few, as chips; tapping the chosen one again clears it where [clear] allows none.
class ChipPick extends StatelessWidget {
  const ChipPick(this.options, {required this.value, required this.onPick, this.clear = false, super.key});

  final List<Named> options;
  final String? value;
  final ValueChanged<String?> onPick;
  final bool clear;

  @override
  Widget build(BuildContext context) => Wrap(
    spacing: 8,
    runSpacing: 8,
    children: [for (final o in options) Chip2(o.name, on: o.key == value, onTap: () => onPick(clear && o.key == value ? null : o.key))],
  );
}

/// The classes a teacher turns between, under the page's title; nothing for a teacher of one class.
class ClassChips extends StatelessWidget {
  const ClassChips({required this.classes, required this.value, required this.onPick, super.key});

  final List<Named> classes;
  final String? value;
  final ValueChanged<String> onPick;

  @override
  Widget build(BuildContext context) => classes.length < 2
      ? const SizedBox(height: 12)
      : Padding(
          padding: const EdgeInsets.only(top: 12, bottom: 4),
          child: ChipPick(classes, value: value, onPick: (v) => v == null ? null : onPick(v)),
        );
}

/// A label with what is chosen beside it, which opens a picker (a day or a time).
class PickRow extends StatelessWidget {
  const PickRow(this.label, {required this.value, required this.onTap, super.key});

  final String label;
  final String value;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Pressable(
    label: label.tr,
    onTap: onTap,
    child: EduCard(
      padding: const EdgeInsets.all(16),
      child: Row(
        children: [
          Expanded(child: Text(label.tr, style: context.type.ts)),
          const SizedBox(width: 12),
          Text(value.isEmpty ? 'common.choose'.tr : value, style: context.type.cap),
        ],
      ),
    ),
  );
}

/// A child of the class as a row to tap: their name, a line about them, and how far they are.
class ChildRow extends StatelessWidget {
  const ChildRow({required this.name, required this.line, this.photo = '', this.warn, this.trailing, this.onTap, super.key});

  final String name;
  final String line;
  final String photo;

  /// What every teacher must know about this child (an allergy).
  final String? warn;
  final Widget? trailing;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final row = Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Row(
        children: [
          Avatar(name, photo: photo),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(name, style: context.type.ts),
                if (line.isNotEmpty) Text(line, style: context.type.cap),
                if (warn != null && warn!.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(PhosphorIconsBold.warning, size: 14, color: context.app.badText),
                        const SizedBox(width: 4),
                        Expanded(child: Text(warn!, style: context.type.capB.copyWith(color: context.app.badText))),
                      ],
                    ),
                  ),
              ],
            ),
          ),
          if (trailing != null) ...[const SizedBox(width: 10), trailing!],
        ],
      ),
    );
    return onTap == null ? row : Pressable(label: name, onTap: onTap, child: row);
  }
}

/// Rows of one card, a hairline between them.
class RowsCard extends StatelessWidget {
  const RowsCard(this.rows, {super.key});

  final List<Widget> rows;

  @override
  Widget build(BuildContext context) => EduCard(
    child: Column(
      children: [
        for (final (i, r) in rows.indexed) ...[if (i > 0) const Hr(), r],
      ],
    ),
  );
}

/// What was written under each label, one line each, the values level with one another.
class LinesList extends StatelessWidget {
  const LinesList(this.lines, {super.key});

  final List<Line> lines;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      for (final l in lines)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(flex: 2, child: Text(l.name, style: context.type.cap)),
              const SizedBox(width: 12),
              Expanded(flex: 3, child: Text(l.value, style: context.type.s.copyWith(color: context.app.ink))),
            ],
          ),
        ),
    ],
  );
}

/// A [LinesList] of [count] lines to come.
class LinesToCome extends StatelessWidget {
  const LinesToCome(this.count, {super.key});

  final int count;

  @override
  Widget build(BuildContext context) => Column(
    children: [
      for (var i = 0; i < count; i++)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Row(
            children: [
              Expanded(flex: 2, child: SkeletonText(context.type.cap, i.isEven ? .5 : .7)),
              const SizedBox(width: 12),
              Expanded(flex: 3, child: SkeletonText(context.type.s, i.isEven ? .7 : .5)),
            ],
          ),
        ),
    ],
  );
}

/// A card of [count] children to come, each a [ChildRow]; [end] is what stands at the end of a row.
class ChildrenToCome extends StatelessWidget {
  const ChildrenToCome(this.count, {this.end, super.key});

  final int count;
  final Widget? end;

  @override
  Widget build(BuildContext context) =>
      SkeletonRows(count, (i) => SkeletonRow([context.type.ts, context.type.cap], i: i, lead: const SkeletonBox.round(40), end: end));
}

/// The classes to pick from to come: only for a teacher of more than one, as [ClassChips] shows them.
class ClassesToCome extends StatelessWidget {
  const ClassesToCome(this.chips, {super.key});

  final List<double> chips;

  @override
  Widget build(BuildContext context) =>
      chips.isEmpty ? const SizedBox(height: 12) : Padding(padding: const EdgeInsets.only(top: 12, bottom: 4), child: SkeletonChips(chips));
}

/// The picture a child knows a level by.
IconData levelIcon(String picture) => switch (picture) {
  'seed' => PhosphorIconsFill.circle,
  'sprout' => PhosphorIconsFill.plant,
  'bud' => PhosphorIconsFill.flowerTulip,
  'star' => PhosphorIconsFill.star,
  _ => PhosphorIconsFill.flower,
};
