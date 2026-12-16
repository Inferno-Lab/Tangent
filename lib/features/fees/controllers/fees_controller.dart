import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:get/get.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/routes/middlewares.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/services/session_bus.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/utils/clock.dart';
import 'package:tangent/core/utils/loadable.dart';
import 'package:tangent/core/utils/open_link.dart';
import 'package:tangent/core/utils/status.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/core/widgets/ui/problems.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/data/models/student.dart';
import 'package:tangent/data/repositories/campus_repository.dart';
import 'package:tangent/data/repositories/directory_repository.dart';

Map<String, Object?> receiptArgs(Receipt r, FeesController controller) => {
  'receipt': r,
  'student': controller.student?.name,
  'roll': controller.student?.rollNo,
  'class': controller.schoolClass == null
      ? null
      : controller.schoolClass!.label,
};

/// One name for a set of installments paid together.
String payKey(List<Installment> items) => [for (final i in items) i.id].join(',');

class FeesController extends GetxController with Loadable {
  FeeAccount? account;
  Student? student;
  SchoolClass? schoolClass;

  /// The page's tab: what is left to pay, or what is paid (the AppFees boards).
  final showPaid = false.obs;

  num get total => account?.installments.fold<num>(0, (sum, i) => sum + i.amount) ?? 0;

  /// Paid so far, part payments at the desk included.
  num get paid => account?.installments.fold<num>(0, (sum, i) => sum + i.paidSoFar) ?? 0;

  /// The installment to pay next: overdue first, then the soonest due.
  Installment? get next {
    final open = account?.installments.where((i) => !i.paid).toList() ?? [];
    open.sort((a, b) {
      final ao = moneyStatus(a) == MoneyStatus.overdue;
      final bo = moneyStatus(b) == MoneyStatus.overdue;
      if (ao != bo) return ao ? -1 : 1;
      return a.dueDate.compareTo(b.dueDate);
    });
    return open.firstOrNull;
  }

  @override
  Future<void> load() async {
    final id = Get.find<AuthService>().activeStudentId.value;
    if (id == null) {
      await run(() async {}, isEmpty: () => true);
      return;
    }
    await run(() async {
      final directory = Get.find<DirectoryRepository>();
      student = await directory.student(id);
      schoolClass = await directory.schoolClass(student!.classId);
      account = await Get.find<FeeRepository>().forStudent(id);
    }, isEmpty: () => account == null || account!.installments.isEmpty);
  }

  /// The online payment under way, kept here and not in the sheet: the family leaves the app for the checkout and may come
  /// back by its link, by the app switcher, or not at all, and whichever way, the answer finds the fee and the sheet.
  ({String id, String url, String installment})? _order;
  Future<void>? _watch;
  Completer<void>? _poke;
  AppLifecycleListener? _life;

  /// True while the family is in the checkout: from opening it until they are back and the bank has had a moment.
  final away = false.obs;

  /// The installments being paid now, their ids joined by commas ([payKey]; their sheet shows the bank at work), or null.
  final payingFor = RxnString();

  /// The last payment the bank confirmed: an open sheet for that fee closes into its receipt.
  final confirmed = Rxn<({String installment, Receipt receipt})>();

  /// Pay sheets open now; with none, a confirmed payment is said in a toast that opens its receipt.
  int sheets = 0;

  /// Pays [item] online: opens its checkout and finishes when the bank answers ([confirmed]), when it fails (said already), or
  /// when the family came back without the bank confirming yet (the watch goes on). Asked again for the same fee while
  /// its order is open, it opens the same checkout again: one fee never gets two orders.
  Future<void> pay(List<Installment> items) async {
    final id = Get.find<AuthService>().activeStudentId.value;
    if (id == null) return;
    final repo = Get.find<FeeRepository>();
    try {
      final open = _order;
      if (open != null && open.installment != payKey(items)) throw const AppException('fees.pay_another_open');
      final ({String id, String url, String installment}) order = open ?? await repo.order(studentId: id, installmentIds: [for (final i in items) i.id]).then((o) => (id: o.id, url: o.url, installment: payKey(items)));
      if (open == null) _start(order);
      away.value = true;
      if (!await repo.openCheckout(order.url)) {
        if (open == null) _stop();
        throw const AppException('fees.pay_open_failed');
      }
      await Future.any([_watch!, away.stream.firstWhere((v) => !v)]);
    } on AppException catch (error) {
      away.value = false;
      showProblem(error);
    }
  }

  void _start(({String id, String url, String installment}) order) {
    _order = order;
    payingFor.value = order.installment;
    // Back in the app (its link or the switcher): ask the server now rather than at the next tick.
    _life = AppLifecycleListener(onResume: _wake);
    DeepLinks.waiting = (route) {
      if (route != AppRoutes.fees) return false;
      _wake();
      return true;
    };
    _watch = _follow(order.id, order.installment);
  }

  void _wake() {
    final poke = _poke;
    if (poke != null && !poke.isCompleted) poke.complete();
  }

  void _stop() {
    _life?.dispose();
    _life = null;
    DeepLinks.waiting = null;
    _order = null;
    _watch = null;
    payingFor.value = null;
    away.value = false;
  }

  /// Asks the server every few seconds (at once when the family comes back) until the order is paid or failed.
  Future<void> _follow(String orderId, String installment) async {
    final repo = Get.find<FeeRepository>();
    var back = 0;
    try {
      // shortcut: watches for 15 minutes, then the Fees page's next load shows what the bank decided; a push of the receipt would end it sooner.
      for (var tick = 0; tick < 300 && !isClosed && _order?.id == orderId; tick++) {
        final poke = _poke = Completer<void>();
        var woke = true;
        final tick = Timer(const Duration(seconds: 3), () {
          woke = false;
          _wake();
        });
        await poke.future;
        tick.cancel();
        final ({String status, Receipt? receipt}) now;
        try {
          now = await repo.orderStatus(orderId);
        } on AppException {
          continue; // The phone is between networks as it comes back: the next tick asks again.
        }
        switch (now.status) {
          case 'paid' when now.receipt != null:
            Get.find<SessionBus>().bump();
            confirmed.value = (installment: installment, receipt: now.receipt!);
            if (sheets == 0) {
              ToastHelper.show('fees.pay_received', kind: ToastKind.success,
                  action: ('fees.see_receipt', () => unawaited(Get.toNamed<void>(AppRoutes.receipt, arguments: receiptArgs(now.receipt!, this)))));
            }
            return;
          case 'failed':
            throw const AppException('fees.pay_failed');
          case 'review':
            Get.find<SessionBus>().bump();
            throw const AppException('fees.pay_review');
        }
        // Back without an answer: after a few more asks the sheet lets go (the watch goes on) and says so.
        if (away.value && (woke || back > 0)) back++;
        if (back >= 3) {
          back = 0;
          away.value = false;
          ToastHelper.show('fees.pay_checking');
        }
      }
    } on AppException catch (error) {
      showProblem(error);
    } finally {
      if (_order?.id == orderId) _stop();
    }
  }

  @override
  void onClose() {
    _stop();
    super.onClose();
  }

  /// The tax years a fee certificate is offered for, newest first: this one and the last (the school's country's year).
  List<int> get taxYears {
    final now = Clock.now();
    final day = '${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
    final year = now.year - (day.compareTo(SchoolConfig.taxYearStarts) < 0 ? 1 : 0);
    return [year, year - 1];
  }

  /// 2026 where the tax year is the calendar year, else 2026-27.
  String taxYearLabel(int year) => SchoolConfig.taxYearStarts == '01-01' ? '$year' : '$year-${((year + 1) % 100).toString().padLeft(2, '0')}';

  /// The fee certificate for tax for the child shown, opened as a PDF outside the app.
  Future<void> openTaxStatement(int year) =>
      openFromServer((r) => r.post('/fees/tax-statement/link', {'studentId': Get.find<AuthService>().activeStudentId.value, 'year': year}));
}
