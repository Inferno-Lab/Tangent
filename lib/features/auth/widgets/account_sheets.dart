import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/utils/validators.dart';
import 'package:intl/intl.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:tangent/core/config/app_config.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/open_link.dart';
import 'package:tangent/core/widgets/glass_controls.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/skeleton.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/datasources/remote_datasource.dart';

/// How the person signed in now signs in: their role's rule (console: The app → How each role signs in).
SignInRule signInRule() => AppConfig.signInFor(Get.find<AuthService>().role?.name ?? '');

/// What a person may change about how they sign in: their phone, their email or either, whichever their role signs in with.
String contactLabel(SignInRule rule) => switch (rule.by) { 'phone' => 'account.phone', 'email' => 'account.email', _ => 'account.phone_email' };

/// Settings → Phone and email: a new one is confirmed by a code sent to it (§5.1.3). Where the school keeps them, how to reach it.
Future<void> showContactChange() => signInRule().given ? showAskSchool() : showSheet<void>(const _ContactSheet());

/// Where the school hands out passwords and PINs ([SignInRule.given]): it is the school that changes them, and this says how to
/// reach it, signed in or not.
Future<void> showAskSchool() => showSheet<void>(const _AskSchoolSheet());

/// Settings → Signed-in devices: where this account is signed in, each signed out on its own.
Future<void> showDevices() => showSheet<void>(const _DevicesSheet());

/// A call to the school; its refusal is said under the field it names, or in a toast.
Future<dynamic> _call(Future<dynamic> Function(RemoteDataSource r) fn) async {
  try {
    return await fn(Get.find<RemoteDataSource>()) ?? true;
  } on AppException catch (e) {
    showProblem(e);
    return null;
  }
}

class _AskSchoolSheet extends StatelessWidget {
  const _AskSchoolSheet();

  @override
  Widget build(BuildContext context) {
    final phone = AppConfig.schoolPhone;
    final email = AppConfig.schoolEmail;
    final c = context.app;
    Widget way(IconData icon, String label, String value) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(
        children: [
          Icon(icon, size: 20, color: c.ink3),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [Text(label.tr, style: context.type.cap), Text(value, style: context.type.ts)],
            ),
          ),
        ],
      ),
    );
    return SheetBody(
      padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
      footer: phone.isEmpty && email.isEmpty
          ? Btn('common.close', expand: true, onPressed: () => Get.back<void>())
          : Row(
              children: [
                if (email.isNotEmpty)
                  Expanded(
                    child: Btn('help.email', kind: phone.isEmpty ? BtnKind.primary : BtnKind.quiet, icon: PhosphorIconsRegular.envelopeSimple, expand: true, action: () => openContact(Uri(scheme: 'mailto', path: email))),
                  ),
                if (email.isNotEmpty && phone.isNotEmpty) const SizedBox(width: 12),
                if (phone.isNotEmpty)
                  Expanded(child: Btn('help.call', icon: PhosphorIconsRegular.phone, expand: true, action: () => openContact(Uri(scheme: 'tel', path: phone)))),
              ],
            ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text('ask.title'.tr, style: context.type.h2),
          const SizedBox(height: 6),
          Text((phone.isEmpty && email.isEmpty ? 'ask.body_visit' : 'ask.body').tr, style: context.type.s),
          const SizedBox(height: 12),
          if (phone.isNotEmpty) way(PhosphorIconsRegular.phone, 'help.call', phone),
          if (email.isNotEmpty) way(PhosphorIconsRegular.envelopeSimple, 'help.email', email),
        ],
      ),
    );
  }
}

class _ContactSheet extends StatefulWidget {
  const _ContactSheet();

  @override
  State<_ContactSheet> createState() => _ContactSheetState();
}

class _ContactSheetState extends State<_ContactSheet> {
  final _value = TextEditingController();
  final _code = TextEditingController();
  final _rule = signInRule();
  late var _email = _rule.by == 'email';
  String? _challenge;
  var _sentTo = '';
  var _busy = false;

  Future<void> _start() async {
    if (!SheetBody.valid()) return;
    setState(() => _busy = true);
    final json = await _call((r) => r.post('/v1/f/me/contact', {_email ? 'email' : 'phone': _value.text.trim()}));
    if (!mounted) return;
    setState(() {
      _busy = false;
      if (json is Map) {
        _challenge = json['challengeId'] as String?;
        _sentTo = '${json['maskedTo'] ?? ''}';
      }
    });
  }

  Future<void> _finish() async {
    if (!SheetBody.valid()) return;
    setState(() => _busy = true);
    final ok = await _call((r) => r.post('/v1/f/me/contact/confirm', {'challengeId': _challenge, 'code': _code.text.trim()}));
    if (!mounted) return;
    setState(() => _busy = false);
    if (ok != null) {
      Get.back<void>();
      ToastHelper.show(_email ? 'account.email_changed' : 'account.phone_changed', kind: ToastKind.success);
    }
  }

  @override
  void dispose() {
    _value.dispose();
    _code.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SheetBody(
    padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
    footer: Btn(_challenge == null ? 'auth.send_code' : 'account.confirm', expand: true, loading: _busy, onPressed: _challenge == null ? _start : _finish),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(contactLabel(_rule).tr, style: context.type.h2),
        const SizedBox(height: 6),
        Text(_challenge == null ? 'account.phone_email_body'.tr : 'auth.code_sent_to'.trp({'to': _sentTo}), style: context.type.s),
        const SizedBox(height: 20),
        if (_challenge == null) ...[
          // Only what the role signs in with; a choice only where either will do.
          if (_rule.by == 'both') ...[
            GlassSegmented(
              labels: const ['account.new_phone', 'account.new_email'],
              index: _email ? 1 : 0,
              flat: true,
              semanticLabel: 'account.phone_email'.tr,
              onChanged: (i) => setState(() {
                _email = i == 1;
                _value.clear();
              }),
            ),
            const SizedBox(height: 20),
          ],
          Field(
            // The key changes with the kind, so switching clears the other kind's message.
            key: ValueKey(_email),
            controller: _value,
            name: _email ? 'email' : 'phone',
            label: (_email ? 'account.new_email' : 'account.new_phone').tr,
            icon: _email ? PhosphorIconsRegular.at : PhosphorIconsRegular.phone,
            keyboard: _email ? TextInputType.emailAddress : TextInputType.phone,
            maxLength: _email ? 254 : 24,
            validator: _email ? Validators.email : Validators.phone,
          ),
        ] else
          Field(controller: _code, name: 'code', label: 'auth.code'.tr, icon: PhosphorIconsRegular.hash, keyboard: TextInputType.number, maxLength: 6, validator: Validators.otp),
      ],
    ),
  );
}

class _DevicesSheet extends StatefulWidget {
  const _DevicesSheet();

  @override
  State<_DevicesSheet> createState() => _DevicesSheetState();
}

class _DevicesSheetState extends State<_DevicesSheet> {
  List<Map<String, dynamic>>? _list;
  String? _ending;

  @override
  void initState() {
    super.initState();
    unawaited(_load());
  }

  Future<void> _load() async {
    final json = await _call((r) => r.get('/v1/f/me/sessions'));
    if (!mounted) return;
    setState(() => _list = json is List ? [for (final x in json) Map<String, dynamic>.from(x as Map)] : const []);
  }

  Future<void> _end(String id) async {
    setState(() => _ending = id);
    final ok = await _call((r) => r.delete('/v1/f/me/sessions/$id'));
    if (!mounted) return;
    setState(() => _ending = null);
    if (ok != null) {
      ToastHelper.show('account.signed_out_there', kind: ToastKind.success);
      await _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    final list = _list;
    return SheetBody(
      padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text('account.devices'.tr, style: context.type.h2),
          const SizedBox(height: 6),
          Text('account.devices_body'.tr, style: context.type.s),
          const SizedBox(height: 12),
          if (list == null)
            Skeleton([for (var i = 0; i < 2; i++) SkeletonRow([context.type.ts, context.type.cap], i: i, padding: const EdgeInsets.symmetric(vertical: 8))])
          else if (list.isEmpty)
            Text('account.no_devices'.tr, style: context.type.cap)
          else
            for (final s in list)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(s['device'] as String? ?? '', style: context.type.ts, maxLines: 1, overflow: TextOverflow.ellipsis),
                          Text(
                            s['current'] == true
                                ? 'account.this_device'.tr
                                : 'account.since'.trp({'day': DateFormat('d MMM y').format(DateTime.parse(s['since'] as String).toLocal())}),
                            style: context.type.cap,
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 12),
                    if (s['current'] != true)
                      Btn('account.sign_out_there', kind: BtnKind.quiet, loading: _ending == s['id'], action: () => _end(s['id'] as String)),
                  ],
                ),
              ),
        ],
      ),
    );
  }
}
