import 'package:intl/intl.dart';
import 'package:get/get.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/core/widgets/ui/problems.dart';

/// Runs an action, says what went wrong if it did (under its field where the server names one), and reports whether it worked.
Future<bool> act(Future<void> Function() fn, {String? done}) async {
  try {
    await fn();
    if (done != null) ToastHelper.show(done, kind: ToastKind.success);
    return true;
  } on AppException catch (e) {
    showProblem(e);
    return false;
  }
}

/// A date as the server writes it.
String dayKey(DateTime d) => DateFormat('yyyy-MM-dd', 'en').format(d);

/// A server date as people say it: today, tomorrow, yesterday, else its weekday and date.
String dayLabel(String d) {
  final day = DateTime.parse(d);
  final now = Clock.now();
  return switch (DateTime.utc(day.year, day.month, day.day).difference(DateTime.utc(now.year, now.month, now.day)).inDays) {
    0 => 'diary.today'.tr,
    1 => 'diary.tomorrow'.tr,
    -1 => 'diary.yesterday'.tr,
    _ => DateFormat('EEEE, d MMM').format(day),
  };
}

/// A server time ("13:30") as this phone's language writes it; empty for none.
String timeLabel(String hhmm) => hhmm.isEmpty ? '' : DateFormat.jm().format(DateTime.parse('2000-01-01T$hhmm:00'));
