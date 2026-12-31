@Tags(['school'])
library;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/routes/app_pages.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_theme.dart';
import 'package:tangent/core/translations/app_translations.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/features/shell/controllers/shell_controller.dart';

import 'support/harness.dart';
import 'support/routes.dart';

/// Every route a role can reach (test/support/routes.dart), opened in turn on phone, small phone and tablet sizes, on the
/// school's real records (a homework, a notice, an event and a conversation of the family's own). Any exception, overflow or
/// bad Obx fails the test.
const _sizes = {'phone': Size(390, 844), 'small': Size(320, 640), 'tablet': Size(1024, 1366)};

/// Lets the screen's calls to the school come back (real time) and draws its frames (the test's time).
Future<void> _settle(WidgetTester tester) async {
  for (var i = 0; i < 12; i++) {
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 40)));
    await tester.pump(const Duration(milliseconds: 120));
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(loadAppFonts);

  // The accountant and the exams officer stand for the staff who do not teach: the app offered them pages the server refuses. Their
  // screens are the teacher's, so one size is enough.
  final people = [for (final r in [UserRole.parent, UserRole.teacher, UserRole.student, UserRole.driver].where(inApp)) (r, null), for (final by in ['accountant', 'examsOfficer'].where(hasStaff)) (UserRole.teacher, by)];
  for (final (role, by) in people) {
    for (final size in _sizes.entries.take(by == null ? _sizes.length : 1)) {
      testWidgets('${by ?? role.name} screens render on ${size.key}', (tester) async {
        await bootLive();
        Get.testMode = false;
        tester.view.physicalSize = size.value * 3;
        tester.view.devicePixelRatio = 3;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        await real(tester, () => signIn(role, by: by));
        final details = (await real(tester, () => detailRoutes(role)))!;

        await tester.pumpWidget(
          GetMaterialApp(
            translations: AppTranslations(),
            locale: const Locale('en'),
            fallbackLocale: const Locale('en'),
            theme: AppTheme.build(AppColors.light),
            initialRoute: AppRoutes.shell,
            getPages: AppPages.pages,
            builder: (context, child) => ToastHost(child: child ?? const SizedBox.shrink()),
          ),
        );
        final errors = <String>[];
        final original = FlutterError.onError;
        FlutterError.onError = (d) {
          errors.add(d.toString());
          original?.call(d);
        };
        addTearDown(() => FlutterError.onError = original);
        void check(String where) {
          final e = tester.takeException();
          if (e != null) throw TestFailure('$where: ${errors.isEmpty ? e : errors.join(' | ')}');
          // A screen the role is offered never ends refused: one call its role may not make blanked Home for students and drivers.
          for (final refused in ['errors.forbidden_title', 'errors.unavailable_title']) {
            if (find.text(refused.tr).evaluate().isNotEmpty) throw TestFailure('$where shows "${refused.tr}" to a ${role.name}');
          }
          // Room kept for something that never comes: a driver's profile held 192 px for figures only the other roles have.
          final kept = tester.widgetList<SizedBox>(find.byWidgetPredicate((w) => w is SizedBox && w.child == null && (w.height ?? 0) > 100 && w.height!.isFinite));
          if (kept.isNotEmpty) throw TestFailure('$where keeps ${kept.first.height} px empty for a ${role.name}');
        }

        await _settle(tester);
        check('shell');

        // Never more than four beside the account button, whatever the school chose.
        final tabs = Get.find<ShellController>().tabs.length;
        expect(tabs, lessThanOrEqualTo(4));
        for (var tab = 0; tab < tabs; tab++) {
          Get.find<ShellController>().go(tab);
          await _settle(tester);
          check('tab $tab');
        }

        final routes = routesFor(role);
        for (final route in [...routes, ...details]) {
          Get.toNamed<void>(route)?.ignore();
          await _settle(tester);
          check(route);
          Get.back<void>();
          await _settle(tester);
        }

        if (role == UserRole.parent) {
          final receipt = Receipt(
            id: 'rcpt_1',
            installmentId: 'inst_1',
            title: 'Term 1 tuition',
            amount: 28500,
            paidOn: DateTime(2026, 8, 18, 10, 2),
            method: 'upi',
            reference: 'UPI28461937',
          );
          Get.toNamed<void>(AppRoutes.receipt, arguments: {'receipt': receipt, 'student': ((person('parentOfTwo')['children'] as List).first as Map)['name']})?.ignore();
          await _settle(tester);
          check('receipt');
          // One payment for two children's bills: its lines, named by child, with long titles that must wrap.
          final both = Receipt(
            id: 'rcpt_2',
            installmentId: 'inst_1',
            title: 'Term 1 tuition',
            amount: 28500,
            paidOn: DateTime(2026, 8, 18, 10, 2),
            method: 'upi',
            reference: 'UPI28461938',
            lines: const [
              ReceiptLine(title: 'Term 1 tuition and the activity and excursion charges', student: 'Aarav Sharma-Venkataraman', amount: 28500),
              ReceiptLine(title: 'Term 1 tuition', student: 'Ananya Sharma', amount: 28500),
            ],
          );
          Get.toNamed<void>(AppRoutes.receipt, arguments: {'receipt': both, 'student': 'Aarav Sharma-Venkataraman'})?.ignore();
          await _settle(tester);
          check('receipt with lines');
        }
        // A call still waiting for the school runs out here, not after the test.
        await drain(tester);
      });
    }
  }
}
