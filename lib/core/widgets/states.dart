import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/connectivity_service.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/view_state.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/glass.dart';
import 'package:tangent/core/widgets/skeleton.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';

export 'package:tangent/core/widgets/skeleton.dart';

/// A page's content as it stands: loading (its own [skeleton]), nothing yet, could not load, or there. Each takes the other's
/// place where it stood, from the top: what comes in a placeholder's place cross-fades with it and does not move.
class ViewStateView extends StatefulWidget {
  const ViewStateView({
    required this.state,
    required this.skeleton,
    required this.child,
    required this.onRetry,
    this.emptyTitle = 'empty.title',
    this.emptyBody = 'empty.body',
    this.emptyArt = EmptyArt.home,
    this.emptyActions = const [],
    this.errorKey,
    this.inset = EdgeInsets.zero,
    super.key,
  });

  final ViewState state;

  /// The outline of [child] while it loads: the same parts in the same places.
  final Skeleton skeleton;
  final Widget child;
  final VoidCallback onRetry;
  final String emptyTitle;
  final String emptyBody;
  final EmptyArt emptyArt;
  final List<EmptyAction> emptyActions;
  final String? errorKey;

  /// Around what it says when there is nothing or it failed, on a page whose picture fills the top edge and has no padding.
  final EdgeInsets inset;

  @override
  State<ViewStateView> createState() => _ViewStateViewState();
}

class _ViewStateViewState extends State<ViewStateView> {
  bool _arriving = false;

  @override
  void didUpdateWidget(ViewStateView old) {
    super.didUpdateWidget(old);
    if (old.state != ViewState.loading || widget.state == ViewState.loading) return;
    _arriving = true;
    WidgetsBinding.instance.addPostFrameCallback((_) => _arriving = false);
  }

  @override
  Widget build(BuildContext context) {
    return InPlace(
      arriving: () => _arriving,
      child: CrossFade(
        child: switch (widget.state) {
          ViewState.loading => KeyedSubtree(key: const ValueKey('loading'), child: widget.skeleton),
          ViewState.empty => Padding(
            key: const ValueKey('empty'),
            padding: widget.inset,
            child: EmptyState(title: widget.emptyTitle, body: widget.emptyBody, art: widget.emptyArt, actions: widget.emptyActions),
          ),
          ViewState.error => Padding(
            key: const ValueKey('error'),
            padding: widget.inset,
            child: ErrorState(messageKey: widget.errorKey, onRetry: widget.onRetry),
          ),
          ViewState.success => KeyedSubtree(key: const ValueKey('ok'), child: widget.child),
        },
      ),
    );
  }
}

/// A button under an empty state: the next thing the person can do.
class EmptyAction {
  const EmptyAction(this.label, {required this.onTap, this.icon, this.primary = false});

  final String label;
  final VoidCallback onTap;
  final IconData? icon;
  final bool primary;
}

/// What a screen shows while it has nothing yet: a scene without words, a title that says it is empty, one short line
/// and the next step where there is one.
class EmptyState extends StatelessWidget {
  const EmptyState({
    required this.title,
    required this.body,
    this.art = EmptyArt.home,
    this.actions = const [],
    super.key,
  });

  final String title;
  final String body;
  final EmptyArt art;
  final List<EmptyAction> actions;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 32),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 340),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              EmptyArtView(art),
              const SizedBox(height: 20),
              Text(title.tr, style: context.type.h2, textAlign: TextAlign.center),
              const SizedBox(height: 8),
              Text(body.tr, style: context.type.b.copyWith(color: c.ink2), textAlign: TextAlign.center),
              if (actions.isNotEmpty) ...[
                const SizedBox(height: 20),
                Wrap(
                  alignment: WrapAlignment.center,
                  spacing: 10,
                  runSpacing: 10,
                  children: [
                    for (final a in actions)
                      Btn(
                        a.label,
                        kind: a.primary ? BtnKind.primary : BtnKind.quiet,
                        icon: a.icon,
                        small: true,
                        onPressed: a.onTap,
                      ),
                  ],
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// What a screen shows when it could not load: in the middle of the space it has, a drawing that says why (the school's
/// server out of reach, the phone offline, or something else), what happened, and a way to try again.
class ErrorState extends StatelessWidget {
  const ErrorState({required this.onRetry, this.messageKey, super.key});

  final VoidCallback onRetry;
  final String? messageKey;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final key = messageKey ?? 'errors.generic';
    final offline = Get.isRegistered<ConnectivityService>() && !Get.find<ConnectivityService>().isOnline.value;
    final unreachable = key == 'errors.network';
    // The server said no (not your role, or switched off): the card says so, and a retry that cannot work is not offered.
    final refused = !offline && (key == 'errors.forbidden' || key == 'errors.unavailable');
    final (icon, title) = offline
        ? (PhosphorIconsRegular.wifiSlash, 'errors.offline_title')
        : refused
        ? (PhosphorIconsRegular.lockSimple, '${key}_title')
        : unreachable
        ? (PhosphorIconsRegular.cloudSlash, 'errors.unreachable_title')
        : (PhosphorIconsRegular.warningCircle, 'errors.didnt_load');
    // As tall as most of a phone's page, so it sits in the middle of the screen however little is above it.
    return ConstrainedBox(
      constraints: BoxConstraints(minHeight: MediaQuery.sizeOf(context).height * .55),
      child: Center(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              _Signal(icon: icon),
              const SizedBox(height: 20),
              Text(title.tr, textAlign: TextAlign.center, style: context.type.h2),
              const SizedBox(height: 8),
              Text((offline ? 'errors.offline_body' : key).tr, textAlign: TextAlign.center, style: context.type.b.copyWith(color: c.ink2)),
              if (!refused) ...[
                const SizedBox(height: 20),
                Btn('common.retry', icon: PhosphorIconsRegular.arrowClockwise, onPressed: onRetry),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// The could-not-load drawing: its icon on a soft disc, with the rings of a signal that did not arrive. Still, as every
/// picture on an empty or broken page is.
class _Signal extends StatelessWidget {
  const _Signal({required this.icon});

  final IconData icon;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return ExcludeSemantics(
      child: SizedBox.square(
        dimension: 148,
        child: Stack(
          alignment: Alignment.center,
          children: [
            for (final (size, alpha) in const [(148.0, .14), (116.0, .28)])
              Container(
                width: size,
                height: size,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  border: Border.all(color: c.badText.withValues(alpha: alpha), width: 2),
                ),
              ),
            Container(
              width: 84,
              height: 84,
              decoration: BoxDecoration(color: c.badSoft, shape: BoxShape.circle),
              child: Icon(icon, size: 38, color: c.badText),
            ),
          ],
        ),
      ),
    );
  }
}

/// Glass capsule shown under the top controls while offline.
class OfflineCapsule extends StatelessWidget {
  const OfflineCapsule({super.key});

  @override
  Widget build(BuildContext context) {
    if (!Get.isRegistered<ConnectivityService>()) return const SizedBox.shrink();
    return Obx(() {
      final net = Get.find<ConnectivityService>();
      if (net.isOnline.value) return const SizedBox.shrink();
      final since = net.lastSynced.value;
      return Padding(
        padding: const EdgeInsets.only(bottom: 16),
        child: Center(
          child: Glass(
            height: 44,
            padding: const EdgeInsets.symmetric(horizontal: 20),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(PhosphorIconsRegular.wifiSlash, size: 16, color: context.app.ink),
                const SizedBox(width: 8),
                Flexible(
                  child: Text(
                    since == null ? 'common.offline'.tr : 'common.offline_since'.trp({'time': TimeOfDay.fromDateTime(since).format(context)}),
                    style: AppText.capB(color: context.app.ink, height: 1),
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              ],
            ),
          ),
        ),
      );
    });
  }
}
