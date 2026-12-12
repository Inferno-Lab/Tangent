// Presses everything in the app, as one role, on the running school (test/support/harness.dart), and follows every sheet,
// dialog, tab and screen a press opens, to whatever depth it goes. Not part of the normal suite:
//   flutter test test/tool/crawl_test.dart --dart-define=CRAWL_DIR=out --dart-define=CRAWL_ROLE=teacher
// Writes out/app-<role>.cov: every control either pressed (with what it did, and any exception, overflow or refused screen)
// or skipped (with why). Controls are found as a screen reader finds them, so one with no spoken name is listed too.
// A state is reached again by going back to its start and replaying its presses. The walk ends because a state seen before
// (the same words, digits aside) is not explored again and a control is pressed once per screen or popup. Data changes.
@Tags(['school'])
library;

import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/routes/app_pages.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/services/theme_service.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_theme.dart';
import 'package:tangent/core/translations/app_translations.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/features/shell/controllers/shell_controller.dart';

import '../support/harness.dart';
import '../support/routes.dart';

const _dir = String.fromEnvironment('CRAWL_DIR');
const _roleName = String.fromEnvironment('CRAWL_ROLE', defaultValue: 'parent');
// CRAWL_PART=i/n crawls every n-th starting screen from the i-th, into app-<role>-<i>.cov: an app session lasts fifteen
// minutes (tools/dataset/app-sessions.mjs), so a long role is crawled in parts with fresh sessions between them.
const _part = String.fromEnvironment('CRAWL_PART', defaultValue: '0/1');
final _partOf = int.parse(_part.split('/')[0]);
final _parts = int.parse(_part.split('/')[1]);
final _outName = _parts == 1 ? _roleName : '$_roleName-$_partOf';
// Leaving the session is never pressed: the rest of the walk needs it.
final _skip = RegExp('^(sign out|log out)', caseSensitive: false);
// What acts (sends, saves, decides) is pressed after what only opens or shows, so it changes nothing still to check.
final _acts = RegExp('^(send|save|submit|pay|apply|approve|decline|reject|delete|remove|mark|confirm|yes|done|cancel request)',
    caseSensitive: false);

/// Which widgets a control is (the one that owns its semantics, then its parents): where a finding is in the code.
final _ours = <String>{};

String _where(WidgetTester tester, SemanticsNode n) {
  if (_ours.isEmpty) {
    // Widget class names declared in lib/: the parts of a chain worth reading.
    for (final f in Directory('lib').listSync(recursive: true).whereType<File>().where((f) => f.path.endsWith('.dart'))) {
      for (final m in RegExp(r'^class (\w+) extends (?:Stateless|Stateful)Widget', multiLine: true).allMatches(f.readAsStringSync())) {
        _ours.add(m.group(1)!);
      }
    }
  }
  for (final e in tester.allElements) {
    if (e.renderObject?.debugSemantics?.id != n.id) continue;
    final chain = <String>[e.widget.runtimeType.toString()];
    e.visitAncestorElements((a) {
      // Our widgets only (lib/), so the chain names the code to change.
      final name = a.widget.runtimeType.toString();
      final ours = _ours.contains(name);
      if (ours || chain.length < 2) chain.add(name);
      return chain.length < 8;
    });
    return chain.join(' < ');
  }
  return '?';
}

String _name(SemanticsNode n) {
  final d = n.getSemanticsData();
  final s = [d.label, d.tooltip, d.value, d.hint].firstWhere((x) => x.trim().isNotEmpty, orElse: () => '');
  return s.replaceAll(RegExp(r'\s+'), ' ').trim();
}

class _Item {
  _Item(this.n, this.i, this.k, this.of, this.node);
  final String n;
  final int i;
  final int k;
  final int of;
  /// The node it was read from, so a finding names this one and not whatever sits at its index later.
  final SemanticsNode node;
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(loadAppFonts);

  testWidgets('crawl $_roleName', skip: _dir == '', timeout: Timeout.none, (tester) async {
    final role = UserRole.values.byName(_roleName);
    final semantics = tester.ensureSemantics();
    await bootLive();
    // A link opened (a receipt, a calendar, a map) leaves the app on a phone; here it is answered as opened, not a problem.
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('plugins.flutter.io/url_launcher'), (call) async => true);
    Get.testMode = false;
    tester.view.physicalSize = const Size(390 * 3, 844 * 3);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    await real(tester, () => signIn(role));
    final details = (await real(tester, () => detailRoutes(role)))!;
    await tester.pumpWidget(
      GetMaterialApp(
        translations: AppTranslations(),
        locale: const Locale('en'),
        fallbackLocale: const Locale('en'),
        theme: AppTheme.build(AppColors.light),
        initialRoute: AppRoutes.shell,
        getPages: AppPages.pages,
        builder: (context, child) => ToastHost(child: child ?? const SizedBox.shrink()),
      ),
    );
    final problems = <String>[];
    final original = FlutterError.onError;
    final errLog = File('$_dir/app-$_outName.errors')..createSync(recursive: true);
    errLog.writeAsStringSync('');
    FlutterError.onError = (d) {
      problems.add(d.exceptionAsString().split('\n').first);
      // The whole report (which widget, its stack) once per kind, to find the cause.
      errLog.writeAsStringSync('${'=' * 80}\n$d\n', mode: FileMode.append);
    };

    Future<void> settle() async {
      for (var i = 0; i < 12; i++) {
        await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 40)));
        await tester.pump(const Duration(milliseconds: 120));
      }
      // A language picked is put back: in Hindi every name is new and the crawl went round the whole app again for 40
      // minutes (the app in each language is checked by SHOOT_LANG and check-pages --lang).
      final theme = Get.find<ThemeService>();
      if (theme.locale.value.languageCode != 'en') {
        await tester.runAsync(() => theme.setLocale(const Locale('en')));
        await settle();
      }
    }

    String bad() {
      final e = tester.takeException();
      if (e != null) problems.add('$e'.split('\n').first);
      for (final refused in ['errors.forbidden_title', 'errors.unavailable_title']) {
        if (find.text(refused.tr).evaluate().isNotEmpty) problems.add('shows "${refused.tr}"');
      }
      final out = problems.toSet().map((p) => p.length > 160 ? p.substring(0, 160) : p).join(' ; ');
      problems.clear();
      return out.isEmpty ? '' : ' PROBLEMS: $out';
    }

    List<SemanticsNode> tappables() => find.semantics
        .byAction(SemanticsAction.tap)
        .evaluate()
        .where((n) => !n.isInvisible && !n.isMergedIntoParent && !n.getSemanticsData().flagsCollection.isHidden)
        .toList();
    List<_Item> items() {
      final all = tappables();
      final count = <String, int>{};
      return [
        for (final (k, n) in all.indexed)
          () {
            final name = _name(n);
            final i = count[name] ?? 0;
            count[name] = i + 1;
            return _Item(name, i, k, all.length, n);
          }(),
      ];
    }

    bool press(_Item it) {
      final all = tappables();
      final same = all.where((n) => _name(n) == it.n).toList();
      final node = it.i < same.length ? same[it.i] : (all.length == it.of ? all[it.k] : null);
      if (node == null) return false;
      tester.semantics.tap(find.semantics.byPredicate((n) => identical(n, node)));
      return true;
    }

    // Which layer is on top: the route and, over it, any sheet or dialog.
    String layer() => '${Get.currentRoute}|${Get.routing.route?.runtimeType}|${Get.isRegistered<ShellController>() ? Get.find<ShellController>().index.value : ''}'.replaceAll(RegExp('_[A-Za-z0-9]{6,}'), ':id');
    String sig() {
      final words = find.semantics.byPredicate((n) => !n.isInvisible && _name(n).isNotEmpty).evaluate().map(_name).join('¦');
      return '${layer()}|${words.replaceAll(RegExp(r'\d+'), '#')}';
    }

    final cov = <String>[];
    final out = File('$_dir/app-$_outName.cov')..createSync(recursive: true);
    out.writeAsStringSync('');
    void say(String line) {
      cov.add(line);
      out.writeAsStringSync('$line\n', mode: FileMode.append);
    }

    final pressed = <String>{};
    final detailSeen = <String>{};

    Future<void> walk(String start, Future<void> Function() open) async {
      final seen = <String>{};
      Future<bool> replay(List<_Item> trail) async {
        await open();
        await settle();
        for (final s in trail) {
          // A step that is gone for good (a one-time welcome, closed earlier) is passed over; the control itself is checked after.
          if (press(s)) await settle();
        }
        return true;
      }

      Future<void> explore(List<_Item> trail, String label) async {
        final st = sig();
        if (!seen.add(st)) return;
        final here = layer();
        final ind = '  ' * (trail.length + 1);
        final list = items()..sort((a, b) => (_acts.hasMatch(a.n) ? 1 : 0) - (_acts.hasMatch(b.n) ? 1 : 0));
        var atState = true;
        for (final it in list) {
          final lbl = '${label.isEmpty ? '' : '$label → '}${it.n.isEmpty ? '(no name)' : it.n}${it.i > 0 ? ' #${it.i + 1}' : ''}';
          // Read again: a field still laying out as a tab comes back has its name a moment later (what a screen reader hears).
          if (it.n.isEmpty && _name(it.node).isEmpty) {
            say('${ind}NO NAME (screen readers hear nothing): $lbl [${_where(tester, it.node)} ${it.node.getSemanticsData()}]');
          }
          if (_skip.hasMatch(it.n)) {
            say('${ind}SKIP never pressed: $lbl');
            continue;
          }
          if (!pressed.add('$here|${it.n.replaceAll(RegExp(r'\d+'), '#')}')) continue;
          if (!atState) {
            if (!await replay(trail) || !items().any((x) => (x.n == it.n && x.i == it.i) || (x.k == it.k && x.of == it.of))) {
              say('${ind}NOT REACHED AGAIN: $lbl');
              continue;
            }
          }
          final before = sig();
          final beforeLayer = layer();
          bad();
          if (!press(it)) {
            say('${ind}NOT FOUND: $lbl');
            continue;
          }
          await settle();
          final problems = bad();
          final now = sig();
          final nowLayer = layer();
          if (now == before) {
            say('${ind}PRESSED $lbl → NOTHING VISIBLE$problems');
            continue;
          }
          atState = false;
          final what = nowLayer == beforeLayer ? 'changes the screen' : 'opens $nowLayer';
          say('${ind}PRESSED $lbl → $what$problems');
          // A detail screen (a notice, a child...) is walked once for the whole role, from wherever it is reached first.
          final route = Get.currentRoute.replaceAll(RegExp('_[A-Za-z0-9]{6,}'), ':id');
          if (nowLayer != beforeLayer && route != start && !detailSeen.add(route)) continue;
          if (!seen.contains(now)) await explore([...trail, it], lbl);
        }
      }

      say('# $start');
      await replay([]);
      final first = bad();
      if (first.isNotEmpty) say('  OPENS WITH$first');
      await explore([], '');
    }

    await settle();
    final tabs = Get.find<ShellController>().tabs;
    var start = -1;
    bool mine() => ++start % _parts == _partOf;
    for (final (i, tab) in tabs.indexed) {
      if (!mine()) continue;
      await walk('tab $tab', () async {
        Get.offAllNamed<void>(AppRoutes.shell)?.ignore();
        await settle();
        Get.find<ShellController>().go(i);
      });
    }
    for (final route in [...routesFor(role), ...details]) {
      if (!mine()) continue;
      detailSeen.add(route.replaceAll(RegExp('_[A-Za-z0-9]{6,}'), ':id'));
      await walk(route, () async {
        Get.offAllNamed<void>(AppRoutes.shell)?.ignore();
        await settle();
        Get.toNamed<void>(route)?.ignore();
      });
    }
    debugPrint('crawled $_outName: ${cov.length} lines, ${cov.where((l) => l.contains('PROBLEMS')).length} with problems');
    await drain(tester);
    // Put back inside the test: the binding fails a test that leaves its own handler in place ("Some tests failed").
    FlutterError.onError = original;
    semantics.dispose();
  });
}
