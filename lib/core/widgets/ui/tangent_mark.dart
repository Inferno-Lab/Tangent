import 'package:flutter/widgets.dart';
import 'package:tangent/core/widgets/ui/tangent_mark_path.dart';

/// Tangent's own mark, in one colour.
class TangentMark extends StatelessWidget {
  const TangentMark({required this.width, required this.color, super.key});

  final double width;
  final Color color;

  @override
  Widget build(BuildContext context) =>
      CustomPaint(size: Size(width, width * tangentMarkBox.height / tangentMarkBox.width), painter: _Mark(color));
}

class _Mark extends CustomPainter {
  const _Mark(this.color);

  final Color color;

  @override
  void paint(Canvas canvas, Size size) => canvas
    ..scale(size.width / tangentMarkBox.width)
    ..translate(-tangentMarkBox.left, -tangentMarkBox.top)
    ..drawPath(tangentMarkPath, Paint()..color = color);

  @override
  bool shouldRepaint(_Mark old) => old.color != color;
}
