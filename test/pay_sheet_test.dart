@Tags(['school'])
library;

import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/routes/middlewares.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/ui.dart';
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
  Future<({String id, String url})> order({required String studentId, required List<String> installmentIds, num? amount}) {
    orders++;
    return super.order(studentId: studentId, installmentIds: installmentIds, amount: amount);
  }

  @override
  Future<bool> openCheckout(String url) async {
    opened.add(url);
    return true;
  }
}

/// A school paid on its own UPI ID: the phone's payment app is faked, answering each payment in turn, and what the school is told is kept.
class _UpiPhone extends FeeRepository {
  _UpiPhone(super.remote, this.answers);

  final List<({UpiAnswer answer, String utr})> answers;
  final told = <(String, String?)>[];
  final amounts = <num?>[];
  var orders = 0;

  @override
  Future<({String id, String url})> order({required String studentId, required List<String> installmentIds, num? amount}) async {
    amounts.add(amount);
    return (id: 'ord_${++orders}', url: 'upi://pay?pa=school@bank');
  }

  @override
  Future<({UpiAnswer answer, String utr})> openUpi(String url, {required bool googlePay}) async => answers.removeAt(0);

  @override
  Future<void> upiTold(String orderId, {String? utr}) async => told.add((orderId, utr));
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
  late _UpiPhone upi;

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

  Future<FeesController> openSheet(WidgetTester tester, [FeeRepository Function(RemoteDataSource)? phone]) async {
    await real(tester, () => signIn(UserRole.parent));
    // The accountant bills a fee that is still to pay (a family may have paid everything the old system billed).
    final due = DateTime.now().add(const Duration(days: 10)).toIso8601String().substring(0, 10);
    await real(tester, () => admin('POST', '/v1/students/assign-fee', {'ids': [childId], 'head': 'tuition', 'title': 'Science fair kit', 'amount': 750, 'dueOn': due}, 'accountant'));
    Get.delete<FeeRepository>(force: true);
    final repo = Get.put<FeeRepository>((phone ?? _Browser.new)(Get.find<RemoteDataSource>()), permanent: true);
    if (repo is _Browser) browser = repo;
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

  Future<FeesController> openUpiSheet(WidgetTester tester, List<({UpiAnswer answer, String utr})> answers) {
    return openSheet(tester, (remote) {
      SchoolConfig.payByUpi = true;
      return upi = _UpiPhone(remote, answers);
    });
  }

  Future<void> flick(WidgetTester tester) async {
    await tester.ensureVisible(find.textContaining('Slide to pay').first);
    await tester.pumpAndSettle();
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
    // As long as a slow server needs, not a fixed time.
    for (var i = 0; i < 5 && find.textContaining('Slide to pay').evaluate().isEmpty; i++) {
      await settle(tester, const Duration(seconds: 2));
    }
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

  group('straight to the school’s UPI ID', () {
    tearDown(() => SchoolConfig.payByUpi = false);

    testWidgets('a failure is said and frees the slide; a success goes to the office with its number, never to a receipt', (tester) async {
      final fees = await openUpiSheet(tester, [(answer: UpiAnswer.failed, utr: ''), (answer: UpiAnswer.paid, utr: '412345678901')]);
      await flick(tester);
      expect(upi.told, [('ord_1', null)]);
      expect(find.byType(PaySheet), findsOneWidget);
      await flick(tester);
      // A new order after a failure: the bank takes one reference once.
      expect(upi.told.last, ('ord_2', '412345678901'));
      await tester.pumpAndSettle();
      expect(find.byType(PaySheet), findsNothing);
      expect(fees.confirmed.value, isNull);
      expect(Get.currentRoute, isNot(AppRoutes.receipt));
      await tester.pump(const Duration(seconds: 10));
      await settle(tester);
    });

    testWidgets('no answer asks for the payment’s number, whole, and sends it with the same order', (tester) async {
      await openUpiSheet(tester, [(answer: UpiAnswer.unknown, utr: '')]);
      expect(find.byType(Field), findsNothing);
      await flick(tester);
      expect(upi.told, isEmpty);
      await tester.enterText(find.byType(Field), '4123');
      await tester.ensureVisible(find.text('Send to the school'));
      await tester.tap(find.text('Send to the school'));
      await tester.pumpAndSettle();
      expect(find.text('Type all 12 digits.'), findsOneWidget);
      await tester.enterText(find.byType(Field), '412345678901');
      await tester.tap(find.text('Send to the school'));
      await settle(tester);
      expect(upi.told, [('ord_1', '412345678901')]);
      await tester.pumpAndSettle();
      expect(find.byType(PaySheet), findsNothing);
      await tester.pump(const Duration(seconds: 10));
    });
  });

  testWidgets('a family types its own amount: checked, sent with the order, and never more than it owes', (tester) async {
    final fees = await openUpiSheet(tester, [for (var i = 0; i < 2; i++) (answer: UpiAnswer.unknown, utr: '')]);
    addTearDown(() => SchoolConfig.payByUpi = false);
    await tester.tap(find.text('Pay another amount'));
    await tester.pumpAndSettle();
    await flick(tester);
    expect(find.text('Type how much you want to pay.'), findsOneWidget);
    await tester.enterText(find.byType(Field), '${fees.mostToPay + 1}');
    await flick(tester);
    expect(find.textContaining('You can pay up to'), findsOneWidget);
    expect(upi.amounts, isEmpty);
    // However long the amount, the slide's words stay clear of its thumb.
    expect(tester.getRect(find.textContaining('Slide to pay')).left, greaterThan(tester.getRect(find.byIcon(PhosphorIconsBold.caretRight)).right));
    await tester.enterText(find.byType(Field), '100.50');
    await tester.pumpAndSettle();
    expect(find.textContaining('will be left to pay'), findsOneWidget);
    await flick(tester);
    expect(upi.amounts, [100.5]);
    // The payment's number is asked for now; another amount is another order.
    await tester.enterText(find.byType(Field).first, '200');
    await flick(tester);
    expect(upi.amounts, [100.5, 200]);
    await tester.pump(const Duration(seconds: 10));
  });

  testWidgets('a school that takes each fee whole offers no other amount', (tester) async {
    await openSheet(tester);
    expect(find.text('Pay another amount'), findsOneWidget);
    // Off, or a server too old to know of it, which would charge the whole fee whatever was typed.
    for (final settings in [{'fees.anyAmount': false}, <String, dynamic>{}]) {
      SchoolConfig.debugSettings = settings;
      Get.back<void>();
      await tester.pumpAndSettle();
      unawaited(showSheet<void>(PaySheet(items: [Get.find<FeesController>().next!])));
      await tester.pumpAndSettle();
      expect(find.text('Pay another amount'), findsNothing);
    }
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
