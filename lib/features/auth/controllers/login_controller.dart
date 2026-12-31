import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/config/app_config.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_profile_service.dart';
import 'package:tangent/core/services/storage_service.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/core/widgets/ui/problems.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/data/repositories/auth_repository.dart';
import 'package:tangent/features/auth/widgets/account_sheets.dart';
import 'package:tangent/features/auth/widgets/password_sheets.dart';

class LoginController extends GetxController {
  final email = TextEditingController();
  final password = TextEditingController();

  /// The app PIN, where the person's role signs in with one.
  final pin = TextEditingController();
  final otp = TextEditingController();
  final formKey = GlobalKey<FormState>();
  final loading = false.obs;
  final useOtp = false.obs;

  /// Who is signing in, where the page asks (`roles`). The school's first role on the app until the person picks another.
  final role = (AppConfig.appRoles.isEmpty ? 'parent' : AppConfig.appRoles.first).obs;

  /// How the chosen role signs in: phone, email or either; a password or a PIN; a code instead.
  SignInRule get rule => AppConfig.signInFor(role.value);

  /// The roles to choose between: where they sign in differently, or always when the console says so. Never a choice of one.
  List<String> get roles =>
      AppConfig.appRoles.length > 1 && (AppConfig.askRole || AppConfig.appRoles.map(AppConfig.signInFor).toSet().length > 1) ? AppConfig.appRoles : const [];

  /// Seconds before another code may be asked for (the school's answer).
  final resendIn = 30.obs;

  /// The code comes from the person's authenticator app; with a key to add first when it is their first sign-in with one.
  final fromApp = false.obs;
  final setupKey = RxnString();
  String? setupUri;
  List<String>? setupQr;

  /// True when the person asked for a code instead of their password or PIN (where their role may).
  var _codeOnly = false;

  /// "Use a one-time code instead" and "Resend": a fresh code, by the same route the person started on.
  Future<void> requestCode() {
    final problem = signInIdCheck(rule.by)(email.text);
    if (problem != null) {
      showProblems({'identifier': problem});
      return Future.value();
    }
    _codeOnly = true;
    return _enter(() => Get.find<AuthRepository>().requestCode(email.text));
  }

  Future<void> resend() => _codeOnly
      ? requestCode()
      : rule.pin
          ? _enter(() => Get.find<AuthRepository>().loginWithPin(email: email.text, pin: pin.text))
          : _enter(() => Get.find<AuthRepository>().login(email: email.text, password: password.text));

  Future<void> submit() async {
    // The code screen has no form (the password screen's is gone once it shows); its Verify waits for six digits.
    if (useOtp.value) {
      await _enter(() => Get.find<AuthRepository>().loginWithOtp(email: email.text, otp: otp.text));
      return;
    }
    if (formKey.currentState?.validate() != true) return;
    _codeOnly = false;
    if (rule.pin) {
      await _enter(() => Get.find<AuthRepository>().loginWithPin(email: email.text, pin: pin.text));
      return;
    }
    await _enter(() => Get.find<AuthRepository>().login(email: email.text, password: password.text));
  }

  /// "Forgot?" or a first sign-in: a code to the person's phone or email sets their password or PIN, then they sign in with it.
  /// Where the school hands them out, how to reach it.
  Future<void> forgot() async {
    if (rule.given) return showAskSchool();
    final set = await showForgotPassword(email.text, pin: rule.pin, by: rule.by);
    if (set == null) return;
    if (set.identifier.isNotEmpty) email.text = set.identifier;
    (rule.pin ? pin : password).text = set.secret;
    await submit();
  }

  Future<void> _enter(Future<AppUser> Function() action) async {
    if (loading.value) return;
    loading.value = true;
    try {
      final user = await action();
      await Get.find<AuthService>().setSession(user);
      // Signed in with a code where the role uses a PIN, and none set yet: the PIN comes before Home.
      final rule = AppConfig.signInFor(user.role.name);
      final pinFirst = rule.pin && !rule.given && !user.hasPin;
      unawaited(Get.offAllNamed<void>(pinFirst ? AppRoutes.setPin : AppRoutes.shell, arguments: pinFirst ? {'afterSignIn': true} : null));
    } on PinNotSet catch (none) {
      // No PIN yet (or its tries are used up): a code sets one, then they are signed in with it.
      ToastHelper.show(none.message);
      loading.value = false;
      await forgot();
      return;
    } on OtpRequired catch (sent) {
      // The password was right. The school sent a code; the code screen takes over.
      otp.clear();
      useOtp.value = true;
      fromApp.value = sent.fromApp;
      setupKey.value = sent.setupKey;
      setupUri = sent.setupUri;
      setupQr = sent.setupQr;
      resendIn.value = sent.resendIn;
      resendIn.refresh();
      ToastHelper.show(sent.message, body: sent.sentTo);
    } on AppException catch (error) {
      showProblem(error);
    } finally {
      loading.value = false;
    }
  }

  AppLifecycleListener? _life;

  @override
  void onInit() {
    super.onInit();
    // A sign-in rule changed in the console reaches this page when the app comes back to it, not only at the next start.
    _life = AppLifecycleListener(onResume: () => unawaited(_reloadRules()));
  }

  Future<void> _reloadRules() async {
    await SchoolProfileService.load(Get.find<StorageService>());
    if (AppConfig.appRoles.isNotEmpty && !AppConfig.appRoles.contains(role.value)) role.value = AppConfig.appRoles.first;
    role.refresh();
  }

  @override
  void onClose() {
    _life?.dispose();
    email.dispose();
    password.dispose();
    pin.dispose();
    otp.dispose();
    super.onClose();
  }
}
