@Tags(['school'])
library;

import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/routes/middlewares.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/data/datasources/remote_datasource.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/data/repositories/campus_repository.dart';
import 'package:tangent/features/fees/controllers/fees_controller.dart';
import 'package:tangent/features/fees/screens/fees_view.dart';

import 'support/harness.dart';

/// The family's real fees and real orders on the test school; the browser is the one thing faked: it remembers the
/// checkout it was asked to open, and the test answers on the provider's test checkout as the family would.
class _Browser extends FeeRepository {
  _Browser(super.remote);

  final opened = <String>[];
  var orders = 0;

  @override
  Future<({String id, String url})> order({required String studentId, required List<String> installmentIds}) {
    orders++;
    return super.order(studentId: studentId, installmentIds: installmentIds);
  }

  @override
  Future<bool> openCheckout(String url) async {
    opened.add(url);
    return true;
  }
}

/// What the family chooses on the provider's test checkout (no money moves): the provider then tells the school.
Future<void> answer(String url, String outcome) async {
  final http = HttpClient();
  final req = await http.postUrl(Uri.parse(url));
  req.headers.contentType = ContentType('application', 'x-www-form-urlencoded');
  req.followRedirects = false;
  req.write('outcome=$outcome');
  await (await req.close()).drain<void>();
  http.close();
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late _Browser browser;

  setUp(() async {
    await bootLive();
    Get.testMode = false;
  });

  tearDown(() {
    WidgetsBinding.instance.removeObserver(DeepLinks.arrivals);
    Get.reset();
  });

  /// Lets the server answer and the screen catch up (the app's calls are real, its clock is the test's).
  Future<void> settle(WidgetTester tester, [Duration tick = const Duration(milliseconds: 200)]) async {
    for (var i = 0; i < 12; i++) {
      await real(tester, () => Future<void>.delayed(const Duration(milliseconds: 400)));
      await tester.pump(tick);
    }
  }

  /// The family leaves the app for the checkout and comes back to it.
  void comeBack(WidgetTester tester) {
    tester.binding
      ..handleAppLifecycleStateChanged(AppLifecycleState.inactive)
      ..handleAppLifecycleStateChanged(AppLifecycleState.hidden)
      ..handleAppLifecycleStateChanged(AppLifecycleState.paused)
      ..handleAppLifecycleStateChanged(AppLifecycleState.hidden)
      ..handleAppLifecycleStateChanged(AppLifecycleState.inactive)
      ..handleAppLifecycleStateChanged(AppLifecycleState.resumed);
  }

  Future<FeesController> openSheet(WidgetTester tester) async {
    await real(tester, () => signIn(UserRole.parent));
    // The accountant bills a fee that is still to pay (a family may have paid everything the old system billed).
    final due = DateTime.now().add(const Duration(days: 10)).toIso8601String().substring(0, 10);
    await real(tester, () => admin('POST', '/v1/students/assign-fee', {'ids': [childId], 'head': 'tuition', 'title': 'Science fair kit', 'amount': 750, 'dueOn': due}, 'accountant'));
    Get.delete<FeeRepository>(force: true);
    browser = Get.put<FeeRepository>(_Browser(Get.find<RemoteDataSource>()), permanent: true) as _Browser;
    final fees = await put<FeesController>(tester, FeesController.new);
    // As main does: links are looked at before the app's navigator, once the app is up.
    DeepLinks.booted = true;
    tester.binding.addObserver(DeepLinks.arrivals);
    await real(tester, fees.load);
    await tester.pumpWidget(testApp(pages: [
      GetPage(name: '/', page: () => const Scaffold(body: SizedBox.expand())),
      GetPage(name: AppRoutes.receipt, page: () => const Scaffold(body: Text('the receipt'))),
    ]));
    unawaited(showSheet<void>(PaySheet(items: [fees.next!])));
    await tester.pumpAndSettle();
    return fees;
  }

  Future<void> flick(WidgetTester tester) async {
    await tester.timedDrag(find.textContaining('Slide to pay').first, const Offset(160, 0), const Duration(milliseconds: 120));
    await settle(tester);
  }

  testWidgets('paying and coming back closes the sheet into the receipt', (tester) async {
    await openSheet(tester);
    await flick(tester);
    expect(browser.opened, hasLength(1));
    expect(find.text('Talking to the bank'), findsOneWidget);
    await real(tester, () => answer(browser.opened.single, 'paid'));
    comeBack(tester);
    await settle(tester);
    await tester.pumpAndSettle();
    expect(find.byType(PaySheet), findsNothing);
    expect(Get.currentRoute, AppRoutes.receipt);
    expect(find.text('the receipt'), findsOneWidget);
    await settle(tester); // the fees reload after a payment
  });

  testWidgets('the way back by the checkout’s link does the same, without a second page', (tester) async {
    await openSheet(tester);
    await flick(tester);
    await real(tester, () => answer(browser.opened.single, 'paid'));
    // tangent://open/fees: taken by the payment, never stacked over the sheet.
    expect(await tester.binding.handlePushRoute(AppRoutes.fees), isTrue);
    await settle(tester);
    await tester.pumpAndSettle();
    expect(find.byType(PaySheet), findsNothing);
    expect(Get.currentRoute, AppRoutes.receipt);
    await settle(tester);
  });

  testWidgets('coming back without paying frees the slide, and sliding again opens the same order', (tester) async {
    await openSheet(tester);
    await flick(tester);
    comeBack(tester);
    // A few asks after coming back with no answer from the bank, the sheet lets go.
    await settle(tester, const Duration(seconds: 2));
    expect(find.byType(PaySheet), findsOneWidget);
    expect(find.textContaining('Slide to pay'), findsWidgets);
    await flick(tester);
    expect(browser.orders, 1);
    expect(browser.opened, hasLength(2));
    expect(browser.opened.toSet(), hasLength(1));
    // A failed payment says so and leaves the slide ready.
    await real(tester, () => answer(browser.opened.first, 'failed'));
    comeBack(tester);
    await settle(tester);
    expect(find.byType(PaySheet), findsOneWidget);
    expect(find.textContaining('Slide to pay'), findsWidgets);
    await tester.pump(const Duration(seconds: 10)); // the failure's toast closes itself
  });

  testWidgets('a short slow drag springs back without paying', (tester) async {
    await openSheet(tester);
    await tester.timedDrag(find.textContaining('Slide to pay').first, const Offset(40, 0), const Duration(seconds: 2));
    await tester.pump(const Duration(milliseconds: 100));
    expect(browser.opened, isEmpty);
    expect(find.textContaining('Slide to pay'), findsWidgets);
    await tester.pumpAndSettle(const Duration(milliseconds: 100));
  });
}
