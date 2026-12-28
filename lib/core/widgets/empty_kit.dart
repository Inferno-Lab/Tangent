import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/app_icons.dart';
import 'package:tangent/data/models/user.dart';

/// The scene above an empty screen (Tangent Hue, design/hue/EMPTY-STATES.md, boards EmptyApp1–4): what will appear,
/// built from the app's own parts (cards, rows, tags, bars) and moving in one 10 s loop of up to six beats; still on
/// its last frame when the device asks for less motion. Hidden from screen readers: the words carry the meaning.
/// [search] is not a scene: a search or a filter with no match is not an empty screen, so it gets a plain icon tile.
enum EmptyArt {
  home,
  notices,
  fees,
  homework,
  chat,
  timetable,
  attendance,
  results,
  events,
  gallery,
  transport,
  library,
  leave,
  service,
  payslips,
  notifications,
  teacher,
  rollCall,
  marks,
  grading,
  assign,
  learning,
  daily,
  progress,
  health,
  daycare,
  menu,
  handover,
  search,
}

class EmptyArtView extends StatefulWidget {
  const EmptyArtView(this.art, {this.height = 214, this.caption = true, super.key});

  final EmptyArt art;
  final double height;

  /// The "examples" line under the scene; off where the scene is a small picture inside a tile.
  final bool caption;

  @override
  State<EmptyArtView> createState() => _EmptyArtViewState();
}

class _EmptyArtViewState extends State<EmptyArtView> with SingleTickerProviderStateMixin {
  // One loop: parts enter at 0.4, 1.3, 2.1, 3.0, 3.8 and 4.6 s, hold to 6.4 s, then fade and start again. It opens with its
  // first part already in, so a page never shows an empty drawing while the scene builds.
  late final AnimationController _t = AnimationController(vsync: this, duration: const Duration(seconds: 7));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (context.reduceMotion) {
      _t
        ..stop()
        ..value = .9;
    } else if (!_t.isAnimating) {
      _t
        ..value = .12
        ..repeat();
    }
  }

  @override
  void dispose() {
    _t.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    if (widget.art == EmptyArt.search) {
      return ExcludeSemantics(
        child: Container(
          width: 64,
          height: 64,
          alignment: Alignment.center,
          decoration: BoxDecoration(color: c.paper2, borderRadius: BorderRadius.circular(AppRadius.panel)),
          child: Icon(AppIcons.search, size: 28, color: c.ink2),
        ),
      );
    }
    return ExcludeSemantics(
      child: _Loop(
        t: _t,
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 340),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              SizedBox(height: widget.height, width: double.infinity, child: _scene(context, widget.art)),
              if (widget.caption) ...[
                const SizedBox(height: 8),
                Text('empty.examples'.tr, style: context.type.tiny.copyWith(color: c.ink3)),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// The loop's position (0 to 1) for the parts below it.
class _Loop extends InheritedNotifier<AnimationController> {
  const _Loop({required AnimationController t, required super.child}) : super(notifier: t);
}

/// A part that enters on beat [k] (1–6) and holds to the end of the loop; with [out] it leaves on that beat instead.
/// [from] is where it comes from; [pop] grows it in.
class Beat extends StatelessWidget {
  const Beat(this.k, this.child, {this.out, this.from = const Offset(0, 14), this.pop = false, super.key});

  final int k;
  final int? out;
  final Offset from;
  final bool pop;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final t = context.dependOnInheritedWidgetOfExactType<_Loop>()!.notifier!;
    return AnimatedBuilder(
      animation: t,
      builder: (context, child) {
        final v = t.value;
        double ramp(double at) => ((v - at) / .05).clamp(0.0, 1.0);
        var p = kEase.transform(ramp(.06 + .12 * (k - 1)));
        if (out != null) p *= 1 - kFade.transform(ramp(.06 + .12 * (out! - 1)));
        p *= 1 - ramp(.92);
        return Opacity(
          opacity: p,
          child: Transform.translate(
            offset: from * (1 - p),
            child: pop ? Transform.scale(scale: .8 + .2 * p, child: child) : child,
          ),
        );
      },
      child: child,
    );
  }
}

/// A number counting up to [to] on beat [k].
class _Count extends StatelessWidget {
  const _Count(this.k, this.to, this.style, {this.suffix = ''});

  final int k;
  final int to;
  final TextStyle style;
  final String suffix;

  @override
  Widget build(BuildContext context) {
    final t = context.dependOnInheritedWidgetOfExactType<_Loop>()!.notifier!;
    return AnimatedBuilder(
      animation: t,
      builder: (context, _) {
        final p = kEase.transform(((t.value - (.06 + .12 * (k - 1))) / .2).clamp(0.0, 1.0));
        return Text('${(to * p).round()}$suffix', style: style);
      },
    );
  }
}

Widget _bar(BuildContext context, double w, {Color? color, double h = 8}) =>
    Container(width: w, height: h, decoration: BoxDecoration(color: color ?? context.app.line, borderRadius: BorderRadius.circular(h / 2)));

Widget _card(BuildContext context, Widget child, {EdgeInsets padding = const EdgeInsets.all(12), Color? color}) => Container(
  padding: padding,
  decoration: BoxDecoration(
    color: color ?? context.app.paper,
    borderRadius: BorderRadius.circular(AppRadius.panel),
    border: Border.all(color: context.app.line),
  ),
  child: child,
);

Widget _tile(BuildContext context, IconData icon, Color bg, Color fg, {double size = 36}) => Container(
  width: size,
  height: size,
  alignment: Alignment.center,
  decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(AppRadius.md)),
  child: Icon(icon, size: size * .5, color: fg),
);

Widget _tag(BuildContext context, String text, Color bg, Color fg) => Container(
  height: 22,
  padding: const EdgeInsets.symmetric(horizontal: 8),
  alignment: Alignment.center,
  decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(AppRadius.xs)),
  child: Text(text, style: context.type.tiny.copyWith(color: fg)),
);

/// A row of a list: its tile, a title and a line under it.
Widget _row(BuildContext context, IconData icon, Color bg, Color fg, String title, String sub, {Widget? trailing}) => _card(
  context,
  Row(
    children: [
      _tile(context, icon, bg, fg),
      const SizedBox(width: 10),
      Expanded(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.chip),
            Text(sub, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.type.cap),
          ],
        ),
      ),
      ?trailing,
    ],
  ),
  padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
);

Widget _scene(BuildContext context, EmptyArt art) {
  final c = context.app;
  final t = context.type;
  final blue = c.spectrumFor('blue'), green = c.spectrumFor('green'), pink = c.spectrumFor('pink');
  final amber = c.spectrumFor('amber'), teal = c.spectrumFor('teal'), violet = c.spectrumFor('violet');
  switch (art) {
    // Preview cards of a school day fill in, one by one.
    case EmptyArt.home:
      return Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Beat(1, _row(context, AppIcons.attendance, c.okSoft, c.okText, 'art.maya_in'.tr, 'art.marked_at'.tr)),
          const SizedBox(height: 8),
          Beat(2, _row(context, AppIcons.fees, c.lateSoft, c.lateText, 'art.fee_due'.tr, 'art.one_tap'.tr)),
          const SizedBox(height: 8),
          Beat(3, _row(context, AppIcons.homework, blue.soft, blue.ink, 'art.maths_7'.tr, 'art.due_tomorrow'.tr)),
        ],
      );
    // A fanned deck of notices.
    case EmptyArt.notices:
      Widget notice(String tag, Color bg, Color fg, String title, double turn, int k) => Beat(
        k,
        Transform.rotate(
          angle: turn,
          child: SizedBox(
            width: 170,
            child: _card(
              context,
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  _tag(context, tag, bg, fg),
                  const SizedBox(height: 8),
                  Text(title, maxLines: 2, style: t.chip),
                  const SizedBox(height: 8),
                  _bar(context, 120),
                  const SizedBox(height: 4),
                  _bar(context, 84),
                ],
              ),
            ),
          ),
        ),
        pop: true,
      );
      return Stack(
        alignment: Alignment.center,
        children: [
          Positioned(left: 10, child: notice('art.events'.tr, violet.soft, violet.ink, 'art.sports_day'.tr, -.12, 1)),
          Positioned(right: 10, child: notice('art.holiday'.tr, c.okSoft, c.okText, 'art.shut'.tr, .12, 2)),
          notice('art.exams'.tr, c.lateSoft, c.lateText, 'art.midterm'.tr, 0, 3),
        ],
      );
    // A receipt prints and is stamped paid.
    case EmptyArt.fees:
      return Center(
        child: Stack(
          clipBehavior: Clip.none,
          children: [
            Beat(
              1,
              SizedBox(
                width: 200,
                child: _card(
                  context,
                  Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text('art.school'.tr, style: t.chip),
                      const SizedBox(height: 8),
                      for (final (i, l) in [('art.tuition'.tr, '2,400.00'), ('art.bus_fee'.tr, '320.00'), ('art.lunch'.tr, '180.00')].indexed)
                        Beat(
                          2 + i,
                          Padding(
                            padding: const EdgeInsets.only(bottom: 4),
                            child: Row(children: [Expanded(child: Text(l.$1, style: t.cap)), Text(l.$2, style: t.capB)]),
                          ),
                          from: const Offset(-10, 0),
                        ),
                      Divider(color: c.line2, height: 12),
                      Row(children: [Expanded(child: Text('art.total'.tr, style: t.chip)), Text('2,900.00', style: t.chip)]),
                    ],
                  ),
                ),
              ),
              from: const Offset(0, -24),
            ),
            Positioned(
              right: -18,
              bottom: -6,
              child: Beat(
                5,
                Transform.rotate(
                  angle: -.12,
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(border: Border.all(color: AppColors.ok, width: 2.5), borderRadius: BorderRadius.circular(AppRadius.sm)),
                    child: Text('art.paid'.tr, style: t.h3.copyWith(color: c.okText)),
                  ),
                ),
                pop: true,
              ),
            ),
          ],
        ),
      );
    // A homework card fills its photo slots and is handed in.
    case EmptyArt.homework:
    case EmptyArt.assign:
      return Center(
        child: SizedBox(
          width: 250,
          child: Beat(
            1,
            _card(
              context,
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Row(children: [_tile(context, AppIcons.homework, blue.soft, blue.ink, size: 32), const SizedBox(width: 8), Expanded(child: Text('art.maths_7'.tr, style: t.chip))]),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      for (final (i, s) in [green, amber, pink].indexed) ...[
                        if (i > 0) const SizedBox(width: 8),
                        Expanded(child: Beat(2 + i, Container(height: 44, decoration: BoxDecoration(color: s.soft, borderRadius: BorderRadius.circular(AppRadius.sm))), pop: true)),
                      ],
                    ],
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      if (art == EmptyArt.assign) ...[
                        _Count(4, 28, t.chip),
                        Text(' ${'art.of_handed'.tr}', style: t.cap),
                      ] else
                        Text('art.due_thursday'.tr, style: t.cap),
                      const Spacer(),
                      Beat(5, _tag(context, 'art.handed_in'.tr, c.okSoft, c.okText), pop: true),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    // The first messages of a conversation arrive.
    case EmptyArt.chat:
      Widget bubble(String s, bool mine, int k) => Beat(
        k,
        Align(
          alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
          child: Container(
            constraints: const BoxConstraints(maxWidth: 220),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(
              color: mine ? c.brand : c.paper,
              borderRadius: BorderRadius.circular(AppRadius.field),
              border: mine ? null : Border.all(color: c.line),
            ),
            child: Text(s, style: t.cap.copyWith(color: mine ? c.onBrand : c.ink)),
          ),
        ),
        from: Offset(mine ? 16 : -16, 0),
      );
      return Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          bubble('art.chat_1'.tr, true, 1),
          const SizedBox(height: 8),
          bubble('art.chat_2'.tr, false, 2),
          const SizedBox(height: 8),
          bubble('art.chat_3'.tr, true, 3),
        ],
      );
    // The day's lessons line up on a timeline.
    case EmptyArt.timetable:
    case EmptyArt.teacher:
      final lessons = [('8:00', 'art.science'.tr, green), ('8:45', 'art.english'.tr, pink), ('9:30', 'art.maths'.tr, blue), ('10:35', 'art.art'.tr, amber)];
      return Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          for (final (i, l) in lessons.indexed)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Beat(
                1 + i,
                Row(
                  children: [
                    SizedBox(width: 44, child: Text(l.$1, style: t.capB)),
                    Expanded(
                      child: Container(
                        height: 34,
                        padding: const EdgeInsets.symmetric(horizontal: 12),
                        alignment: Alignment.centerLeft,
                        decoration: BoxDecoration(color: l.$3.soft, borderRadius: BorderRadius.circular(AppRadius.md)),
                        child: Text(art == EmptyArt.teacher ? '${['7 A', '7 B', '8 A', '9 C'][i]} · ${l.$2}' : l.$2, style: t.chip.copyWith(color: l.$3.ink)),
                      ),
                    ),
                  ],
                ),
                from: const Offset(16, 0),
              ),
            ),
        ],
      );
    // The month fills with days in school.
    case EmptyArt.attendance:
      return Center(
        child: SizedBox(
          width: 260,
          child: Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (var d = 0; d < 28; d++)
                Beat(
                  1 + d ~/ 6,
                  Container(
                    width: 31,
                    height: 31,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: d % 7 >= 5 ? c.paper2 : d == 10 ? c.badSoft : d == 17 ? c.lateSoft : c.okSoft,
                      borderRadius: BorderRadius.circular(AppRadius.sm),
                    ),
                    child: Text('${d + 1}', style: t.tiny.copyWith(color: d % 7 >= 5 ? c.ink3 : d == 10 ? c.badText : d == 17 ? c.lateText : c.okText)),
                  ),
                  pop: true,
                  from: Offset.zero,
                ),
            ],
          ),
        ),
      );
    // A grade ring fills, with the subjects around it.
    case EmptyArt.results:
      return Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Beat(
            1,
            SizedBox.square(
              dimension: 120,
              child: Stack(
                alignment: Alignment.center,
                children: [
                  CustomPaint(size: const Size.square(120), painter: _Ring(.86, c.brand, c.line)),
                  _Count(1, 86, t.h1, suffix: '%'),
                ],
              ),
            ),
            pop: true,
          ),
          const SizedBox(width: 16),
          Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              for (final (i, s) in [('${'art.maths'.tr} · A', blue), ('${'art.science'.tr} · A', green), ('${'art.english'.tr} · B', pink), ('${'art.art'.tr} · A', amber)].indexed)
                Padding(padding: const EdgeInsets.only(bottom: 6), child: Beat(2 + i, _tag(context, s.$1, s.$2.soft, s.$2.ink), from: const Offset(12, 0))),
            ],
          ),
        ],
      );
    // An event ticket, and an answer to it.
    case EmptyArt.events:
      return Center(
        child: SizedBox(
          width: 260,
          child: Beat(
            1,
            _card(
              context,
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  _tag(context, 'art.fair_when'.tr, violet.soft, violet.ink),
                  const SizedBox(height: 8),
                  Text('art.fair'.tr, style: t.h3),
                  Text('art.fair_where'.tr, style: t.cap),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: Beat(
                          3,
                          Container(
                            height: 34,
                            alignment: Alignment.center,
                            decoration: BoxDecoration(color: c.brand, borderRadius: BorderRadius.circular(AppRadius.md)),
                            child: Text('art.coming'.tr, style: t.chip.copyWith(color: c.onBrand)),
                          ),
                          pop: true,
                          from: Offset.zero,
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Container(
                          height: 34,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(color: c.paper2, borderRadius: BorderRadius.circular(AppRadius.md)),
                          child: Text('art.not_coming'.tr, style: t.chip),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    // A grid of photos appears.
    case EmptyArt.gallery:
      final tones = [green, blue, amber, pink, teal, violet];
      return GridView.count(
        crossAxisCount: 3,
        mainAxisSpacing: 6,
        crossAxisSpacing: 6,
        physics: const NeverScrollableScrollPhysics(),
        padding: const EdgeInsets.symmetric(horizontal: 32),
        children: [
          for (final (i, s) in tones.indexed)
            Beat(
              1 + i,
              Container(
                decoration: BoxDecoration(color: s.soft, borderRadius: BorderRadius.circular(AppRadius.md)),
                child: Icon(AppIcons.image, color: s.ink, size: 22),
              ),
              pop: true,
              from: Offset.zero,
            ),
        ],
      );
    // A route with its stops, and the bus moving along it.
    case EmptyArt.transport:
      final stops = [('art.gate'.tr, '7:10'), ('art.harbor'.tr, '7:22'), ('art.cedar'.tr, '7:31'), ('art.your_stop'.tr, '7:38')];
      return Center(
        child: SizedBox(
          width: 240,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              for (final (i, s) in stops.indexed)
                Beat(
                  1 + i,
                  Row(
                    children: [
                      Column(
                        children: [
                          Container(width: 14, height: 14, decoration: BoxDecoration(shape: BoxShape.circle, color: i == 3 ? c.brand : c.paper, border: Border.all(color: c.brand, width: 3))),
                          if (i < 3) Container(width: 3, height: 22, color: c.brandSoftLine),
                        ],
                      ),
                      const SizedBox(width: 10),
                      Expanded(child: Text(s.$1, style: i == 3 ? t.chip : t.cap.copyWith(color: c.ink2))),
                      Text(s.$2, style: t.capB),
                    ],
                  ),
                  from: const Offset(0, -10),
                ),
            ],
          ),
        ),
      );
    // A shelf of books; one goes out on loan.
    case EmptyArt.library:
      final spines = [blue, pink, green, amber, violet, teal, c.spectrumFor('red')];
      return Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              for (final (i, s) in spines.indexed)
                Beat(
                  i == 3 ? 1 : 1 + i % 2,
                  Container(
                    width: 24,
                    height: 70.0 + (i * 13 % 30),
                    margin: const EdgeInsets.symmetric(horizontal: 2),
                    decoration: BoxDecoration(color: s.fill, borderRadius: BorderRadius.circular(AppRadius.xs)),
                  ),
                  out: i == 3 ? 3 : null,
                ),
            ],
          ),
          Container(height: 6, width: 220, decoration: BoxDecoration(color: c.line2, borderRadius: BorderRadius.circular(AppRadius.hair))),
          const SizedBox(height: 10),
          Beat(4, _tag(context, 'art.on_loan'.tr, c.lateSoft, c.lateText), pop: true),
        ],
      );
    // A service book fills in: a degree, an increment, and a document that will need renewing.
    case EmptyArt.service:
      return Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Beat(1, _row(context, PhosphorIconsRegular.graduationCap, blue.soft, blue.ink, 'art.svc_degree'.tr, 'art.svc_degree_line'.tr)),
          const SizedBox(height: 8),
          Beat(2, _row(context, PhosphorIconsRegular.trendUp, c.okSoft, c.okText, 'art.svc_increment'.tr, 'art.svc_increment_line'.tr)),
          const SizedBox(height: 8),
          Beat(3, _row(context, PhosphorIconsRegular.identificationCard, c.lateSoft, c.lateText, 'art.svc_document'.tr, 'art.svc_document_line'.tr)),
        ],
      );
    // A month's pay is worked out, approved and paid in.
    case EmptyArt.payslips:
      return Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Beat(1, _row(context, PhosphorIconsRegular.calculator, blue.soft, blue.ink, 'art.pay_worked'.tr, 'art.pay_worked_line'.tr)),
          const SizedBox(height: 8),
          Beat(2, _row(context, PhosphorIconsRegular.sealCheck, c.okSoft, c.okText, 'art.pay_approved'.tr, 'art.pay_approved_line'.tr)),
          const SizedBox(height: 8),
          Beat(3, _row(context, PhosphorIconsRegular.moneyWavy, c.lateSoft, c.lateText, 'art.pay_paid'.tr, 'art.pay_paid_line'.tr)),
        ],
      );
    // The week's topics, ticked off one after another.
    case EmptyArt.learning:
      return Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          for (final (i, x) in [('art.topic_1', blue), ('art.topic_2', green), ('art.topic_3', amber)].indexed) ...[
            if (i > 0) const SizedBox(height: 8),
            Beat(
              1 + i,
              _row(context, AppIcons.syllabus, x.$2.soft, x.$2.ink, x.$1.tr, '${x.$1}_line'.tr, trailing: i < 2 ? Beat(4 + i, Icon(PhosphorIconsFill.checkCircle, size: 20, color: c.okText), pop: true) : null),
            ),
          ],
        ],
      );
    // A child's day fills in: what they ate, how they slept, how they were.
    case EmptyArt.daily:
      return Center(
        child: SizedBox(
          width: 260,
          child: Beat(
            1,
            _card(
              context,
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Row(children: [_tile(context, AppIcons.daily, amber.soft, amber.ink, size: 32), const SizedBox(width: 8), Expanded(child: Text('art.day_of'.tr, style: t.chip))]),
                  for (final (i, l) in ['art.day_ate', 'art.day_slept', 'art.day_mood'].indexed)
                    Beat(
                      2 + i,
                      Padding(
                        padding: const EdgeInsets.only(top: 8),
                        child: Row(children: [Expanded(child: Text(l.tr, style: t.cap)), _tag(context, '${l}_line'.tr, c.okSoft, c.okText)]),
                      ),
                      from: const Offset(-10, 0),
                    ),
                ],
              ),
            ),
          ),
        ),
      );
    // A skill grows from a seed to a star.
    case EmptyArt.progress:
      const grown = [PhosphorIconsFill.circle, PhosphorIconsFill.plant, PhosphorIconsFill.flowerTulip, PhosphorIconsFill.flower, PhosphorIconsFill.star];
      return Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              for (final (i, icon) in grown.indexed)
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 6),
                  child: Beat(1 + i, Icon(icon, size: 16.0 + i * 8, color: i == 4 ? amber.fill : green.fill), pop: true),
                ),
            ],
          ),
          const SizedBox(height: 8),
          Container(height: 6, width: 220, decoration: BoxDecoration(color: c.line2, borderRadius: BorderRadius.circular(AppRadius.hair))),
          const SizedBox(height: 10),
          Text('art.grows'.tr, style: t.cap),
        ],
      );
    // What the school knows, what it gave, and that all is well.
    case EmptyArt.health:
      return Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Beat(1, _row(context, PhosphorIconsRegular.warning, c.badSoft, c.badText, 'art.allergy'.tr, 'art.allergy_line'.tr)),
          const SizedBox(height: 8),
          Beat(2, _row(context, PhosphorIconsRegular.pill, blue.soft, blue.ink, 'art.medicine'.tr, 'art.medicine_line'.tr, trailing: Beat(4, Icon(PhosphorIconsFill.checkCircle, size: 20, color: c.okText), pop: true))),
        ],
      );
    // The afternoon passes: a child comes in, plays, and goes home.
    case EmptyArt.daycare:
      return Center(
        child: SizedBox(
          width: 250,
          child: Row(
            children: [
              for (final (i, x) in [('art.stay_in', PhosphorIconsRegular.signIn, blue), ('art.stay_play', PhosphorIconsRegular.puzzlePiece, amber), ('art.stay_home', PhosphorIconsRegular.houseLine, green)].indexed) ...[
                if (i > 0) Expanded(child: Beat(1 + i, Container(height: 3, margin: const EdgeInsets.only(bottom: 20), color: c.brandSoftLine), from: Offset.zero)),
                Beat(1 + i, Column(mainAxisSize: MainAxisSize.min, children: [_tile(context, x.$2, x.$3.soft, x.$3.ink, size: 52), const SizedBox(height: 6), Text(x.$1.tr, style: t.capB)]), pop: true),
              ],
            ],
          ),
        ),
      );
    // A plate fills with the week's food.
    case EmptyArt.menu:
      return Center(
        child: Stack(
          alignment: Alignment.center,
          children: [
            Beat(1, Container(width: 150, height: 150, decoration: BoxDecoration(shape: BoxShape.circle, color: c.paper, border: Border.all(color: c.line2, width: 6))), pop: true),
            for (final (i, x) in [(PhosphorIconsFill.orange, amber, const Offset(-28, -22)), (PhosphorIconsFill.carrot, pink, const Offset(28, -18)), (PhosphorIconsFill.cookie, green, const Offset(0, 28))].indexed)
              Transform.translate(offset: x.$3, child: Beat(2 + i, _tile(context, x.$1, x.$2.soft, x.$2.ink, size: 44), pop: true)),
          ],
        ),
      );
    // A child goes home with someone the family named, and the gate keeps who.
    case EmptyArt.handover:
      return Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Beat(1, _tile(context, PhosphorIconsRegular.baby, amber.soft, amber.ink, size: 60), from: const Offset(-24, 0)),
              const SizedBox(width: 12),
              Beat(3, Icon(PhosphorIconsFill.checkCircle, size: 26, color: c.okText), pop: true),
              const SizedBox(width: 12),
              Beat(2, _tile(context, PhosphorIconsRegular.user, violet.soft, violet.ink, size: 60), from: const Offset(24, 0)),
            ],
          ),
          const SizedBox(height: 12),
          Beat(4, _tag(context, 'art.collected'.tr, c.okSoft, c.okText), pop: true),
        ],
      );
    // A request is written, sent and approved.
    case EmptyArt.leave:
      return Center(
        child: SizedBox(
          width: 260,
          child: Beat(
            1,
            _card(
              context,
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text('art.leave_when'.tr, style: t.h3),
                  const SizedBox(height: 4),
                  Beat(2, Text('art.wedding'.tr, style: t.cap), from: const Offset(-10, 0)),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Beat(3, _tag(context, 'art.sent_to'.tr, c.infoSoft, c.infoText), pop: true),
                      const SizedBox(width: 6),
                      Beat(4, _tag(context, 'art.approved'.tr, c.okSoft, c.okText), pop: true),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    // Good empty: the alerts slide away and leave a zero.
    case EmptyArt.notifications:
    case EmptyArt.grading:
      final rows = art == EmptyArt.grading
          ? [('art.worksheet'.tr, 'art.name_2'.tr), ('art.worksheet'.tr, 'art.name_3'.tr), ('art.worksheet'.tr, 'art.name_4'.tr)]
          // The alerts this person would get: a family's (a fee due), or a member of staff's (the roll due, a request waiting).
          : Get.isRegistered<AuthService>() && const [UserRole.teacher, UserRole.driver].contains(Get.find<AuthService>().role)
              ? [('art.sports_day'.tr, 'art.notice'.tr), ('art.marks_due'.tr, 'art.attendance'.tr), ('art.leave_waiting'.tr, 'art.requests'.tr)]
              : [('art.sports_day'.tr, 'art.notice'.tr), ('art.leo_present'.tr, 'art.attendance'.tr), ('art.amount_due'.tr, 'art.fees'.tr)];
      return Stack(
        alignment: Alignment.center,
        children: [
          Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              for (final (i, r) in rows.indexed)
                Padding(
                  padding: const EdgeInsets.only(bottom: 6),
                  child: Beat(1 + i, _row(context, art == EmptyArt.grading ? AppIcons.homework : AppIcons.notifications, c.mariSoft, c.mariText, r.$1, r.$2), out: 4 + i % 2, from: const Offset(0, 10)),
                ),
            ],
          ),
          Beat(
            5,
            Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text('0', style: t.dl.copyWith(color: c.okText)),
                Text(art == EmptyArt.grading ? 'art.left'.tr : 'art.alerts'.tr, style: t.capB),
              ],
            ),
            pop: true,
            from: Offset.zero,
          ),
        ],
      );
    // The roll: names are marked one by one.
    case EmptyArt.rollCall:
      final names = ['art.name_1'.tr, 'art.name_2'.tr, 'art.name_3'.tr, 'art.name_4'.tr];
      return Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          for (final (i, n) in names.indexed)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: _card(
                context,
                Row(
                  children: [
                    Expanded(child: Text(n, style: t.chip)),
                    Beat(1 + i, i == 2 ? _tag(context, 'art.absent'.tr, c.badSoft, c.badText) : _tag(context, 'art.present'.tr, c.okSoft, c.okText), pop: true, from: Offset.zero),
                  ],
                ),
                padding: const EdgeInsets.fromLTRB(12, 8, 10, 8),
              ),
            ),
        ],
      );
    // A marks sheet types itself in.
    case EmptyArt.marks:
      final rows = [('art.name_1'.tr, 18), ('art.name_2'.tr, 15), ('art.name_3'.tr, 19), ('art.name_4'.tr, 12)];
      return Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          for (final (i, r) in rows.indexed)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: _card(
                context,
                Row(
                  children: [
                    Expanded(child: Text(r.$1, style: t.chip)),
                    Container(
                      width: 48,
                      height: 28,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(color: c.paper2, borderRadius: BorderRadius.circular(AppRadius.sm)),
                      child: _Count(1 + i, r.$2, t.chip),
                    ),
                    Text(' / 20', style: t.cap),
                  ],
                ),
                padding: const EdgeInsets.fromLTRB(12, 6, 10, 6),
              ),
            ),
        ],
      );
    case EmptyArt.search:
      return const SizedBox.shrink();
  }
}

extension on AppColors {
  /// The route line between stops: the brand's soft fill, a little stronger.
  Color get brandSoftLine => Color.lerp(mariSoft, brand, .3)!;
}

class _Ring extends CustomPainter {
  _Ring(this.value, this.color, this.track);

  final double value;
  final Color color;
  final Color track;

  @override
  void paint(Canvas canvas, Size size) {
    final r = Offset.zero & size;
    final p = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 12
      ..strokeCap = StrokeCap.round;
    canvas
      ..drawArc(r.deflate(6), 0, math.pi * 2, false, p..color = track)
      ..drawArc(r.deflate(6), -math.pi / 2, math.pi * 2 * value, false, p..color = color);
  }

  @override
  bool shouldRepaint(_Ring old) => old.value != value || old.color != color;
}
