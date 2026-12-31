import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:tangent/core/routes/app_pages.dart';

/// What the console and the server offer of the app is what the app has: a tab, a Home card or a quick button the console can
/// switch on is drawn (the diary's Home card was offered and never was), and a message opens a page that exists.
void main() {
  final dart = [
    for (final f in Directory('lib').listSync(recursive: true).whereType<File>().where((f) => f.path.endsWith('.dart') && !f.path.contains('translations'))) f.readAsStringSync(),
  ].join('\n');
  // How each kind of piece is written in the app: a tab's or a button's place in its map (or a page of the child's day), a
  // card asked for by name or picked in a switch.
  bool drawn(String kind, String key) => RegExp(switch (kind) {
    'dock' => "'$key': \\(\\s*(const )?DockItem|dock.contains\\('$key'\\)",
    'quick' => "'$key': \\w*\\(|key: '$key'",
    _ => "(_show|home\\.contains)\\('$key'|'$key' (\\|\\||=>)|card == '$key'",
  }).hasMatch(dart);

  test('every piece of the app the console offers is drawn', () {
    final offered = RegExp(r"A\('(dock|home|quick)', '(\w+)'").allMatches(File('packages/config-engine/src/modules.ts').readAsStringSync()).toList();
    expect(offered.length, greaterThan(40));
    expect([for (final o in offered) if (!drawn(o[1]!, o[2]!)) '${o[1]}: ${o[2]}'], isEmpty);
  });

  test('every page a message opens is a page of the app', () {
    final opens = {for (final m in RegExp(r"opens: '([^']+)'").allMatches(File('packages/contracts/src/modules.ts').readAsStringSync())) m[1]!};
    expect(opens.length, greaterThan(15));
    expect(opens.difference({for (final p in AppPages.pages) p.name}), isEmpty);
  });
}
