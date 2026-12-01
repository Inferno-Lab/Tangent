import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/data/repositories/auth_repository.dart';

/// A PIN anyone would try first: one digit six times, a run up or down, or a pair or three digits repeated (as the server).
bool easyPin(String pin) {
  final d = [for (final c in pin.split('')) int.parse(c)];
  final step = d[1] - d[0];
  var run = step.abs() <= 1;
  for (var i = 2; i < d.length && run; i++) {
    run = d[i] - d[i - 1] == step;
  }
  return run || pin.substring(0, 2) * 3 == pin || pin.substring(0, 3) * 2 == pin;
}

/// Choosing the app PIN: typed, then typed again. Right after signing in (the first time, or after a forgotten PIN) it is
/// required before Home; from Settings it changes the PIN, asking for the current one when the server wants it.
class PinController extends GetxController {
  final field = TextEditingController();

  /// `new`, `again`, or `current` (Settings, long after signing in).
  final step = 'new'.obs;
  final saving = false.obs;
  String _first = '';
  String? _current;

  bool get afterSignIn => (Get.arguments as Map?)?['afterSignIn'] == true;

  Future<void> next() async {
    final value = field.text.trim();
    if (!RegExp(r'^\d{6}$').hasMatch(value)) {
      ToastHelper.show('pin.six_digits', kind: ToastKind.error);
      return;
    }
    switch (step.value) {
      case 'current':
        _current = value;
        step.value = 'new';
      case 'new':
        if (easyPin(value)) {
          ToastHelper.show('pin.too_easy', kind: ToastKind.error);
          field.clear();
          return;
        }
        _first = value;
        step.value = 'again';
      default:
        if (value != _first) {
          ToastHelper.show('pin.no_match', kind: ToastKind.error);
          _first = '';
          step.value = 'new';
          field.clear();
          return;
        }
        await _save(value);
        return;
    }
    field.clear();
  }

  Future<void> _save(String pin) async {
    if (saving.value) return;
    saving.value = true;
    try {
      await Get.find<AuthRepository>().setPin(pin, current: _current);
      final auth = Get.find<AuthService>();
      final user = auth.user.value;
      if (user != null) await auth.setSession(user.copyWith(hasPin: true));
      ToastHelper.show('pin.saved', kind: ToastKind.success);
      if (afterSignIn) {
        unawaited(Get.offAllNamed<void>(AppRoutes.shell));
      } else {
        Get.back<void>();
      }
    } on AppException catch (error) {
      // Changing it long after signing in asks for the one it replaces.
      if (error.status == 400 && _current == null && !afterSignIn) {
        step.value = 'current';
        _first = '';
      } else {
        ToastHelper.show(error.message, kind: ToastKind.error);
        step.value = 'new';
        _first = '';
        _current = null;
      }
      field.clear();
    } finally {
      saving.value = false;
    }
  }

  @override
  void onClose() {
    field.dispose();
    super.onClose();
  }
}
