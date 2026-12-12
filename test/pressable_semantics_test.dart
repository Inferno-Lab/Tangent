// A Pressable is one control to a screen reader: its name, its state and its tap on one node, however its child is drawn.
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tangent/core/widgets/ui/controls.dart';

void main() {
  Future<SemanticsNode> only(WidgetTester tester, Widget w) async {
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: Center(child: w))));
    final taps = find.semantics.byAction(SemanticsAction.tap).evaluate().toList();
    expect(taps, hasLength(1), reason: 'one control, one node a screen reader can press');
    return taps.single;
  }

  testWidgets('a named Pressable over an icon is pressed by its name', (tester) async {
    final handle = tester.ensureSemantics();
    final n = await only(tester, Pressable(label: 'Close', onTap: () {}, child: const Icon(Icons.close)));
    expect(n.getSemanticsData().label, 'Close');
    expect(n.getSemanticsData().flagsCollection.isButton, isTrue);
    handle.dispose();
  });

  testWidgets('a Pressable that speaks for its child still takes the tap', (tester) async {
    final handle = tester.ensureSemantics();
    var tapped = 0;
    final n = await only(
      tester,
      Pressable(label: 'Grade 1, selected', selected: true, excludeSemantics: true, onTap: () => tapped++, child: const Text('G1')),
    );
    final d = n.getSemanticsData();
    expect(d.label, 'Grade 1, selected');
    expect(d.flagsCollection.isSelected.toString(), contains('isTrue'));
    tester.semantics.tap(find.semantics.byLabel('Grade 1, selected'));
    expect(tapped, 1);
    handle.dispose();
  });

  testWidgets('a Pressable whose child is text is named by it', (tester) async {
    final handle = tester.ensureSemantics();
    final n = await only(tester, Pressable(onTap: () {}, child: const Text('Open')));
    expect(n.getSemanticsData().label, 'Open');
    handle.dispose();
  });
}
