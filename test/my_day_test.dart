import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/utils/view_state.dart';
import 'package:tangent/data/models/school_life.dart';
import 'package:tangent/features/school_life/controllers/school_life_controllers.dart';
import 'package:tangent/features/school_life/screens/staff_time_view.dart';
import 'package:tangent/features/school_life/widgets/leave_sheet.dart';

import 'support/harness.dart';

/// My day in the states the test school is not in today: the window open, in, out, on leave, and every kind of leave.
class _Day extends StaffTimeController {
  @override
  Future<void> load() async => state.value = ViewState.success;
}

Map<String, dynamic> _json([Map<String, dynamic> over = const {}]) => {
  'window': {'from': '07:30', 'until': '09:30'},
  'balances': [
    {'type': 'casual', 'name': 'Casual leave', 'available': 4.5, 'used': 7.5},
    {'type': 'sick', 'name': 'Sick leave', 'available': 0, 'used': 10},
    {'type': 'earned', 'name': 'Earned leave carried forward from last year', 'available': 11, 'used': 0},
    {'type': 'unpaid', 'name': 'Unpaid leave', 'used': 2},
  ],
  'types': [
    {'key': 'casual', 'name': 'Casual leave', 'halfDays': true},
    {'key': 'earned', 'name': 'Earned leave', 'halfDays': false},
  ],
  'requests': [
    {'id': 'r1', 'typeName': 'Casual leave', 'from': '2026-12-21', 'to': '2026-12-22', 'days': 2, 'status': 'pending'},
    {'id': 'r2', 'typeName': 'Sick leave', 'from': '2026-11-02', 'to': '2026-11-02', 'halfDay': 'am', 'days': .5, 'status': 'rejected', 'decisionNote': 'The exam that morning needs you.'},
  ],
  ...over,
};

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(loadAppFonts);

  Future<_Day> open(WidgetTester tester, Map<String, dynamic> over) async {
    tester.view
      ..devicePixelRatio = 1
      ..physicalSize = const Size(320, 1400);
    addTearDown(tester.view.reset);
    addTearDown(Get.reset);
    final c = Get.put<StaffTimeController>(_Day()) as _Day;
    c.day.value = MyStaffDay.fromJson(_json(over));
    await tester.pumpWidget(testApp(home: const StaffTimeView()));
    await tester.pump(const Duration(seconds: 2));
    return c;
  }

  final states = <String, (Map<String, dynamic>, List<String>)>{
    'the window is open': ({'canCheckIn': true}, ['Check in from 07:30 until 09:30', 'Check in']),
    'in, not out yet': ({'checkIn': '2026-12-22T08:52:00', 'late': true, 'canCheckOut': true}, ['In', '08:52', 'Out', '–', 'Late', 'Check out']),
    'in and out': ({'checkIn': '2026-12-22T08:52:00', 'checkOut': '2026-12-22T15:10:00'}, ['08:52', '15:10']),
    'on leave': ({'leave': {'typeName': 'Sick leave'}}, ['On Sick leave today']),
  };
  for (final s in states.entries) {
    testWidgets('My day when ${s.key}', (tester) async {
      await open(tester, s.value.$1);
      for (final text in s.value.$2) {
        expect(find.text(text), findsOneWidget, reason: text);
      }
      expect(find.text('4.5 left'), findsOneWidget);
      expect(find.text('Unpaid leave · 2 taken'), findsOneWidget, reason: 'a kind with no number kept is a chip');
      expect(find.text('Withdraw'), findsOneWidget, reason: 'only what still waits');
    });
  }

  testWidgets('a kind of leave opens the request with it chosen, and one they may not ask for does nothing', (tester) async {
    await open(tester, {});
    await tester.tap(find.text('Sick leave').first, warnIfMissed: false);
    await tester.pump(const Duration(seconds: 1));
    expect(find.byType(LeaveSheet), findsNothing);
    await tester.tap(find.text('11 left'));
    await tester.pump(const Duration(seconds: 1));
    expect(tester.widget<LeaveSheet>(find.byType(LeaveSheet)).type, 'earned');
    Get.back<void>();
    await tester.pump(const Duration(seconds: 1));
    await tester.pump(const Duration(seconds: 1));
  });
}
