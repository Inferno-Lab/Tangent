import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:tangent/core/routes/page_access.dart';

void main() {
  test('a page is known by the module it belongs to', () {
    expect(moduleOfRoute('/chat'), 'chat');
    expect(moduleOfRoute('/chat/th_1'), 'chat');
    expect(moduleOfRoute('/teacher/diary'), 'diary');
    expect(moduleOfRoute('/gate-pass?child=s1'), 'visitors');
    expect(moduleOfRoute('/homework/hw_1'), 'homework');
    expect(moduleOfRoute('/leave/apply'), 'attendance.leave');
    expect(moduleOfRoute('/settings'), isNull);
    expect(moduleOfRoute('/chatter'), isNull);
  });

  test('every page says who may open it', () {
    // Signing in, and what everyone has whatever their role.
    const everyone = ['/splash', '/onboarding', '/login', '/set-pin', '/shell', '/notifications', '/search', '/profile', '/settings', '/about', '/help', '/design-system'];
    final paths = RegExp("= '(/[^']*)'").allMatches(File('lib/core/routes/app_routes.dart').readAsStringSync()).map((m) => m[1]!);
    expect([for (final p in paths) if (!pageListed(p) && !everyone.contains(p)) p], isEmpty, reason: 'add it to _pages in page_access.dart, or here');
  });
}
