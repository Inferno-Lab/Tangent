// The GetX layers each feature keeps (docs/architecture.md): bindings register, controllers hold state and call the
// repositories, screens are what a route shows, widgets are the parts and sheets screens share.
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

const _layers = {'bindings', 'controllers', 'screens', 'widgets'};

/// Screens and widgets that still read the API themselves: each owes a controller. Shrink this list, never grow it.
const _readsData = {
  'lib/features/auth/widgets/account_sheets.dart',
  'lib/features/auth/widgets/password_sheets.dart',
  'lib/features/dashboard/widgets/child_switcher.dart',
  'lib/features/forms/screens/forms_view.dart',
  'lib/features/gallery/screens/gallery_view.dart',
  'lib/features/settings/screens/settings_view.dart',
  'lib/features/settings/widgets/privacy_sheet.dart',
};

final _files = Directory('lib/features')
    .listSync(recursive: true)
    .whereType<File>()
    .map((f) => f.path.replaceAll(r'\', '/'))
    .where((p) => p.endsWith('.dart'))
    .toList();

String _layer(String p) => p.split('/')[3];

List<String> _where(bool Function(String path, String code) bad) => [
  for (final f in _files)
    if (bad(f, File(f).readAsStringSync().split('\n').where((l) => !l.trimLeft().startsWith('//')).join('\n'))) f,
];

void main() {
  test('every feature file sits in bindings, controllers, screens or widgets', () {
    expect(_files.where((p) => p.split('/').length < 5 || !_layers.contains(_layer(p))), isEmpty);
  });

  test('controllers live in controllers/', () {
    expect(_where((p, c) => _layer(p) != 'controllers' && RegExp(r'extends Getx(Controller|Service)\b').hasMatch(c)), isEmpty);
  });

  test('bindings live in bindings/ and register what a route needs', () {
    expect(_where((p, c) => _layer(p) != 'bindings' && RegExp(r'extends Bindings\b').hasMatch(c)), isEmpty);
    expect(_where((p, c) => _layer(p) == 'bindings' && !RegExp(r'extends Bindings\b').hasMatch(c)), isEmpty);
  });

  test('screens and widgets find controllers, never make them', () {
    expect(_where((p, c) => {'screens', 'widgets'}.contains(_layer(p)) && RegExp(r'Get\.(put|lazyPut|putAsync|create)\b').hasMatch(c)), isEmpty,
        reason: 'register it in the route binding (lib/features/<feature>/bindings/)');
  });

  test('screens and widgets reach data through a controller', () {
    final reads = _where((p, c) => {'screens', 'widgets'}.contains(_layer(p)) && RegExp(r'\b\w*(Repository|RemoteDataSource)\b').hasMatch(c));
    expect(reads.where((p) => !_readsData.contains(p)), isEmpty, reason: "call the repository from the screen's controller");
    expect(_readsData.where((p) => !reads.contains(p)), isEmpty, reason: 'it no longer reads data: take it off _readsData');
  });

  test('a list of a module is read with list(of:), so a screen that draws on several opens when one is off', () {
    // Lists every school has, whatever its modules; then two read out of an answer only their own module's screens ask for.
    const core = {"'/birthdays'", "'/requests'", "'/teachers'", r"'/teachers/$teacherId/classes'", r"'/classes/$classId/students'", r"'/users/$userId/notifications'", r"'/classes/$classId/homework-subjects'", "'/driver/day'", "'/teach/day'"};
    final bad = <String>[];
    for (final f in Directory('lib/data/repositories').listSync().whereType<File>()) {
      final code = f.readAsStringSync();
      for (final m in RegExp(r'Future<List<[^;]*?_(?:remote|r)\.(get|list)\(\s*([^,)]+)').allMatches(code)) {
        if (m[1] == 'get' && !core.contains(m[2]!.trim())) bad.add('${f.uri.pathSegments.last}: ${m[2]}');
      }
    }
    expect(bad, isEmpty);
  });

  // Without a local school the checks before a push leave out what is tagged `school` (dart_test.yaml); an untagged one fails there.
  test('a test that signs in at the school is tagged so', () {
    final untagged = [
      for (final f in Directory('test').listSync(recursive: true).whereType<File>())
        if (f.path.endsWith('_test.dart'))
          if (f.readAsStringSync() case final s when s.contains(' signIn(') && !s.contains("@Tags(['school'])")) f.path,
    ];
    expect(untagged, isEmpty);
  });
}
