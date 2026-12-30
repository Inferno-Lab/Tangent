import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_theme.dart';
import 'package:tangent/core/translations/app_translations.dart';
import 'package:tangent/core/utils/view_state.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/features/transport/controllers/transport_controller.dart';
import 'package:tangent/features/transport/screens/transport_view.dart';

class _Bus extends TransportController {
  @override
  Future<void> load() async => state.value = ViewState.success;
}

Map<String, dynamic> _stop(String name, {String time = '', bool mine = false}) => {'name': name, 'time': time, 'reached': false, 'isMine': mine};

Future<void> _open(WidgetTester tester, List<Map<String, dynamic>> stops, {required int eta, bool live = true, bool running = true, AppColors? theme}) async {
  tester.view
    ..devicePixelRatio = 1
    ..physicalSize = const Size(390, 844)
    ..padding = const FakeViewPadding(top: 44);
  addTearDown(tester.view.reset);
  SchoolConfig.features.add('transport.liveBus');
  addTearDown(() => SchoolConfig.features.remove('transport.liveBus'));
  Get.put<TransportController>(
    _Bus()
      ..route = TransportInfo.fromJson({
        'studentId': 's',
        'routeName': 'Van',
        'busNumber': 'MH12',
        'etaMinutes': eta,
        'progress': 0,
        'live': live,
        'running': running,
        'stops': stops,
      }),
  );
  addTearDown(Get.reset);
  await tester.pumpWidget(
    GetMaterialApp(translations: AppTranslations(), locale: const Locale('en'), theme: AppTheme.build(theme ?? AppColors.light), home: const TransportView()),
  );
  await tester.pump(const Duration(milliseconds: 600));
}

void main() {
  testWidgets('a family sees its own stop marked, wherever it is on the route', (tester) async {
    await _open(tester, [_stop('Depot', time: '08:25'), _stop('Paud Road', time: '08:35', mine: true), _stop('School', time: '08:55')], eta: 7);
    expect(find.text('Paud Road · your stop'), findsOneWidget);
    expect(find.text('School'), findsOneWidget, reason: 'the last stop is not theirs');
    expect(find.textContaining('7 min', findRichText: true), findsOneWidget);
  });

  testWidgets('the map is light in every look, and the clock over it dark', (tester) async {
    await _open(tester, [_stop('Depot', time: '08:25', mine: true), _stop('School', time: '08:55')], eta: 7, theme: AppColors.amoled);
    expect(SystemChrome.latestStyle?.statusBarIconBrightness, Brightness.dark);
  });

  testWidgets('with no trip under way the family sees the times, never a map that looks live', (tester) async {
    await _open(tester, [_stop('Depot', time: '08:25', mine: true), _stop('School', time: '08:55')], eta: 0, live: false, running: false);
    expect(find.text('Your route and its times.'), findsOneWidget);
    expect(find.text('Depot · your stop'), findsOneWidget);
    expect(find.textContaining('Live'), findsNothing);
    expect(find.text('On the road'), findsNothing);
  });

  testWidgets('a stop with no time yet is drawn, and no arrival time is made up', (tester) async {
    await _open(tester, [_stop('Depot', mine: true), _stop('Paud Road')], eta: 0);
    expect(tester.takeException(), isNull);
    expect(find.text('Depot · your stop'), findsOneWidget);
    expect(find.textContaining('0 min', findRichText: true), findsNothing);
    expect(find.text('On the road'), findsOneWidget);
  });
}
