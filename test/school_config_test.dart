import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/schedule.dart';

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
  });
}
