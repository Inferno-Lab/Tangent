import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/utils/formatters.dart';
import 'package:tangent/features/timetable/controllers/timetable_controller.dart';

/// A school's weeks start on the day it chose (calendar.weekStarts); every calendar in the app once started on Monday.
void main() {
  void starts(String day) => SchoolConfig.lay({
    'settings': {'calendar.weekStarts': day},
    'timetable': {'keys': ['mon', 'tue', 'wed', 'thu', 'fri', 'sun']},
  }, 'parent');
  setUp(() => Get.testMode = true);
  tearDown(() {
    starts('mon');
    Clock.source = DateTime.now;
  });

  test('a month’s letters and the blanks before its first day', () {
    // 1 January 2027 is a Friday.
    final first = DateTime(2027);
    expect((Formatters.weekdayLetters().join(), SchoolConfig.dayOfWeek(first)), ('MTWTFSS', 4));
    starts('sun');
    expect((Formatters.weekdayLetters().join(), SchoolConfig.dayOfWeek(first)), ('SMTWTFS', 5));
    starts('sat');
    expect((Formatters.weekdayLetters().join(), SchoolConfig.dayOfWeek(first)), ('SSMTWTF', 6));
  });

  test('a timetable’s days are this week’s, as the school counts it', () {
    Clock.source = () => DateTime(2027, 1, 6, 9); // A Wednesday.
    String days() => [for (var i = 0; i < SchoolConfig.timetableKeys.length; i++) '${SchoolConfig.timetableKeys[i]} ${TimetableController().dateOf(i)!.day}'].join(', ');
    expect(days(), 'mon 4, tue 5, wed 6, thu 7, fri 8, sun 10');
    starts('sun');
    expect(days(), 'mon 4, tue 5, wed 6, thu 7, fri 8, sun 3');
  });
}
