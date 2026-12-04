import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/storage_service.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/ui.dart';

/// A child's birthday on Home. The card carries a cake whose candles flicker; the first time Home opens that day, two party
/// poppers fire streamers and confetti up from the bottom corners while crackers burst overhead. A tap sets them off again.
/// With reduced motion the cake stands still and nothing bursts.
class BirthdayCard extends StatefulWidget {
  const BirthdayCard({required this.names, super.key});

  final List<String> names;

  @override
  State<BirthdayCard> createState() => _BirthdayCardState();
}

class _BirthdayCardState extends State<BirthdayCard> with SingleTickerProviderStateMixin {
  late final _flame = AnimationController(vsync: this, duration: AppMotion.loop);
  OverlayEntry? _burst;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || MediaQuery.disableAnimationsOf(context)) return;
      _flame.repeat();
      // Once a day on its own: coming back to Home should not set the poppers off every time.
      final now = Clock.now();
      final key = 'birthday.burst.${now.year}-${now.month}-${now.day}.${widget.names.join('|')}';
      final storage = Get.isRegistered<StorageService>() ? Get.find<StorageService>() : null;
      if (storage?.read<bool>(key) ?? false) return;
      unawaited(storage?.write(key, true));
      _fire();
    });
  }

  void _fire() {
    if (MediaQuery.disableAnimationsOf(context)) return;
    final overlay = Overlay.maybeOf(context, rootOverlay: true);
    if (overlay == null) return;
    if (_burst?.mounted ?? false) _burst!.remove();
    late final OverlayEntry entry;
    entry = OverlayEntry(builder: (_) => _Burst(seed: Clock.now().microsecondsSinceEpoch, onDone: () => entry.mounted ? entry.remove() : null));
    _burst = entry;
    overlay.insert(entry);
  }

  @override
  void dispose() {
    if (_burst?.mounted ?? false) _burst!.remove();
    _flame.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Pressable(
      label: 'home.birthday_again'.tr,
      onTap: _fire,
      child: EduCard(
        color: c.mariSoft,
        padding: const EdgeInsets.all(16),
        child: Row(
          children: [
            ExcludeSemantics(
              child: RepaintBoundary(child: CustomPaint(size: const Size(56, 56), painter: _Cake(_flame, c))),
            ),
            const SizedBox(width: 16),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('home.birthday_title'.trp({'name': widget.names.join(' & ')}), style: context.type.t),
                  const SizedBox(height: 2),
                  Text('home.birthday_body'.tr, style: context.type.cap),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Two tiers in the school's colours, frosting running down their sides, and three candles whose flames sway on their own.
class _Cake extends CustomPainter {
  _Cake(this.t, this.c) : super(repaint: t);

  final Animation<double> t;
  final AppColors c;

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;
    final fill = Paint()..isAntiAlias = true;
    // plate
    canvas.drawOval(Rect.fromCenter(center: Offset(w / 2, h * .93), width: w * .96, height: h * .1), fill..color = c.line2);
    // tiers, each with a frosting edge that drips
    void tier(Rect r, Color body) {
      canvas.drawRRect(RRect.fromRectAndRadius(r, Radius.circular(r.height * .22)), fill..color = body);
      final drip = Path()..moveTo(r.left, r.top + r.height * .2);
      const n = 5;
      for (var i = 0; i < n; i++) {
        final x0 = r.left + r.width * i / n;
        final x1 = r.left + r.width * (i + 1) / n;
        drip.quadraticBezierTo((x0 + x1) / 2, r.top + r.height * (i.isEven ? .62 : .42), x1, r.top + r.height * .2);
      }
      drip
        ..lineTo(r.right, r.top + r.height * .1)
        ..quadraticBezierTo(r.right, r.top, r.right - r.height * .2, r.top)
        ..lineTo(r.left + r.height * .2, r.top)
        ..quadraticBezierTo(r.left, r.top, r.left, r.top + r.height * .1)
        ..close();
      canvas.drawPath(drip, fill..color = c.onBrand);
    }

    tier(Rect.fromLTWH(w * .1, h * .6, w * .8, h * .3), c.brand);
    tier(Rect.fromLTWH(w * .24, h * .38, w * .52, h * .24), AppColors.spectrum('pink').fill);
    // candles and their flames
    final now = t.value * math.pi * 2;
    for (final (i, x) in [.36, .5, .64].indexed) {
      final cx = w * x;
      canvas.drawRRect(
        RRect.fromRectAndRadius(Rect.fromLTWH(cx - w * .025, h * .2, w * .05, h * .19), Radius.circular(w * .02)),
        fill..color = AppColors.spectrum(['blue', 'green', 'violet'][i]).fill,
      );
      // two waves at their own pace per candle, so the three never sway together
      final sway = math.sin(now * (1 + i * .37) + i * 2.1) * w * .018;
      final grow = 1 + .14 * math.sin(now * 2 + i * 1.3) + .06 * math.sin(now * 5 + i);
      final base = Offset(cx, h * .2);
      Path flame(double s) => Path()
        ..moveTo(base.dx, base.dy)
        ..cubicTo(base.dx - w * .05 * s, base.dy - h * .05 * s, base.dx + sway - w * .02 * s, base.dy - h * .12 * s * grow, base.dx + sway, base.dy - h * .17 * s * grow)
        ..cubicTo(base.dx + sway + w * .02 * s, base.dy - h * .12 * s * grow, base.dx + w * .05 * s, base.dy - h * .05 * s, base.dx, base.dy);
      canvas
        ..drawCircle(base.translate(sway / 2, -h * .08), w * .07 * grow, fill..color = AppColors.spectrum('amber').fill.withValues(alpha: .22))
        ..drawPath(flame(1), fill..color = AppColors.spectrum('amber').fill)
        ..drawPath(flame(.5), fill..color = c.onBrand);
    }
  }

  @override
  bool shouldRepaint(_Cake old) => old.c != c;
}

/// One celebration over the whole screen: it draws for [AppMotion.intro], takes no taps, and is gone when it ends.
class _Burst extends StatefulWidget {
  const _Burst({required this.seed, required this.onDone});

  final int seed;
  final VoidCallback onDone;

  @override
  State<_Burst> createState() => _BurstState();
}

class _BurstState extends State<_Burst> with SingleTickerProviderStateMixin {
  late final _t = AnimationController(vsync: this, duration: AppMotion.intro)
    ..addStatusListener((s) {
      if (s == AnimationStatus.completed) widget.onDone();
    })
    ..forward();
  late final _scene = _Scene(math.Random(widget.seed));

  @override
  void dispose() {
    _t.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => IgnorePointer(
    child: ExcludeSemantics(
      child: RepaintBoundary(child: CustomPaint(size: Size.infinite, painter: _BurstPainter(_t, _scene))),
    ),
  );
}

/// A piece of confetti or a streamer fired from a popper: where it starts, how fast and which way, and how it tumbles.
class _Piece {
  _Piece(math.Random r, {required this.left, required this.colour, required this.streamer})
    : angle = -math.pi / 2 + (left ? 1 : -1) * (.12 + r.nextDouble() * .5), // up and in, towards the middle
      speed = 1.25 + r.nextDouble() * 1.05,
      spin = (r.nextDouble() - .5) * 18,
      flip = 6 + r.nextDouble() * 10,
      wobble = r.nextDouble() * math.pi * 2,
      round = r.nextDouble() < .28,
      size = 5 + r.nextDouble() * 4;

  final bool left;
  final bool streamer;
  final bool round;
  final int colour;
  final double angle;
  final double speed;
  final double spin;
  final double flip;
  final double wobble;
  final double size;
}

/// A cracker: where and when it bursts, its colour, and the spread of its sparks.
class _Cracker {
  _Cracker(math.Random r, this.at, this.when, this.colour)
    : sparks = [for (var i = 0; i < 18; i++) (i / 18 * math.pi * 2 + r.nextDouble() * .25, .75 + r.nextDouble() * .35)];

  final Offset at;
  final double when;
  final int colour;
  final List<(double, double)> sparks;
}

class _Scene {
  _Scene(math.Random r)
    : pieces = [
        for (final left in [true, false])
          for (var i = 0; i < 64; i++) _Piece(r, left: left, colour: r.nextInt(_hues.length), streamer: i % 9 == 0),
      ],
      crackers = [
        _Cracker(r, const Offset(.28, .2), .1, 0),
        _Cracker(r, const Offset(.74, .14), .28, 3),
        _Cracker(r, const Offset(.52, .3), .46, 6),
      ];

  static const _hues = ['blue', 'green', 'red', 'violet', 'orange', 'teal', 'pink', 'amber', 'cyan'];
  final List<_Piece> pieces;
  final List<_Cracker> crackers;
}

class _BurstPainter extends CustomPainter {
  _BurstPainter(this.t, this.scene) : super(repaint: t);

  final Animation<double> t;
  final _Scene scene;

  // In screen heights a second: what pulls a piece down, and how fast the air slows it.
  static const _gravity = 1.7;
  static const _drag = 1.5;

  /// Where a piece fired at [v] (screen heights a second) is after [s] seconds, slowed by the air and pulled down.
  static Offset _flight(Offset v, double s) {
    final k = (1 - math.exp(-_drag * s)) / _drag;
    return Offset(v.dx * k, v.dy * k + _gravity / _drag * (s - k));
  }

  @override
  void paint(Canvas canvas, Size size) {
    final seconds = t.value * AppMotion.intro.inMilliseconds / 1000;
    final h = size.height;
    final fade = 1 - ((t.value - .72) / .28).clamp(0.0, 1.0);
    final paint = Paint()..isAntiAlias = true;
    final hues = [for (final x in _Scene._hues) AppColors.spectrum(x).fill];

    // The poppers: a cone in each bottom corner that kicks back as it fires, then fades.
    final cone = 1 - (seconds / .7).clamp(0.0, 1.0);
    if (cone > 0) {
      for (final left in [true, false]) {
        canvas.save();
        canvas.translate(left ? 26 : size.width - 26, h - 30 + 8 * math.sin(math.min(seconds * 20, math.pi)));
        canvas.rotate((left ? 1 : -1) * .55);
        final body = Path()
          ..moveTo(0, 18)
          ..lineTo(-14, -16)
          ..lineTo(14, -16)
          ..close();
        canvas
          ..drawPath(body, paint..color = hues[left ? 3 : 6].withValues(alpha: cone))
          ..drawLine(const Offset(-9, -4), const Offset(9, -4), paint
            ..color = hues[7].withValues(alpha: cone)
            ..strokeWidth = 3)
          ..restore();
      }
    }

    // Confetti and streamers.
    for (final p in scene.pieces) {
      final v = Offset(math.cos(p.angle), math.sin(p.angle)) * p.speed * h;
      final from = Offset(p.left ? 26 : size.width - 26, h - 40);
      Offset at(double s) => from + _flight(v, s) + Offset(math.sin(s * 5 + p.wobble) * 10 * s, 0);
      final colour = hues[p.colour].withValues(alpha: fade);
      if (p.streamer) {
        // A curling ribbon: the path it has just flown, waved side to side.
        final path = Path();
        for (var j = 0; j <= 14; j++) {
          final s = math.max(0, seconds - j * .02).toDouble();
          final q = at(s) + Offset(math.sin(j * .9 + p.wobble + seconds * 6) * 7, 0);
          if (j == 0) {
            path.moveTo(q.dx, q.dy);
          } else {
            path.lineTo(q.dx, q.dy);
          }
        }
        canvas.drawPath(path, Paint()
          ..color = colour
          ..style = PaintingStyle.stroke
          ..strokeWidth = 3
          ..strokeCap = StrokeCap.round
          ..isAntiAlias = true);
        continue;
      }
      final q = at(seconds);
      if (q.dy > h + 20) continue;
      canvas
        ..save()
        ..translate(q.dx, q.dy)
        ..rotate(p.spin * seconds);
      paint.color = colour;
      if (p.round) {
        canvas.drawCircle(Offset.zero, p.size / 2.4, paint);
      } else {
        // A paper square seen turning over: it narrows and widens as it tumbles.
        canvas.drawRect(Rect.fromCenter(center: Offset.zero, width: p.size, height: p.size * 1.5 * math.cos(p.flip * seconds).abs() + 1), paint);
      }
      canvas.restore();
    }

    // Crackers overhead: a flash, then a ring of sparks with short tails that slow and sink as they go out.
    final reach = math.min(size.width, h) * .32;
    for (final k in scene.crackers) {
      final s = seconds - k.when;
      if (s <= 0) continue;
      final life = (1 - s / 1.4).clamp(0.0, 1.0);
      if (life <= 0) continue;
      final centre = Offset(k.at.dx * size.width, k.at.dy * h);
      final colour = hues[k.colour];
      if (s < .22) canvas.drawCircle(centre, 26 * s / .22, paint..color = colour.withValues(alpha: (1 - s / .22) * .55));
      Offset spark(double a, double sp, double at) {
        final kk = (1 - math.exp(-2.4 * at)) / 2.4;
        return centre + Offset(math.cos(a), math.sin(a)) * reach * sp * kk * 2.4 + Offset(0, .18 * h * at * at);
      }
      final line = Paint()
        ..strokeWidth = 2.4
        ..strokeCap = StrokeCap.round
        ..isAntiAlias = true;
      for (final (i, (a, sp)) in k.sparks.indexed) {
        line.color = (i.isEven ? colour : hues[(k.colour + 4) % hues.length]).withValues(alpha: life * fade);
        canvas.drawLine(spark(a, sp, math.max(0, s - .07)), spark(a, sp, s), line);
      }
    }
  }

  @override
  bool shouldRepaint(_BurstPainter old) => old.scene != scene;
}
