import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/utils/schedule.dart';

/// A stop on the painted map. With [children] its pin carries how many get on or off there (the driver's map).
class MapStop {
  const MapStop({required this.name, this.time = '', this.reached = false, this.mine = false, this.children});

  final String name;
  final String time;
  final bool reached;
  final bool mine;
  final int? children;
}

/// The painted map of a bus route: its stops in order along one drawn road, light in every look. A drawing, not a street
/// map: a stop's real place is known only where the school has a maps connection. Drawn at 390 wide, it scales to its box.
class RouteMap extends StatelessWidget {
  const RouteMap({required this.label, required this.stops, this.progress = 0, this.bus, super.key});

  final String label;
  final List<MapStop> stops;
  final double progress;

  /// The bus, 64px square, drawn [progress] of the way along.
  final Widget? bus;

  static Path routePath() => Path()
    ..moveTo(70, 60)
    ..cubicTo(80, 160, 120, 250, 200, 300)
    // SVG "S 300 340, 330 400": first control mirrors (120,250) about (200,300).
    ..cubicTo(280, 350, 300, 340, 330, 400);

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) {
      final scale = box.maxWidth / 390;
      final metric = routePath().computeMetrics().first;
      final at = metric.getTangentForOffset(metric.length * progress.clamp(0.0, 1.0))!.position * scale;
      return Semantics(
        label: label,
        image: true,
        child: ClipRect(
          child: Stack(
            children: [
              Positioned.fill(child: CustomPaint(painter: _MapPainter(stops: stops, progress: progress, scale: scale))),
              if (bus != null) Positioned(left: at.dx - 32, top: at.dy - 32, child: bus!),
            ],
          ),
        ),
      );
    },
  );
}

class _MapPainter extends CustomPainter {
  _MapPainter({required this.stops, required this.progress, required this.scale});

  final List<MapStop> stops;
  final double progress;
  final double scale;

  /// How far along the route each stop is: by its time, or evenly where a stop has no time yet.
  static List<double> _along(List<MapStop> stops) {
    // Pins with a count are wide: two stops a minute apart would hide each other, so they are spread evenly.
    if (stops.any((s) => s.children != null)) return [for (var i = 0; i < stops.length; i++) i / math.max(1, stops.length - 1)];
    final at = [
      for (final s in stops)
        if (RegExp(r'^\d{1,2}:\d{2}$').hasMatch(s.time)) minutesOf(s.time),
    ];
    final span = at.isEmpty ? 0 : at.last - at.first;
    return [
      for (var i = 0; i < stops.length; i++)
        at.length == stops.length && span > 0 ? ((at[i] - at.first) / span).clamp(0, 1) : i / math.max(1, stops.length - 1),
    ];
  }

  @override
  void paint(Canvas canvas, Size size) {
    canvas
      ..drawRect(Offset.zero & size, Paint()..color = AppColors.light.chalk)
      ..save()
      ..scale(scale);
    Paint road(Color color, double width) => Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = width;
    final paper = AppColors.light.paper;
    canvas
      ..drawPath(
        Path()
          ..moveTo(-10, 120)
          ..cubicTo(80, 140, 160, 90, 400, 110),
        road(paper, 18),
      )
      ..drawPath(
        Path()
          ..moveTo(60, -10)
          ..cubicTo(80, 160, 40, 300, 90, 480),
        road(paper, 14),
      )
      ..drawPath(
        Path()
          ..moveTo(-10, 330)
          ..cubicTo(120, 300, 260, 360, 400, 320),
        road(paper, 22),
      )
      ..drawPath(
        Path()
          ..moveTo(250, -10)
          ..cubicTo(230, 120, 300, 240, 280, 480),
        road(paper, 12),
      )
      ..drawRect(const Rect.fromLTWH(150, 180, 70, 60), Paint()..color = Color.lerp(AppColors.ok, AppColors.light.chalk, .85)!)
      ..drawRect(const Rect.fromLTWH(300, 380, 60, 50), Paint()..color = Color.lerp(AppColors.ok, AppColors.light.chalk, .85)!)
      ..drawPath(
        Path()
          ..moveTo(-10, 410)
          ..cubicTo(60, 400, 120, 440, 180, 430),
        road(Color.lerp(AppColors.subject('maths').fill, AppColors.light.paper, .75)!, 16),
      );

    final ink = AppColors.light.ink;
    final path = RouteMap.routePath();
    final metric = path.computeMetrics().first;
    final done = progress.clamp(0.0, 1.0);
    canvas
      ..drawPath(path, road(ink, 5)..strokeCap = StrokeCap.round)
      ..drawPath(metric.extractPath(0, metric.length * done), road(AppColors.mari, 5)..strokeCap = StrokeCap.round);

    if (stops.isNotEmpty) {
      final along = _along(stops);
      final next = stops.indexWhere((s) => !s.reached);
      for (var i = 0; i < stops.length; i++) {
        final at = metric.getTangentForOffset(metric.length * along[i])!.position;
        final last = i == stops.length - 1;
        if (stops[i].children case final int n) {
          _counted(canvas, at, stops[i].name, n);
          continue;
        }
        if (stops[i].mine) {
          canvas
            ..drawCircle(at, 9, Paint()..color = AppColors.mari)
            ..drawCircle(at, 9, road(ink, 3));
        } else if (stops[i].reached) {
          canvas.drawCircle(at, 7, Paint()..color = ink);
        } else {
          canvas
            ..drawCircle(at, 7, Paint()..color = paper)
            ..drawCircle(at, 7, road(ink, i == next ? 3 : 2));
        }
        if (i == 0 || last) {
          final label = TextPainter(
            text: TextSpan(
              text: stops[i].name,
              style: AppText.tiny(color: AppColors.light.ink2),
            ),
            textDirection: TextDirection.ltr,
          )..layout();
          // First label sits down-right of its stop (up-right ran under the top pill), last label below-left.
          final o = i == 0 ? at + const Offset(14, 22) : at + Offset(-48, 25 - label.height * .8);
          label.paint(canvas, o);
        }
      }
    }
    canvas.restore();
  }

  /// A stop's pin with its number of children, and its name on the side the road leaves free.
  void _counted(Canvas canvas, Offset at, String name, int n) {
    TextPainter text(String t, TextStyle style, double width) =>
        TextPainter(text: TextSpan(text: t, style: style), textDirection: TextDirection.ltr, textScaler: TextScaler.linear(1 / scale))..layout(maxWidth: width);
    canvas.drawCircle(at, 16, Paint()..color = n == 0 ? AppColors.light.paper : AppColors.light.ink);
    if (n == 0) canvas.drawCircle(at, 16, Paint()..color = AppColors.light.ink..style = PaintingStyle.stroke..strokeWidth = 2);
    final count = text('$n', AppText.chip(color: n == 0 ? AppColors.light.ink : AppColors.light.paper, height: 1), 40);
    count.paint(canvas, at - Offset(count.width / 2, count.height / 2));
    final right = at.dx < 195;
    final label = text(name, AppText.chip(color: AppColors.light.ink), (right ? 390 - at.dx : at.dx) - 34);
    label.paint(canvas, right ? at + Offset(24, -label.height + 6) : at + Offset(-24 - label.width, -6));
  }

  @override
  bool shouldRepaint(_MapPainter old) => old.stops != stops || old.progress != progress || old.scale != scale;
}
