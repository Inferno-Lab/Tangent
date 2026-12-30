import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';
import 'package:tangent/core/config/app_config.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/features/auth/controllers/splash_controller.dart';

/// Progress of one beat inside the opening.
double _beat(double t, double from, double to, [Curve curve = kEase]) => curve.transform(((t - from) / (to - from)).clamp(0.0, 1.0));

/// The school's own opening. Its logo stands in the middle, where the phone's launch screen already put it (a school's own app has it
/// built in); the ground the console chose (The app → Splash screen background) opens from behind it, the logo rises and the name
/// comes out from under it, then who made the app. The logo flies on to the sign-in page.
/// `apps/console/src/pages/school/SplashPreview.tsx` draws how it ends: change both.
class SplashView extends StatefulWidget {
  const SplashView({super.key});

  /// The launch screens' logo: `android/app/src/main/res/drawable/launch_background.xml` and iOS's LaunchImage are the same size.
  static const logo = 132.0;

  /// The logo's flight to the page that follows.
  static const flight = 'school-mark';

  @override
  State<SplashView> createState() => _SplashViewState();
}

class _SplashViewState extends State<SplashView> with SingleTickerProviderStateMixin, WidgetsBindingObserver {
  late final _play = AnimationController(vsync: this, duration: AppMotion.introStep);
  final _mark = GlobalKey();
  Timer? _settle;
  Worker? _known;
  var _started = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _known = ever(Get.find<SplashController>().known, (_) => _wait());
    _wait();
  }

  @override
  void didChangeMetrics() => _wait();

  /// Plays once the school is known and the window has kept its size for a moment: the first frame can come at a passing size.
  void _wait() {
    _settle?.cancel();
    if (_started || !Get.find<SplashController>().known.value) return;
    _settle = Timer(AppMotion.t1, () => unawaited(_start()));
  }

  /// The phone's own copy of the logo is there in a moment, so the opening waits that long for it and never flashes the letters
  /// first. A first start of a build without the logo goes on with the letters, and the logo takes their place when it comes.
  Future<void> _start() async {
    if (_started || !mounted) return;
    _started = true;
    final logo = SchoolMark.logo;
    if (logo != null) await Future.any([precacheImage(logo, context, onError: (_, _) {}), Future<void>.delayed(AppMotion.t3)]);
    if (!mounted) return;
    setState(() {});
    if (context.reduceMotion) {
      _play.value = 1;
    } else {
      unawaited(_play.forward());
    }
  }

  @override
  void dispose() {
    _settle?.cancel();
    _known?.dispose();
    _play.dispose();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = _Look.of(context);
    // The launch screen follows the phone, not the theme chosen in the app: start from its ground.
    final launch = MediaQuery.platformBrightnessOf(context) == Brightness.dark ? AppColors.amoled.chalk : AppColors.light.chalk;
    final size = MediaQuery.sizeOf(context);
    final inset = MediaQuery.paddingOf(context);
    final bundled = AppConfig.builtInLogoId.isNotEmpty && AppConfig.builtInLogoId == AppConfig.schoolLogoId;
    const foot = 72.0;
    return Scaffold(
      backgroundColor: launch,
      body: AnimatedBuilder(
        animation: _play,
        builder: (context, _) {
          final t = _play.value;
          final ground = _beat(t, .02, .5, kFade);
          final mark = bundled ? 1.0 : _beat(t, 0, .3);
          final name = _beat(t, .3, .62);
          final dark = ThemeData.estimateBrightnessForColor(ground > .5 ? c.ground : launch) == Brightness.dark;
          return AnnotatedRegion<SystemUiOverlayStyle>(
            value: (dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark).copyWith(
              statusBarColor: Colors.transparent,
              systemNavigationBarColor: ground > .5 ? c.ground : launch,
              systemNavigationBarIconBrightness: dark ? Brightness.light : Brightness.dark,
            ),
            child: Stack(
              fit: StackFit.expand,
              children: [
                ClipPath(
                  clipper: _From(_mark, ground),
                  child: ColoredBox(key: const ValueKey('ground'), color: c.ground),
                ),
                // A long name in a large text size shrinks to fit rather than run off a small phone.
                Padding(
                  padding: EdgeInsets.fromLTRB(32, inset.top + foot, 32, inset.bottom + foot),
                  child: FittedBox(
                    fit: BoxFit.scaleDown,
                    child: SizedBox(
                      width: size.width - 64,
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Stack(
                            key: _mark,
                            alignment: Alignment.center,
                            clipBehavior: Clip.none,
                            children: [
                              // A soft light behind the logo, still opening while the rest has settled.
                              Positioned(
                                width: 460,
                                height: 460,
                                child: Transform.scale(
                                  scale: .6 + .4 * _beat(t, .1, 1, kFade),
                                  child: DecoratedBox(
                                    decoration: BoxDecoration(
                                      shape: BoxShape.circle,
                                      gradient: RadialGradient(colors: [c.glow.withValues(alpha: .18 * ground), c.glow.withValues(alpha: 0)]),
                                    ),
                                  ),
                                ),
                              ),
                              Opacity(
                                opacity: mark,
                                child: Transform.scale(
                                  scale: .84 + .16 * mark,
                                  child: Hero(
                                    tag: SplashView.flight,
                                    child: SchoolMark(
                                      size: SplashView.logo,
                                      tile: c.tile,
                                      onTile: c.onTile,
                                    ),
                                  ),
                                ),
                              ),
                            ],
                          ),
                          // The name's room opens under the logo, which lifts it; the words come up out of it.
                          ClipRect(
                            child: Align(
                              alignment: Alignment.topCenter,
                              heightFactor: name,
                              child: Column(
                                children: [
                                  const SizedBox(height: 24),
                                  _Rise(_beat(t, .36, .7), 24, Text(AppConfig.schoolName, textAlign: TextAlign.center, style: AppText.h1(color: c.ink, height: 1.08))),
                                  if (AppConfig.splashTagline && AppConfig.schoolTagline.isNotEmpty) ...[
                                    const SizedBox(height: 10),
                                    _Rise(_beat(t, .5, .84), 12, Text(AppConfig.schoolTagline, textAlign: TextAlign.center, style: AppText.b(color: c.soft))),
                                  ],
                                ],
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
                if (AppConfig.splashPoweredBy)
                  Positioned(
                    left: 24,
                    right: 24,
                    bottom: inset.bottom + 24,
                    child: _Rise(
                      _beat(t, .6, .94),
                      10,
                      Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          TangentMark(width: 20, color: c.soft),
                          const SizedBox(width: 8),
                          Flexible(child: Text('splash.powered_by'.tr, style: AppText.capB(color: c.soft))),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          );
        },
      ),
    );
  }
}

/// Fades in as it comes up into place.
class _Rise extends StatelessWidget {
  const _Rise(this.t, this.by, this.child);

  final double t;
  final double by;
  final Widget child;

  @override
  Widget build(BuildContext context) => Opacity(
    opacity: t,
    child: Transform.translate(offset: Offset(0, by * (1 - t)), child: child),
  );
}

/// A circle from the middle of [mark] that covers the screen at 1.
class _From extends CustomClipper<Path> {
  const _From(this.mark, this.t);

  final GlobalKey mark;
  final double t;

  @override
  Path getClip(Size size) {
    if (t >= 1) return Path()..addRect(Offset.zero & size);
    final box = mark.currentContext?.findRenderObject();
    final at = box is RenderBox && box.hasSize ? box.localToGlobal(box.size.center(Offset.zero)) : size.center(Offset.zero);
    final far = Offset(math.max(at.dx, size.width - at.dx), math.max(at.dy, size.height - at.dy)).distance;
    return Path()..addOval(Rect.fromCircle(center: at, radius: far * t));
  }

  @override
  bool shouldReclip(_From old) => old.t != t;
}

/// The splash's colours on the chosen ground; [tile] is the square the letters stand on.
class _Look {
  const _Look({required this.ground, required this.ink, required this.soft, required this.tile, required this.onTile, required this.glow});

  factory _Look.of(BuildContext context) {
    // The school's colour is the same on every phone; the app's deep colour is ink, whatever the school's colour.
    final brand = AppColors.light;
    final c = AppConfig.splashGround == 'night' ? AppColors.amoled : context.app;
    return switch (AppConfig.splashGround) {
      'theme' || 'night' => _Look(ground: c.chalk, ink: c.ink, soft: c.ink2, tile: c.brand, onTile: c.onBrand, glow: c.brand),
      _ => _Look(ground: brand.brand, ink: brand.onBrand, soft: brand.onBrand.withValues(alpha: .84), tile: brand.onBrand, onTile: brand.brand, glow: brand.onBrand),
    };
  }

  final Color ground;
  final Color ink;
  final Color soft;
  final Color tile;
  final Color onTile;

  /// The light behind the logo.
  final Color glow;
}
