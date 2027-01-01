import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/glass.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui/motion.dart';
import 'package:tangent/core/widgets/ui/controls.dart' show FloatingBar;
import 'package:phosphor_flutter/phosphor_flutter.dart';

/// Space a tab page leaves at its foot: the dock has its own strip below the page.
const kDockClearance = 24.0;

/// Phone page: the title and content on the chalk ground, floating controls at the top and an optional action bar at the
/// bottom (the old Chalk & Glass frame, with Tangent Hue's parts inside).
class PageFrame extends StatelessWidget {
  const PageFrame({
    required this.children,
    this.leading,
    this.actions = const [],
    this.bottomBar,
    this.bottomBarHeight = 64,
    this.edgeBar = false,
    this.background,
    this.onRefresh,
    this.dockPage = false,
    this.underlay,
    this.topPadding,
    this.padContent = true,
    this.controller,
    this.formKey,
    super.key,
  });

  final List<Widget> children;
  final Widget? leading;
  final List<Widget> actions;
  final Widget? bottomBar;
  final double bottomBarHeight;

  /// The bar is the board's action bar (design/hue/src/RollCall.html): flush with the bottom edge, full width, drawing
  /// its own background and the safe area under it, instead of a pill floating above the page.
  final bool edgeBar;
  final Color? background;
  final Future<void> Function()? onRefresh;

  /// Leaves room for the shell's dock instead of a bottom bar.
  final bool dockPage;

  /// Full-bleed art behind the top controls (pigment hero, ribbon, map).
  final Widget? underlay;

  /// Overrides where content starts (default: below the top controls).
  final double? topPadding;
  final bool padContent;

  final ScrollController? controller;

  /// Makes the page a form: its fields' validators show under them, checked with `formKey.currentState?.validate() ?? true`.
  final GlobalKey<FormState>? formKey;

  @override
  Widget build(BuildContext context) {
    final inset = MediaQuery.paddingOf(context);
    final keyboard = MediaQuery.viewInsetsOf(context).bottom;
    final top = inset.top + 8;
    // The dock has its own strip under the tab pages, so a page's bottom bar sits on the page's own foot like any other.
    const barLift = 0.0;
    // With the keyboard up the page ends above the keyboard and the bar riding on it (below).
    final bottomSpace = keyboard > 0
        ? 16.0
        : bottomBar != null && edgeBar
        ? bottomBarHeight + 24 + inset.bottom
        : bottomBar != null
        ? bottomBarHeight + 48 + barLift + inset.bottom
        : dockPage
        ? kDockClearance + inset.bottom
        : 32 + inset.bottom;
    // A screen that is also a dock tab (Homework, Notices…) shows Back only where it was opened over another: on its tab the
    // shell is the first route and Back has nowhere to go.
    final leading = switch (this.leading) {
      BackGlass(onTap: null) when !(ModalRoute.of(context)?.canPop ?? false) => null,
      final l => l,
    };
    final hasTopRow = leading != null || actions.isNotEmpty;
    // On tablets the reading column stays phone-like and centred.
    final side = padContent ? math.max<double>(20, (MediaQuery.sizeOf(context).width - 720) / 2) : 0.0;
    final c = context.app;
    final contentTop = topPadding ?? (hasTopRow ? top + 58 : top + 8);
    // The page's title stays where it is and the page scrolls beneath it (not over art, which has no title row).
    final title = underlay == null && children.isNotEmpty && _isTitle(children.first) ? children.first : null;
    final list = ListView(
      controller: controller,
      physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
      padding: EdgeInsets.fromLTRB(side, title == null ? contentTop : 8, side, bottomSpace),
      children: [
        if (underlay == null) const OfflineCapsule(),
        ...title == null ? children : children.skip(1),
      ],
    );
    final page = title == null
        ? list
        : Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(padding: EdgeInsets.fromLTRB(side, contentTop, side, 8), child: title),
              Expanded(child: list),
            ],
          );
    // The scrolling area stops at the keyboard: a field that takes focus is scrolled into the part that can be seen. (Ending
    // it under the keyboard left the field counted as visible while the keyboard covered it.)
    // A bottom bar rides on the keyboard, so the area also stops above the bar: a field scrolled to its end is never under it.
    final shown = Padding(padding: EdgeInsets.only(bottom: keyboard > 0 && bottomBar != null ? keyboard + bottomBarHeight + 12 : keyboard), child: page);
    final body = formKey == null ? shown : Form(key: formKey, child: shown);
    return Scaffold(
      backgroundColor: background ?? c.chalk,
      resizeToAvoidBottomInset: false,
      // Art at the top edge (a hero from y 0) shows under the clock until the list moves it away.
      body: StatusCover(
        color: background ?? c.chalk,
        art: topPadding == 0 || underlay != null,
        child: Stack(
        children: [
          if (onRefresh == null)
            Positioned.fill(child: body)
          else
            Positioned.fill(
              child: PullToRefresh(onRefresh: onRefresh!, top: top + 10, child: body),
            ),
          if (hasTopRow)
            Positioned(
              left: 16,
              right: 16,
              top: top,
              child: Row(
                children: [
                  ?leading,
                  // The actions take what the back button leaves; one wrapped in Flexible (a long name) shrinks to fit.
                  Expanded(
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.end,
                      children: [
                        for (var i = 0; i < actions.length; i++) ...[
                          if (i > 0) const SizedBox(width: 10),
                          actions[i],
                        ],
                      ],
                    ),
                  ),
                ],
              ),
            ),
          if (bottomBar != null && edgeBar)
            Positioned(left: 0, right: 0, bottom: keyboard, child: bottomBar!)
          else if (bottomBar != null)
            Positioned(
              left: 16,
              right: 16,
              // Rides above the keyboard when the bar holds a text field.
              bottom: keyboard > 0 ? keyboard + 12 : 28 + barLift + inset.bottom,
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 520),
                  child: FloatingBar(child: bottomBar!),
                ),
              ),
            ),
        ],
      ),
      ),
    );
  }
}

/// A page's title as screens write it: [PageTitle] alone, in a [Rise], or beside its buttons in a [Row].
bool _isTitle(Widget w) =>
    w is PageTitle ||
    (w is Rise && _isTitle(w.child)) ||
    (w is Row && w.children.any((c) => c is PageTitle || (c is Flexible && c.child is PageTitle)));

/// Glass back button; pops the current route.
class BackGlass extends StatelessWidget {
  const BackGlass({this.close = false, this.onTap, this.color, super.key});

  final bool close;
  final VoidCallback? onTap;
  final Color? color;

  @override
  Widget build(BuildContext context) => GlassIconButton(
    icon: close ? PhosphorIconsRegular.x : PhosphorIconsRegular.caretLeft,
    label: close ? 'common.close'.tr : 'common.back'.tr,
    color: color,
    onTap: onTap ?? () => Get.back<void>(),
  );
}

/// Large page title with an optional line beneath.
class PageTitle extends StatelessWidget {
  const PageTitle(this.title, {this.subtitle, this.waiting = false, this.small = false, super.key});

  final String title;
  final String? subtitle;

  /// The line under the title is still loading: a bar keeps its room (that of the [subtitle] most likely to come, where it takes
  /// more than one line), so the page does not move down when it comes.
  final bool waiting;
  final bool small;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(title.tr, style: small ? context.type.h2 : context.type.h1),
      if (waiting || subtitle != null)
        Padding(
          padding: const EdgeInsets.only(top: 8),
          child: waiting
              ? Sweep(
                  child: Stack(
                    children: [
                      if (subtitle != null)
                        Visibility(visible: false, maintainSize: true, maintainAnimation: true, maintainState: true, child: Text(subtitle!.tr, style: context.type.s)),
                      SkeletonText(context.type.s, .5),
                    ],
                  ),
                )
              : Text(subtitle!.tr, style: context.type.s),
        ),
    ],
  );
}

/// Section header: a label on the left (Hue `.lbl`), an optional link on the right.
class SectionLabel extends StatelessWidget {
  const SectionLabel(this.text, {this.action, this.onAction, this.top = 24, super.key});

  final String text;
  final String? action;
  final VoidCallback? onAction;
  final double top;

  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.only(top: top, bottom: 12),
    child: Row(
      children: [
        Expanded(
          child: Text(
            text.tr,
            style: context.type.capB.copyWith(color: context.app.ink2),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
        ),
        if (action != null)
          GestureDetector(
            onTap: onAction,
            behavior: HitTestBehavior.opaque,
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Text(
                action!.tr,
                style: context.type.capB.copyWith(color: context.app.mariText),
              ),
            ),
          ),
      ],
    ),
  );
}

/// Flutter's pull-to-refresh logic with our own indicator: a whole circle parked in the empty middle of
/// the top control row, so it never lands on lectures or cards and is never clipped mid-pull.
/// Art that fills the screen's top edge: the clock and battery over it are light where the art's own text ([ink]) is, whatever
/// the theme. The app sets them by the theme alone, so they were dark on the dark sign-in header and could not be read.
class BarsOver extends StatelessWidget {
  const BarsOver({required this.ink, required this.child, super.key});

  final Color ink;
  final Widget child;

  @override
  Widget build(BuildContext context) => AnnotatedRegion<SystemUiOverlayStyle>(
    value: (ThemeData.estimateBrightnessForColor(ink) == Brightness.light ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark)
        .copyWith(statusBarColor: Colors.transparent),
    child: child,
  );
}

/// Keeps the status bar clear: a solid strip of the page's colour, exactly the status bar's height, over the clock and battery,
/// so nothing scrolls under them. With [art] the screen's art fills the top edge at rest, and the strip fades in as the list
/// moves it away. Every screen that draws its own frame wraps its body in one (`test/design_rules_test.dart`).
class StatusCover extends StatefulWidget {
  const StatusCover({required this.child, this.color, this.art = false, super.key});

  final Widget child;
  final Color? color;
  final bool art;

  @override
  State<StatusCover> createState() => _StatusCoverState();
}

class _StatusCoverState extends State<StatusCover> {
  var _shown = 0.0;

  bool _scrolled(ScrollNotification n) {
    if (!widget.art || n.depth != 0 || n.metrics.axis != Axis.vertical) return false;
    final top = MediaQuery.paddingOf(context).top;
    final shown = top <= 0 ? 0.0 : (n.metrics.extentBefore / top).clamp(0.0, 1.0);
    if (shown != _shown) setState(() => _shown = shown);
    return false;
  }

  @override
  Widget build(BuildContext context) {
    final top = MediaQuery.paddingOf(context).top;
    final shown = widget.art ? _shown : 1.0;
    return NotificationListener<ScrollNotification>(
      onNotification: _scrolled,
      child: Stack(
        children: [
          Positioned.fill(child: widget.child),
          if (top > 0 && shown > 0)
            Positioned(
              left: 0,
              right: 0,
              top: 0,
              height: top,
              child: IgnorePointer(
                // Once the page's colour is over the art, the clock goes back to the theme's.
                child: switch (ColoredBox(color: (widget.color ?? context.app.chalk).withValues(alpha: shown))) {
                  final strip when shown > .5 => BarsOver(ink: context.app.ink, child: strip),
                  final strip => strip,
                },
              ),
            ),
        ],
      ),
    );
  }
}

class PullToRefresh extends StatefulWidget {
  const PullToRefresh({required this.onRefresh, required this.top, required this.child, super.key});

  final Future<void> Function() onRefresh;
  final double top;
  final Widget child;

  @override
  State<PullToRefresh> createState() => PullToRefreshState();
}

class PullToRefreshState extends State<PullToRefresh> {
  RefreshIndicatorStatus? _status;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final busy = _status == RefreshIndicatorStatus.refresh || _status == RefreshIndicatorStatus.snap;
    // Only when releasing will refresh. Flutter reports `drag` for any scroll that starts at the top edge
    // (dragging up on a short page, a touch that wobbles), so showing the circle then made it flicker up
    // at random.
    final visible = busy || _status == RefreshIndicatorStatus.armed;
    return Stack(
      children: [
        RefreshIndicator.noSpinner(
          onRefresh: widget.onRefresh,
          onStatusChange: (s) => setState(() => _status = s),
          child: widget.child,
        ),
        Positioned(
          top: widget.top,
          left: 0,
          right: 0,
          child: IgnorePointer(
            child: Center(
              child: AnimatedScale(
                scale: visible ? 1 : .7,
                duration: AppMotion.t2,
                curve: kEase,
                child: AnimatedOpacity(
                  opacity: visible ? 1 : 0,
                  duration: AppMotion.t2,
                  child: Container(
                    width: 40,
                    height: 40,
                    decoration: BoxDecoration(
                      color: c.paper,
                      shape: BoxShape.circle,
                      border: Border.all(color: c.line2),
                      boxShadow: [BoxShadow(color: c.shadow, blurRadius: 12, offset: const Offset(0, 4))],
                    ),
                    child: busy
                        ? Padding(
                            padding: const EdgeInsets.all(10),
                            child: CircularProgressIndicator(strokeWidth: 2.4, color: c.ink),
                          )
                        : Icon(PhosphorIconsBold.arrowClockwise, size: 18, color: c.ink),
                  ),
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}
