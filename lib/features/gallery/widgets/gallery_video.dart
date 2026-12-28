import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:video_player/video_player.dart';

/// A video in the viewer: a tap plays and stops it, and it stops when another page of the album comes in front.
class GalleryVideo extends StatefulWidget {
  const GalleryVideo({required this.url, required this.label, required this.playing, super.key});

  final String url;
  final String label;

  /// This is the page in front.
  final bool playing;

  @override
  State<GalleryVideo> createState() => _GalleryVideoState();
}

class _GalleryVideoState extends State<GalleryVideo> {
  late final _video = VideoPlayerController.networkUrl(Uri.parse(widget.url));
  var _failed = false;

  @override
  void initState() {
    super.initState();
    unawaited(_load());
  }

  Future<void> _load() async {
    try {
      await _video.initialize();
      if (mounted) setState(() {});
    } on Object {
      // A phone that cannot play this kind of video: the page says so, and it can still be opened outside the app.
      if (mounted) setState(() => _failed = true);
    }
  }

  @override
  void didUpdateWidget(GalleryVideo old) {
    super.didUpdateWidget(old);
    if (!widget.playing && _video.value.isPlaying) unawaited(_video.pause());
  }

  @override
  void dispose() {
    unawaited(_video.dispose());
    super.dispose();
  }

  void _tap() {
    final v = _video.value;
    if (!v.isInitialized) return;
    unawaited(v.isPlaying ? _video.pause() : v.isCompleted ? _video.seekTo(Duration.zero).then((_) => _video.play()) : _video.play());
  }

  @override
  Widget build(BuildContext context) => ColoredBox(
    color: AppColors.amoled.chalk,
    child: Center(
      child: _failed
          ? Padding(
              padding: const EdgeInsets.all(40),
              child: Text('gallery.cannot_play'.tr, textAlign: TextAlign.center, style: context.type.b.copyWith(color: AppColors.white)),
            )
          : ValueListenableBuilder(
              valueListenable: _video,
              builder: (context, v, _) => !v.isInitialized
                  ? CircularProgressIndicator(color: AppColors.white.withValues(alpha: .8))
                  : Pressable(
                      label: '${widget.label}, ${(v.isPlaying ? 'gallery.pause' : 'gallery.play').tr}',
                      button: true,
                      scale: 1,
                      onTap: _tap,
                      child: AspectRatio(
                        aspectRatio: v.aspectRatio,
                        child: Stack(
                          fit: StackFit.expand,
                          children: [
                            VideoPlayer(_video),
                            if (!v.isPlaying)
                              Center(
                                child: Container(
                                  width: 64,
                                  height: 64,
                                  decoration: BoxDecoration(shape: BoxShape.circle, color: AppColors.amoled.chalk.withValues(alpha: .55)),
                                  child: const Icon(PhosphorIconsFill.play, size: 28, color: AppColors.white),
                                ),
                              ),
                            Align(alignment: Alignment.bottomCenter, child: VideoProgressIndicator(_video, allowScrubbing: true, colors: VideoProgressColors(playedColor: AppColors.white, bufferedColor: AppColors.white.withValues(alpha: .4), backgroundColor: AppColors.white.withValues(alpha: .2)))),
                          ],
                        ),
                      ),
                    ),
            ),
    ),
  );
}
