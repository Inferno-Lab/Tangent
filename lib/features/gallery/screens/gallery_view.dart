import 'dart:async';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/data/repositories/campus_repository.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/view_state.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/glass.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/features/gallery/controllers/gallery_controller.dart';
import 'package:tangent/features/gallery/widgets/album_sheets.dart';
import 'package:tangent/features/gallery/widgets/gallery_video.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/utils/open_link.dart';

/// Opens a photo or a video at full size outside the app; one with no web address says there is nothing to save.
Future<void> _openFull(GalleryPhoto photo) async {
  await openWeb(photo.url, failKey: 'gallery.save_unavailable');
}

/// Placeholder pigments while a photo loads or when it cannot.
List<Color> get _wash => [
  for (final id in const ['computer', 'science', 'maths', 'pe']) Color.lerp(AppColors.subject(id).fill, AppColors.blackboard.chalk, .55)!,
];

class _Photo extends StatelessWidget {
  const _Photo({required this.url, required this.wash});

  final String url;
  final Color wash;

  @override
  // A video without a picture of itself is a plain tile (it wears its play sign either way).
  Widget build(BuildContext context) => url.isEmpty ? ColoredBox(color: wash) : CachedNetworkImage(
    imageUrl: url,
    fit: BoxFit.cover,
    fadeInDuration: AppMotion.t3,
    placeholder: (_, _) => ColoredBox(color: wash),
    errorWidget: (_, _, _) => ColoredBox(
      color: wash,
      child: Center(child: Icon(PhosphorIconsRegular.imageBroken, color: AppColors.white.withValues(alpha: .5))),
    ),
  );
}

class GalleryView extends GetView<GalleryController> {
  const GalleryView({super.key});

  @override
  Widget build(BuildContext context) {
    final inset = MediaQuery.paddingOf(context);
    return Obx(() {
      controller.onlyChild.value;
      final albums = controller.visible;
      final ready = controller.state.value == ViewState.success && albums.isNotEmpty;
      final hero = ready ? albums.first : null;
      final rest = ready ? albums.skip(1).toList() : <GalleryAlbum>[];
      // The latest album fills the top of the page, and its room is kept while it loads; the title is for a page with none.
      final pictures = ready || controller.isLoading;
      return PageFrame(
        padContent: false,
        topPadding: pictures ? 0 : null,
        leading: BackGlass(color: ready ? AppColors.white : null),
        actions: [
          if (controller.canAdd)
            GlassIconButton(icon: PhosphorIconsRegular.plus, label: 'gallery.new'.tr, color: ready ? AppColors.white : null, onTap: () => unawaited(showSheet<void>(const NewAlbumSheet()))),
          if (controller.isLoading && controller.ofChild)
            Glass(height: 44, width: 150, child: Center(child: Sweep(child: SkeletonText(AppText.chip(height: 1), 96))))
          else if (controller.childName != null && controller.albums.isNotEmpty)
            GlassPress(
              onTap: () => controller.onlyChild.toggle(),
              // Toggled only: a second button flag would split it from the GlassPress, leaving the tap unnamed.
              child: Semantics(
                toggled: controller.onlyChild.value,
                child: Glass(
                  height: 44,
                  width: 150,
                  onPigment: ready,
                  tint: controller.onlyChild.value ? context.app.brand : null,
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Icon(PhosphorIconsRegular.user, size: 15, color: controller.onlyChild.value ? context.app.onBrand : ready ? AppColors.white : context.app.ink),
                      const SizedBox(width: 6),
                      Flexible(
                        child: Text(
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          'gallery.only'.trp({'name': controller.childName!}),
                          style: AppText.chip(color: controller.onlyChild.value ? context.app.onBrand : ready ? AppColors.white : context.app.ink, height: 1),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
        ],
        onRefresh: controller.load,
        children: [
          if (!pictures) const Padding(padding: EdgeInsets.symmetric(horizontal: 20), child: PageTitle('gallery.title')),
          ViewStateView(
            inset: const EdgeInsets.symmetric(horizontal: 20),
            skeleton: Skeleton([
              SkeletonBlock(
                height: 316 + inset.top,
                radius: const BorderRadius.vertical(bottom: Radius.circular(AppRadius.sheet)),
                padding: const EdgeInsets.all(20),
                align: MainAxisAlignment.end,
                [SkeletonText(context.type.capB, .3), const SizedBox(height: 6), SkeletonText(context.type.h1, .7), SkeletonText(context.type.s, .5)],
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 20, 20, 0),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    SkeletonText(context.type.capB, .4),
                    const SizedBox(height: 12),
                    for (var i = 0; i < 2; i++)
                      const Padding(
                        padding: EdgeInsets.only(bottom: 12),
                        child: Row(
                          children: [
                            Expanded(child: SkeletonBox(height: 210, radius: AppRadius.field)),
                            SizedBox(width: 12),
                            Expanded(child: SkeletonBox(height: 210, radius: AppRadius.field)),
                          ],
                        ),
                      ),
                  ],
                ),
              ),
            ]),
            state: controller.state.value == ViewState.success && !ready ? ViewState.empty : controller.state.value,
            onRetry: controller.load,
            errorKey: controller.errorMessage.value,
            emptyTitle: controller.onlyChild.value ? 'gallery.none_with'.own : 'gallery.empty',
            emptyBody: 'gallery.empty_body',
            emptyArt: EmptyArt.gallery,
            emptyActions: [if (controller.canAdd) EmptyAction('gallery.new', icon: PhosphorIconsRegular.plus, primary: true, onTap: () => unawaited(showSheet<void>(const NewAlbumSheet())))],
            child: hero == null
                ? const SizedBox.shrink()
                : Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      _Hero(album: hero, controller: controller, height: 316 + inset.top),
                      if (rest.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.fromLTRB(20, 20, 20, 0),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Rise(child: Overline('gallery.albums'.trp({'year': _year(hero)}))),
                              const SizedBox(height: 12),
                              Rise(index: 1, child: _AlbumGrid(albums: rest)),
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

  /// The school's own academic year the album belongs to (it may start in any month); the calendar year without one.
  static String _year(GalleryAlbum a) => a.yearLabel.isNotEmpty ? a.yearLabel : '${a.date.year}';
}

/// The play sign over a video's picture.
class PlaySign extends StatelessWidget {
  const PlaySign({this.size = 40, super.key});

  final double size;

  @override
  Widget build(BuildContext context) => Center(
    child: Container(
      width: size,
      height: size,
      decoration: BoxDecoration(shape: BoxShape.circle, color: AppColors.amoled.chalk.withValues(alpha: .55)),
      child: Icon(PhosphorIconsFill.play, size: size * .45, color: AppColors.white),
    ),
  );
}

/// "12 photos · 2 videos", leaving out what the album has none of.
String albumHolds(GalleryAlbum a) => [
  if (a.photos.length > a.videos || a.videos == 0) 'gallery.photos'.trn(a.photos.length - a.videos),
  if (a.videos > 0) 'gallery.videos'.trn(a.videos),
].join(' · ');

/// Whoever adds to an album (or shares it) opens it as a page of its own; everyone else, straight at its photos.
void _open(GalleryAlbum album, [int index = 0]) => unawaited(
  Get.to<void>(
    () => album.mayAdd || album.mayShare ? AlbumView(albumId: album.id) : GalleryViewer(album: album, initial: index),
    transition: Transition.fadeIn,
  ),
);

/// An album someone works on: its photos and videos, adding more, who is in them, and sharing it with families.
class AlbumView extends GetView<GalleryController> {
  const AlbumView({required this.albumId, super.key});

  final String albumId;

  @override
  Widget build(BuildContext context) => Obx(() {
    controller.state.value;
    controller.busy.value;
    final a = controller.album(albumId);
    final sending = controller.sending.value;
    return PageFrame(
      leading: const BackGlass(),
      onRefresh: controller.load,
      bottomBar: a == null || !a.mayShare || (a.photos.isEmpty && !a.shared)
          ? null
          : Btn(a.shared ? 'gallery.hide' : 'gallery.share', kind: a.shared ? BtnKind.quiet : BtnKind.primary, expand: true, loading: controller.busy.value,
              icon: a.shared ? PhosphorIconsRegular.eyeSlash : PhosphorIconsRegular.paperPlaneTilt, onPressed: () => unawaited(controller.share(a))),
      children: [
        if (a != null) ...[
          PageTitle(a.title, subtitle: '${a.blurb} · ${albumHolds(a)}'),
          const SizedBox(height: 8),
          Text((a.shared ? 'gallery.is_shared' : a.mayShare ? 'gallery.not_shared' : 'gallery.office_shares').tr, style: context.type.s),
          if (a.mayAdd) ...[
            const SizedBox(height: 16),
            if (sending.of > 0)
              Btn('gallery.sending'.trp({'i': '${sending.at}', 'n': '${sending.of}'}), expand: true, loading: true)
            else
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final (label, icon, video, camera) in [
                    ('gallery.add_photos', PhosphorIconsRegular.images, false, false),
                    ('gallery.take_photo', PhosphorIconsRegular.camera, false, true),
                    if (controller.videos) ('gallery.add_video', PhosphorIconsRegular.filmStrip, true, false),
                    if (controller.videos) ('gallery.take_video', PhosphorIconsRegular.videoCamera, true, true),
                  ])
                    Chip2(label, icon: icon, onTap: () => unawaited(controller.pick(a.id, video: video, camera: camera))),
                ],
              ),
          ],
          const SizedBox(height: 16),
          if (a.photos.isEmpty)
            const EmptyState(art: EmptyArt.gallery, title: 'gallery.album_empty', body: 'gallery.album_empty_body')
          else
            GridView.count(
              crossAxisCount: MediaQuery.sizeOf(context).width >= 840 ? 5 : 3,
              mainAxisSpacing: 8,
              crossAxisSpacing: 8,
              shrinkWrap: true,
              padding: EdgeInsets.zero,
              physics: const NeverScrollableScrollPhysics(),
              children: [
                for (final (i, p) in a.photos.indexed)
                  Pressable(
                    label: p.caption,
                    onTap: () => unawaited(Get.to<void>(() => GalleryViewer(album: a, initial: i), transition: Transition.fadeIn)),
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(16),
                      child: Stack(fit: StackFit.expand, children: [_Photo(url: p.small, wash: _wash[i % _wash.length]), if (p.video) const PlaySign()]),
                    ),
                  ),
              ],
            ),
        ],
      ],
    );
  });
}

class _Hero extends StatelessWidget {
  const _Hero({required this.album, required this.controller, required this.height});

  final GalleryAlbum album;
  final GalleryController controller;
  final double height;

  @override
  Widget build(BuildContext context) {
    final count = controller.withChild(album);
    return Pressable(
      label: '${album.title}, ${albumHolds(album)}',
      excludeSemantics: true,
      onTap: () => _open(album),
      child: BarsOver(ink: AppColors.white, child: ClipRRect(
        borderRadius: const BorderRadius.vertical(bottom: Radius.circular(28)),
        child: SizedBox(
          height: height,
          child: Stack(
            fit: StackFit.expand,
            children: [
              if (album.photos.isNotEmpty)
                _Photo(url: album.photos.first.small, wash: _wash[0])
              else
                ColoredBox(color: _wash[0]),
              DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [AppColors.amoled.chalk.withValues(alpha: 0.35), Colors.transparent, Colors.transparent, AppColors.blackboard.chalk.withValues(alpha: 0.7)],
                    stops: const [0, .3, .5, 1],
                  ),
                ),
              ),
              Positioned(
                left: 20,
                right: 20,
                bottom: 20,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Overline(
                      'gallery.latest'.trp({'date': DateFormat('d MMM').format(album.date)}),
                      color: AppColors.white.withValues(alpha: .8),
                    ),
                    const SizedBox(height: 6),
                    Text(album.title, style: context.type.h1.copyWith(color: AppColors.white)),
                    Text(
                      [
                        albumHolds(album),
                        if (!album.shared) 'gallery.draft'.tr,
                        if (count > 0 && controller.childName != null)
                          'gallery.with'.trp({'n': '$count', 'name': controller.childName!}),
                      ].join(' · '),
                      style: context.type.s.copyWith(color: AppColors.white.withValues(alpha: .85)),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      )),
    );
  }
}

class _AlbumGrid extends StatelessWidget {
  const _AlbumGrid({required this.albums});

  final List<GalleryAlbum> albums;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) {
      // Pairs at 210 tall; an odd album out takes the full width at 150.
      final half = (box.maxWidth - 12) / 2;
      return Wrap(
        spacing: 12,
        runSpacing: 12,
        children: [
          for (var i = 0; i < albums.length; i++)
            SizedBox(
              width: i == albums.length - 1 && albums.length.isOdd ? box.maxWidth : half,
              height: i == albums.length - 1 && albums.length.isOdd ? 150 : 210,
              child: _AlbumTile(album: albums[i], wash: _wash[(i + 1) % _wash.length]),
            ),
        ],
      );
    },
  );
}

class _AlbumTile extends StatelessWidget {
  const _AlbumTile({required this.album, required this.wash});

  final GalleryAlbum album;
  final Color wash;

  @override
  Widget build(BuildContext context) {
    final shadow = [Shadow(color: AppColors.amoled.chalk.withValues(alpha: 0.4), blurRadius: 8, offset: const Offset(0, 1))];
    return Pressable(
      label:
          '${album.title}, ${DateFormat('d MMMM').format(album.date)}, ${albumHolds(album)}',
      excludeSemantics: true,
      onTap: () => _open(album),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(16),
        child: Stack(
          fit: StackFit.expand,
          children: [
            if (album.photos.isNotEmpty) _Photo(url: album.photos.first.small, wash: wash) else ColoredBox(color: wash),
            DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  colors: [Colors.transparent, AppColors.amoled.chalk.withValues(alpha: 0.55)],
                  stops: const [.5, 1],
                ),
              ),
            ),
            Positioned(
              left: 12,
              right: 12,
              bottom: 10,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    album.title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: context.type.t.copyWith(color: AppColors.white, shadows: shadow),
                  ),
                  Text(
                    [DateFormat('d MMM').format(album.date), if (album.shared) albumHolds(album) else 'gallery.draft'.tr].join(' · '),
                    style: context.type.cap.copyWith(color: AppColors.white.withValues(alpha: .85), shadows: shadow),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Full-screen photo viewer: swipe between photos, thumbnails and a glass action bar.
class GalleryViewer extends StatefulWidget {
  const GalleryViewer({required this.album, required this.initial, super.key});

  final GalleryAlbum album;
  final int initial;

  @override
  State<GalleryViewer> createState() => _GalleryViewerState();
}

class _GalleryViewerState extends State<GalleryViewer> with SingleTickerProviderStateMixin {
  late final _pages = PageController(initialPage: widget.initial);
  late final _thumbs = ScrollController();
  late final _kenBurns = AnimationController(vsync: this, duration: const Duration(seconds: 12));
  late int _index = widget.initial;

  GalleryController get _gallery => Get.find<GalleryController>();

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (context.reduceMotion) {
      _kenBurns.value = 0;
    } else if (!_kenBurns.isAnimating) {
      _kenBurns.repeat(reverse: true);
    }
  }

  @override
  void dispose() {
    _pages.dispose();
    _thumbs.dispose();
    _kenBurns.dispose();
    super.dispose();
  }

  void _go(int i) {
    if (context.reduceMotion) {
      _pages.jumpToPage(i);
    } else {
      _pages.animateToPage(i, duration: AppMotion.t4, curve: const Cubic(.2, .8, .2, 1));
    }
  }

  void _syncThumbs(int i) {
    if (!_thumbs.hasClients) return;
    final target = (i * 52.0 - (_thumbs.position.viewportDimension - 44) / 2).clamp(
      0.0,
      _thumbs.position.maxScrollExtent,
    );
    _thumbs.animateTo(target, duration: AppMotion.t3, curve: kEase);
  }

  Future<void> _details(GalleryPhoto photo) => showSheet<void>(
    SheetBody(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const SizedBox(height: 16),
          Text(photo.caption, style: context.type.h2),
          const SizedBox(height: 6),
          Text(
            '${widget.album.title} · ${DateFormat('EEE d MMMM y').format(widget.album.date)}',
            style: context.type.cap,
          ),
          const SizedBox(height: 12),
          Text(widget.album.blurb, style: context.type.b),
          const SizedBox(height: 24),
        ],
      ),
    ),
  );

  /// Taken out of the album: back to it, since what this page shows has changed.
  Future<void> _remove(GalleryPhoto photo) async {
    await _gallery.remove(photo);
    if (mounted && !(_gallery.album(widget.album.id)?.photos.any((p) => p.id == photo.id) ?? false)) Get.back<void>();
  }

  Future<void> _report(GalleryPhoto photo) async {
    final reason = await reportSheet(
      title: 'gallery.report_title',
      body: 'gallery.report_body',
      confirm: 'gallery.report',
      reasons: ['gallery.reason_my_child'.own, 'gallery.reason_wrong_album', 'gallery.reason_other'],
    );
    if (reason == null) return;
    // Thanked only once the school has it.
    try {
      await Get.find<GalleryRepository>().report(photo.id, reason);
      ToastHelper.show('gallery.reported', kind: ToastKind.success);
    } on AppException catch (e) {
      showProblem(e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final photos = widget.album.photos;
    final inset = MediaQuery.paddingOf(context);
    final photo = photos[_index];
    final childId = _gallery.childId;
    final withChild = childId != null && photo.tagged.contains(childId);
    const white = AppColors.white;
    return Theme(
      data: Theme.of(context).copyWith(extensions: [AppColors.blackboard]),
      child: BarsOver(ink: white, child: Scaffold(
        backgroundColor: AppColors.amoled.chalk,
        body: Stack(
          children: [
            Positioned.fill(
              child: PageView.builder(
                controller: _pages,
                itemCount: photos.length,
                onPageChanged: (i) {
                  setState(() => _index = i);
                  _syncThumbs(i);
                },
                itemBuilder: (context, i) => photos[i].video ? GalleryVideo(url: photos[i].url, label: photos[i].caption, playing: i == _index) : AnimatedBuilder(
                  animation: _kenBurns,
                  builder: (context, child) => Transform.scale(
                    scale: 1 + .06 * kEase.transform(_kenBurns.value),
                    child: child,
                  ),
                  child: Semantics(
                    image: true,
                    label: photos[i].caption,
                    child: _Photo(url: photos[i].url, wash: _wash[0]),
                  ),
                ),
              ),
            ),
            // Keeps the caption and controls legible over bright photos.
            Positioned.fill(
              child: IgnorePointer(
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      colors: [AppColors.amoled.chalk.withValues(alpha: 0.4), Colors.transparent, Colors.transparent, AppColors.amoled.chalk.withValues(alpha: 0.7)],
                      stops: const [0, .18, .55, 1],
                    ),
                  ),
                ),
              ),
            ),
            Positioned(
              left: 16,
              right: 16,
              top: inset.top + 8,
              child: Row(
                children: [
                  const BackGlass(close: true, color: white),
                  const Spacer(),
                  Glass(
                    height: 44,
                    width: 120,
                    onPigment: true,
                    child: Center(
                      child: Text(
                        'gallery.n_of'.trp({'i': '${_index + 1}', 'n': '${photos.length}'}),
                        style: AppText.chip(color: white, height: 1, tabular: true),
                      ),
                    ),
                  ),
                  const Spacer(),
                  GlassIconButton(
                    icon: PhosphorIconsRegular.info,
                    label: 'gallery.details'.tr,
                    color: white,
                    onTap: () => unawaited(_details(photo)),
                  ),
                ],
              ),
            ),
            Positioned(
              left: 20,
              right: 20,
              bottom: 168 + inset.bottom,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(photo.caption, style: context.type.h3.copyWith(color: white)),
                  const SizedBox(height: 4),
                  Text(
                    [
                      widget.album.title,
                      DateFormat('d MMM').format(widget.album.date),
                      if (withChild) 'gallery.is_in'.trp({'name': _gallery.childName ?? ''}),
                    ].join(' · '),
                    style: context.type.s.copyWith(color: AppColors.white.withValues(alpha: .8)),
                  ),
                ],
              ),
            ),
            Positioned(
              left: 0,
              right: 0,
              bottom: 104 + inset.bottom,
              height: 56,
              child: ListView.separated(
                controller: _thumbs,
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: 20),
                itemCount: photos.length,
                separatorBuilder: (_, _) => const SizedBox(width: 8),
                itemBuilder: (context, i) => Pressable(
                  selected: i == _index,
                  label: photos[i].caption,
                  onTap: () => _go(i),
                  child: AnimatedOpacity(
                    duration: AppMotion.t2,
                    opacity: i == _index ? 1 : .6,
                    child: Container(
                      width: 44,
                      height: 56,
                      foregroundDecoration: i == _index
                          ? BoxDecoration(
                              borderRadius: BorderRadius.circular(10),
                              border: Border.all(color: white, width: 2),
                            )
                          : null,
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(10),
                        child: Stack(fit: StackFit.expand, children: [_Photo(url: photos[i].small, wash: _wash[0]), if (photos[i].video) const PlaySign(size: 24)]),
                      ),
                    ),
                  ),
                ),
              ),
            ),
            Positioned(
              left: 16,
              right: 16,
              bottom: 30 + inset.bottom,
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 420),
                  child: Glass(
                    height: 60,
                    radius: 999,
                    onPigment: true,
                    // The full photo opens outside the app, where the phone saves or shares it as it does any picture.
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceAround,
                      children: [
                        if (widget.album.downloads)
                          _BarButton(
                            icon: PhosphorIconsRegular.downloadSimple,
                            label: 'gallery.save',
                            onTap: () => unawaited(_openFull(photo)),
                          ),
                        if (widget.album.mayAdd) ...[
                          _BarButton(icon: PhosphorIconsRegular.userPlus, label: 'gallery.tag', onTap: () => unawaited(showSheet<void>(TagSheet(album: widget.album, photo: photo)))),
                          _BarButton(icon: PhosphorIconsRegular.trash, label: 'gallery.remove', onTap: () => unawaited(_remove(photo))),
                        ] else
                          _BarButton(
                            icon: PhosphorIconsRegular.flag,
                            label: 'gallery.report_label',
                            onTap: () => unawaited(_report(photo)),
                          ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      )),
    );
  }
}

class _BarButton extends StatelessWidget {
  const _BarButton({required this.icon, required this.label, required this.onTap});

  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => GlassPress(
    label: label.tr,
    onTap: onTap,
    child: SizedBox(width: 44, height: 44, child: Icon(icon, color: AppColors.white, size: 24)),
  );
}
