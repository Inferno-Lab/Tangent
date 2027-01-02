import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/skeleton.dart';
import 'package:tangent/core/widgets/ui.dart';

/// The school ID card on Profile: a deep tone of the person's colour under fine lines like a printed card's, the photo large,
/// the name, two facts beside it, and a foot with the year. A tap turns it over to the code the gate reads and what the school
/// needs in a hurry; its sheen passes once when it arrives. It is drawn at one size and scaled, so it is the same card on every
/// phone.
class IdBadge extends StatefulWidget {
  const IdBadge({
    required this.accent,
    required this.school,
    required this.kind,
    required this.name,
    required this.line,
    required this.fields,
    required this.year,
    required this.code,
    required this.codeTitle,
    required this.back,
    this.photo = '',
    this.camera,
    super.key,
  });

  final Color accent;
  final String school;

  /// "Student" or "Staff".
  final String kind;
  final String name;
  final String line;

  /// What it is for, beside the photo: the first two are shown.
  final List<(String, String)> fields;

  /// The school year it is good for.
  final String year;

  /// What the back shows large: the day's pick-up code, or the ID number.
  final String code;
  final String codeTitle;
  final List<(String, String)> back;

  /// The person's photo (its address), else their letters; [camera] sits on its corner where it can be changed.
  final String photo;
  final Widget? camera;

  @override
  State<IdBadge> createState() => _IdBadgeState();
}

/// The card while it loads, in the card's own shape: the school's line, the photo, and the name and facts beside it.
class IdBadgeToCome extends StatelessWidget {
  const IdBadgeToCome({super.key});

  @override
  Widget build(BuildContext context) => Center(
    child: ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 420),
      child: AspectRatio(
        aspectRatio: _size.aspectRatio,
        child: FittedBox(
          child: MediaQuery.withNoTextScaling(
            child: SizedBox.fromSize(
              size: _size,
              child: SkeletonBlock([
                const Row(children: [SkeletonBox(width: 26, height: 26), SizedBox(width: 8), SkeletonBox(width: 148), Spacer(), SkeletonBox(width: 44, height: 12)]),
                const SizedBox(height: 12),
                Expanded(
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const SkeletonBox(width: 96, radius: AppRadius.md),
                      const SizedBox(width: 16),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            SkeletonText(AppText.h2(height: 1.1), .8),
                            const SizedBox(height: 4),
                            SkeletonText(AppText.s(height: 1.3), .6),
                            const Spacer(),
                            SkeletonText(AppText.tiny(), .4),
                            const SizedBox(height: 2),
                            SkeletonText(AppText.ts(), .55),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 8),
                SkeletonText(AppText.capB(), .3),
              ]),
            ),
          ),
        ),
      ),
    ),
  );
}

class _IdBadgeState extends State<IdBadge> with TickerProviderStateMixin {
  late final _turn = AnimationController(vsync: this, duration: AppMotion.t4);
  late final _sheen = AnimationController(vsync: this, duration: AppMotion.celebrate);

  @override
  void initState() {
    super.initState();
    Future<void>.delayed(AppMotion.t4, () {
      if (mounted) _sheen.forward();
    }).ignore();
  }

  @override
  void dispose() {
    _turn.dispose();
    _sheen.dispose();
    super.dispose();
  }

  void _flip() => _turn.value < .5 ? _turn.forward() : _turn.reverse();

  // A sideways swipe turns the card under the finger, from either face; letting go settles on the nearer face, or the one a
  // flick points to. A drag that starts mid-turn picks the card up where it is.
  double _width = 1;
  void _drag(DragUpdateDetails d) {
    _turn.stop();
    final dir = Directionality.of(context) == TextDirection.rtl ? -1 : 1;
    _turn.value = (_turn.value - dir * d.delta.dx / _width).clamp(0.0, 1.0);
  }

  void _let(DragEndDetails d) {
    final dir = Directionality.of(context) == TextDirection.rtl ? -1 : 1;
    final v = -dir * (d.primaryVelocity ?? 0) / _width;
    final toBack = v.abs() > 1.5 ? v > 0 : _turn.value > .5;
    if (context.reduceMotion) {
      _turn.value = toBack ? 1 : 0;
    } else {
      _turn.animateTo(toBack ? 1 : 0, curve: kEase);
    }
  }

  @override
  Widget build(BuildContext context) {
    final still = context.reduceMotion;
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 420),
        child: AspectRatio(
          aspectRatio: _size.aspectRatio,
          child: LayoutBuilder(
            builder: (context, box) {
              _width = box.maxWidth;
              return GestureDetector(
                onHorizontalDragUpdate: _drag,
                onHorizontalDragEnd: _let,
                child: Pressable(
            onTap: still ? () => _turn.value = _turn.value < .5 ? 1 : 0 : _flip,
            scale: .985,
            label: 'profile.card_label'.trp({'name': widget.name}),
            child: AnimatedBuilder(
              animation: Listenable.merge([_turn, _sheen]),
              builder: (context, _) {
                final t = kEase.transform(_turn.value);
                final back = t > .5;
                final angle = math.pi * t;
                return Transform(
                  alignment: Alignment.center,
                  transform: Matrix4.identity()
                    ..setEntry(3, 2, .0011)
                    ..rotateY(angle),
                  child: back
                      ? Transform(alignment: Alignment.center, transform: Matrix4.rotationY(math.pi), child: _face(context, front: false))
                      : _face(context, front: true),
                );
              },
            ),
          ),
              );
            },
          ),
        ),
      ),
    );
  }

  Widget _face(BuildContext context, {required bool front}) {
    final c = context.app;
    final light = AppColors.light;
    final ground = Color.lerp(widget.accent, light.deep, c.dark ? .58 : .44)!;
    final on = light.onDeep;
    return DecoratedBox(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(AppRadius.card),
        boxShadow: [BoxShadow(color: light.deep.withValues(alpha: .16), blurRadius: 24, offset: const Offset(0, 8))],
      ),
      child: FittedBox(
        child: MediaQuery.withNoTextScaling(
          child: Container(
            width: _size.width,
            height: _size.height,
            clipBehavior: Clip.antiAlias,
            decoration: BoxDecoration(color: ground, borderRadius: BorderRadius.circular(AppRadius.card)),
            child: Stack(
              children: [
                Positioned.fill(child: CustomPaint(painter: _Lines(on.withValues(alpha: .06)))),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.fromLTRB(16, 16, 16, 12),
                        child: front ? _front(context, on) : _back(context, on),
                      ),
                    ),
                    _foot(light.deep, on, front: front),
                  ],
                ),
                if (front && !context.reduceMotion && _sheen.value > 0 && _sheen.value < 1)
                  Positioned.fill(
                    child: IgnorePointer(
                      child: FractionalTranslation(
                        translation: Offset(-1.2 + 2.6 * kEase.transform(_sheen.value), 0),
                        child: FractionallySizedBox(
                          widthFactor: .4,
                          alignment: Alignment.centerLeft,
                          child: DecoratedBox(
                            decoration: BoxDecoration(
                              gradient: LinearGradient(colors: [on.withValues(alpha: 0), on.withValues(alpha: .12), on.withValues(alpha: 0)]),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  /// The strip along the bottom: the year (or what to do with a found card), and that the card turns over.
  Widget _foot(Color deep, Color on, {required bool front}) => ColoredBox(
    color: deep.withValues(alpha: .34),
    child: SizedBox(
      height: 36,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16),
        child: Row(
          children: [
            Expanded(
              child: Text(
                !front ? 'profile.if_found'.tr : widget.year.isEmpty ? '' : '${'profile.year'.tr} ${widget.year}',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: AppText.capB(color: on.withValues(alpha: .84)),
              ),
            ),
            const SizedBox(width: 8),
            Icon(PhosphorIconsRegular.arrowsClockwise, size: 16, color: on.withValues(alpha: .7)),
          ],
        ),
      ),
    ),
  );

  Widget _front(BuildContext context, Color on) {
    final w = widget;
    final facts = [for (final f in w.fields) if (f.$2.isNotEmpty) f].take(2).toList();
    final tone = Color.lerp(w.accent, AppColors.white, .24)!;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            SchoolMark(size: 26, tile: on.withValues(alpha: .16), onTile: on),
            const SizedBox(width: 8),
            Expanded(child: Text(w.school, maxLines: 1, overflow: TextOverflow.ellipsis, style: AppText.chip(color: on))),
            const SizedBox(width: 8),
            Text(w.kind, style: AppText.capB(color: on.withValues(alpha: .74))),
          ],
        ),
        const SizedBox(height: 12),
        Expanded(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              SizedBox(
                width: 96,
                child: Stack(
                  clipBehavior: Clip.none,
                  children: [
                    Positioned.fill(
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(AppRadius.md),
                        child: ColoredBox(
                          color: tone,
                          child: Stack(
                            fit: StackFit.expand,
                            children: [
                              Center(child: Text(Avatar.initialsOf(w.name), style: AppText.dl(color: AppPalette.on(tone), height: 1))),
                              if (w.photo.isNotEmpty)
                                Image(image: Avatar.photoOf(w.photo), fit: BoxFit.cover, gaplessPlayback: true, errorBuilder: (_, _, _) => const SizedBox.shrink()),
                            ],
                          ),
                        ),
                      ),
                    ),
                    if (w.camera != null) PositionedDirectional(end: -8, bottom: -8, child: w.camera!),
                  ],
                ),
              ),
              const SizedBox(width: 16),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(w.name, maxLines: 2, overflow: TextOverflow.ellipsis, style: AppText.h2(color: on, height: 1.1)),
                    if (w.line.isNotEmpty) ...[
                      const SizedBox(height: 4),
                      Text(w.line, maxLines: 1, overflow: TextOverflow.ellipsis, style: AppText.s(color: on.withValues(alpha: .8), height: 1.3)),
                    ],
                    const Spacer(),
                    if (facts.isNotEmpty)
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          for (final (i, f) in facts.indexed) ...[
                            if (i > 0) const SizedBox(width: 12),
                            // The first is the longer one (a number, a bus's plate).
                            Expanded(flex: i == 0 ? 6 : 5, child: _fact(f, on)),
                          ],
                        ],
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _fact((String, String) f, Color on) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(f.$1, maxLines: 1, overflow: TextOverflow.ellipsis, style: AppText.tiny(color: on.withValues(alpha: .66))),
      const SizedBox(height: 2),
      // Words take a second line; a number has nowhere to break, so it shrinks instead.
      if (f.$2.contains(' '))
        Text(f.$2, maxLines: 2, overflow: TextOverflow.ellipsis, style: AppText.ts(color: on, height: 1.2))
      else
        FittedBox(fit: BoxFit.scaleDown, alignment: AlignmentDirectional.centerStart, child: Text(f.$2, maxLines: 1, style: AppText.ts(color: on))),
    ],
  );

  Widget _back(BuildContext context, Color on) {
    final w = widget;
    final facts = [for (final f in w.back) if (f.$2.isNotEmpty) f];
    if (w.code.isEmpty) {
      // Staff have no number to show at the gate: their details fill the card, two to a row.
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(w.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: AppText.t(color: on)),
          const SizedBox(height: 12),
          for (var i = 0; i < facts.length && i < 6; i += 2)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(child: _fact(facts[i], on)),
                  const SizedBox(width: 16),
                  Expanded(child: i + 1 < facts.length ? _fact(facts[i + 1], on) : const SizedBox.shrink()),
                ],
              ),
            ),
        ],
      );
    }
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: 124,
              height: 96,
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(color: AppColors.white, borderRadius: BorderRadius.circular(AppRadius.md)),
              child: Center(
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Text(w.code, textAlign: TextAlign.center, style: AppText.h2(color: AppColors.light.ink, tabular: true)),
                ),
              ),
            ),
            const SizedBox(height: 8),
            SizedBox(
              width: 124,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(w.codeTitle, maxLines: 1, overflow: TextOverflow.ellipsis, style: AppText.capB(color: on)),
                  Text('profile.show_at_gate'.tr, maxLines: 2, overflow: TextOverflow.ellipsis, style: AppText.tiny(color: on.withValues(alpha: .7))),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(width: 16),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              for (final (i, f) in facts.take(3).indexed) ...[
                if (i > 0) const SizedBox(height: 12),
                Text(f.$1, maxLines: 1, overflow: TextOverflow.ellipsis, style: AppText.tiny(color: on.withValues(alpha: .66))),
                const SizedBox(height: 2),
                Text(f.$2, maxLines: 2, overflow: TextOverflow.ellipsis, style: AppText.capB(color: on)),
              ],
            ],
          ),
        ),
      ],
    );
  }
}

/// The card's own size, scaled to the phone: a real card's proportions.
const _size = Size(350, 220);

/// Fine rings from one corner, as printed cards carry against copying.
class _Lines extends CustomPainter {
  const _Lines(this.color);

  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final pen = Paint()
      ..style = PaintingStyle.stroke
      ..color = color;
    for (var r = 40.0; r < size.width; r += 12) {
      canvas.drawCircle(Offset(size.width, 0), r, pen);
    }
  }

  @override
  bool shouldRepaint(_Lines old) => old.color != color;
}
