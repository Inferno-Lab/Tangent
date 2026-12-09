import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/config/app_config.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/features/auth/controllers/splash_controller.dart';

/// Progress of one beat inside the splash timeline.
double _beat(double t, double from, double to, [Curve curve = kEase]) =>
    curve.transform(((t - from) / (to - from)).clamp(0.0, 1.0));

/// The school's cell art fills in on its deep colour, as the SignIn board; the name and school rise after.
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

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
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

  @override
  void dispose() {
    _enter.dispose();
    _breathe.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final still = context.reduceMotion;
    final c = context.app;
    return AnimatedBuilder(
      animation: Listenable.merge([_enter, _breathe]),
      builder: (context, _) {
        final t = still ? 1.0 : _enter.value;
        final breath = still ? 0.0 : kEase.transform(_breathe.value);

        final cells = _beat(t, 0, .62);
        final name = _beat(t, .48, .72);
        final school = _beat(t, .58, .82);
        final tag = _beat(t, .72, .95);

        return SizedBox.expand(
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              const Spacer(flex: 5),
              Container(
                padding: const EdgeInsets.all(20),
                decoration: BoxDecoration(color: c.deep, borderRadius: BorderRadius.circular(AppRadius.sheet)),
                child: Transform.scale(scale: 1 + .02 * breath, child: CellArt(rows: 4, reveal: cells, width: math.min(240, MediaQuery.sizeOf(context).width - 104))),
              ),
              const SizedBox(height: 20),
              Opacity(
                opacity: name,
                child: Transform.translate(
                  offset: Offset(0, 18 * (1 - name)),
                  child: Text(
                    AppConfig.appName,
                    textAlign: TextAlign.center,
                    style: AppText.dl(color: c.ink),
                  ),
                ),
              ),
              const SizedBox(height: 12),
              Opacity(
                opacity: school,
                child: Transform.translate(
                  offset: Offset(0, 12 * (1 - school)),
                  child: Text(
                    AppConfig.schoolName,
                    textAlign: TextAlign.center,
                    style: context.type.cap,
                  ),
                ),
              ),
              const Spacer(flex: 4),
              Opacity(
                opacity: tag,
                child: Transform.translate(
                  offset: Offset(0, 8 * (1 - tag)),
                  child: Text(
                    AppConfig.schoolTagline,
                    textAlign: TextAlign.center,
                    style: context.type.cap,
                  ),
                ),
              ),
              SizedBox(height: 44 + MediaQuery.paddingOf(context).bottom),
            ],
          ),
        );
      },
    );
  }
}
