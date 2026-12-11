import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/push_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/validators.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/datasources/remote_datasource.dart';
import 'package:tangent/features/auth/controllers/pin_controller.dart';

/// "Forgot password?" on the sign-in screen: a code to the person's email or phone, then a new password (§5.1.3).
/// What a reset set: who, and the new password or PIN, so the sign-in goes on with it.
typedef SecretSet = ({String identifier, String secret});

/// "Forgot?" or a first sign-in: a code to the person's phone or email, then the new password (or the app PIN, [pin]).
Future<SecretSet?> showForgotPassword(String identifier, {bool pin = false, String by = 'both'}) =>
    showSheet<SecretSet>(_ForgotSheet(identifier: identifier, pin: pin, by: by));

/// The sign-in identifier as the role signs in (console: The app → How each role signs in): phone, email or either.
/// The check for what the role signs in with (console: The app → How each role signs in): its phone, its email or either.
String? Function(String?) signInIdCheck(String by) => switch (by) { 'phone' => Validators.phone, 'email' => Validators.email, _ => Validators.emailOrPhone };

Widget signInIdField(TextEditingController controller, String by, {IconData? icon, TextInputAction? action}) => Field(
      controller: controller,
      name: 'identifier',
      label: switch (by) { 'phone' => 'auth.phone', 'email' => 'auth.email', _ => 'auth.email_or_phone' },
      hint: switch (by) { 'phone' => 'field.phone_example', 'email' => 'field.email_example', _ => 'field.email_or_phone_example' },
      help: switch (by) { 'phone' => 'field.sign_in_phone', 'email' => 'field.sign_in_email', _ => 'field.sign_in_id' },
      icon: icon ?? (by == 'phone' ? PhosphorIconsRegular.phone : PhosphorIconsRegular.envelopeSimple),
      keyboard: by == 'phone' ? TextInputType.phone : TextInputType.emailAddress,
      autofillHints: by == 'phone' ? const [AutofillHints.telephoneNumber, AutofillHints.username] : const [AutofillHints.email, AutofillHints.username],
      textInputAction: action,
      maxLength: 254,
      validator: signInIdCheck(by),
    );

/// Profile → Change password, for staff who sign in with one.
Future<void> showChangePassword() => showSheet<void>(const _ChangeSheet());

/// Signs this person out on every phone and computer, then here.
Future<void> signOutEverywhere() async {
  try {
    // This phone stops getting the account's notifications while the session still works.
    if (Get.isRegistered<PushService>()) await Get.find<PushService>().forget();
    await Get.find<RemoteDataSource>().post('/v1/auth/logout-all', const {});
  } on AppException catch (e) {
    showProblem(e);
    return;
  }
  // The school already ended every session, this one too.
  await Get.find<AuthService>().signOut(server: false);
}

Future<bool> _send(String path, Map<String, dynamic> body, {void Function(dynamic json)? then}) async {
  try {
    final json = await Get.find<RemoteDataSource>().post(path, body);
    then?.call(json);
    return true;
  } on AppException catch (e) {
    showProblem(e);
    return false;
  }
}

class _ForgotSheet extends StatefulWidget {
  const _ForgotSheet({required this.identifier, required this.pin, required this.by});

  final String identifier;

  /// What the role signs in with: the code goes to the same phone or email.
  final String by;

  /// Sets the app PIN instead of a password (the person's role signs in with one).
  final bool pin;

  @override
  State<_ForgotSheet> createState() => _ForgotSheetState();
}

class _ForgotSheetState extends State<_ForgotSheet> {
  late final _who = TextEditingController(text: widget.identifier);
  final _code = TextEditingController();
  final _password = TextEditingController();
  String? _challenge;
  String _sentTo = '';
  var _busy = false;

  Future<void> _start() async {
    if (!SheetBody.valid()) return;
    setState(() => _busy = true);
    await _send('/v1/auth/reset/start', {'identifier': _who.text.trim()}, then: (json) {
      final m = Map<String, dynamic>.from(json as Map);
      _challenge = m['challengeId'] as String?;
      _sentTo = '${m['maskedTo'] ?? ''}';
    });
    if (mounted) setState(() => _busy = false);
  }

  Future<void> _finish() async {
    if (!SheetBody.valid()) return;
    setState(() => _busy = true);
    final ok = await _send('/v1/auth/reset/finish', {'challengeId': _challenge, 'code': _code.text.trim(), if (widget.pin) 'pin': _password.text else 'password': _password.text});
    if (!mounted) return;
    setState(() => _busy = false);
    if (ok) {
      Get.back<SecretSet>(result: (identifier: _who.text.trim(), secret: _password.text));
      ToastHelper.show(widget.pin ? 'pin.saved' : 'auth.password_saved', kind: ToastKind.success);
    }
  }

  @override
  Widget build(BuildContext context) => SheetBody(
    padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
    footer: Btn(_challenge == null ? 'auth.send_code' : widget.pin ? 'pin.save' : 'auth.save_password', expand: true, loading: _busy, onPressed: _challenge == null ? _start : _finish),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
      Text(widget.pin ? 'auth.forgot_pin_title'.tr : 'auth.forgot_title'.tr, style: context.type.h2),
      const SizedBox(height: 6),
      Text(_challenge == null ? (widget.pin ? 'auth.forgot_pin_body'.tr : 'auth.forgot_body'.tr) : 'auth.code_sent_to'.trp({'to': _sentTo}), style: context.type.s),
      const SizedBox(height: 16),
      if (_challenge == null)
        signInIdField(_who, widget.by)
      else ...[
        Field(controller: _code, name: 'code', label: 'auth.code'.tr, hint: '123456', icon: PhosphorIconsRegular.hash, keyboard: TextInputType.number, maxLength: 6, help: 'field.code', validator: Validators.otp),
        const SizedBox(height: 12),
        if (widget.pin)
          Field(controller: _password, name: 'pin', label: 'pin.title_new'.tr, hint: 'pin.hint', icon: PhosphorIconsRegular.lockSimple, obscure: true, keyboard: TextInputType.number, maxLength: 6,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly], help: 'pin.private',
              validator: (v) => !RegExp(r'^\d{6}$').hasMatch(v ?? '') ? 'pin.six_digits' : easyPin(v!) ? 'pin.too_easy' : null)
        else
          Field(controller: _password, name: 'password', label: 'auth.new_password'.tr, icon: PhosphorIconsRegular.lockSimple, obscure: true, help: 'auth.password_rule'.trp({'n': '${SchoolConfig.passwordMinLength}'}), validator: Validators.newPassword),
      ],
      ],
    ),
  );
}

class _ChangeSheet extends StatefulWidget {
  const _ChangeSheet();

  @override
  State<_ChangeSheet> createState() => _ChangeSheetState();
}

class _ChangeSheetState extends State<_ChangeSheet> {
  final _current = TextEditingController();
  final _next = TextEditingController();
  var _busy = false;

  Future<void> _save() async {
    if (!SheetBody.valid()) return;
    setState(() => _busy = true);
    final ok = await _send('/v1/auth/password', {'current': _current.text, 'next': _next.text});
    if (!mounted) return;
    setState(() => _busy = false);
    if (ok) {
      Get.back<void>();
      ToastHelper.show('auth.password_changed', kind: ToastKind.success);
    }
  }

  @override
  Widget build(BuildContext context) => SheetBody(
    padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
    footer: Btn('auth.save_password', expand: true, loading: _busy, onPressed: _save),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
      Text('auth.change_password'.tr, style: context.type.h2),
      const SizedBox(height: 16),
      Field(controller: _current, name: 'current', label: 'auth.current_password'.tr, icon: PhosphorIconsRegular.lockSimple, obscure: true, help: 'field.current_password', validator: Validators.password),
      const SizedBox(height: 12),
      Field(controller: _next, name: 'next', label: 'auth.new_password'.tr, icon: PhosphorIconsRegular.lockSimpleOpen, obscure: true, help: 'auth.password_rule'.trp({'n': '${SchoolConfig.passwordMinLength}'}), validator: (v) => Validators.newPassword(v) ?? (v == _current.text ? 'validation.password_same' : null)),
      ],
    ),
  );
}
