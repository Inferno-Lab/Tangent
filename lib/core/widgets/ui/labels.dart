import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:intl/intl.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/ui/controls.dart';

/// Short labels printed on notebook covers.
const subjectAbbr = {
  'maths': 'MA',
  'science': 'SCI',
  'english': 'EN',
  'hindi': 'HI',
  'social': 'SST',
  'computer': 'CS',
  'art': 'ART',
  'pe': 'PE',
  'music': 'MU',
};

/// A subject's name: the app's own words for the usual ones (translated), else the school's own name for it, else what the
/// server sent (some screens get the name itself).
String subjectName(String id) {
  final key = 'subject.$id';
  final words = key.tr;
  return words != key ? words : SchoolConfig.subjectNameOf(id) ?? id;
}

/// Uppercase tracked label ("THURSDAY · 15 OCTOBER").
class Overline extends StatelessWidget {
  const Overline(this.text, {this.color, super.key});

  final String text;
  final Color? color;

  @override
  Widget build(BuildContext context) => Text(
    text,
    style: context.type.capB.copyWith(color: color ?? context.app.ink2),
    maxLines: 1,
    overflow: TextOverflow.ellipsis,
  );
}

/// A status tag (Tangent Hue `.tag`): the status colour's soft fill with its ink, sentence case.
class Stamp extends StatelessWidget {
  const Stamp(this.text, {required this.color, this.size = 12, super.key});

  final String text;
  final Color color;
  final double size;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final soft = color == c.badText || color == AppColors.bad
        ? c.badSoft
        : color == c.lateText || color == AppColors.late
        ? c.lateSoft
        : color == c.okText || color == AppColors.ok
        ? c.okSoft
        : color == c.mariText || color == c.brand
        ? c.mariSoft
        : color == c.infoText
        ? c.infoSoft
        : c.paper2;
    final ink = soft == c.badSoft
        ? c.badText
        : soft == c.lateSoft
        ? c.lateText
        : soft == c.okSoft
        ? c.okText
        : soft == c.mariSoft
        ? c.mariText
        : soft == c.infoSoft
        ? c.infoText
        : c.ink2;
    return Container(
      height: 24,
      padding: const EdgeInsets.symmetric(horizontal: 8),
      decoration: BoxDecoration(color: soft, borderRadius: BorderRadius.circular(AppRadius.xs)),
      // Center with widthFactor 1 keeps the tag as wide as its text (Container(alignment:) would fill the row).
      child: Center(widthFactor: 1, child: Text(text, maxLines: 1, style: hueText(size, 600, height: 1, color: ink))),
    );
  }
}

class Dot extends StatelessWidget {
  const Dot(this.color, {this.size = 8, super.key});

  final Color color;
  final double size;

  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    decoration: BoxDecoration(color: color, shape: BoxShape.circle),
  );
}

/// Live indicator: a dot breathing between full and 35% opacity every 2.2s.
class PulseDot extends StatefulWidget {
  const PulseDot(this.color, {super.key});

  final Color color;

  @override
  State<PulseDot> createState() => _PulseDotState();
}

class _PulseDotState extends State<PulseDot> with SingleTickerProviderStateMixin {
  late final _c = AnimationController(vsync: this, duration: AppMotion.loop);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (context.reduceMotion) {
      _c.value = 0;
    } else if (!_c.isAnimating) {
      _c.repeat(reverse: true);
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => FadeTransition(
    opacity: Tween<double>(begin: 1, end: .35).chain(CurveTween(curve: kLoop)).animate(_c),
    child: Dot(widget.color),
  );
}

class Chip2 extends StatelessWidget {
  const Chip2(
    this.label, {
    this.on = false,
    this.onTap,
    this.icon,
    this.dot,
    this.background,
    this.foreground,
    this.height = 36,
    super.key,
  });

  final String label;
  final bool on;
  final VoidCallback? onTap;
  final IconData? icon;
  final Color? dot;
  final Color? background;
  final Color? foreground;
  final double height;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final fg = foreground ?? (on ? c.chalk : c.ink2);
    return Pressable(
      onTap: onTap,
      scale: .95,
      child: AnimatedContainer(
        duration: AppMotion.t2,
        curve: kEase,
        height: height,
        padding: const EdgeInsets.symmetric(horizontal: 16),
        decoration: BoxDecoration(
          color: background ?? (on ? c.ink : c.paper),
          borderRadius: BorderRadius.circular(height / 2),
          border: on || background != null ? null : Border.all(color: c.line2),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (dot != null) ...[Dot(dot!), const SizedBox(width: 6)],
            if (icon != null) ...[Icon(icon, size: 15, color: fg), const SizedBox(width: 6)],
            Flexible(
              child: Text(
                label.tr,
                style: AppText.chip(color: fg, height: 1),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// A notice category's colour as the school set it (Notices → Settings); every screen that shows a category uses this.
Color noticeTone(BuildContext context, String category) {
  final c = context.app;
  return switch (SchoolConfig.noticeCategory(category)?.tone) {
    'c' => c.badText,
    'a' => c.dark ? AppColors.blackboard.mariText : c.lateText,
    'g' => AppColors.ok,
    'v' => c.mariText,
    _ => c.ink3,
  };
}

/// A notice category's name in the school's own words (a category it no longer has keeps its built-in name).
String noticeLabel(String category) => SchoolConfig.noticeCategory(category)?.name ?? 'notices.cat_$category'.tr;

/// A day as a small calendar leaf.
class DateLeaf extends StatelessWidget {
  const DateLeaf(this.date, {super.key});

  final DateTime date;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    return Container(
      width: 44,
      height: 44,
      decoration: BoxDecoration(color: c.mariSoft, borderRadius: BorderRadius.circular(AppRadius.md)),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Text(DateFormat('EEE').format(date).toUpperCase(), style: context.type.tiny.copyWith(color: c.mariText)),
          Text('${date.day}', style: context.type.t.copyWith(color: c.mariText, height: 1)),
        ],
      ),
    );
  }
}
