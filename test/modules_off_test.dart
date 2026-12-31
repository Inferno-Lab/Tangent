// A school without a module still opens every screen that draws on it: the server refuses the module (423), whatever the phone
// last knew, and Home, Academics and the teacher's day show what the school does have.
@Tags(['school'])
library;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/utils/loadable.dart';
import 'package:tangent/core/utils/view_state.dart';
import 'package:tangent/data/datasources/remote_datasource.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/features/attendance/controllers/attendance_controller.dart';
import 'package:tangent/features/dashboard/controllers/academics_controller.dart';
import 'package:tangent/features/dashboard/controllers/dashboard_controller.dart';
import 'package:tangent/features/library/controllers/library_controller.dart';
import 'package:tangent/features/notices/controllers/notices_controller.dart';
import 'package:tangent/features/teacher_tools/controllers/teacher_controller.dart';
import 'package:tangent/features/timetable/controllers/timetable_controller.dart';

import 'support/harness.dart';

/// The family API's reads by the module each needs (`@RequireModule` in family.controller.ts).
final _paths = {
  'attendance': RegExp('/attendance|/leave'),
  'attendance.leave': RegExp('^/(students|classes)/[^/]+/leave|^/leave'),
  'school.forms': RegExp('/forms'),
  'visitors.pickup': RegExp('^/pickup-people'),
  'timetable': RegExp('/timetable'),
  'homework': RegExp('/homework'),
  'exams': RegExp('/exams|/results|/marks'),
  'notices': RegExp('^/notices'),
  'events': RegExp('^/events'),
  'fees': RegExp('/fees'),
  'ptm': RegExp('^/meetings'),
};

class _Without extends RemoteDataSource {
  _Without(super.client);

  String? off;

  @override
  Future<dynamic> get(String path, {Map<String, dynamic>? query, String? language}) {
    if (off != null && _paths[off]!.hasMatch(path)) throw const AppException('not part of the plan', status: 423);
    return super.get(path, query: query, language: language);
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late _Without school;
  setUp(() async => bootLive(wrap: (client) => school = _Without(client)));
  tearDown(Get.reset);

  Future<void> each(WidgetTester tester, UserRole role, Map<String, (String?, Loadable Function())> screens) async {
    await tester.pumpWidget(testApp(home: const SizedBox.shrink()));
    await real(tester, () => signIn(role));
    final failed = <String>[];
    for (final module in _paths.keys) {
      // Both ways a module goes: the phone knows already, and the phone hears it from the refusal.
      for (final told in [true, false]) {
        await real(tester, SchoolConfig.load);
        school.off = module;
        if (told) module.contains('.') ? SchoolConfig.features.remove(module) : SchoolConfig.modules.remove(module);
        for (final MapEntry(key: name, value: (own, make)) in screens.entries) {
          if (own == module) continue;
          final screen = make();
          await real(tester, screen.load);
          if (screen.state.value == ViewState.error) failed.add('$name without $module${told ? '' : ' (not told yet)'}: ${screen.errorMessage.value}');
        }
        school.off = null;
      }
    }
    await drain(tester);
    expect(failed, isEmpty);
  }

  testWidgets('a family opens every screen with any one module off', (tester) => each(tester, UserRole.parent, {
    'Home': (null, DashboardController.new),
    'Academics': (null, AcademicsController.new),
    'Attendance': ('attendance', AttendanceController.new),
    'Timetable': ('timetable', TimetableController.new),
    'Library': (null, LibraryController.new),
    'Notices': ('notices', NoticesController.new),
  }), timeout: const Timeout(Duration(minutes: 6)));

  testWidgets('a teacher opens their day with any one module off', (tester) => each(tester, UserRole.teacher, {
    'Home': (null, TeacherHomeController.new),
    'Timetable': ('timetable', TimetableController.new),
    'Library': (null, LibraryController.new),
    'Notices': ('notices', NoticesController.new),
  }), timeout: const Timeout(Duration(minutes: 6)));
}
