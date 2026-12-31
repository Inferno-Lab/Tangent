import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/physics.dart';
import 'package:get/get.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/haptics.dart';
import 'package:tangent/core/widgets/glass.dart';

/// A short spring with a little settle, the same family as a flicked sheet.
const _lensSpring = SpringDescription(mass: 1, stiffness: 340, damping: 32);

/// Label colour on the ink selection pill. Paper in daylight, chalk at night.
Color _onInk(AppColors c) => c.dark ? c.chalk : c.paper;

class DockItem {
  const DockItem({required this.icon, required this.activeIcon, required this.label, this.badge = 0});

  final IconData icon;
  final IconData activeIcon;
  final String label;
  final int badge;
}

/// Floating dock. The bar is paper; the selected tab is an ink pill that slides.
class GlassDock extends StatefulWidget {
  const GlassDock({required this.items, required this.index, required this.onChanged, super.key});

  final List<DockItem> items;
  final int index;
  final ValueChanged<int> onChanged;

  @override
  State<GlassDock> createState() => _GlassDockState();
}

class _GlassDockState extends State<GlassDock> with SingleTickerProviderStateMixin {
  late final AnimationController _x = AnimationController.unbounded(
    vsync: this,
    value: widget.index.toDouble(),
  );

  @override
  void didUpdateWidget(GlassDock old) {
    super.didUpdateWidget(old);
    if (old.index != widget.index) _glide(widget.index);
  }

  @override
  void dispose() {
    _x.dispose();
    super.dispose();
  }

  void _glide(int index) {
    final target = index.toDouble();
    if (context.reduceMotion) {
      _x.value = target;
      return;
    }
    unawaited(_x.animateWith(SpringSimulation(_lensSpring, _x.value, target, _x.velocity)));
  }

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return AnimatedBuilder(
      animation: _x,
      builder: (context, _) {
        return SizedBox(
          height: 64,
          child: LayoutBuilder(
            builder: (context, box) {
              const pad = 6.0;
              final slot = (box.maxWidth - pad * 2) / widget.items.length;
              const pillH = 52.0;
              final pillW = slot - 4;
              final left = pad + _x.value * slot + (slot - pillW) / 2;
              return Glass(
                height: 64,
                radius: AppRadius.card,
                child: Stack(
                  children: [
                    Positioned(
                      left: left,
                      top: (64 - pillH) / 2,
                      width: pillW,
                      height: pillH,
                      child: IgnorePointer(
                        child: DecoratedBox(
                          // 6 inside the bar, so its corner runs level with the bar's.
                          decoration: BoxDecoration(color: c.ink, borderRadius: BorderRadius.circular(AppRadius.card - 6)),
                        ),
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: pad),
                      child: Row(
                        children: [
                          for (var i = 0; i < widget.items.length; i++)
                            Expanded(
                              child: _DockButton(
                                item: widget.items[i],
                                on: i == widget.index,
                                onTap: () {
                                  if (i == widget.index) return;
                                  Haptics.selection();
                                  widget.onChanged(i);
                                },
                              ),
                            ),
                        ],
                      ),
                    ),
                  ],
                ),
              );
            },
          ),
        );
      },
    );
  }
}

class _DockButton extends StatelessWidget {
  const _DockButton({required this.item, required this.on, required this.onTap});

  final DockItem item;
  final bool on;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final color = on ? _onInk(c) : c.ink3;
    return Semantics(
      button: true,
      selected: on,
      label: item.label.tr,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: onTap,
        child: SizedBox(
          height: 64,
          child: Stack(
            clipBehavior: Clip.none,
            alignment: Alignment.center,
            children: [
              Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Icon(on ? item.activeIcon : item.icon, size: 22, color: color),
                  const SizedBox(height: 2),
                  Text(
                    item.label.tr,
                    maxLines: 1,
                    overflow: TextOverflow.fade,
                    softWrap: false,
                    style: hueText(11, on ? 720 : 560, width: 106, height: 1, color: color),
                  ),
                ],
              ),
              if (item.badge > 0)
                // Pinned to the icon's top-right; sized by its digits, never by the tab.
                Align(
                  alignment: Alignment.topCenter,
                  child: Padding(
                    padding: const EdgeInsets.only(top: 10, left: 32),
                    child: _Badge(count: item.badge),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The person's own account, a button of its own beside the dock (and under the rail on a tablet): the bar's shape, a little
/// smaller, so it stands beside the tabs and not among them.
class GlassAccountButton extends StatelessWidget {
  const GlassAccountButton({required this.onTap, this.size = 56, this.named = true, super.key});

  final VoidCallback onTap;
  final double size;

  /// Named like the dock's tabs; the rail shows icons alone, and so does this under it.
  final bool named;

  @override
  Widget build(BuildContext context) {
    final color = context.app.ink3;
    return GlassPress(
      onTap: onTap,
      label: 'settings.account'.tr,
      child: Glass(
        width: size,
        height: size,
        radius: AppRadius.panel,
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(PhosphorIconsRegular.userCircle, size: named ? 22 : 24, color: color),
            if (named) ...[
              const SizedBox(height: 2),
              Text('settings.account'.tr, maxLines: 1, softWrap: false, overflow: TextOverflow.fade, style: hueText(11, 560, width: 106, height: 1, color: color)),
            ],
          ],
        ),
      ),
    );
  }
}

/// Vertical glass rail used from 840px wide (tablet).
class GlassRail extends StatefulWidget {
  const GlassRail({required this.items, required this.index, required this.onChanged, super.key});

  final List<DockItem> items;
  final int index;
  final ValueChanged<int> onChanged;

  @override
  State<GlassRail> createState() => _GlassRailState();
}

class _GlassRailState extends State<GlassRail> with SingleTickerProviderStateMixin {
  late final AnimationController _y = AnimationController.unbounded(
    vsync: this,
    value: widget.index.toDouble(),
  );

  @override
  void didUpdateWidget(GlassRail old) {
    super.didUpdateWidget(old);
    if (old.index != widget.index) _glide(widget.index);
  }

  @override
  void dispose() {
    _y.dispose();
    super.dispose();
  }

  void _glide(int index) {
    final target = index.toDouble();
    if (context.reduceMotion) {
      _y.value = target;
      return;
    }
    unawaited(_y.animateWith(SpringSimulation(_lensSpring, _y.value, target, _y.velocity)));
  }

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    const slot = 76.0;
    final height = slot * widget.items.length + 20;
    return AnimatedBuilder(
      animation: _y,
      builder: (context, _) {
        const pill = 60.0;
        final top = 10 + _y.value * slot + (slot - pill) / 2;
        return SizedBox(
          width: 76,
          height: height,
          child: Glass(
            width: 76,
            height: height,
            radius: AppRadius.sheet,
            child: Stack(
              children: [
                Positioned(
                  left: (76 - pill) / 2,
                  top: top,
                  width: pill,
                  height: pill,
                  child: IgnorePointer(
                    child: DecoratedBox(
                      decoration: BoxDecoration(color: c.ink, borderRadius: BorderRadius.circular(AppRadius.panel)),
                    ),
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 10),
                  child: Column(
                    children: [
                      for (var i = 0; i < widget.items.length; i++)
                        Semantics(
                          button: true,
                          selected: i == widget.index,
                          label: widget.items[i].label.tr,
                          child: GestureDetector(
                            behavior: HitTestBehavior.opaque,
                            onTap: () {
                              if (i == widget.index) return;
                              Haptics.selection();
                              widget.onChanged(i);
                            },
                            child: SizedBox(
                              width: 76,
                              height: slot,
                              child: Icon(
                                i == widget.index ? widget.items[i].activeIcon : widget.items[i].icon,
                                size: 24,
                                color: i == widget.index ? _onInk(c) : c.ink3,
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

/// Round count pill: a circle for one digit, a short pill beyond that.
class _Badge extends StatelessWidget {
  const _Badge({required this.count});

  final int count;

  @override
  Widget build(BuildContext context) {
    final text = count > 99 ? '99+' : '$count';
    return DecoratedBox(
      decoration: BoxDecoration(
        color: AppColors.bad,
        borderRadius: BorderRadius.circular(AppRadius.xs),
        border: Border.all(color: context.app.paper, width: 1.5),
      ),
      child: SizedBox(
        height: 16,
        width: text.length == 1 ? 16 : null,
        child: Center(
          widthFactor: text.length == 1 ? null : 1,
          child: Padding(
            padding: EdgeInsets.symmetric(horizontal: text.length == 1 ? 0 : 4),
            child: Text(text, style: AppText.tiny(color: AppColors.white, tabular: true)),
          ),
        ),
      ),
    );
  }
}
