// A screen that is also a dock tab shows Back only where it was opened over another screen: on its tab Back has nowhere to go.
import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_theme.dart';
import 'package:tangent/core/widgets/page.dart';

void main() {
  const screen = PageFrame(leading: BackGlass(), children: [Text('Homework')]);

  testWidgets('as the first screen (a tab) there is no Back', (tester) async {
    await tester.pumpWidget(MaterialApp(theme: AppTheme.build(AppColors.light), home: const Scaffold(body: screen)));
    await tester.pump();
    expect(find.byType(BackGlass), findsNothing);
  });

  testWidgets('opened over another screen it has Back', (tester) async {
    await tester.pumpWidget(MaterialApp(theme: AppTheme.build(AppColors.light), home: const Scaffold(body: Text('Home'))));
    final nav = tester.state<NavigatorState>(find.byType(Navigator));
    unawaited(nav.push(MaterialPageRoute<void>(builder: (_) => const Scaffold(body: screen))));
    await tester.pumpAndSettle();
    expect(find.byType(BackGlass), findsOneWidget);
  });
}
