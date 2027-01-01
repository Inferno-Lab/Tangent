import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/page.dart' show SectionLabel;
import 'package:tangent/core/widgets/ui.dart';

/// What a page shows while it loads: an outline of its own content, in its own order, each part in the room of what comes in its
/// place. A page passes its own to `ViewStateView(skeleton:)`; `test/loading_*_test.dart` holds every page to it.
///
/// Build it from the page's own layout: its gaps, its `EduCard`s and its fixed words as they are, and a bar ([SkeletonText],
/// [SkeletonBox]) for what is not known yet. Never a guess in words or numbers ("0 students"). It is there at once: a `Rise` in
/// it stands still.
class Skeleton extends StatelessWidget {
  const Skeleton(this.children, {super.key});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Semantics(
    label: 'common.loading'.tr,
    child: ExcludeSemantics(
      child: IgnorePointer(
        child: InPlace(
          arriving: () => true,
          child: Sweep(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children)),
        ),
      ),
    ),
  );
}

/// What held a place and what comes into it, fading over each other where they stand, from the top. Each [child] has its own key.
class CrossFade extends StatelessWidget {
  const CrossFade({required this.child, super.key});

  final Widget child;

  @override
  Widget build(BuildContext context) => AnimatedSwitcher(
    duration: context.reduceMotion ? Duration.zero : AppMotion.t2,
    switchInCurve: kFade,
    // The placeholder leaves once what replaces it is half there: both half gone at once, every card blinked.
    switchOutCurve: const Interval(0, .6, curve: kFade),
    layoutBuilder: (now, before) => Stack(alignment: AlignmentDirectional.topStart, fit: StackFit.passthrough, children: [...before, ?now]),
    child: child,
  );
}

/// A line of text to come: a bar in exactly the room a line of [style] takes, whatever the person's text size. [width] is a share
/// of the space there is (up to 1), or pixels.
class SkeletonText extends StatelessWidget {
  const SkeletonText(this.style, this.width, {this.align = AlignmentDirectional.centerStart, this.color, super.key});

  final TextStyle style;
  final double width;
  final AlignmentDirectional align;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final bar = SkeletonBox(width: width > 1 ? width : null, height: MediaQuery.textScalerOf(context).scale(style.fontSize!) * .7, color: color);
    return Stack(
      alignment: align,
      children: [
        // An empty line of the same style keeps the room.
        Text(' ', style: style, maxLines: 1),
        if (width > 1) bar else FractionallySizedBox(widthFactor: width, child: bar),
      ],
    );
  }
}

/// A section's label to come, in `SectionLabel`'s room, with its link where it has one. Where the label's words are fixed, use the
/// label itself.
class SkeletonLabel extends StatelessWidget {
  const SkeletonLabel({this.top = 24, this.width = 96, this.action, super.key});

  final double top;
  final double width;
  final String? action;

  @override
  Widget build(BuildContext context) {
    final bar = SkeletonText(AppText.capB(), width);
    // The label with no words of its own keeps the link's room.
    return action == null
        ? Padding(padding: EdgeInsets.only(top: top, bottom: 12), child: bar)
        : Stack(
            alignment: AlignmentDirectional.centerStart,
            children: [
              SectionLabel('', top: top, action: action),
              Padding(padding: EdgeInsets.only(top: top, bottom: 12), child: bar),
            ],
          );
  }
}

/// A row to come: what leads it, its [lines] of text (the styles they will have) and what ends it. [i], its place in the list,
/// tells its bars from its neighbours': some titles are long and some are short.
class SkeletonRow extends StatelessWidget {
  const SkeletonRow(
    this.lines, {
    this.i = 0,
    this.lead,
    this.end,
    this.gap = 0,
    this.padding = const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
    this.align = CrossAxisAlignment.center,
    super.key,
  });

  final List<TextStyle> lines;
  final int i;
  final Widget? lead;
  final Widget? end;

  /// Between its lines.
  final double gap;
  final EdgeInsetsGeometry padding;
  final CrossAxisAlignment align;

  static const _widths = [.74, .56, .66, .48, .62];

  @override
  Widget build(BuildContext context) => Padding(
    padding: padding,
    child: Row(
      crossAxisAlignment: align,
      children: [
        if (lead != null) ...[lead!, const SizedBox(width: 12)],
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              for (final (n, style) in lines.indexed) ...[
                if (n > 0 && gap > 0) SizedBox(height: gap),
                SkeletonText(style, _widths[(i + n * 2) % _widths.length] * (n == 0 ? 1 : .8)),
              ],
            ],
          ),
        ),
        if (end != null) ...[const SizedBox(width: 12), end!],
      ],
    ),
  );
}

/// A list to come in one card: [count] rows with a hairline between them, as most lists are drawn.
class SkeletonRows extends StatelessWidget {
  const SkeletonRows(this.count, this.row, {this.indent = 0, super.key});

  final int count;
  final Widget Function(int i) row;
  final double indent;

  @override
  Widget build(BuildContext context) => EduCard(
    child: Column(
      children: [
        for (var i = 0; i < count; i++) ...[if (i > 0) Hr(indent: indent), row(i)],
      ],
    ),
  );
}

/// Cards to come under each other, [count] of them, each with what [inside] gives it.
class SkeletonCards extends StatelessWidget {
  const SkeletonCards(this.count, this.inside, {this.gap = 10, this.padding = const EdgeInsets.all(16), super.key});

  final int count;
  final List<Widget> Function(int i) inside;
  final double gap;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      for (var i = 0; i < count; i++)
        Padding(
          padding: EdgeInsets.only(bottom: gap),
          child: EduCard(padding: padding, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: inside(i))),
        ),
    ],
  );
}

/// A row of chips to come, as wide as given.
class SkeletonChips extends StatelessWidget {
  const SkeletonChips(this.widths, {this.height = 36, this.gap = 8, super.key});

  final List<double> widths;
  final double height;
  final double gap;

  @override
  Widget build(BuildContext context) => Wrap(
    spacing: gap,
    runSpacing: gap,
    children: [for (final w in widths) SkeletonBox(width: w, height: height, radius: height / 2)],
  );
}

/// A row that runs past the page's edge and scrolls once it is there: a day's lessons, subjects, people.
class SkeletonShelf extends StatelessWidget {
  const SkeletonShelf(this.children, {this.gap = 8, super.key});

  final List<Widget> children;
  final double gap;

  @override
  Widget build(BuildContext context) => SingleChildScrollView(
    scrollDirection: Axis.horizontal,
    physics: const NeverScrollableScrollPhysics(),
    clipBehavior: Clip.none,
    child: Row(crossAxisAlignment: CrossAxisAlignment.start, spacing: gap, children: children),
  );
}

/// A coloured block or a picture to come (a lesson, an album, an event's banner), with the bars of its words on it: [color] where
/// the page always gives it the same one.
class SkeletonBlock extends StatelessWidget {
  const SkeletonBlock(
    this.children, {
    this.height,
    this.radius = const BorderRadius.all(Radius.circular(AppRadius.card)),
    this.padding = const EdgeInsets.all(16),
    this.align = MainAxisAlignment.start,
    this.color,
    super.key,
  });

  final List<Widget> children;
  final double? height;
  final BorderRadius radius;
  final EdgeInsetsGeometry padding;
  final MainAxisAlignment align;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final fill = color ?? context.app.line;
    final dark = ThemeData.estimateBrightnessForColor(fill) == Brightness.dark;
    return Container(
      height: height,
      padding: padding,
      decoration: BoxDecoration(color: fill, borderRadius: radius),
      child: _On(
        color: dark ? AppColors.white.withValues(alpha: .16) : AppColors.light.ink.withValues(alpha: .08),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisAlignment: align, children: children),
      ),
    );
  }
}

/// The colour of a bar on a coloured block, for every bar under it.
class _On extends InheritedWidget {
  const _On({required this.color, required super.child});

  final Color color;

  @override
  bool updateShouldNotify(_On old) => old.color != color;
}

/// One grey bar of a placeholder: a line of text, a tile, a button. The light of the [Sweep] above it passes over it.
class SkeletonBox extends StatelessWidget {
  const SkeletonBox({this.width, this.height = 14, this.radius = AppRadius.xs, this.color, super.key});

  /// A round one: a person's picture, a ring.
  const SkeletonBox.round(double size, {this.color, super.key}) : width = size, height = size, radius = size / 2;

  /// A small button's (`Btn(small: true)`), and a `Stamp`'s.
  const SkeletonBox.button([this.width]) : height = 40, radius = AppRadius.md, color = null;
  const SkeletonBox.stamp(this.width) : height = 24, radius = AppRadius.xs, color = null;

  final double? width;
  final double height;
  final double radius;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final fill = color ?? context.dependOnInheritedWidgetOfExactType<_On>()?.color ?? c.line;
    return SizedBox(
      width: width,
      height: height,
      child: CustomPaint(
        painter: _Bar(
          at: context,
          light: context.dependOnInheritedWidgetOfExactType<_Light>(),
          color: fill,
          glint: Color.lerp(fill, AppColors.white.withValues(alpha: fill.a), c.dark ? .1 : .6)!,
          radius: radius,
        ),
      ),
    );
  }
}

class _Bar extends CustomPainter {
  _Bar({required this.at, required this.light, required this.color, required this.glint, required this.radius}) : super(repaint: light?.clock);

  final BuildContext at;
  final _Light? light;
  final Color color;
  final Color glint;
  final double radius;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()..color = color;
    final light = this.light;
    final all = light?.over.findRenderObject();
    if (light != null && light.clock.isAnimating && all is RenderBox) {
      // One band of light crosses the whole outline, so each bar takes its own part of it.
      final me = (at.findRenderObject()! as RenderBox).localToGlobal(Offset.zero, ancestor: all);
      final t = kEase.transform(light.clock.value);
      // A see-through bar would be thinned twice: the paint's own opacity lies over the shader's colours.
      paint
        ..color = color.withValues(alpha: 1)
        ..shader = LinearGradient(
          begin: Alignment(-1.6 + 3.2 * t, -.3),
          end: Alignment(-.6 + 3.2 * t, .3),
          colors: [color, glint, color],
          stops: const [.3, .5, .7],
        ).createShader(-me & all.size);
    }
    canvas.drawRRect(RRect.fromRectAndRadius(Offset.zero & size, Radius.circular(radius)), paint);
  }

  @override
  bool shouldRepaint(_Bar old) => old.color != color || old.glint != glint || old.light != light || old.radius != radius;
}

/// What a [Sweep] tells the bars under it: its clock, and the box its light crosses.
class _Light extends InheritedWidget {
  const _Light({required this.clock, required this.over, required super.child});

  final AnimationController clock;
  final BuildContext over;

  @override
  bool updateShouldNotify(_Light old) => false;
}

/// The light that crosses every bar under it, one band for all of them; still under Reduce motion.
class Sweep extends StatefulWidget {
  const Sweep({required this.child, super.key});

  final Widget child;

  @override
  State<Sweep> createState() => _SweepState();
}

class _SweepState extends State<Sweep> with SingleTickerProviderStateMixin {
  // Created in initState so dispose never looks up ancestors on a dead element
  // (a late field first touched in dispose used to throw when Reduce motion skipped build).
  late final AnimationController _c;

  @override
  void initState() {
    super.initState();
    _c = AnimationController(vsync: this, duration: AppMotion.loop);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (context.reduceMotion) {
      _c.stop();
    } else if (!_c.isAnimating) {
      unawaited(_c.repeat());
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => _Light(clock: _c, over: context, child: widget.child);
}
