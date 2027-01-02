import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/view_state.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';

import 'support/harness.dart';

/// The parts every page's outline is made of: what comes takes the outline's place and stands still in it.
void main() {
  Widget page(ViewState state, {bool more = false}) => testApp(
    home: Scaffold(
      body: Builder(
        builder: (context) => ViewStateView(
          state: state,
          onRetry: () {},
          skeleton: Skeleton([const SkeletonLabel(), SkeletonRows(2, (i) => SkeletonRow([context.type.ts], i: i))]),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Rise(child: SectionLabel('This week')),
              if (more) const Rise(child: Text('Asked for later')),
            ],
          ),
        ),
      ),
    ),
  );
  double shown(WidgetTester tester, String words) =>
      tester.widgetList<FadeTransition>(find.ancestor(of: find.text(words), matching: find.byType(FadeTransition))).map((f) => f.opacity.value).fold(1, (a, b) => a * b);

  testWidgets('what comes stands where its outline stood, from its first frame on', (tester) async {
    await tester.pumpWidget(page(ViewState.loading));
    await tester.pump();
    final bar = tester.getRect(find.byType(SkeletonBox).first);
    await tester.pumpWidget(page(ViewState.success));
    for (var at = 0; at < 6; at++) {
      final words = tester.getRect(find.text('This week'));
      expect(words.left, bar.left, reason: 'frame $at');
      expect(words.center.dy, moreOrLessEquals(bar.center.dy, epsilon: 1), reason: 'frame $at');
      await tester.pump(const Duration(milliseconds: 90));
    }
    expect(find.byType(SkeletonBox), findsNothing);
    expect(shown(tester, 'This week'), 1);
  });

  testWidgets('what opens with its words, or is brought up later, still rises', (tester) async {
    await tester.pumpWidget(page(ViewState.success));
    await tester.pump();
    expect(shown(tester, 'This week'), lessThan(.5));
    await tester.pumpAndSettle();
    expect(shown(tester, 'This week'), 1);
    await tester.pumpWidget(page(ViewState.success, more: true));
    await tester.pump();
    expect(shown(tester, 'Asked for later'), lessThan(.5));
    await tester.pumpAndSettle();
  });

  testWidgets('a title keeps its height while the line under it is on its way', (tester) async {
    const waiting = PageTitle('Notices', waiting: true), known = PageTitle('Notices', subtitle: '3 new');
    await tester.pumpWidget(testApp(home: const Scaffold(body: Column(children: [waiting, known]))));
    expect(tester.getSize(find.byWidget(waiting)).height, tester.getSize(find.byWidget(known)).height);
    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('a screen reader hears that it loads once, not every bar', (tester) async {
    final semantics = tester.ensureSemantics();
    await tester.pumpWidget(page(ViewState.loading));
    await tester.pump();
    expect(find.bySemanticsLabel('Loading'), findsOneWidget);
    semantics.dispose();
    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('under Reduce motion nothing moves over it', (tester) async {
    tester.platformDispatcher.accessibilityFeaturesTestValue = const FakeAccessibilityFeatures(disableAnimations: true);
    addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);
    await tester.pumpWidget(page(ViewState.loading));
    await tester.pump(const Duration(seconds: 1));
    expect(tester.hasRunningAnimations, isFalse);
  });

  // The light once thinned a bar on a dark block to almost nothing: the block looked empty while it crossed.
  testWidgets('a bar on a dark block can be seen all the while the light crosses it', (tester) async {
    final key = GlobalKey();
    await tester.pumpWidget(
      testApp(
        home: Center(
          child: RepaintBoundary(
            key: key,
            child: SizedBox(
              width: 200,
              child: Skeleton([
                SkeletonBlock(color: AppColors.light.deep, const [SkeletonBox(height: 20)]),
              ]),
            ),
          ),
        ),
      ),
    );
    await tester.pump();
    for (var at = 0; at < 8; at++) {
      await tester.pump(const Duration(milliseconds: 200));
      final bytes = await tester.runAsync(() async {
        final image = await (key.currentContext!.findRenderObject()! as RenderRepaintBoundary).toImage();
        return image.toByteData(format: ui.ImageByteFormat.rawRgba);
      });
      int lit(int x, int y) => bytes!.getUint8((y * 200 + x) * 4);
      expect(lit(100, 26) - lit(100, 6), greaterThan(20), reason: 'after ${(at + 1) * 200} ms');
    }
    await tester.pumpWidget(const SizedBox.shrink());
  });
}
