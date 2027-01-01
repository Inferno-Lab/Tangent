import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/utils/schedule.dart';
import 'package:tangent/core/utils/status.dart';
import 'package:tangent/data/models/academics.dart';
import 'package:tangent/features/attendance/controllers/attendance_controller.dart';

void main() {
  AttendanceDay day(int d, AttendanceStatus status) => AttendanceDay(studentId: 's', date: DateTime(2026, 7, d), status: status);

  test('a month with no day marked yet has no attendance figure: never 0%', () {
    expect(AttendanceSummary.from(const []).shown, '—');
    expect(AttendanceSummary.from([day(1, AttendanceStatus.holiday)]).shown, '—');
    expect(AttendanceSummary.from([day(1, AttendanceStatus.absent)]).shown, '0%');
    expect(AttendanceSummary.from([day(1, AttendanceStatus.present), day(2, AttendanceStatus.lateArrival), day(3, AttendanceStatus.absent)]).shown, '67%');
  });

  // The school sends marks, never holidays: every month said "0 holidays" over a calendar that drew them.
  test('a month’s holidays are the days the calendar draws as closed, up to today', () {
    Get.testMode = true;
    Clock.source = () => DateTime(2027, 1, 11, 9); // A Monday.
    weeklyOffDays.add(DateTime.sunday);
    closedDates.addAll([DateTime(2026, 12, 25), DateTime(2027), DateTime(2027, 1, 26)]);
    addTearDown(() {
      Clock.source = DateTime.now;
      weeklyOffDays.clear();
      closedDates.clear();
    });
    final c = AttendanceController();
    expect(c.holidays, 3, reason: 'the 1st and two Sundays; the 26th is still to come');
    c.days = [AttendanceDay(studentId: 's', date: DateTime(2026, 12), status: AttendanceStatus.present), AttendanceDay(studentId: 's', date: DateTime(2027, 1, 10), status: AttendanceStatus.present)];
    expect(c.holidays, 2, reason: 'the school was open that Sunday');
    expect(c.canGoBack, isTrue);
    c.shiftMonth(-1);
    expect(c.holidays, 5, reason: 'four Sundays and the 25th');
    expect(c.canGoBack, isFalse, reason: 'nothing was marked before December: a month that says "0 present" would be untrue');
  });
}
