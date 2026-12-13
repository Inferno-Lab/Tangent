import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tangent/core/widgets/glass.dart';

/// A glass button with words on it is named by them: Notifications' "Mark all as read" was a button a screen reader
/// announced with no name, its words a separate node beside it.
void main() {
  testWidgets('a glass button without a label is named by the words on it', (tester) async {
    final semantics = tester.ensureSemantics();
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: Center(child: GlassPress(onTap: () {}, child: const Text('Mark all as read'))))));
    // The node a screen reader lands on: named by the words, and the button that is pressed.
    final node = tester.getSemantics(find.bySemanticsLabel('Mark all as read'));
    expect(node.getSemanticsData().flagsCollection.isButton, isTrue);
    expect(node.getSemanticsData().hasAction(SemanticsAction.tap), isTrue);
    semantics.dispose();
  });
}
