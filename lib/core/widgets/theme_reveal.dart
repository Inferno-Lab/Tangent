import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:tangent/core/theme/tokens.dart';

/// A change of theme opens as a circle from where it was pressed, as in the admin (`theme.ts`): dark spreads over the page, light
/// comes back as the dark folds into the press. The new theme is whole from its first frame; a picture of the old one lies over it.
class ThemeReveal extends StatefulWidget {
  const ThemeReveal({required this.data, required this.still, required this.child, super.key});

  final ThemeData data;

  /// Reduce motion: the theme changes in one frame.
  final bool still;
  final Widget child;

  @override
  State<ThemeReveal> createState() => _ThemeRevealState();
}

class _ThemeRevealState extends State<ThemeReveal> with SingleTickerProviderStateMixin {
  late final AnimationController _open;
  final _page = GlobalKey();
  ui.Image? _old;
  Offset? _press;

  @override
  void initState() {
    super.initState();
    // Made here, not at its first use: where the theme never changed, that would be as the widget goes, which is too late.
    _open = AnimationController(vsync: this, duration: AppMotion.reveal)
      ..addStatusListener((s) {
        if (s.isCompleted) setState(_clear);
      });
  }

  @override
  void didUpdateWidget(ThemeReveal old) {
    super.didUpdateWidget(old);
    if (old.data.brightness == widget.data.brightness) return;
    _clear();
    final page = _page.currentContext?.findRenderObject();
    if (widget.still || page is! RenderRepaintBoundary) return;
    try {
      _old = page.toImageSync(pixelRatio: View.of(context).devicePixelRatio);
    } on Object {
      return; // Nothing drawn yet to take a picture of: the colours blend instead.
    }
    _open.value = 0;
    // The frame that redraws every widget is the slow one: the circle starts after it, so none of it is skipped.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && _old != null) _open.forward();
    });
  }

  void _clear() {
    _old?.dispose();
    _old = null;
  }

  @override
  void dispose() {
    _clear();
    _open.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Stack(
    fit: StackFit.expand,
    children: [
      Listener(
        behavior: HitTestBehavior.translucent,
        onPointerDown: (e) => _press = e.position,
        child: RepaintBoundary(
          key: _page,
          child: AnimatedTheme(
            data: widget.data,
            duration: widget.still || _old != null ? Duration.zero : AppMotion.t3,
            curve: kEase,
            child: widget.child,
          ),
        ),
      ),
      if (_old != null)
        IgnorePointer(
          child: CustomPaint(painter: _OldTheme(_old!, _open, _press, dark: widget.data.brightness == Brightness.dark)),
        ),
    ],
  );
}

/// The old theme's picture, with the new one showing through a growing hole ([dark]) or around a closing circle.
class _OldTheme extends CustomPainter {
  _OldTheme(this.picture, this.open, this.press, {required this.dark}) : super(repaint: open);

  final ui.Image picture;
  final Animation<double> open;
  final Offset? press;
  final bool dark;

  @override
  void paint(Canvas canvas, Size size) {
    final at = press ?? size.topCenter(Offset.zero);
    final far = Offset(math.max(at.dx, size.width - at.dx), math.max(at.dy, size.height - at.dy)).distance;
    final t = kFade.transform(open.value);
    final page = Offset.zero & size;
    final circle = Rect.fromCircle(center: at, radius: far * (dark ? t : 1 - t));
    canvas
      ..clipPath(dark ? (Path()..fillType = PathFillType.evenOdd..addRect(page)..addOval(circle)) : (Path()..addOval(circle)))
      ..drawImageRect(picture, Offset.zero & Size(picture.width.toDouble(), picture.height.toDouble()), page, Paint());
  }

  @override
  bool shouldRepaint(_OldTheme old) => old.picture != picture;
}
