import 'dart:async';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/config/app_config.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/features/auth/controllers/splash_controller.dart';

/// Progress of one beat inside the splash timeline.
double _beat(double t, double from, double to, [Curve curve = kEase]) =>
    curve.transform(((t - from) / (to - from)).clamp(0.0, 1.0));

/// The school's own opening: its logo, name and tagline on the ground the console chose (The app → Splash screen background).
/// `apps/console/src/pages/school/SplashPreview.tsx` draws the same screen: change both.
class SplashView extends GetView<SplashController> {
  const SplashView({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: context.app.chalk,
      // Until the window has its final size the screen stays plain chalk, like
      // the native launch screen, so a first frame at transient metrics is never seen.
      body: const _SettledSize(child: _Mark()),
    );
  }
}

/// Shows [child] once the window size has stopped changing for a moment.
class _SettledSize extends StatefulWidget {
  const _SettledSize({required this.child});

  final Widget child;

  @override
  State<_SettledSize> createState() => _SettledSizeState();
}

class _SettledSizeState extends State<_SettledSize> with WidgetsBindingObserver {
  Timer? _timer;
  var _ready = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _wait();
  }

  @override
  void didChangeMetrics() {
    if (!_ready) _wait();
  }

  void _wait() {
    _timer?.cancel();
    _timer = Timer(AppMotion.t1, () {
      if (mounted) setState(() => _ready = true);
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => _ready ? widget.child : const SizedBox.expand();
}

class _Mark extends StatefulWidget {
  const _Mark();

  @override
  State<_Mark> createState() => _MarkState();
}

class _MarkState extends State<_Mark> with TickerProviderStateMixin {
  late final AnimationController _enter = AnimationController(
    vsync: this,
    duration: AppMotion.introStep,
  );
  late final AnimationController _breathe = AnimationController(
    vsync: this,
    duration: AppMotion.intro,
  );

  /// The school's logo once it is ready to draw; the letters stand in until then.
  ImageProvider? _logo;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      await _loadLogo();
      if (!mounted) return;
      if (context.reduceMotion) {
        _enter.value = 1;
        return;
      }
      unawaited(_enter.forward().then((_) {
        if (mounted && !context.reduceMotion) unawaited(_breathe.repeat(reverse: true));
      }));
    });
  }

  /// The phone's own copy is there in a moment, so the opening waits that long for it and never flashes the letters first. A
  /// first start fetches the logo: the opening goes on with the letters, and the logo takes their place when it comes.
  Future<void> _loadLogo() async {
    if (AppConfig.schoolLogoUrl.isEmpty) return;
    final logo = ResizeImage(
      CachedNetworkImageProvider(AppConfig.schoolLogoUrl, cacheKey: AppConfig.schoolLogoId.isEmpty ? null : AppConfig.schoolLogoId),
      width: (_Logo.size * MediaQuery.devicePixelRatioOf(context)).round(),
    );
    var failed = false;
    final ready = precacheImage(logo, context, onError: (_, _) => failed = true).then((_) {
      if (mounted && !failed) setState(() => _logo = logo);
    });
    await Future.any([ready, Future<void>.delayed(AppMotion.t3)]);
  }

  @override
  void dispose() {
    _enter.dispose();
    _breathe.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final still = context.reduceMotion;
    final from = context.app.chalk;
    final c = _Look.of(context);
    final dark = ThemeData.estimateBrightnessForColor(c.ground) == Brightness.dark;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: (dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark).copyWith(
        statusBarColor: Colors.transparent,
        systemNavigationBarColor: c.ground,
        systemNavigationBarIconBrightness: dark ? Brightness.light : Brightness.dark,
      ),
      child: AnimatedBuilder(
        animation: Listenable.merge([_enter, _breathe]),
        builder: (context, _) {
          final t = still ? 1.0 : _enter.value;
          final breath = still ? 0.0 : kEase.transform(_breathe.value);
          final mark = _beat(t, .1, .5);
          final name = _beat(t, .38, .68);
          final tag = _beat(t, .62, .92);

          return ColoredBox(
            // From the native launch screen's ground into the school's.
            color: Color.lerp(from, c.ground, _beat(t, 0, .2))!,
            child: SafeArea(
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 32),
                child: Column(
                  children: [
                    Expanded(
                      // A long name in a large text size shrinks to fit rather than run off a small phone.
                      child: LayoutBuilder(
                        builder: (context, box) => FittedBox(
                          fit: BoxFit.scaleDown,
                          child: SizedBox(
                            width: box.maxWidth,
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Stack(
                                  alignment: Alignment.center,
                                  clipBehavior: Clip.none,
                                  children: [
                                    // Soft rings open out from behind the logo, the outer one last, and breathe with it.
                                    for (final (i, size) in const [(0, 248.0), (1, 360.0)])
                                      Positioned(
                                        width: size,
                                        height: size,
                                        child: Transform.scale(
                                          scale: _beat(t, .08 + .1 * i, .62 + .12 * i) * (1 + .03 * (i + 1) * breath),
                                          child: DecoratedBox(decoration: BoxDecoration(shape: BoxShape.circle, color: c.ink.withValues(alpha: .07))),
                                        ),
                                      ),
                                    Opacity(opacity: mark, child: Transform.scale(scale: .8 + .2 * mark + .02 * breath, child: _Logo(c, _logo))),
                                  ],
                                ),
                                const SizedBox(height: 32),
                                Opacity(
                                  opacity: name,
                                  child: Transform.translate(
                                    offset: Offset(0, 18 * (1 - name)),
                                    child: Text(AppConfig.schoolName, textAlign: TextAlign.center, style: AppText.h1(color: c.ink)),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                    if (AppConfig.splashTagline)
                      Opacity(
                        opacity: tag,
                        child: Transform.translate(
                          offset: Offset(0, 8 * (1 - tag)),
                          child: Text(AppConfig.schoolTagline, textAlign: TextAlign.center, style: AppText.s(color: c.soft)),
                        ),
                      ),
                    if (AppConfig.splashPoweredBy) ...[
                      const SizedBox(height: 16),
                      Opacity(opacity: _beat(t, .74, 1), child: Text('splash.powered_by'.tr, textAlign: TextAlign.center, style: AppText.capB(color: c.soft))),
                    ],
                    const SizedBox(height: 24),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}

/// The splash's colours on the chosen ground; [tile] is the square the letters stand on.
class _Look {
  const _Look({required this.ground, required this.ink, required this.soft, required this.tile, required this.onTile});

  factory _Look.of(BuildContext context) {
    // The school's colour is the same on every phone; the app's deep colour is ink, whatever the school's colour.
    final brand = AppColors.light;
    final c = AppConfig.splashGround == 'night' ? AppColors.amoled : context.app;
    return switch (AppConfig.splashGround) {
      'theme' || 'night' => _Look(ground: c.chalk, ink: c.ink, soft: c.ink2, tile: c.brand, onTile: c.onBrand),
      _ => _Look(ground: brand.brand, ink: brand.onBrand, soft: brand.onBrand, tile: brand.onBrand, onTile: brand.brand),
    };
  }

  final Color ground;
  final Color ink;
  final Color soft;
  final Color tile;
  final Color onTile;
}

/// The school's logo, or its letters while there is none or it cannot load.
class _Logo extends StatelessWidget {
  const _Logo(this.c, this.logo);

  final _Look c;
  final ImageProvider? logo;

  static const size = 152.0;

  @override
  Widget build(BuildContext context) {
    final logo = this.logo;
    return ExcludeSemantics(
      child: ClipRRect(
        // Cut as one picture: drawn one over the other, the white behind a dark logo shows as a hairline at its corners.
        clipBehavior: Clip.antiAliasWithSaveLayer,
        borderRadius: BorderRadius.circular(AppRadius.card),
        child: SizedBox.square(
          dimension: size,
          child: AnimatedSwitcher(
            duration: context.reduceMotion ? Duration.zero : AppMotion.t2,
            child: logo == null
                ? ColoredBox(
                    color: c.tile,
                    child: Center(
                      child: SchoolMark.letters.isEmpty
                          ? Icon(PhosphorIconsRegular.graduationCap, size: 64, color: c.onTile)
                          : Text(SchoolMark.letters, textScaler: TextScaler.noScaling, style: AppText.dl(color: c.onTile, height: 1)),
                    ),
                  )
                // Most logos are drawn for white paper; on black they stand on the black itself.
                : ColoredBox(
                    key: const ValueKey('logo'),
                    color: AppConfig.splashGround == 'night' ? c.ground : AppColors.white,
                    child: Image(image: logo, fit: BoxFit.contain, width: size, height: size),
                  ),
          ),
        ),
      ),
    );
  }
}
