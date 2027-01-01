import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/app_icons.dart';

/// The picture over an empty screen (Tangent Hue, design/hue/EMPTY-STATES.md): what the screen will
/// hold, drawn whole and still on a ground in the school's colour. Nothing in it moves: what moved made people wait for
/// something to appear. It shows no words or figures: an invented name or amount read as the school's own record, so each
/// is a bar. Hidden from screen readers: the words under it carry the meaning. Each screen takes the picture of its own
/// content; a new kind of screen gets a picture here.
/// [search] is not a picture: a search or a filter with no match is not an empty screen, so it gets a plain icon tile.
enum EmptyArt {
  home,
  notices,
  fees,
  homework,
  chat,
  timetable,
  attendance,
  subjects,
  results,
  examTimetable,
  events,
  gallery,
  transport,
  library,
  leave,
  gatePass,
  certificates,
  meetings,
  visitors,
  forms,
  options,
  diary,
  staffDay,
  service,
  payslips,
  notifications,
  classes,
  roster,
  rollCall,
  marks,
  grading,
  learning,
  daily,
  progress,
  health,
  daycare,
  menu,
  handover,
  search,
}

class EmptyArtView extends StatelessWidget {
  const EmptyArtView(this.art, {super.key});

  final EmptyArt art;

  /// Every picture is drawn on this, and shrinks whole where the page is narrower.
  static const canvas = Size(340, 214);

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    if (art == EmptyArt.search) {
      return ExcludeSemantics(
        child: Container(
          width: 64,
          height: 64,
          alignment: Alignment.center,
          decoration: BoxDecoration(color: c.mariSoft, borderRadius: BorderRadius.circular(AppRadius.panel)),
          child: Icon(AppIcons.search, size: 28, color: c.mariText),
        ),
      );
    }
    final k = _Kit(c);
    return ExcludeSemantics(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: canvas.width),
        child: AspectRatio(
          aspectRatio: canvas.aspectRatio,
          child: ClipRRect(
            borderRadius: BorderRadius.circular(AppRadius.card),
            child: ColoredBox(
              color: k.ground,
              child: FittedBox(
                child: SizedBox.fromSize(size: canvas, child: Stack(children: k.picture(art))),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// The parts a picture is made of, in steps of the school's colour: the ground, the paper on it, two strengths of line.
class _Kit {
  _Kit(this.c);

  final AppColors c;

  late final Color ground = c.mariSoft;
  late final Color paper = c.dark ? _step(.14) : c.paper;

  /// An open place: a free slot, a day off, the track of a bar.
  late final Color hollow = c.dark ? Color.lerp(ground, c.chalk, .45)! : _step(.14);
  late final Color line = _step(.34);
  late final Color mark = _step(.64);
  late final Color ok = _of('ok');
  late final Color warn = _of('warn');
  late final Color bad = _of('bad');
  late final Color blue = _sp('blue');
  late final Color green = _sp('green');
  late final Color pink = _sp('pink');
  late final Color amber = _sp('amber');
  late final Color teal = _sp('teal');
  late final Color violet = _sp('violet');

  Color _step(double t) => Color.lerp(c.mariSoft, c.brand, t)!;
  Color _of(String key) => AppPalette.of(c.dark ? 'dark' : 'light', key);
  Color _sp(String name) => c.spectrumFor(name).fill;

  /// What reads on a solid [fill]: the dark themes' fills are all light.
  Color _on(Color fill) => (c.dark ? AppPalette.of('light', 't1') : AppPalette.on(fill)).withValues(alpha: .86);

  Widget _at(double x, double y, Widget child, {double? w, double? h, double turn = 0}) =>
      Positioned(left: x, top: y, width: w, height: h, child: turn == 0 ? child : Transform.rotate(angle: turn, child: child));

  Widget _bar(double w, {Color? color, double h = 7}) =>
      Container(width: w, height: h, decoration: BoxDecoration(color: color ?? line, borderRadius: BorderRadius.circular(AppRadius.pill)));

  /// A title with a line under it.
  Widget _two(double title, double sub, {Color? on}) => Column(
    mainAxisSize: MainAxisSize.min,
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [_bar(title, color: on ?? mark, h: 8), const SizedBox(height: 6), _bar(sub, color: on?.withValues(alpha: .55), h: 6)],
  );

  Widget _fill(Color color, {Widget? child, double radius = AppRadius.md, EdgeInsets pad = EdgeInsets.zero, Alignment? align, Border? border}) => Container(
    padding: pad,
    alignment: align,
    decoration: BoxDecoration(color: color, border: border, borderRadius: BorderRadius.circular(radius)),
    child: child,
  );

  /// A card or a page lying on the ground.
  Widget _sheet({Widget? child, EdgeInsets pad = const EdgeInsets.all(12), double radius = AppRadius.field}) => Container(
    padding: pad,
    decoration: BoxDecoration(
      color: paper,
      borderRadius: BorderRadius.circular(radius),
      boxShadow: [BoxShadow(color: (c.dark ? c.chalk : c.brand).withValues(alpha: c.dark ? .4 : .16), blurRadius: 16, offset: const Offset(0, 6))],
    ),
    child: child,
  );

  Widget _tile(IconData icon, Color color, {double size = 34}) =>
      _fill(color, radius: size > 44 ? AppRadius.field : AppRadius.sm, child: SizedBox.square(dimension: size, child: Icon(icon, size: size * .54, color: _on(color))));

  Widget _disc(Color color, {double size = 30, IconData? icon}) => Container(
    width: size,
    height: size,
    decoration: BoxDecoration(color: color, shape: BoxShape.circle),
    child: icon == null ? null : Icon(icon, size: size * .54, color: _on(color)),
  );

  Widget _tick({double size = 22}) => _disc(ok, size: size, icon: PhosphorIconsBold.check);

  /// An answer: done, approved, late.
  Widget _chip(double w, Color color) => _fill(color, radius: AppRadius.xs, pad: const EdgeInsets.symmetric(horizontal: 8, vertical: 6), child: _bar(w, color: _on(color), h: 6));

  /// A row of a list: what it is, its title and line, and what stands at its end.
  Widget _row(Widget lead, double title, double sub, {Widget? end}) => _sheet(
    pad: const EdgeInsets.symmetric(horizontal: 10),
    radius: AppRadius.md,
    child: Row(children: [lead, const SizedBox(width: 10), _two(title, sub), const Spacer(), ?end]),
  );

  /// A day of the calendar: its month in colour, its number.
  Widget _leaf(Color color, {double w = 40, double h = 44}) => _sheet(
    pad: EdgeInsets.zero,
    radius: AppRadius.sm,
    child: SizedBox(
      width: w,
      height: h,
      child: Column(
        children: [
          Container(height: h * .3, decoration: BoxDecoration(color: color, borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadius.sm)))),
          Expanded(child: Center(child: _bar(w * .44, color: mark, h: h * .18))),
        ],
      ),
    ),
  );

  List<Widget> picture(EmptyArt art) => switch (art) {
    // The day at the top, what to tap under it, and the first thing that needs the person.
    EmptyArt.home => [
      _at(36, 28, _fill(c.brand, radius: AppRadius.field, pad: const EdgeInsets.symmetric(horizontal: 16), child: Row(children: [_disc(_on(c.brand), size: 36), const SizedBox(width: 12), _two(112, 76, on: _on(c.brand)), const Spacer(), _bar(40, color: _on(c.brand).withValues(alpha: .4), h: 20)])), w: 268, h: 64),
      for (final (i, (icon, color)) in [(AppIcons.attendance, green), (AppIcons.homework, blue), (AppIcons.fees, amber)].indexed)
        _at(36.0 + i * 92, 102, _fill(color, align: Alignment.center, child: Icon(icon, size: 22, color: _on(color))), w: 84, h: 44),
      _at(36, 158, _row(_tile(AppIcons.notices, violet), 120, 84, end: _chip(26, warn)), w: 268, h: 56),
      _at(36, 224, _sheet(), w: 268, h: 56),
    ],
    // Notices fanned out, the newest on top.
    EmptyArt.notices => [
      for (final (x, y, turn, tag, title) in [(30.0, 52.0, -.13, violet, 74.0), (162.0, 50.0, .12, ok, 84.0)]) _at(x, y, _notice(tag, 34, title), w: 148, h: 118, turn: turn),
      _at(84, 36, _notice(warn, 42, 112), w: 172, h: 142),
    ],
    // A card pays, and the receipt comes back paid.
    EmptyArt.fees => [
      _at(28, 84, _fill(c.brand, pad: const EdgeInsets.all(12), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [_fill(warn, radius: AppRadius.xs, child: const SizedBox(width: 24, height: 18)), const Spacer(), _bar(70, color: _on(c.brand)), const SizedBox(height: 6), _bar(40, color: _on(c.brand).withValues(alpha: .5), h: 6)])), w: 136, h: 86, turn: -.14),
      _at(142, 20, CustomPaint(painter: _Receipt(paper, (c.dark ? c.chalk : c.brand).withValues(alpha: c.dark ? .4 : .2)), child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 20, 16, 0),
        child: Column(
          children: [
            _bar(70, color: mark, h: 9),
            const SizedBox(height: 16),
            for (final (a, b) in const [(58.0, 30.0), (44.0, 24.0), (52.0, 34.0)]) ...[_ends(_bar(a, h: 6), _bar(b, h: 6)), const SizedBox(height: 10)],
            const SizedBox(height: 2),
            _bar(double.infinity, h: 2),
            const SizedBox(height: 10),
            _ends(_bar(34, color: mark, h: 9), _bar(50, color: c.brand, h: 9)),
          ],
        ),
      )), w: 152, h: 166),
      _at(250, 128, _disc(ok, size: 54, icon: PhosphorIconsBold.check)),
    ],
    // An exercise book with its photos handed in.
    EmptyArt.homework => [
      _at(150, 30, _fill(violet), w: 140, h: 156, turn: .1),
      _at(68, 24, _sheet(pad: EdgeInsets.zero, radius: AppRadius.md, child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Container(width: 18, decoration: BoxDecoration(color: blue, borderRadius: const BorderRadius.horizontal(left: Radius.circular(AppRadius.md)))),
        Expanded(child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            _bar(96, color: mark, h: 10),
            const SizedBox(height: 12),
            for (final w in const [150.0, 138.0, 84.0]) ...[_bar(w, h: 6), const SizedBox(height: 8)],
            const SizedBox(height: 4),
            Row(spacing: 8, children: [for (final p in [amber, pink, teal]) _fill(p, radius: AppRadius.sm, child: SizedBox(width: 42, height: 40, child: Icon(AppIcons.image, size: 18, color: _on(p))))]),
          ]),
        )),
      ])), w: 196, h: 166),
      _at(226, 140, _disc(ok, size: 48, icon: PhosphorIconsBold.check)),
    ],
    // A conversation.
    EmptyArt.chat => [
      _at(132, 26, _bubble(c.brand, const [136, 88], mine: true), w: 172, h: 50),
      _at(36, 98, _disc(teal, size: 34)),
      _at(78, 88, _bubble(paper, const [112, 140]), w: 178, h: 50),
      _at(196, 150, _bubble(c.brand, const [72], mine: true), w: 108, h: 36),
    ],
    // The day's lessons along its hours.
    EmptyArt.timetable => [
      for (final (i, (color, title)) in [(blue, 96.0), (pink, 72.0), (green, 108.0), (amber, 64.0), (violet, 88.0)].indexed) ...[
        _at(32, 35.0 + i * 44, _bar(26, color: mark, h: 6)),
        _at(76, 20.0 + i * 44, _fill(color, radius: AppRadius.sm, pad: const EdgeInsets.symmetric(horizontal: 12), child: Row(children: [_two(title, title * .55, on: _on(color)), const Spacer(), _bar(22, color: _on(color).withValues(alpha: .32), h: 22)])), w: 232, h: 38),
      ],
    ],
    // A month in school: one day late, one away.
    EmptyArt.attendance => [
      for (var d = 0; d < 7; d++) _at(55.0 + d * 34, 24, _bar(14, h: 6)),
      for (var d = 0; d < 28; d++)
        _at(48.0 + d % 7 * 34, 42.0 + d ~/ 7 * 34, d == 9
            ? _fill(bad, radius: AppRadius.sm, align: Alignment.center, child: Icon(PhosphorIconsBold.x, size: 12, color: _on(bad)))
            : d == 17
            ? _fill(warn, radius: AppRadius.sm, align: Alignment.center, child: Icon(PhosphorIconsBold.clock, size: 12, color: _on(warn)))
            : _fill(d % 7 > 4 ? hollow : d > 24 ? paper : mark, radius: AppRadius.sm), w: 28, h: 28),
    ],
    // Each subject's own book, and how far along it is.
    EmptyArt.subjects => [
      for (final (i, (icon, color, much)) in [(PhosphorIconsFill.calculator, blue, .8), (PhosphorIconsFill.flask, green, .55), (PhosphorIconsFill.globeHemisphereEast, pink, .7)].indexed) ...[
        _at(36.0 + i * 94, 30, _fill(color, child: Row(children: [Container(width: 10, color: _on(color).withValues(alpha: .24)), Expanded(child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [Icon(icon, size: 34, color: _on(color)), const SizedBox(height: 12), _bar(42, color: _on(color)), const SizedBox(height: 6), _bar(26, color: _on(color).withValues(alpha: .5), h: 6)]))])), w: 80, h: 116),
        _at(36.0 + i * 94, 164, _sheet(pad: const EdgeInsets.symmetric(horizontal: 10), radius: AppRadius.sm, child: Center(child: _track(much, color))), w: 80, h: 24),
      ],
    ],
    // A grade, and the subjects behind it.
    EmptyArt.results => [
      _at(32, 42, CustomPaint(painter: _Ring(.82, c.brand, paper), child: Center(child: Icon(AppIcons.exams, size: 42, color: c.brand))), w: 130, h: 130),
      for (final (i, (color, much)) in [(blue, .92), (green, .7), (pink, .82), (amber, .54)].indexed)
        _at(188, 44.0 + i * 34, _sheet(pad: const EdgeInsets.symmetric(horizontal: 10), radius: AppRadius.sm, child: Row(children: [_disc(color, size: 10), const SizedBox(width: 10), SizedBox(width: 78, child: _track(much, color))])), w: 120, h: 26),
    ],
    // The papers, each on its day.
    EmptyArt.examTimetable => [
      for (final (i, (color, title, x)) in [(blue, 84.0, 28.0), (pink, 104.0, 52.0), (green, 72.0, 76.0)].indexed)
        _at(x, 24.0 + i * 60, _row(_leaf(color, w: 34, h: 36), title, 56, end: _fill(hollow, radius: AppRadius.xs, child: SizedBox.square(dimension: 26, child: Icon(PhosphorIconsBold.clock, size: 14, color: mark)))), w: 236, h: 52),
    ],
    // A ticket, torn along its date, and who is coming.
    EmptyArt.events => [
      _at(40, 46, _ticket(), w: 260, h: 122, turn: -.05),
    ],
    // An album's pictures.
    EmptyArt.gallery => [
      for (final (x, y, w, h, color, icon) in [
        (20.0, 20.0, 104.0, 78.0, green, AppIcons.image),
        (20.0, 106.0, 104.0, 88.0, pink, null),
        (132.0, 20.0, 84.0, 54.0, blue, null),
        (132.0, 82.0, 84.0, 112.0, violet, PhosphorIconsFill.play),
        (224.0, 20.0, 96.0, 96.0, amber, null),
        (224.0, 124.0, 96.0, 70.0, teal, AppIcons.image),
      ])
        _at(x, y, _fill(color, align: Alignment.center, child: icon == null ? null : Icon(icon, size: 26, color: _on(color))), w: w, h: h),
    ],
    // The bus on its way round the stops.
    EmptyArt.transport => [
      _at(0, 0, CustomPaint(painter: _Road(line, paper)), w: 340, h: 214),
      for (final (x, y, w, mine) in const [(40.0, 42.0, 64.0, false), (176.0, 42.0, 48.0, false), (232.0, 150.0, 60.0, true)]) ...[
        _at(x, y, Container(width: 20, height: 20, decoration: BoxDecoration(color: mine ? ok : paper, shape: BoxShape.circle, border: Border.all(color: mine ? ok : c.brand, width: 4)), child: mine ? Icon(PhosphorIconsBold.check, size: 10, color: _on(ok)) : null)),
        _at(x - 4, y + (mine ? 30 : -18), _bar(w, color: mine ? mark : line)),
      ],
      _at(92, 128, _fill(c.brand, radius: AppRadius.sm, align: Alignment.center, child: Icon(PhosphorIconsFill.bus, size: 26, color: _on(c.brand))), w: 54, h: 36),
    ],
    // A shelf, with one book out on loan.
    EmptyArt.library => [
      for (final (i, (color, w, h)) in [(blue, 28.0, 108.0), (pink, 22.0, 92.0), (green, 32.0, 120.0), (amber, 24.0, 98.0), (violet, 30.0, 112.0)].indexed)
        _at(44.0 + const [0, 32, 58, 94, 122][i], 156 - h, _fill(color, radius: AppRadius.xs, pad: const EdgeInsets.symmetric(vertical: 12), align: Alignment.topCenter, child: _bar(w * .46, color: _on(color), h: 6)), w: w, h: h),
      _at(212, 56, _fill(teal, radius: AppRadius.xs, pad: const EdgeInsets.symmetric(vertical: 12), align: Alignment.topCenter, child: _bar(13, color: _on(teal), h: 6)), w: 28, h: 104, turn: .26),
      _at(28, 156, _bar(284, color: mark)),
      _at(226, 176, _chip(50, warn)),
    ],
    // From one day to another, and the answer.
    EmptyArt.leave => [
      _at(112, 86, _bar(116, color: c.brand, h: 5)),
      _at(38, 40, _leaf(c.brand, w: 84, h: 96)),
      _at(218, 40, _leaf(c.brand, w: 84, h: 96)),
      _at(142, 76, _fill(ground, radius: AppRadius.xs, pad: const EdgeInsets.symmetric(horizontal: 6, vertical: 2), child: _chip(28, warn))),
      _at(104, 158, _sheet(pad: const EdgeInsets.symmetric(horizontal: 10), radius: AppRadius.pill, child: Row(children: [_tick(), const SizedBox(width: 10), _bar(76, color: mark)])), w: 132, h: 36),
    ],
    // The day's code at the gate, and who may come.
    EmptyArt.gatePass => [
      _at(50, 26, _sheet(child: Column(children: [_bar(92, h: 6), const SizedBox(height: 12), Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [for (var i = 0; i < 6; i++) _fill(c.brand, radius: AppRadius.xs, align: Alignment.center, child: SizedBox(width: 30, height: 38, child: Center(child: _bar(12, color: _on(c.brand), h: 14))))]), const SizedBox(height: 12), _bar(130, h: 6)])), w: 240, h: 106),
      _at(50, 144, _row(_disc(amber, icon: PhosphorIconsFill.user), 86, 54, end: _tick()), w: 240, h: 48),
    ],
    // A sealed certificate on top of a copy.
    EmptyArt.certificates => [
      _at(74, 34, _fill(line, radius: AppRadius.sm), w: 212, h: 138, turn: .08),
      _at(60, 30, _sheet(pad: const EdgeInsets.all(8), radius: AppRadius.sm, child: _fill(paper, radius: AppRadius.xs, border: Border.all(color: c.brand, width: 1.5), pad: const EdgeInsets.symmetric(vertical: 16), child: Column(children: [_bar(60, h: 6), const SizedBox(height: 12), _bar(126, color: mark, h: 11), const SizedBox(height: 12), _bar(150, h: 6), const SizedBox(height: 8), _bar(104, h: 6)]))), w: 212, h: 140),
      for (final x in const [214.0, 232.0]) _at(x, 150, _fill(warn, radius: AppRadius.hair), w: 14, h: 38, turn: x < 220 ? .22 : -.22),
      _at(204, 124, _disc(warn, size: 54, icon: PhosphorIconsFill.star)),
    ],
    // A teacher's times, one of them booked.
    EmptyArt.meetings => [
      _at(44, 26, Row(children: [_disc(pink, size: 34), const SizedBox(width: 10), _two(98, 62)])),
      for (var i = 0; i < 12; i++)
        _at(44.0 + i % 4 * 64, 74.0 + i ~/ 4 * 40, i == 6
            ? _fill(c.brand, radius: AppRadius.sm, align: Alignment.center, child: Icon(PhosphorIconsBold.check, size: 16, color: _on(c.brand)))
            : _fill(const [1, 4, 11].contains(i) ? hollow : paper, radius: AppRadius.sm, align: Alignment.center, child: _bar(28, color: const [1, 4, 11].contains(i) ? line : mark, h: 6)), w: 58, h: 34),
    ],
    // A visitor's badge, and the gate letting them in.
    EmptyArt.visitors => [
      for (final (x, turn) in const [(140.0, .24), (194.0, -.24)]) _at(x, -14, _fill(c.brand, radius: AppRadius.hair), w: 7, h: 62, turn: -turn),
      _at(104, 40, _sheet(pad: EdgeInsets.zero, child: Column(children: [
        const SizedBox(height: 10),
        _bar(32, color: ground),
        const SizedBox(height: 10),
        _disc(amber, size: 50, icon: PhosphorIconsFill.user),
        const SizedBox(height: 10),
        _bar(70, color: mark),
        const SizedBox(height: 6),
        _bar(46, h: 6),
        const Spacer(),
        Container(height: 24, decoration: BoxDecoration(color: c.brand, borderRadius: const BorderRadius.vertical(bottom: Radius.circular(AppRadius.field))), alignment: Alignment.center, child: _bar(74, color: _on(c.brand))),
      ])), w: 132, h: 158),
      _at(218, 128, _disc(ok, size: 44, icon: PhosphorIconsBold.signIn)),
    ],
    // A form with its answers ticked and signed.
    EmptyArt.forms => [
      _at(84, 15, _sheet(pad: const EdgeInsets.all(16), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        _bar(92, color: mark, h: 10),
        const SizedBox(height: 16),
        for (final (i, w) in const [84.0, 104.0, 68.0].indexed) ...[
          Row(children: [i < 2 ? _fill(ok, radius: AppRadius.xs, child: SizedBox.square(dimension: 22, child: Icon(PhosphorIconsBold.check, size: 13, color: _on(ok)))) : _fill(hollow, radius: AppRadius.xs, child: const SizedBox.square(dimension: 22)), const SizedBox(width: 10), _bar(w)]),
          const SizedBox(height: 10),
        ],
        const SizedBox(height: 4),
        SizedBox(width: 84, height: 24, child: CustomPaint(painter: _Signature(c.brand))),
        _bar(108, h: 2),
      ])), w: 172, h: 184),
    ],
    // One choice taken, two left.
    EmptyArt.options => [
      for (final (i, w) in const [96.0, 74.0, 112.0].indexed)
        _at(52, 28.0 + i * 56, i == 0
            ? _fill(c.brand, pad: const EdgeInsets.symmetric(horizontal: 12), child: Row(children: [_disc(_on(c.brand), size: 24), const SizedBox(width: 12), _two(w, 62, on: _on(c.brand))]))
            : _sheet(pad: const EdgeInsets.symmetric(horizontal: 12), radius: AppRadius.md, child: Row(children: [Container(width: 24, height: 24, decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: line, width: 3))), const SizedBox(width: 12), _two(w, 48)])), w: 236, h: 48),
      _at(69, 44, Icon(PhosphorIconsBold.check, size: 14, color: c.brand)),
    ],
    // A day's page, read at home.
    EmptyArt.diary => [
      _at(44, 32, _sheet(pad: const EdgeInsets.all(16), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [_bar(40, color: c.brand, h: 20), const SizedBox(height: 16), for (final w in const [92.0, 80.0, 92.0, 52.0]) ...[_bar(w, h: 6), const SizedBox(height: 10)]])), w: 128, h: 150),
      _at(168, 32, _sheet(pad: const EdgeInsets.all(16), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [_chip(38, violet), const SizedBox(height: 12), for (final w in const [96.0, 84.0, 96.0]) ...[_bar(w, h: 6), const SizedBox(height: 10)]])), w: 128, h: 150),
      _at(168, 40, _fill(line, radius: AppRadius.hair), w: 3, h: 134),
      _at(246, 142, _disc(ok, size: 40, icon: PhosphorIconsBold.checks)),
    ],
    // The day's hours, and the leave that is left.
    EmptyArt.staffDay => [
      _at(36, 46, CustomPaint(painter: _Clock(paper, c.brand, line)), w: 122, h: 122),
      for (final (i, (color, much)) in [(teal, .78), (violet, .5), (amber, .9)].indexed)
        _at(186, 42.0 + i * 46, _sheet(pad: const EdgeInsets.symmetric(horizontal: 12, vertical: 8), radius: AppRadius.sm, child: Column(mainAxisAlignment: MainAxisAlignment.spaceEvenly, crossAxisAlignment: CrossAxisAlignment.start, children: [_bar(44, color: mark), _track(much, color)])), w: 120, h: 38),
    ],
    // A service book, and what is written in it.
    EmptyArt.service => [
      _at(40, 30, _fill(c.brand, child: Row(children: [Container(width: 16, color: _on(c.brand).withValues(alpha: .24)), Expanded(child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [Icon(PhosphorIconsFill.graduationCap, size: 38, color: _on(c.brand)), const SizedBox(height: 12), _bar(52, color: _on(c.brand)), const SizedBox(height: 6), _bar(34, color: _on(c.brand).withValues(alpha: .5), h: 6)]))])), w: 112, h: 154),
      _at(190, 46, _bar(3, h: 120)),
      for (final (i, (color, a, b)) in [(blue, 84.0, 58.0), (ok, 66.0, 88.0), (warn, 92.0, 50.0)].indexed) ...[
        _at(180, 40.0 + i * 52, _disc(color, size: 23)),
        _at(216, 41.0 + i * 52, _two(a, b)),
      ],
    ],
    // A month's pay, worked out.
    EmptyArt.payslips => [
      _at(118, 30, _fill(line), w: 168, h: 152, turn: .09),
      _at(70, 24, _sheet(pad: EdgeInsets.zero, radius: AppRadius.md, child: Column(children: [
        Container(height: 40, padding: const EdgeInsets.symmetric(horizontal: 16), decoration: BoxDecoration(color: c.brand, borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadius.md))), child: _ends(_bar(62, color: _on(c.brand)), _bar(30, color: _on(c.brand).withValues(alpha: .5), h: 6))),
        const SizedBox(height: 16),
        for (final (a, b) in const [(70.0, 34.0), (54.0, 28.0), (78.0, 30.0)]) Padding(padding: const EdgeInsets.fromLTRB(16, 0, 16, 12), child: _ends(_bar(a, h: 6), _bar(b, h: 6))),
        Padding(padding: const EdgeInsets.symmetric(horizontal: 12), child: _fill(ok, radius: AppRadius.sm, pad: const EdgeInsets.symmetric(horizontal: 10, vertical: 10), child: _ends(_bar(44, color: _on(ok)), _bar(56, color: _on(ok), h: 9)))),
      ])), w: 184, h: 166),
    ],
    // Nothing waits: good news.
    EmptyArt.notifications => [
      for (final (size, color) in [(188.0, hollow), (136.0, c.dark ? _step(.16) : _step(.28))]) _at(170 - size / 2, 107 - size / 2, _disc(color, size: size)),
      _at(126, 63, _disc(ok, size: 88, icon: PhosphorIconsBold.check)),
      _at(48, 46, _tile(PhosphorIconsFill.bell, violet, size: 40), turn: -.14),
      _at(252, 130, _tile(AppIcons.notices, blue, size: 40), turn: .12),
    ],
    // A teacher's classes, each in its colour, with what is done for it.
    EmptyArt.classes => [
      for (final (x, y, color) in [(34.0, 26.0, green), (178.0, 42.0, blue)])
        _at(x, y, _sheet(pad: EdgeInsets.zero, child: Column(children: [
          Container(height: 72, padding: const EdgeInsets.all(12), alignment: Alignment.topLeft, decoration: BoxDecoration(color: color, borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadius.field))), child: _two(64, 42, on: _on(color))),
          const Spacer(),
          Row(mainAxisAlignment: MainAxisAlignment.spaceEvenly, children: [for (final icon in [AppIcons.attendance, AppIcons.exams, AppIcons.homework]) _fill(hollow, radius: AppRadius.sm, child: SizedBox.square(dimension: 30, child: Icon(icon, size: 17, color: mark)))]),
          const Spacer(),
        ])), w: 128, h: 142),
    ],
    // The class by roll number.
    EmptyArt.roster => [
      for (final (i, (color, w)) in [(teal, 96.0), (amber, 122.0), (pink, 84.0), (blue, 108.0), (green, 96.0)].indexed)
        _at(44, 20.0 + i * 46, _sheet(pad: const EdgeInsets.symmetric(horizontal: 12), radius: AppRadius.md, child: Row(children: [_bar(12, color: mark, h: 9), const SizedBox(width: 12), _disc(color, size: 24), const SizedBox(width: 12), _bar(w), const Spacer(), Icon(PhosphorIconsBold.caretRight, size: 12, color: mark)])), w: 252, h: 40),
    ],
    // The roll, marked.
    EmptyArt.rollCall => [
      for (final (i, (w, color, icon)) in [(92.0, ok, PhosphorIconsBold.check), (116.0, ok, PhosphorIconsBold.check), (80.0, bad, PhosphorIconsBold.x), (104.0, ok, PhosphorIconsBold.check), (88.0, warn, PhosphorIconsBold.clock)].indexed)
        _at(44, 20.0 + i * 46, _sheet(pad: const EdgeInsets.fromLTRB(12, 0, 6, 0), radius: AppRadius.md, child: Row(children: [_disc(line, size: 24), const SizedBox(width: 10), _bar(w, color: mark), const Spacer(), _fill(color, radius: AppRadius.sm, child: SizedBox(width: 62, height: 28, child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [Icon(icon, size: 12, color: _on(color)), const SizedBox(width: 6), _bar(24, color: _on(color), h: 6)])))])), w: 252, h: 40),
    ],
    // A marks sheet, half filled in.
    EmptyArt.marks => [
      _at(44, 24, _sheet(pad: EdgeInsets.zero, child: Column(children: [
        Container(height: 36, padding: const EdgeInsets.symmetric(horizontal: 16), decoration: BoxDecoration(color: c.brand, borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadius.field))), child: _ends(_bar(58, color: _on(c.brand)), _bar(34, color: _on(c.brand).withValues(alpha: .55), h: 6))),
        for (final (i, w) in const [92.0, 116.0, 80.0, 104.0].indexed)
          Padding(padding: const EdgeInsets.fromLTRB(16, 10, 12, 0), child: _ends(_bar(w), i < 2 ? _fill(mark, radius: AppRadius.xs, child: SizedBox(width: 48, height: 28, child: Center(child: _bar(20, color: paper)))) : i == 2 ? _fill(paper, radius: AppRadius.xs, border: Border.all(color: c.brand, width: 2), child: const SizedBox(width: 44, height: 24)) : _fill(hollow, radius: AppRadius.xs, child: const SizedBox(width: 48, height: 28)))),
      ])), w: 252, h: 220),
    ],
    // The pile is marked.
    EmptyArt.grading => [
      for (final (x, y, turn) in const [(104.0, 34.0, .13), (88.0, 32.0, -.1)]) _at(x, y, _fill(line, radius: AppRadius.sm), w: 142, h: 156, turn: turn),
      _at(98, 26, _sheet(pad: const EdgeInsets.all(16), radius: AppRadius.sm, child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [_bar(74, color: mark, h: 10), const SizedBox(height: 16), for (final w in const [110.0, 96.0, 110.0, 70.0, 92.0]) ...[_bar(w, h: 6), const SizedBox(height: 10)]])), w: 142, h: 158),
      _at(194, 122, _disc(ok, size: 62, icon: PhosphorIconsBold.check)),
    ],
    // The week's topics along their path, two of them done.
    EmptyArt.learning => [
      _at(63, 44, _bar(4, h: 128)),
      for (final (i, (a, b)) in const [(112.0, 72.0), (92.0, 104.0), (126.0, 60.0)].indexed) ...[
        _at(50, 32.0 + i * 56, i < 2 ? _tick(size: 30) : Container(width: 30, height: 30, decoration: BoxDecoration(color: ground, shape: BoxShape.circle, border: Border.all(color: mark, width: 4)))),
        _at(96, 22.0 + i * 56, _sheet(pad: const EdgeInsets.symmetric(horizontal: 12), radius: AppRadius.md, child: Row(children: [_two(a, b)])), w: 204, h: 48),
      ],
    ],
    // A child's day: what they ate, how they slept, how they were.
    EmptyArt.daily => [
      _at(40, 24, _sheet(pad: const EdgeInsets.symmetric(horizontal: 12), child: Row(children: [_disc(teal, size: 32), const SizedBox(width: 10), _two(104, 66), const Spacer(), _tick()])), w: 260, h: 54),
      for (final (i, (icon, color)) in [(PhosphorIconsFill.forkKnife, amber), (PhosphorIconsFill.moonStars, violet), (PhosphorIconsFill.heart, pink)].indexed)
        _at(40.0 + i * 90, 88, _fill(color, radius: AppRadius.field, pad: const EdgeInsets.symmetric(vertical: 16), child: Column(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [Icon(icon, size: 34, color: _on(color)), _bar(44, color: _on(color))])), w: 80, h: 100),
    ],
    // A skill grows, step by step.
    EmptyArt.progress => [
      for (final (i, icon) in const [PhosphorIconsFill.circle, PhosphorIconsFill.plant, PhosphorIconsFill.flowerTulip, PhosphorIconsFill.flower, PhosphorIconsFill.star].indexed) ...[
        _at(38.0 + i * 54, 158.0 - i * 24, _fill(i == 4 ? amber : Color.lerp(ground, green, .36 + i * .21)!, radius: AppRadius.sm), w: 48, h: 90.0 + i * 24),
        _at(38.0 + i * 54, 122.0 - i * 24, Icon(icon, size: i == 0 ? 16 : 30, color: i == 4 ? amber : green), w: 48, h: 32),
      ],
    ],
    // What the school knows, and what it gives.
    EmptyArt.health => [
      _at(36, 52, _tile(PhosphorIconsFill.firstAid, pink, size: 108)),
      for (final (i, (icon, color, a, b)) in [(PhosphorIconsFill.warning, warn, 62.0, 44.0), (PhosphorIconsFill.pill, blue, 74.0, 50.0), (PhosphorIconsFill.heartbeat, green, 54.0, 66.0)].indexed)
        _at(162, 30.0 + i * 54, _row(_tile(icon, color, size: 28), a, b), w: 146, h: 46),
    ],
    // The afternoon at school, from coming in to going home.
    EmptyArt.daycare => [
      for (var i = 0; i < 5; i++) _at(54.0 + i * 55, 40, _bar(12, color: mark, h: 6)),
      for (var i = 0; i < 5; i++) _at(59.0 + i * 55, 58, _bar(2, h: 112)),
      for (final (x, y, w, color, icon) in [(60.0, 64.0, 166.0, teal, PhosphorIconsFill.puzzlePiece), (115.0, 102.0, 110.0, violet, PhosphorIconsFill.moonStars), (60.0, 140.0, 220.0, amber, PhosphorIconsFill.houseLine)])
        _at(x, y, _fill(color, radius: AppRadius.sm, pad: const EdgeInsets.symmetric(horizontal: 10), child: Row(children: [Icon(icon, size: 16, color: _on(color)), const SizedBox(width: 8), _bar(w * .36, color: _on(color))])), w: w, h: 30),
    ],
    // A plate of the day's food.
    EmptyArt.menu => [
      _at(38, 52, Icon(PhosphorIconsFill.forkKnife, size: 44, color: mark), h: 110),
      _at(95, 32, _disc(paper, size: 150)),
      _at(109, 46, Container(width: 122, height: 122, decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: hollow, width: 4)))),
      for (final (x, y, icon, color) in [(120.0, 64.0, PhosphorIconsFill.orange, warn), (172.0, 62.0, PhosphorIconsFill.carrot, green), (146.0, 108.0, PhosphorIconsFill.cookie, pink)]) _at(x, y, _disc(color, size: 48, icon: icon)),
      _at(258, 62, _sheet(pad: const EdgeInsets.fromLTRB(10, 12, 0, 0), radius: AppRadius.sm, child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [_two(34, 26), const SizedBox(height: 12), _two(26, 36)])), w: 58, h: 90),
    ],
    // A child goes home with someone the family named, and the gate keeps who.
    EmptyArt.handover => [
      _at(52, 42, _disc(amber, size: 92, icon: PhosphorIconsFill.user)),
      _at(178, 30, _disc(violet, size: 112, icon: PhosphorIconsFill.user)),
      _at(137, 74, Container(decoration: BoxDecoration(color: ground, shape: BoxShape.circle), padding: const EdgeInsets.all(6), child: _tick(size: 40))),
      _at(90, 158, _sheet(pad: const EdgeInsets.symmetric(horizontal: 12), radius: AppRadius.pill, child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [_bar(64, color: mark), const SizedBox(width: 8), _bar(40)])), w: 160, h: 34),
    ],
    EmptyArt.search => const [],
  };

  Widget _ends(Widget a, Widget b) => Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [a, b]);

  Widget _track(double much, Color color) => Stack(
    children: [
      _bar(double.infinity, color: hollow, h: 8),
      FractionallySizedBox(widthFactor: much, child: _bar(double.infinity, color: color, h: 8)),
    ],
  );

  Widget _notice(Color tag, double tagWide, double title) => _sheet(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [_chip(tagWide, tag), const SizedBox(height: 12), _bar(title, color: mark, h: 10), const SizedBox(height: 12), for (final f in const [1.0, .86, .6]) ...[FractionallySizedBox(widthFactor: f, child: _bar(double.infinity, h: 6)), const SizedBox(height: 8)]],
    ),
  );

  Widget _bubble(Color color, List<double> lines, {bool mine = false}) => _fill(
    color,
    radius: AppRadius.field,
    pad: const EdgeInsets.symmetric(horizontal: 16),
    child: Column(
      mainAxisAlignment: MainAxisAlignment.center,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [for (final (i, w) in lines.indexed) Padding(padding: EdgeInsets.only(top: i == 0 ? 0 : 8), child: _bar(w, color: mine ? _on(color) : i == 0 ? mark : line))],
    ),
  );

  Widget _ticket() => Stack(
    children: [
      Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Container(
          width: 84,
          decoration: BoxDecoration(color: c.brand, borderRadius: const BorderRadius.horizontal(left: Radius.circular(AppRadius.field))),
          child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [_bar(30, color: _on(c.brand).withValues(alpha: .6), h: 6), const SizedBox(height: 10), _bar(40, color: _on(c.brand), h: 24), const SizedBox(height: 10), _bar(24, color: _on(c.brand).withValues(alpha: .6), h: 6)]),
        ),
        Expanded(
          child: Container(
            padding: const EdgeInsets.fromLTRB(20, 20, 16, 16),
            decoration: BoxDecoration(color: paper, borderRadius: const BorderRadius.horizontal(right: Radius.circular(AppRadius.field))),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              _bar(118, color: mark, h: 11),
              const SizedBox(height: 10),
              _bar(84, h: 6),
              const Spacer(),
              Row(children: [for (final p in [pink, teal, amber]) Align(widthFactor: .74, child: Container(decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: paper, width: 2)), child: _disc(p, size: 26))), const Spacer(), _chip(26, ok)]),
            ]),
          ),
        ),
      ]),
      for (final y in const [-9.0, 113.0]) _at(75, y, _disc(ground, size: 18)),
    ],
  );
}

class _Ring extends CustomPainter {
  _Ring(this.value, this.color, this.track);

  final double value;
  final Color color;
  final Color track;

  @override
  void paint(Canvas canvas, Size size) {
    final r = (Offset.zero & size).deflate(8);
    final p = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 16
      ..strokeCap = StrokeCap.round;
    canvas
      ..drawArc(r, 0, math.pi * 2, false, p..color = track)
      ..drawArc(r, -math.pi / 2, math.pi * 2 * value, false, p..color = color);
  }

  @override
  bool shouldRepaint(_Ring old) => old.color != color || old.track != track;
}

/// A till receipt: its foot is cut in points.
class _Receipt extends CustomPainter {
  _Receipt(this.paper, this.shade);

  final Color paper;
  final Color shade;

  @override
  void paint(Canvas canvas, Size size) {
    final path = Path()..moveTo(0, 10)..quadraticBezierTo(0, 0, 10, 0)..lineTo(size.width - 10, 0)..quadraticBezierTo(size.width, 0, size.width, 10)..lineTo(size.width, size.height - 8);
    const points = 9;
    for (var i = 1; i <= points * 2; i++) {
      path.lineTo(size.width - size.width * i / (points * 2), i.isOdd ? size.height : size.height - 8);
    }
    path.close();
    canvas
      ..drawShadow(path, shade, 8, false)
      ..drawPath(path, Paint()..color = paper);
  }

  @override
  bool shouldRepaint(_Receipt old) => old.paper != paper;
}

/// The bus's road round the school, with its middle line.
class _Road extends CustomPainter {
  _Road(this.road, this.middle);

  final Color road;
  final Color middle;

  @override
  void paint(Canvas canvas, Size size) {
    final path = Path()
      ..moveTo(-10, 52)
      ..lineTo(252, 52)
      ..cubicTo(308, 52, 308, 104, 252, 104)
      ..lineTo(104, 104)
      ..cubicTo(52, 104, 52, 160, 104, 160)
      ..lineTo(350, 160);
    final p = Paint()..style = PaintingStyle.stroke;
    canvas.drawPath(path, p..color = road..strokeWidth = 20);
    for (final m in path.computeMetrics()) {
      for (var d = 0.0; d < m.length; d += 18) {
        canvas.drawPath(m.extractPath(d, d + 8), p..color = middle..strokeWidth = 2);
      }
    }
  }

  @override
  bool shouldRepaint(_Road old) => old.road != road || old.middle != middle;
}

class _Signature extends CustomPainter {
  _Signature(this.ink);

  final Color ink;

  @override
  void paint(Canvas canvas, Size size) => canvas.drawPath(
    Path()
      ..moveTo(4, 16)
      ..cubicTo(14, -6, 24, -2, 18, 14)
      ..cubicTo(14, 26, 34, 8, 40, 8)
      ..cubicTo(46, 8, 36, 20, 46, 18)
      ..cubicTo(56, 16, 58, 6, 64, 10)
      ..cubicTo(68, 14, 74, 14, 82, 8),
    Paint()
      ..color = ink
      ..style = PaintingStyle.stroke
      ..strokeWidth = 3
      ..strokeCap = StrokeCap.round,
  );

  @override
  bool shouldRepaint(_Signature old) => old.ink != ink;
}

/// The hour a day starts.
class _Clock extends CustomPainter {
  _Clock(this.face, this.hands, this.ticks);

  final Color face;
  final Color hands;
  final Color ticks;

  @override
  void paint(Canvas canvas, Size size) {
    final o = size.center(Offset.zero);
    final r = size.width / 2;
    Offset at(double turn, double far) => o + Offset(math.sin(turn * math.pi * 2), -math.cos(turn * math.pi * 2)) * (r * far);
    final p = Paint()
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round;
    canvas
      ..drawCircle(o, r, Paint()..color = face)
      ..drawCircle(o, r - 4, p..color = hands..strokeWidth = 8);
    for (var i = 0; i < 12; i++) {
      canvas.drawLine(at(i / 12, .74), at(i / 12, i % 3 == 0 ? .64 : .7), p..color = ticks..strokeWidth = 4);
    }
    canvas
      ..drawLine(o, at(8 / 12, .36), p..color = hands..strokeWidth = 7)
      ..drawLine(o, at(0, .54), p..strokeWidth = 5)
      ..drawCircle(o, 6, Paint()..color = hands);
  }

  @override
  bool shouldRepaint(_Clock old) => old.face != face || old.hands != hands;
}
