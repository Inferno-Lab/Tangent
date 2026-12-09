import 'package:flutter/material.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';

/// Tab pages that are built on first visit and then kept alive.
///
/// An [IndexedStack] builds every page up front, so five tabs load five
/// screens of data and run five screens of animation at start. This builds a
/// page only when it is first shown, and mutes tickers on the hidden ones. The page a tab opens fades in as it settles up.
class LazyIndexedStack extends StatefulWidget {
  const LazyIndexedStack({required this.index, required this.children, super.key});

  final int index;
  final List<Widget> children;

  @override
  State<LazyIndexedStack> createState() => _LazyIndexedStackState();
}

class _LazyIndexedStackState extends State<LazyIndexedStack> with SingleTickerProviderStateMixin {
  late final Set<int> _visited = {widget.index};
  late final _c = AnimationController(vsync: this, duration: AppMotion.t3, value: 1);
  late final _fade = _c.drive(CurveTween(curve: kFade));
  late final _rise = _c.drive(Tween(begin: const Offset(0, .015), end: Offset.zero).chain(CurveTween(curve: kEase)));

  @override
  void didUpdateWidget(LazyIndexedStack old) {
    super.didUpdateWidget(old);
    _visited.add(widget.index);
    if (old.index != widget.index) _c.forward(from: 0);
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final pages = IndexedStack(
      index: widget.index,
      sizing: StackFit.expand,
      children: [
        for (var i = 0; i < widget.children.length; i++)
          if (_visited.contains(i))
            TickerMode(enabled: i == widget.index, child: widget.children[i])
          else
            const SizedBox.shrink(),
      ],
    );
    return FadeTransition(
      opacity: _fade,
      child: SlideTransition(position: context.reduceMotion ? const AlwaysStoppedAnimation(Offset.zero) : _rise, child: pages),
    );
  }
}
