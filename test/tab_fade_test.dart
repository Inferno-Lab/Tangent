import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tangent/core/widgets/lazy_stack.dart';

void main() {
  testWidgets('the page a tab opens fades in, and is whole once it settles', (tester) async {
    Future<void> show(int i) => tester.pumpWidget(MaterialApp(home: LazyIndexedStack(index: i, children: const [Text('One'), Text('Two')])));
    double opacity() => tester.widget<FadeTransition>(find.descendant(of: find.byType(LazyIndexedStack), matching: find.byType(FadeTransition)).first).opacity.value;
    await show(0);
    expect(opacity(), 1);
    await show(1);
    await tester.pump(const Duration(milliseconds: 60));
    expect(opacity(), inExclusiveRange(0, 1));
    await tester.pumpAndSettle();
    expect(opacity(), 1);
  });
}
