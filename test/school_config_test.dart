import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/schedule.dart';
import 'package:tangent/data/models/academics.dart';

void main() {
  setUp(() => Get.testMode = true);
  tearDown(() {
    SchoolConfig.modules.clear();
    SchoolConfig.features.clear();
  });

  test('a school shows only what its config gives it', () {
    SchoolConfig.modules.assignAll(['people', 'fees']);
    SchoolConfig.features.assignAll(['fees.onlinePayment']);
    expect(SchoolConfig.has('fees'), isTrue);
    expect(SchoolConfig.hasFeature('fees.onlinePayment'), isTrue);
  });

  test('a module or feature the school does not have is refused', () {
    SchoolConfig.modules.assignAll(['people', 'fees']);
    SchoolConfig.features.assignAll(['fees.reminders']);
    expect(SchoolConfig.has('chat'), isFalse);
    expect(SchoolConfig.hasFeature('fees.reminders'), isTrue);
    expect(SchoolConfig.allows('fees.onlinePayment'), isFalse);
  });

  // A school whose van only the office follows showed families a bus page with nothing in it.
  test('the bus is in the app as the school shows it to families, and always for its driver', () {
    void shown(String families, String role) => SchoolConfig.lay({
      'modules': ['people', 'transport'],
      'features': ['transport.liveBus'],
      'settings': {'transport.families': families},
      'app': {'layout': {role: {'dock': ['home', 'transport'], 'quick': ['transport', 'gallery']}}},
    }, role);
    addTearDown(() => SchoolConfig.lay(const {}, 'parent'));

    shown('live', 'parent');
    expect((SchoolConfig.has('transport'), SchoolConfig.hasFeature('transport.liveBus')), (true, true));
    expect(SchoolConfig.dock, ['home', 'transport']);
    shown('route', 'parent');
    expect((SchoolConfig.has('transport'), SchoolConfig.hasFeature('transport.liveBus')), (true, false));
    for (final role in ['parent', 'teacher', 'student']) {
      shown('none', role);
      expect(SchoolConfig.has('transport'), isFalse, reason: role);
      expect([...SchoolConfig.dock, ...SchoolConfig.quick], ['home', 'gallery'], reason: role);
    }
    shown('none', 'driver');
    expect((SchoolConfig.has('transport'), SchoolConfig.hasFeature('transport.liveBus')), (true, true));
  });

  // Home said "not marked" on a holiday: only the weekly days off counted as closed in the app.
  test('a day the school is closed by date (a holiday, a 2nd Saturday, a staff day) is closed, as the weekly ones are', () {
    weeklyOffDays
      ..clear()
      ..add(DateTime.sunday);
    closedDates
      ..clear()
      ..add(DateTime(2026, 12, 12));
    addTearDown(closedDates.clear);
    expect(isClosedDay(DateTime(2026, 12, 12, 9, 30)), isTrue);
    expect(isClosedDay(DateTime(2026, 12, 13)), isTrue);
    expect(isClosedDay(DateTime(2026, 12, 14)), isFalse);
    // Home once said “starts at 8:30” under “School closed today”: a holiday's weekday still had its lessons.
    const week = [TimetableDay(classId: 'c', day: 'sat', periods: []), TimetableDay(classId: 'c', day: 'mon', periods: [])];
    expect(dayOn(week, DateTime(2026, 12, 12)), isNull);
    expect(dayOn(week, DateTime(2026, 12, 14))?.day, 'mon');
  });
}
