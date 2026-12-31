import 'dart:async';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/config/app_config.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';

class Avatar extends StatelessWidget {
  const Avatar(this.name, {this.size = 40, this.background, this.foreground, this.ring, this.initials, this.photo = '', super.key});

  final String name;

  /// The address of the person's photo, shown over their letters once it has loaded; empty when they have none.
  final String photo;
  final double size;
  final Color? background;
  final Color? foreground;
  final Color? ring;

  /// Overrides the letters, e.g. to tell siblings with one surname apart.
  final String? initials;

  static String initialsOf(String name) {
    final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty);
    final letters = parts.take(2).map((p) => p.characters.first.toUpperCase()).join();
    return letters.isEmpty ? '?' : letters;
  }

  /// Initials that tell siblings apart: a later child whose initials clash
  /// with an earlier one's uses the first two letters of their first name.
  static String siblingInitials(String name, List<String> family) {
    final mine = initialsOf(name);
    final i = family.indexOf(name);
    final clash = family.take(i < 0 ? family.length : i).any((n) => initialsOf(n) == mine);
    final first = name.trim().split(RegExp(r'\s+')).first;
    return clash && first.length > 1 ? first.substring(0, 2).toUpperCase() : mine;
  }

  /// A person's photo from its link. The link is signed anew each time, so the phone's copy goes by the file it points to.
  static ImageProvider photoOf(String url) {
    final u = Uri.parse(url);
    // The test storage signs into the path itself; a real one into the query.
    return CachedNetworkImageProvider(url, cacheKey: u.hasQuery ? '${u.host}${u.path}' : null);
  }

  /// Stable house colour for a person, so the same student always looks the same.
  static Color houseFor(String seed) => AppColors.houses[seed.hashCode.abs() % 4];

  @override
  Widget build(BuildContext context) {
    final bg = background ?? houseFor(name);
    final fg = foreground ?? AppPalette.on(bg);
    final letters = Text(
      (initials ?? '').isEmpty ? initialsOf(name) : initials!,
      style: hueText(size * .35, 700, width: 112, height: 1, em: .02, color: fg),
    );
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: bg,
        shape: BoxShape.circle,
        boxShadow: ring == null
            ? null
            : // Later shadows paint on top, so the outer ring goes first.
              [BoxShadow(color: ring!, spreadRadius: 4.5), BoxShadow(color: context.app.chalk, spreadRadius: 2.5)],
      ),
      child: photo.isEmpty
          ? letters
          : Stack(
              alignment: Alignment.center,
              children: [
                letters,
                Positioned.fill(
                  child: ClipOval(
                    child: Image(image: photoOf(photo), fit: BoxFit.cover, gaplessPlayback: true, excludeFromSemantics: true, errorBuilder: (_, _, _) => const SizedBox.shrink()),
                  ),
                ),
              ],
            ),
    );
  }
}

/// The school's mark: its logo on white (most are drawn for paper), else its logo letters (console: Identity and branding) on [tile], else a cap. It scales with its box,
/// so it can fly between two sizes (the splash and the sign-in page).
class SchoolMark extends StatelessWidget {
  const SchoolMark({this.size = 28, this.tile, this.onTile, super.key});

  final double size;

  /// The square the letters stand on, and the letters (null: the school's brand colour).
  final Color? tile;
  final Color? onTile;

  /// The letters of the school's mark: its logo letters, else its name's initials, else nothing (a cap is drawn): never a blank
  /// square, before the profile arrives or when the school set no logo text.
  static String get letters => AppConfig.schoolMark.isNotEmpty
      ? AppConfig.schoolMark
      : AppConfig.schoolName.trim().isEmpty
      ? ''
      : Avatar.initialsOf(AppConfig.schoolName);

  /// The logo: the one built into the school's own app while it is the current one, else the phone's copy or a download.
  static ImageProvider? get logo => AppConfig.schoolLogoUrl.isEmpty
      ? null
      : ResizeImage(
          AppConfig.builtInLogoId.isNotEmpty && AppConfig.builtInLogoId == AppConfig.schoolLogoId
              ? const AssetImage('assets/brand/logo.png')
              : CachedNetworkImageProvider(AppConfig.schoolLogoUrl, cacheKey: AppConfig.schoolLogoId.isEmpty ? null : AppConfig.schoolLogoId) as ImageProvider,
          width: 480,
          height: 480,
          policy: ResizeImagePolicy.fit,
        );

  static String _of = '';
  static bool? _fills;
  static Future<bool>? _reading;

  /// Reads the current logo (once): whether it brings a ground of its own and fills the tile, or stands on white with room round it.
  static Future<bool> fills() {
    final of = AppConfig.schoolLogoId.isEmpty ? AppConfig.schoolLogoUrl : AppConfig.schoolLogoId;
    if (of == _of && _reading != null) return _reading!;
    _of = of;
    _fills = null;
    return _reading = hasOwnGround(logo!).then((own) => of == _of ? _fills = own : own);
  }

  /// A square picture whose four corners are solid and not white. On a white tile with room round it, its own square shows as a
  /// box with hard corners. `.github/workflows/mobile-build.yml` tells them apart the same way for the launch screen and the icon.
  static Future<bool> hasOwnGround(ImageProvider picture) async {
    final done = Completer<bool>();
    final stream = picture.resolve(ImageConfiguration.empty);
    late final ImageStreamListener listener;
    listener = ImageStreamListener((info, _) async {
      final image = info.image;
      final w = image.width, h = image.height;
      final px = await image.toByteData();
      info.dispose();
      bool ground(int x, int y) {
        final at = (y * w + x) * 4;
        return px!.getUint8(at + 3) == 255 && [0, 1, 2].any((i) => px.getUint8(at + i) < 245);
      }

      if (!done.isCompleted) done.complete(px != null && (w - h).abs() <= w * .1 && ground(0, 0) && ground(w - 1, 0) && ground(0, h - 1) && ground(w - 1, h - 1));
    }, onError: (_, _) => done.isCompleted ? null : done.complete(false));
    stream.addListener(listener);
    final own = await done.future;
    stream.removeListener(listener);
    return own;
  }

  /// Reads the built-in logo, so the first frame draws it where the phone's launch screen showed it: no blink between the two.
  static Future<void> ready() async {
    if (AppConfig.builtInLogoId.isNotEmpty && AppConfig.builtInLogoId == AppConfig.schoolLogoId) await fills();
  }

  @override
  Widget build(BuildContext context) {
    final bg = tile ?? AppConfig.schoolColor ?? context.app.ink;
    final fg = onTile ?? (bg.computeLuminance() > .36 ? context.app.onBrand : AppColors.white);
    final instead = ColoredBox(
      color: bg,
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: FittedBox(
          child: letters.isEmpty
              ? Icon(PhosphorIconsRegular.graduationCap, color: fg)
              : Text(letters, textScaler: TextScaler.noScaling, style: AppText.dl(color: fg, height: 1)),
        ),
      ),
    );
    final logo = SchoolMark.logo;
    return ExcludeSemantics(
      child: SizedBox.square(
        dimension: size,
        child: FittedBox(
          child: ClipRRect(
            // Cut as one picture: drawn one over the other, the plate behind a dark logo shows as a hairline at its corners.
            clipBehavior: Clip.antiAliasWithSaveLayer,
            borderRadius: BorderRadius.circular(AppRadius.sheet),
            child: SizedBox.square(
              dimension: 108,
              child: logo == null
                  ? instead
                  : FutureBuilder(
                      future: fills(),
                      initialData: _fills,
                      builder: (context, own) => Image(
                        image: logo,
                        fit: own.data ?? false ? BoxFit.cover : null,
                        gaplessPlayback: true,
                        errorBuilder: (_, _, _) => instead,
                        frameBuilder: (context, picture, frame, ready) {
                          final shown = ColoredBox(
                            key: const ValueKey('logo'),
                            color: AppColors.white,
                            child: Padding(padding: EdgeInsets.all(own.data ?? false ? 0 : 8), child: picture),
                          );
                          if (ready && own.hasData) return shown;
                          return AnimatedSwitcher(
                            duration: context.reduceMotion ? Duration.zero : AppMotion.t2,
                            layoutBuilder: (now, before) => Stack(fit: StackFit.expand, children: [...before, ?now]),
                            child: frame == null || !own.hasData ? instead : shown,
                          );
                        },
                      ),
                    ),
            ),
          ),
        ),
      ),
    );
  }
}
