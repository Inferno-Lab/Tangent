import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_theme.dart';
import 'package:tangent/core/translations/app_translations.dart';
import 'package:tangent/core/widgets/empty_kit.dart';
import 'package:tangent/core/widgets/states.dart';

/// An empty or a broken page is a still picture (the owner, 1 January 2027: what moved made people wait for something to
/// appear), and it fits from a small phone to a tablet, in every theme.
void main() {
  setUp(() => Get.testMode = true);

  Future<void> show(WidgetTester tester, Widget state, {required double width, AppColors? colours}) async {
    tester.view.physicalSize = Size(width, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    // The app before goes first: a change of theme would be an animation of its own.
    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pumpWidget(
      GetMaterialApp(
        translations: AppTranslations(),
        locale: const Locale('en'),
        theme: AppTheme.build(colours ?? AppColors.light),
        home: Scaffold(body: SingleChildScrollView(padding: const EdgeInsets.symmetric(horizontal: 20), child: state)),
      ),
    );
    await tester.pump();
  }

  for (final art in EmptyArt.values) {
    testWidgets('the ${art.name} picture is still', (tester) async {
      for (final (width, colours) in [(320.0, AppColors.light), (390.0, AppColors.amoled), (1024.0, AppColors.blackboard)]) {
        await show(tester, EmptyState(art: art, title: 'empty.title', body: 'empty.body'), width: width, colours: colours);
        expect(SchedulerBinding.instance.transientCallbackCount, 0, reason: 'something moves at $width');
        expect(tester.takeException(), isNull, reason: 'it does not fit at $width');
      }
    });
  }

  testWidgets('a page that could not load is still', (tester) async {
    for (final key in ['errors.generic', 'errors.network', 'errors.forbidden']) {
      await show(tester, ErrorState(messageKey: key, onRetry: () {}), width: 390);
      expect(SchedulerBinding.instance.transientCallbackCount, 0, reason: '$key moves');
      expect(find.text(key.tr).hitTestable(), findsOneWidget, reason: 'its words show at once');
    }
  });
}
