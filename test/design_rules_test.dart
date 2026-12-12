// The Chalk & Glass rules, checked over the app's screens and shared widgets so they cannot drift back. Each failure names
// the token to use instead. The theme itself (lib/core/theme) defines the tokens and is not checked.
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

const _space = [0, 1, 2, 4, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 56];
const _radii = [2, 7, 10, 12, 16, 20, 24, 28, 999];

/// Screens, sheets and shared widgets: where things are drawn. Controllers, data and the theme are not.
final _ui = Directory('lib')
    .listSync(recursive: true)
    .whereType<File>()
    .map((f) => f.path.replaceAll(r'\', '/'))
    .where((p) => p.endsWith('.dart') && !p.startsWith('lib/core/theme/'))
    .where((p) => !RegExp('/(bindings|controllers|datasources|repositories|models|translations)/').hasMatch(p))
    .toList();

/// The illustrations are drawings with their own colours and geometry.
bool _art(String p) => p.endsWith('empty_art.dart');

List<String> _hits(Iterable<String> files, RegExp re, [bool Function(RegExpMatch m)? bad]) => [
  for (final f in files)
    for (final (i, line) in File(f).readAsLinesSync().indexed)
      if (!line.trimLeft().startsWith('//'))
        for (final m in re.allMatches(line))
          if (bad?.call(m) ?? true) '$f:${i + 1}  ${line.trim()}',
];

/// The text of a call's arguments, from the "(" at [open] to its matching ")".
String _call(String s, int open) {
  var depth = 0;
  for (var i = open; i < s.length; i++) {
    if (s[i] == '(') depth++;
    if (s[i] == ')' && --depth == 0) return s.substring(open, i + 1);
  }
  return s.substring(open);
}

bool _off(String numbers, List<int> scale, {int max = 1 << 30}) => RegExp(r'-?\d+(\.\d+)?').allMatches(numbers).any((m) {
  final v = double.parse(m[0]!).abs();
  return v <= max && !scale.contains(v);
});

void main() {
  final features = _ui.where((p) => p.startsWith('lib/features/'));
  final drawn = _ui.where((p) => !_art(p));

  test('every colour comes from the palette', () {
    expect(_hits(drawn, RegExp(r'\bColor\(0x(?!00000000)|(?<![A-Za-z])Colors\.(?!transparent)\w+')), isEmpty,
        reason: 'use context.app (paper, ink, mariSoft…) or AppColors (mari, ok, subject(id)); the console can change each');
  });

  test('what is wrong is said under the field that is wrong', () {
    final all = Directory('lib/features').listSync(recursive: true).whereType<File>().map((f) => f.path.replaceAll(r'\', '/')).where((p) => p.endsWith('.dart'));
    expect(_hits(all, RegExp(r'ToastHelper\.show\(\w+\.message.*error')), isEmpty, reason: 'use showProblem(e): the field the server named, or a toast when there is none');
  });

  // One big size for every empty list or tab (the owner, 12 December 2026): the 64px search tile is only for a search or a
  // filter that matched nothing, or a thing that is gone; anything that is simply empty draws its full scene.
  test('an empty list draws its scene, not the search tile', () {
    final small = [
      for (final f in features)
        for (final m in RegExp(r'EmptyArt\.search').allMatches(File(f).readAsStringSync()))
          if (!RegExp(r"[tT]itle: '[\w.]*(gone|not_found|no_match|nothing|search\.start)").hasMatch(
              File(f).readAsStringSync().substring(m.start, (m.start + 400).clamp(0, File(f).readAsStringSync().length))))
            '$f  ${File(f).readAsStringSync().substring(m.start, (m.start + 120).clamp(0, File(f).readAsStringSync().length)).split('\n').take(2).join(' ').trim()}',
    ];
    expect(small, isEmpty, reason: 'an empty list or tab uses its EmptyArt scene (homework, teacher…); EmptyArt.search is for no match');
  });

  test('text is set from the type roles', () {
    expect(_hits(features, RegExp(r'\bhueText\(')), isEmpty, reason: 'use context.type.<role> or AppText.<role>');
    expect(_hits(drawn, RegExp(r'fontSize:\s*\d|fontWeight:|FontVariation\(')), isEmpty,
        reason: 'pick another role instead of changing its size or weight');
  });

  test('dates are in the person’s language, machine dates are not', () {
    // AppLocale.apply sets the language of every DateFormat; a language passed by hand throws on one intl does not know.
    expect(_hits(features, RegExp(r"DateFormat\('(?!yyyy-MM-dd)[^']*',|DateFormat\.\w+\([^)]")), isEmpty, reason: 'leave the locale out');
    expect(_hits(_ui, RegExp(r"DateFormat\('yyyy-MM-dd'\)")), isEmpty, reason: "a date for the server is DateFormat('yyyy-MM-dd', 'en')");
    expect(_hits(_ui, RegExp(r"\['M', 'T'|\['Mon', ")), isEmpty, reason: 'use Formatters.weekdayLetters');
  });

  test('nothing is written in English in a screen', () {
    expect(_hits(_ui, RegExp(r"""\b(?:Text|_tag|_row)\((?:context, )?(?:'[A-Z][a-z][^'$]*'|"[A-Z][a-z][^"$]*")(?!\.tr)""")), isEmpty, reason: 'a key and .tr, with its Hindi and Gujarati');
  });

  test('nothing pops the last screen (a black screen until the app is reopened)', () {
    final all = Directory('lib').listSync(recursive: true).whereType<File>().map((f) => f.path.replaceAll(r'\', '/')).where((p) => p.endsWith('.dart'));
    // Get.back and the system back keep the first screen; a raw pop, popUntil or a Get.until that can run past the first
    // screen empties the navigator.
    expect(_hits(all, RegExp(r'(?<!System)Navigator\.(of\([^)]*\)\.)?pop\(|\.popUntil\(|removeRoute\(')), isEmpty, reason: 'use Get.back, which keeps the first screen');
    expect(_hits(all, RegExp(r'Get\.until\((?![^;]*isFirst)')), isEmpty, reason: 'stop at the first screen too: `|| route.isFirst`');
  });

  test('motion is timed with AppMotion and the curve tokens', () {
    expect(_hits(_ui, RegExp(r'Duration\(milliseconds:|AppDurations\.')), isEmpty, reason: 'use AppMotion.press, t1–t4, spring, loop…');
    expect(_hits(_ui, RegExp(r'Curves\.(?!linear\b)\w+')), isEmpty, reason: 'use kEase (what moves), kFade (what fades or leaves), kSpring (under the finger), kLoop');
  });

  test('corners and spacing come from the scales', () {
    expect(_hits(drawn, RegExp(r'(?:BorderRadius|Radius)\.circular\((\d+(?:\.\d+)?)\)'), (m) => _off(m[1]!, _radii)), isEmpty,
        reason: 'radii are $_radii (AppRadius)');
    expect(_hits(drawn, RegExp(r'EdgeInsets(?:Directional)?\.\w+\(([^()]*)\)'), (m) => _off(m[1]!, _space, max: 56)), isEmpty,
        reason: 'spacing up to 56 is $_space');
    expect(_hits(drawn, RegExp(r'SizedBox\((?:width|height):\s*(\d+(?:\.\d+)?)\)|\b(?:spacing|runSpacing):\s*(\d+(?:\.\d+)?)'),
        (m) => _off(m[1] ?? m[2]!, _space, max: 56)), isEmpty, reason: 'gaps up to 56 are $_space');
  });

  test('glass is tinted with a solid colour or not at all', () {
    // Glass is a solid fill: a see-through tint is ignored and the theme's paper shows instead, so content coloured for
    // the tint (a light glass with dark ink) turned black on black in dark mode.
    expect(_hits(_ui, RegExp(r'\btint:[^,]*withValues\(alpha:\s*(0?\.\d+)'), (m) => double.parse(m[1]!) < .95), isEmpty,
        reason: 'pass an opaque tint (context.app.brand, AppColors.light.paper) or none, and colour the content for that fill');
  });

  test('nothing scrolls under the status bar', () {
    // A screen that draws its own frame (PageFrame has one) wraps its body in StatusCover: a list from the top edge otherwise
    // carries cards and text under the clock and battery. These start their lists below the bar, where the list clips.
    const below = {
      'lib/features/fees/screens/receipt_view.dart': 'the receipt list starts under the header (inset.top + 96)',
      'lib/features/gallery/screens/gallery_view.dart': "the viewer's only list is the row of thumbnails at the foot",
      'lib/features/search/screens/search_view.dart': 'results scroll inside the sheet that starts at inset.top + 84',
      'lib/features/teacher_tools/screens/grading_view.dart': 'the feedback list scrolls in the sheet under the paper',
    };
    final open = <String>[
      for (final f in _ui.where((p) => !p.endsWith('core/widgets/page.dart') && !below.containsKey(p)))
        for (final m in RegExp(r'\bScaffold\(').allMatches(File(f).readAsStringSync()))
          if (_call(File(f).readAsStringSync(), m.end - 1) case final call
              when RegExp(r'\b(ListView|CustomScrollView|SingleChildScrollView)\b').hasMatch(call) && !call.contains('StatusCover('))
            f,
    ];
    expect(open, isEmpty, reason: 'wrap the body in StatusCover (art: true where art fills the top edge at rest)');
  });

  test('a feature guard only guards an action', () {
    // SchoolConfig.allows says "not at this school" in a toast when it is false: asked while a screen was built (Fees' Pay
    // button, Library's Renew), the toast popped on every build at a school without the feature.
    final all = Directory('lib').listSync(recursive: true).whereType<File>().map((f) => f.path.replaceAll(r'\', '/')).where((p) => p.endsWith('.dart'));
    expect(_hits(all, RegExp(r'(?<!if \(!)SchoolConfig\.allows\(')), isEmpty,
        reason: 'what a screen shows is SchoolConfig.hasFeature; allows only as `if (!SchoolConfig.allows(key)) return`');
  });

  test('screens take taps through Pressable', () {
    // Swipes and long presses keep their GestureDetector; a tap does not.
    final taps = <String>[
      for (final f in features)
        for (final m in RegExp(r'\b(GestureDetector|InkWell)\(').allMatches(File(f).readAsStringSync()))
          // Only its own arguments count: the ones before `child:` (a tap inside the child belongs to the child).
          if (_call(File(f).readAsStringSync(), m.end - 1).split(RegExp(r'\bchild:')).first.contains(RegExp(r'\bonTap:')))
            '$f: ${m[1]}',
    ];
    expect(taps, isEmpty, reason: 'Pressable gives every tap the same press feedback and a semantics label');
  });
}
