import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/formatters.dart';
import 'package:tangent/data/models/academics.dart';
import 'package:tangent/data/models/campus.dart';

enum MoneyStatus { paid, due, overdue, upcoming }

MoneyStatus moneyStatus(Installment item) {
  if (item.paid) return MoneyStatus.paid;
  final days = Formatters.daysUntil(item.dueDate);
  if (days < 0) return MoneyStatus.overdue;
  if (days <= 21) return MoneyStatus.due;
  return MoneyStatus.upcoming;
}

class AttendanceSummary {
  const AttendanceSummary({
    required this.present,
    required this.absent,
    required this.lateCount,
  });

  final int present;
  final int absent;
  final int lateCount;

  /// The days the school marked.
  int get marked => present + absent + lateCount;

  double get percent => marked == 0 ? 0 : (present + lateCount) / marked * 100;

  /// The figure as every screen writes it: before a month's first marked day there is none, which is not "0%".
  String get shown => marked == 0 ? '—' : '${percent.round()}%';

  // ignore: sort_constructors_first
  factory AttendanceSummary.from(List<AttendanceDay> days) {
    var present = 0;
    var absent = 0;
    var lateCount = 0;
    for (final day in days) {
      switch (day.status) {
        case AttendanceStatus.present:
          present++;
        case AttendanceStatus.absent:
          absent++;
        case AttendanceStatus.lateArrival:
          lateCount++;
        case AttendanceStatus.holiday:
      }
    }
    return AttendanceSummary(
      present: present,
      absent: absent,
      lateCount: lateCount,
    );
  }
}

/// The timetable day a date uses: its weekday for a weekly timetable, else the day of the school's A/B weeks or cycle of days
/// (empty when the school has no lessons that day).
String weekdayKey(DateTime date) {
  final cycle = SchoolConfig.cycleKey(date);
  if (cycle != null) return cycle;
  const keys = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  return keys[date.weekday - 1];
}

/// School days in a row (present or late) counting back from the latest mark.
/// Holidays don't break a streak.
int attendanceStreak(List<AttendanceDay> days) {
  final sorted = [...days]..sort((a, b) => b.date.compareTo(a.date));
  var streak = 0;
  for (final day in sorted) {
    if (day.status == AttendanceStatus.holiday) continue;
    if (day.status == AttendanceStatus.absent) break;
    streak++;
  }
  return streak;
}
