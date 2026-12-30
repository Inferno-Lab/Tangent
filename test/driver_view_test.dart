import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_theme.dart';
import 'package:tangent/core/translations/app_translations.dart';
import 'package:tangent/core/utils/view_state.dart';
import 'package:tangent/data/models/driver.dart';
import 'package:tangent/features/driver/controllers/driver_controller.dart';
import 'package:tangent/features/driver/screens/driver_view.dart';

class _Day extends DriverController {
  @override
  Future<void> load() async => state.value = ViewState.success;
}

Future<void> _open(WidgetTester tester, {required Map<String, dynamic> settings}) async {
  tester.view
    ..devicePixelRatio = 1
    ..physicalSize = const Size(390, 844);
  addTearDown(tester.view.reset);
  SchoolConfig.lay({'modules': ['transport'], 'features': ['transport.liveBus'], 'settings': settings}, 'driver');
  addTearDown(() => SchoolConfig.lay(const {}, 'parent'));
  Get.put<DriverController>(
    _Day()
      ..routes.add(
        DriverRoute.fromJson({
          'id': 'r',
          'name': 'Van 1',
          'vehicle': 'MH12',
          'stops': [
            {'id': 's', 'name': 'Paud Road', 'pickup': '08:35', 'riders': [{'id': 'c', 'name': 'Anvi Joshi', 'className': 'Nursery'}]},
          ],
          'trips': [{'id': 't', 'kind': 'morning', 'startedAt': '2026-12-30T03:00:00Z'}],
          'marks': [{'tripId': 't', 'studentId': 'c', 'event': 'boarded'}],
          'sessions': [{'key': 'morning', 'name': 'Morning', 'from': '00:00'}],
        }),
      ),
  );
  addTearDown(Get.reset);
  await tester.pumpWidget(
    GetMaterialApp(translations: AppTranslations(), locale: const Locale('en'), theme: AppTheme.build(AppColors.light), home: const DriverView()),
  );
  await tester.pump(const Duration(milliseconds: 600));
}

void main() {
  testWidgets('the driver marks each child on, off or absent', (tester) async {
    await _open(tester, settings: const {});
    for (final t in ['Anvi Joshi', 'On the bus', 'On', 'Off', 'Absent']) {
      expect(find.text(t), findsOneWidget, reason: t);
    }
  });

  testWidgets('where the school does not mark children, the driver sees only who is at each stop', (tester) async {
    await _open(tester, settings: const {'transport.crewMarks': false});
    expect(find.text('Anvi Joshi'), findsOneWidget);
    expect(find.text('Nursery'), findsOneWidget, reason: 'the class, not a mark made before it was switched off');
    expect(find.textContaining('Paud Road'), findsOneWidget);
    for (final t in ['On the bus', 'On', 'Off', 'Absent']) {
      expect(find.text(t), findsNothing, reason: t);
    }
    expect(find.text('End trip'), findsOneWidget, reason: 'the trip still runs and ends');
  });
}
