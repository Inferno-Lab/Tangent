// The Chalk & Glass rules, checked over the app's screens and shared widgets so they cannot drift back. Each failure names
// the token to use instead. The theme itself (lib/core/theme) defines the tokens and is not checked.
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:tangent/core/translations/app_translations.dart';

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

/// The calls the one at [at] is written inside, each up to its open bracket.
Iterable<String> _around(String code, int at) sync* {
  var closed = 0;
  for (var i = at - 1; i >= 0; i--) {
    if (code[i] == ')') closed++;
    if (code[i] == '(' && --closed < 0) {
      closed = 0;
      yield code.substring((i - 40).clamp(0, i), i + 1);
    }
  }
}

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
    expect(small, isEmpty, reason: 'an empty list or tab uses its own EmptyArt picture (homework, library…); EmptyArt.search is for no match');
  });

  // What moved made people wait for something to appear (the owner, 1 January 2027); test/empty_state_test.dart draws each one.
  test('an empty or a broken page is a still picture', () {
    final moves = RegExp(r'(?:^|[^\w])(Rise|Sweep|Animated(?!Switcher)\w+|\w+Transition|TweenAnimationBuilder(?:<\w+>)?)\($');
    final found = [
      for (final f in _ui)
        for (final m in RegExp(r'\b(?:EmptyState|EmptyArtView|ErrorState)\(').allMatches(File(f).readAsStringSync()))
          for (final call in _around(File(f).readAsStringSync(), m.start))
            if (moves.hasMatch(call)) '$f  ${call.trim().split(RegExp(r'\s')).last}',
      if (RegExp(r'AnimationController|Ticker|\bAnimated\w+\(|\.repeat\(').hasMatch(File('lib/core/widgets/empty_kit.dart').readAsStringSync())) 'lib/core/widgets/empty_kit.dart  moves',
    ];
    expect(found, isEmpty, reason: 'its picture and words stand still and show at once');
  });

  test('text is set from the type roles', () {
    expect(_hits(features, RegExp(r'\bhueText\(')), isEmpty, reason: 'use context.type.<role> or AppText.<role>');
    expect(_hits(drawn, RegExp(r'fontSize:\s*\d|fontWeight:|FontVariation\(')), isEmpty,
        reason: 'pick another role instead of changing its size or weight');
  });

  // AppColors.ok/late/bad are fills (a dot, a day on the calendar): as words they are too dim on the dark themes.
  test('a status is written in its text colour', () {
    expect(_hits(_ui, RegExp(r'(?:AppText\.\w+|copyWith)\([^()]*AppColors\.(?:ok|bad|late)\b')), isEmpty, reason: 'use c.okText, c.lateText or c.badText');
  });

  // Every calendar once started on Monday, whatever day the school had chosen (calendar.weekStarts).
  test('a week starts on the school’s own day', () {
    final all = Directory('lib').listSync(recursive: true).whereType<File>().map((f) => f.path.replaceAll(r'\', '/')).where((p) => p.endsWith('.dart') && !p.endsWith('/school_config.dart'));
    expect(_hits(all, RegExp(r'\.weekday\s*-\s*1(?!\])|\d\s*-\s*[\w.()]+\.weekday')), isEmpty, reason: 'use SchoolConfig.dayOfWeek(day): how far into the school’s week it is');
  });

  test('dates are in the person’s language, machine dates are not', () {
    // AppLocale.apply sets the language of every DateFormat; a language passed by hand throws on one intl does not know.
    expect(_hits(features, RegExp(r"DateFormat\('(?!yyyy-MM-dd)[^']*',|DateFormat\.\w+\([^)]")), isEmpty, reason: 'leave the locale out');
    expect(_hits(_ui, RegExp(r"DateFormat\('yyyy-MM-dd'\)")), isEmpty, reason: "a date for the server is DateFormat('yyyy-MM-dd', 'en')");
    expect(_hits(_ui, RegExp(r"\['M', 'T'|\['Mon', ")), isEmpty, reason: 'use Formatters.weekdayLetters');
    // A skeleton orders the day as US English does ("Dec 11, 2026"); every other date in the app is day first ("11 Dec 2026").
    final lib = Directory('lib').listSync(recursive: true).whereType<File>().map((f) => f.path.replaceAll(r'\', '/')).where((p) => p.endsWith('.dart'));
    expect(_hits(lib, RegExp(r'DateFormat\.\w*d\w*\(\)')), isEmpty, reason: "write the pattern: DateFormat('d MMM y'), 'd MMM', 'EEE d MMM'");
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

  // A card pads nothing itself (EduCard's padding is zero): rows pad themselves, and a card that holds anything else gives
  // its own padding, or its text runs into the ring (the driver's route card, a sent-back homework's note).
  test('a card without padding holds only rows that pad themselves', () {
    final bad = <String>[];
    for (final f in _ui) {
      final s = File(f).readAsStringSync();
      for (final m in RegExp(r'\bEduCard\(').allMatches(s)) {
        final args = _call(s, m.end - 1);
        var depth = 0;
        final top = StringBuffer();
        for (final ch in args.substring(1, args.length - 1).split('')) {
          if ('([{'.contains(ch)) depth++;
          if (')]}'.contains(ch)) depth--;
          top.write(depth == 0 ? ch : ' ');
        }
        if (top.toString().contains('padding:')) continue;
        final flat = args.replaceAll(RegExp(r'\s+'), ' ');
        final child = flat.substring(flat.indexOf('child:') + 6).trimLeft();
        final bare = child.startsWith('Text(') || RegExp(r'^Column\( (crossAxisAlignment: [\w.]+, )?children: \[ Row\(').hasMatch(child);
        // A row padded only above and below runs its icon into the ring.
        final edge = RegExp(r'EdgeInsets\.symmetric\(vertical: \d+\)').hasMatch(flat) && !RegExp(r'EdgeInsets\.(all|only|symmetric\(horizontal|fromLTRB)').hasMatch(flat);
        if (bare || edge) bad.add('$f:${s.substring(0, m.start).split('\n').length}');
      }
    }
    expect(bad, isEmpty, reason: 'give the card padding (EdgeInsets.all(16)), or pad its rows on every side');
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

  test('art at the top edge says how the clock reads over it', () {
    // The sign-in header is dark in every theme, and the clock over it stayed the light theme's dark one.
    final art = RegExp(r'StatusCover\(art: true|topPadding: (ready \? )?0\b|Scaffold\(\s*backgroundColor: AppColors\.(amoled|blackboard)\b');
    final silent = [for (final f in _ui) if (art.hasMatch(File(f).readAsStringSync()) && !File(f).readAsStringSync().contains(RegExp(r'\b(BarsOver|DayRibbon)\('))) f];
    expect(silent, isEmpty, reason: 'wrap the art in BarsOver(ink: its text colour); the DayRibbon does it for each lesson');
  });

  test('a Pressable carries its own name and state', () {
    // Two button nodes never merge: an outer Semantics(button:) leaves the Pressable's tap on a node with no name, and
    // excludeSemantics there drops the tap. Give Pressable the label, selected, expanded or excludeSemantics instead.
    final wrapped = <String>[
      for (final f in _ui)
        for (final m in RegExp(r'\bSemantics\(').allMatches(File(f).readAsStringSync()))
          if (_call(File(f).readAsStringSync(), m.end - 1) case final call
              when RegExp(r'\bchild:\s*(Pressable|GlassPress)\(').hasMatch(call) &&
                  call.split(RegExp(r'\bchild:')).first.contains(RegExp(r'\b(button|excludeSemantics|label|selected):')) &&
                  // A Semantics that speaks for a whole row (custom actions, say) is right when it takes the tap itself.
                  !call.split(RegExp(r'\bchild:')).first.contains(RegExp(r'\bonTap:')))
            '$f:${File(f).readAsStringSync().substring(0, m.start).split('\n').length}',
    ];
    // The other way round: a Semantics(button:) straight inside one (or a card that takes a tap) splits from it the same way:
    // the profile card on More was a button with no name.
    final inside = <String>[
      for (final f in _ui)
        for (final m in RegExp(r'\b(Pressable|GlassPress|EduCard)\(').allMatches(File(f).readAsStringSync()))
          if (RegExp(r'\bchild:\s*Semantics\(([^()]|\([^()]*\))*?\bbutton:').firstMatch(_call(File(f).readAsStringSync(), m.end - 1)) case final hit?
              when !_call(File(f).readAsStringSync(), m.end - 1).substring(0, hit.start).contains(RegExp(r'\bchild:')))
            '$f:${File(f).readAsStringSync().substring(0, m.start).split('\n').length}',
    ];
    expect(wrapped, isEmpty, reason: 'Pressable(label:, selected:, expanded:, excludeSemantics:) instead of a Semantics around it');
    expect(inside, isEmpty, reason: 'name it on the Pressable or GlassPress (label:; an EduCard is named by the text in it); keep only states it lacks (toggled:) on the Semantics');
  });

  test('semantics left out never take a control with them', () {
    // excludeSemantics (or ExcludeSemantics) over a control drops its tap: a screen reader hears it and cannot press it.
    final hidden = <String>[
      for (final f in _ui)
        for (final m in RegExp(r'\b(Semantics|ExcludeSemantics)\(').allMatches(File(f).readAsStringSync()))
          if (_call(File(f).readAsStringSync(), m.end - 1) case final call
              when (m[1] == 'ExcludeSemantics' || call.split(RegExp(r'\bchild:')).first.contains('excludeSemantics: true')) &&
                  !call.split(RegExp(r'\bchild:')).first.contains(RegExp(r'\bonTap:')) &&
                  call.split(RegExp(r'\bchild:')).skip(1).join().contains(RegExp(r'\bon(Tap|Pressed|Changed):')))
            '$f:${File(f).readAsStringSync().substring(0, m.start).split('\n').length}',
    ];
    expect(hidden, isEmpty, reason: 'name the control itself (Pressable/GlassPress label:, Btn semanticLabel:), or give the Semantics the onTap');
  });

  test('an AnimatedSize always has a duration', () {
    // With no duration it re-lays itself out in the middle of layout and throws; when motion is off, leave it out.
    final zero = <String>[
      for (final f in _ui)
        for (final m in RegExp(r'\bAnimatedSize\(').allMatches(File(f).readAsStringSync()))
          if (_call(File(f).readAsStringSync(), m.end - 1).split(RegExp(r'\bchild:')).first.contains('Duration.zero')) f,
    ];
    expect(zero, isEmpty, reason: 'context.reduceMotion ? child : AnimatedSize(duration: AppMotion.t2, ...)');
  });

  test('a watch on what outlives a controller ends with it', () {
    // A bare ever() in a controller is never cancelled: each closed screen kept reloading on every write.
    final bare = RegExp(r'^\s*(ever|everAll|once|debounce|interval)(<[^>]*>)?\(', multiLine: true);
    final all = Directory('lib').listSync(recursive: true).whereType<File>().map((f) => f.path.replaceAll(r'\', '/'));
    final found = [for (final f in all) if (f.endsWith('.dart') && !f.startsWith('lib/core/services/') && bare.hasMatch(File(f).readAsStringSync())) f];
    expect(found, isEmpty, reason: 'Loadable.watch(…), or keep the Worker and dispose it in onClose/dispose');
  });

  test('a control is offered only when it has something to do', () {
    // Results showed Download with no report card, and the press returned at once: nothing happened and nothing said why.
    final idle = RegExp(r'(onTap|onPressed): \(\) (async )?\{\s*final (\w+) = [^;]+;\s*if \(\3 == null\) return;');
    // Timetable's Add to calendar sent a parent's class while the week was still loading (schoolClass?.id): the server
    // said "Say which class." A press that may pass a missing id is the same idle control.
    final missing = RegExp(r'(onTap|onPressed|onChanged): [^\n]*\?\.id\b');
    final found = [for (final f in _ui) if (idle.hasMatch(File(f).readAsStringSync()) || missing.hasMatch(File(f).readAsStringSync())) f];
    expect(found, isEmpty, reason: 'leave the control out (if (x != null) Button(...)) instead of a press that returns or sends a missing id');
  });

  // debugPrint and print still write to the phone's log in a release build, where a cable or a bug report reads it: the API
  // client once wrote every PIN and every family's record there.
  test('nothing is printed outside a debug build', () {
    final prints = RegExp(r'(?<![\w.])(debugPrint\w*|print|debugDumpApp|stdout\.\w+|stderr\.\w+|(developer\.)?log)\(');
    final method = RegExp(r'^ {0,2}\S.*\{$', multiLine: true);
    final found = <String>[];
    for (final f in Directory('lib').listSync(recursive: true).whereType<File>().where((f) => f.path.endsWith('.dart'))) {
      final s = f.readAsStringSync().replaceAll('\r\n', '\n');
      for (final m in prints.allMatches(s)) {
        // From the first line of the method it is in: the guard comes before anything is printed.
        final start = method.allMatches(s.substring(0, m.start)).lastOrNull?.start ?? 0;
        if (!s.substring(start, m.start).contains('if (!kDebugMode) return;')) {
          found.add('${f.path.replaceAll(r'\', '/')}:${'\n'.allMatches(s.substring(0, m.start)).length + 1}  ${m[0]}');
        }
      }
    }
    expect(found, isEmpty, reason: 'start the method with `if (!kDebugMode) return;`, or leave the print out');
  });

  // The owner, 31 December 2026: a line under each box made signing in look crowded, and what the box asks is on its label.
  test('a sign-in field has its label and nothing that explains it', () {
    final auth = _ui.where((p) => p.startsWith('lib/features/auth/')).toList();
    expect(auth, isNotEmpty);
    expect(_hits(auth, RegExp(r"\b(help|helper|helperText|hint): (?!'(pin\.hint|auth\.password_rule)?')")), isEmpty, reason: 'leave `help:` and `hint:` out of a sign-in, code or password field (only choosing a new one says how long it must be)');
  });

  // Invented names and amounts in the picture, a paragraph and a hint box under it read as the school's own records (the owner,
  // 31 December 2026).
  test('an empty state is a picture without words, a title and one short line', () {
    final kit = File('lib/core/widgets/empty_kit.dart').readAsStringSync();
    expect(RegExp(r'\bText(\.rich)?\(').hasMatch(kit), isFalse, reason: 'a word or a figure of the scene is a `_bar`');
    final english = AppTranslations().keys['en']!;
    final bodies = RegExp(r"(?:emptyBody|\bbody): ((?:[^,'\n]|'[a-z][\w.]+')*'[a-z][\w.]+')");
    final keys = <String>{
      for (final f in _ui)
        for (final line in File(f).readAsLinesSync().where((l) => l.contains('emptyBody:') || l.contains('EmptyState(')))
          for (final m in bodies.allMatches(line))
            for (final k in RegExp(r"'([a-z]\w*(?:\.\w+)+)'").allMatches(m[1]!)) ...[k[1]!, '${k[1]}_me'],
    };
    expect(keys.where(english.containsKey).length, greaterThan(50), reason: 'the bodies are found');
    expect([for (final k in keys) if ((english[k] ?? '').length > 60) '$k: ${english[k]}'], isEmpty, reason: 'one line of at most 60 characters');
  });
}
