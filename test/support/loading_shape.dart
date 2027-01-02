// What a screen shows while it loads stands where its content comes (the owner, 1 January 2027: the placeholders were in the
// wrong place). The app starts with the school's answers held back, as on a slow line, and Home is looked at; then they are let in
// and it is looked at again. Every other screen of the role is then opened the same way, with Home loaded, as people meet it. The
// test files beside this one each take a role, so they run side by side.
//   --dart-define=SHAPE_DIR=D:/out            saves each screen loading (.0) and loaded (.1), and what was measured
//   --dart-define=SHAPE_ONLY=fees             only the screens with that in their name (and Home)
//   --dart-define=SHAPE_AT=2027-01-04T10:30   as the app shows itself on that day and hour (an open school day, a lesson on)
//   --dart-define=SHAPE_DARK=true             in the dark theme
import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/routes/app_pages.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/services/school_profile_service.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_theme.dart';
import 'package:tangent/core/translations/app_translations.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/data/datasources/remote_datasource.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/features/auth/widgets/welcome_overlay.dart';
import 'package:tangent/features/shell/controllers/shell_controller.dart';
import 'package:tangent/features/teacher_tools/controllers/teacher_controller.dart';

import 'harness.dart';
import 'routes.dart';

const _dir = String.fromEnvironment('SHAPE_DIR');
const _only = String.fromEnvironment('SHAPE_ONLY');
const _at = String.fromEnvironment('SHAPE_AT');
const _dark = bool.fromEnvironment('SHAPE_DARK');
const _screen = Size(0.0 + int.fromEnvironment('SHAPE_W', defaultValue: 390), 0.0 + int.fromEnvironment('SHAPE_H', defaultValue: 844));

/// The school's answers wait behind [gate] while it is closed; [asked] are still on their way.
class _Held extends RemoteDataSource {
  _Held(super.client);

  static Completer<void>? gate;
  static int asked = 0;

  @override
  Future<dynamic> get(String path, {Map<String, dynamic>? query, String? language}) async {
    asked++;
    try {
      await gate?.future;
      return await super.get(path, query: query, language: language);
    } finally {
      asked--;
    }
  }
}

final _key = GlobalKey();

/// What is on the screen at one moment: the grey bars of a placeholder, each text, every line of them, everything drawn that a bar
/// can stand for (lines, icons, tiles, pictures), and every shape (cards, coloured blocks, outlined buttons).
class _Look {
  final bones = <Rect>[];
  final words = <({Rect at, String says})>[];
  final lines = <({Rect at, String says})>[];
  final marks = <Rect>[];
  final shapes = <Rect>[];
  bool empty = false;

  static _Look of(WidgetTester tester) {
    final look = _Look();
    void visit(Element e) {
      final w = e.widget;
      final o = e.renderObject;
      // Only what draws is measured: where a thing stands is worked out through everything above it, which takes time.
      final draws = w is DecoratedBox || w is ColoredBox || w is RawImage || w is CustomPaint || o is RenderParagraph;
      if (draws && o is RenderBox && o.hasSize && o.attached && e is RenderObjectElement) {
        final at = MatrixUtils.transformRect(o.getTransformTo(null), Offset.zero & o.size);
        // The page's own ground is no part of it.
        final part = at.overlaps(Offset.zero & _screen) && !(at.width >= _screen.width - 1 && at.height > 500);
        if (part && o is RenderParagraph) {
          // A count drawn into the words is a picture of its own.
          final says = o.text.toPlainText().replaceAll('\uFFFC', '').trim();
          final icon = says.runes.length == 1 && says.runes.first >= 0xE000;
          final boxes = o.getBoxesForSelection(TextSelection(baseOffset: 0, extentOffset: o.text.toPlainText().length));
          final rows = <double, Rect>{};
          for (final b in boxes) {
            final r = b.toRect().shift(at.topLeft);
            rows.update(r.top.roundToDouble(), (x) => x.expandToInclude(r), ifAbsent: () => r);
          }
          look.marks.addAll(rows.values);
          if (!icon && says.isNotEmpty && rows.isNotEmpty) {
            look.words.add((at: rows.values.first, says: says));
            look.lines.addAll([for (final r in rows.values) (at: r, says: says)]);
          }
        }
        final fills = switch (w) {
          DecoratedBox(decoration: final BoxDecoration d) => [d.color, d.gradient?.colors.first, if (d.border?.isUniform ?? false) d.border!.top.color],
          ColoredBox(:final color) => [color],
          _ => const <Color?>[],
        };
        final drawn = w is RawImage || (w is CustomPaint && (w.painter != null || w.foregroundPainter != null));
        if (part && (fills.any((c) => c != null && c.a > .05) || drawn) && at.width >= 6 && at.height >= 6) {
          look.shapes.add(at);
          if (at.width <= 72 && at.height <= 72) look.marks.add(at);
        }
      }
      if (w is SkeletonBox) {
        final o = e.renderObject! as RenderBox;
        final at = MatrixUtils.transformRect(o.getTransformTo(null), Offset.zero & o.size);
        if (at.overlaps(Offset.zero & _screen)) {
          look.bones.add(at);
          look.shapes.add(at);
        }
        return;
      }
      if (w is EmptyState || w is ErrorState) look.empty = true;
      // Room kept for words that are not shown.
      if (w is Visibility && !w.visible) return;
      e.debugVisitOnstageChildren(visit);
    }

    visit(_key.currentContext! as Element);
    return look;
  }
}

/// How well a placeholder foretells its page, and what is wrong with it.
({Map<String, Object> scores, List<String> wrong}) _compare(_Look a, _Look b) {
  final wrong = <String>[];
  String where(Rect r) => '${r.left.round()},${r.top.round()}';

  // Words that show while it loads stay, where they are: a count or a name that was not known yet is a bar, never "0 students".
  // A count may join them ("Due" becomes "Due · 5").
  for (final w in a.words) {
    final same = b.words.where((x) => x.says.startsWith(w.says)).toList();
    bool stays(Rect x) => (x.top - w.at.top).abs() <= 4 && ((x.left - w.at.left).abs() <= 4 || (x.center.dx - w.at.center.dx).abs() <= 4);
    if (same.isEmpty) {
      wrong.add('says “${w.says}” (${where(w.at)}) before it knows');
    } else if (!same.any((x) => stays(x.at))) {
      final to = same.map((x) => x.at).reduce((p, q) => (p.top - w.at.top).abs() <= (q.top - w.at.top).abs() ? p : q);
      wrong.add('“${w.says}” moves from ${where(w.at)} to ${where(to)}');
    }
  }

  // What comes: everything that was not there while it loaded.
  bool near(Rect x, Rect y) => x.inflate(8).overlaps(y);
  bool stood(Rect m, Iterable<Rect> before) => before.any((x) => (x.topLeft - m.topLeft).distance <= 3 && (x.width - m.width).abs() <= 3);
  final came = [for (final m in b.marks) if (!stood(m, a.marks)) m];
  final lines = [for (final l in b.lines) if (!stood(l.at, a.marks)) l]..sort((p, q) => p.at.top.compareTo(q.at.top));
  final scores = <String, Object>{'bones': a.bones.length, 'came': came.length};
  if (b.empty || came.isEmpty && a.bones.isEmpty) return (scores: scores..['empty'] = b.empty, wrong: wrong);

  // How many rows come is not known, so the two are compared down to where the shorter one ends; an outline much shorter than its
  // page says too little of it. The bars at the bottom of the screen, and what is under them, are left out.
  final foot = _screen.height - 110;
  double first(Iterable<Rect> of) => of.map((r) => r.top).fold(_screen.height, math.min);
  double last(Iterable<Rect> of) => math.min(foot, of.where((r) => r.top < foot).map((r) => r.bottom).fold(0, math.max));
  final top = math.min(first(a.bones), first(came));
  if (top >= foot) return (scores: scores, wrong: wrong);
  List<Rect> under(List<Rect> of) => of.where((r) => r.bottom > top).toList();
  final mine = under(a.shapes), theirs = under(b.shapes);
  final endA = last([...a.bones, ...mine]), endB = last([...came, ...theirs]);
  final stop = math.min(endA, endB);
  // A line of text counts for more than a tick.
  double share(List<Rect> of, bool Function(Rect) found) {
    double wide(Iterable<Rect> x) => x.fold(0, (sum, r) => sum + math.min(r.width, 200));
    return of.isEmpty ? 1 : wide(of.where(found)) / wide(of);
  }

  // The same ground is covered: a card, a button or a picture where one comes, the page's ground where nothing does. A line is no
  // ground: a bar stands for it.
  final cards = [for (final r in mine) if (r.height >= 30) r], coming = [for (final r in theirs) if (r.height >= 30) r];
  var both = 0, either = 0;
  for (var y = top; y < stop; y += 10) {
    for (var x = 5.0; x < _screen.width; x += 10) {
      final p = Offset(x, y + 5);
      final was = cards.any((r) => r.contains(p)), comes = coming.any((r) => r.contains(p));
      if (was && comes) both++;
      if (was || comes) either++;
    }
  }
  final ground = either < 60 ? 1.0 : both / either;
  final bars = [for (final r in a.bones) if (r.center.dy < stop) r];
  final shown = [for (final l in lines) if (l.at.center.dy < stop) l];
  bool foretells(Rect r) => came.any((x) => near(r, x));
  // A page that opened with what the one before it knew: what joins a card with its words on it ("HW due" on a lesson) had no bar.
  bool joins(Rect r) => a.bones.isEmpty && cards.any((x) => x.contains(r.center) && a.words.any((w) => x.contains(w.at.center)));
  bool foretold(Rect r) => a.bones.any((x) => near(r, x)) || joins(r);
  final true_ = share(bars, foretells), told = share([for (final l in shown) l.at], foretold);
  final reach = (endA - top) / math.max(1, endB - top);
  // The first line to come (a count on a tile aside) has its bar beside it: how far above or below it the nearest one ends.
  double apart(Rect x, Rect y) => math.max(0, math.max(x.top - y.bottom, y.top - x.bottom));
  final begins = shown.where((l) => l.says.length > 2).firstOrNull?.at;
  final starts = begins == null || bars.isEmpty ? 0.0 : bars.map((r) => apart(r, begins)).reduce(math.min);
  scores.addAll({'ground': ground.toStringAsFixed(2), 'true': true_.toStringAsFixed(2), 'told': told.toStringAsFixed(2), 'reach': reach.toStringAsFixed(2), 'starts': starts.round()});
  // Said beside the pictures, for who looks for what is off.
  scores.addAll({'alone': [for (final r in bars) if (!foretells(r)) where(r)], 'untold': [for (final l in shown) if (!foretold(l.at)) '${l.says} ${where(l.at)}']});
  if (ground < .6) wrong.add('covers other ground than what comes (${(ground * 100).round()}% the same)');
  if (true_ < .65) wrong.add('${((1 - true_) * 100).round()}% of its bars stand where nothing comes');
  if (told < .65) wrong.add('${((1 - told) * 100).round()}% of the words that come had no bar');
  if (reach < .6) wrong.add('ends ${(endB - endA).round()} px above where what comes ends');
  if (starts > 8) wrong.add('the first words to come are ${starts.round()} px from any bar');
  return (scores: scores, wrong: wrong);
}

Future<void> _save(WidgetTester tester, String name) => tester.runAsync(() async {
  final image = await (_key.currentContext!.findRenderObject()! as RenderRepaintBoundary).toImage();
  final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
  (File('$_dir/$name.png')..createSync(recursive: true)).writeAsBytesSync(bytes!.buffer.asUint8List());
});

/// Draws frames until what came has finished fading in.
Future<void> _frames(WidgetTester tester) async {
  for (var i = 0; i < 8; i++) {
    await tester.pump(const Duration(milliseconds: 150));
  }
}

/// Lets the screen's calls come back (real time), those that one answer leads to as well, and draws what they bring.
Future<void> _settle(WidgetTester tester) async {
  final since = Stopwatch()..start();
  for (var quiet = 0; quiet < 3 && since.elapsed < const Duration(seconds: 20); quiet = _Held.asked == 0 ? quiet + 1 : 0) {
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 15)));
    await tester.pump(const Duration(milliseconds: 20));
  }
  await _frames(tester);
}

/// Opens every screen of [role], loading and loaded, and fails with every one whose placeholder does not foretell it.
void loadingShapes(UserRole role) {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(loadAppFonts);
  testWidgets('a ${role.name}’s screens load where their content comes', skip: !inApp(role), (tester) async {
    tester.view.physicalSize = _screen;
    tester.view.devicePixelRatio = 1;
    tester.view.padding = const FakeViewPadding(top: 47);
    addTearDown(tester.view.reset);
    if (_at.isNotEmpty) {
      Clock.source = () => DateTime.parse(_at);
      addTearDown(() => Clock.source = DateTime.now);
    }
    final out = <String, dynamic>{};
    final wrong = <String>[];

    await bootLive(wrap: _Held.new);
    Get.testMode = false;
    // What the app reads of its school as it starts, before anybody is asked to sign in.
    final brand = await real(tester, () => Get.find<RemoteDataSource>().get('/v1/brand'));
    SchoolProfileService.apply(Map<String, dynamic>.from(brand as Map));
    await real(tester, () => signIn(role));
    await real(tester, markWelcomeSeen);
    // As people have it after their first day: Home has been open on this phone before.
    if (role == UserRole.teacher) await real(tester, TeacherHomeController().load);
    if (role == UserRole.parent) await real(tester, () => Get.find<RemoteDataSource>().post('/v1/f/consent', <String, dynamic>{}));
    final routes = {...routesFor(role), ...(await real(tester, () => detailRoutes(role)))!}..remove(AppRoutes.designSystem);

    /// Opens a screen with the answers held, looks at it, lets them in and looks again.
    Future<void> see(String name, FutureOr<void> Function() open) async {
      final gate = _Held.gate = Completer<void>();
      await open();
      // The page's own entrance is over before anything is looked at.
      await _frames(tester);
      final loading = _Look.of(tester);
      if (_dir.isNotEmpty) await _save(tester, '${role.name}/$name.0');
      _Held.gate = null;
      gate.complete();
      await _settle(tester);
      final loaded = _Look.of(tester);
      if (_dir.isNotEmpty) await _save(tester, '${role.name}/$name.1');
      final r = _compare(loading, loaded);
      if (tester.takeException() case final Object error) r.wrong.add('throws $error');
      out[name] = {...r.scores, 'wrong': r.wrong};
      wrong.addAll([for (final w in r.wrong) '$name: $w']);
    }

    await see(
      'tab0',
      () => tester.pumpWidget(
        RepaintBoundary(
          key: _key,
          child: GetMaterialApp(
            debugShowCheckedModeBanner: false,
            translations: AppTranslations(),
            locale: const Locale('en'),
            fallbackLocale: const Locale('en'),
            theme: AppTheme.build(_dark ? AppColors.blackboard : AppColors.light),
            initialRoute: AppRoutes.shell,
            getPages: AppPages.pages,
            builder: (context, child) => ToastHost(child: child ?? const SizedBox.shrink()),
          ),
        ),
      ),
    );
    final shell = Get.find<ShellController>();
    for (final (i, tab) in shell.tabs.indexed.skip(1)) {
      if (tab.contains(_only)) await see('tab$i-$tab', () => shell.go(i));
    }
    for (final route in routes.where((r) => r.contains(_only))) {
      await see(route.replaceAll('/', '_').substring(1), () => Get.toNamed<void>(route)?.ignore());
      Get.until((r) => r.isFirst);
      await _frames(tester);
    }
    if (_dir.isNotEmpty) (File('$_dir/${role.name}.json')..createSync(recursive: true)).writeAsStringSync(const JsonEncoder.withIndent(' ').convert(out));
    await tester.pumpWidget(const SizedBox.shrink());
    await drain(tester);
    expect(wrong, isEmpty, reason: 'These screens do not load where their content comes:\n${wrong.join('\n')}');
  });
}
