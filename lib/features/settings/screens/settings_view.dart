import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/config/app_config.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/services/theme_service.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_theme.dart';
import 'package:tangent/core/theme/app_typography.dart';
import 'package:tangent/core/theme/tokens.dart';
import 'package:tangent/core/translations/languages.dart';
import 'package:tangent/core/utils/extensions.dart';
import 'package:tangent/core/utils/open_link.dart';
import 'package:tangent/core/utils/haptics.dart';
import 'package:tangent/core/widgets/app_icons.dart';
import 'package:tangent/core/widgets/glass_controls.dart';
import 'package:tangent/core/widgets/page.dart';
import 'package:tangent/core/widgets/sheets.dart';
import 'package:tangent/core/widgets/skeleton.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/core/widgets/ui.dart';
import 'package:tangent/data/models/student.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/data/repositories/directory_repository.dart';
import 'package:tangent/features/chat/controllers/chat_controller.dart';
import 'package:tangent/features/profile/widgets/profile_sections.dart' show LinkRow;
import 'package:phosphor_flutter/phosphor_flutter.dart';


/// Text size slider runs 85% to 125%.
double _scaleOf(double t) => .85 + t * .40;
double _tOf(double scale) => ((scale - .85) / .40).clamp(0, 1);

Future<void> signOut() async {
  final ok = await confirmSheet(
    title: 'settings.logout_title',
    body: 'settings.logout_body',
    confirm: 'common.logout',
    cancel: 'settings.stay',
    icon: PhosphorIconsRegular.signOut,
  );
  if (ok) await Get.find<AuthService>().signOut();
}

class SettingsView extends StatelessWidget {
  const SettingsView({super.key});

  @override
  Widget build(BuildContext context) {
    final theme = Get.find<ThemeService>();
    final c = context.app;
    return Obx(() {
      final mode = theme.mode.value;
      // Only the languages the school offers (admin: Profile → The app → Languages offered), each by its own name.
      final offered = [for (final code in SchoolConfig.languages) if (kLanguageNames.containsKey(code)) code];
      // The one just picked shows at once; it goes back if the phone cannot get it.
      final reading = theme.turningTo.value ?? theme.locale.value.languageCode;
      final lang = offered.indexOf(reading);
      Future<void> read(String code) async {
        if (!await theme.setLocale(Locale(code))) ToastHelper.show('settings.language_offline', kind: ToastKind.error);
      }

      // Reminders are for whom they remind: homework for families, fees for parents, each where the school has it.
      final role = Get.find<AuthService>().role;
      final family = role == UserRole.parent || role == UserRole.student;
      final toggles = <(String, String, bool, ValueChanged<bool>)>[
        ('settings.motion', 'settings.motion_hint', theme.reduceMotion.value, (v) => theme.setReduceMotion(value: v)),
        if (family && SchoolConfig.has('homework'))
        (
          'settings.hw_reminders',
          'settings.hw_reminders_hint',
          theme.notifyHomework.value,
          (v) => theme.setNotify(homework: v),
        ),
        if (role == UserRole.parent && SchoolConfig.has('fees'))
        (
          'settings.fee_reminders',
          'settings.fee_reminders_hint',
          theme.notifyFees.value,
          (v) => theme.setNotify(fees: v),
        ),
      ];
      return PageFrame(
        leading: const BackGlass(),
        children: [
          const PageTitle('settings.title'),
          SectionLabel('settings.look'.tr, top: 18),
          EduCard(
            padding: const EdgeInsets.all(10),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    for (final (i, m) in AppThemeMode.values.indexed) ...[
                      if (i > 0) const SizedBox(width: 6),
                      Expanded(
                        child: _ThemeTile(mode: m, on: mode == m, onTap: () => theme.setMode(m)),
                      ),
                    ],
                  ],
                ),
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 4),
                  child: Container(height: 1, color: c.line),
                ),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
                  child: Row(
                    children: [
                      Expanded(child: Text('settings.text_size'.tr, style: context.type.ts)),
                      Text(
                        '${(theme.textScale.value * 100).round()}%',
                        style: context.type.cap.copyWith(fontFeatures: const [FontFeature.tabularFigures()]),
                      ),
                    ],
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(4, 8, 4, 4),
                  child: Row(
                    children: [
                      Text('A', style: AppText.capB(color: c.ink, height: 1)),
                      const SizedBox(width: 8),
                      Expanded(
                        child: GlassSlider(
                          value: _tOf(theme.textScale.value),
                          label: 'settings.text_size'.tr,
                          describe: (t) => '${(_scaleOf(t) * 100).round()}%',
                          divisions: 8,
                          onChanged: (t) => theme.setTextScale(double.parse(_scaleOf(t).toStringAsFixed(2))),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Text('A', style: AppText.h3(color: c.ink, height: 1)),
                    ],
                  ),
                ),
              ],
            ),
          ),
          // Always here after the sign-in, even when the school offers one language (it shows which).
          if (offered.isNotEmpty) ...[
            SectionLabel('settings.language'.tr, top: 16),
            // A few languages fit side by side; more (or a single one) are a list.
            if (offered.length > 1 && offered.length <= 3)
              GlassSegmented(
                labels: [for (final code in offered) kLanguageNames[code]!],
                index: lang < 0 ? 0 : lang,
                height: 48,
                droplet: c.ink,
                dropletText: c.chalk,
                semanticLabel: 'settings.language'.tr,
                onChanged: (i) => unawaited(read(offered[i])),
              )
            else
              EduCard(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    for (final code in offered)
                      Pressable(
                        selected: code == reading,
                        label: kLanguageNames[code],
                        onTap: () {
                          Haptics.selection();
                          unawaited(read(code));
                        },
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                          child: Row(
                            children: [
                              Expanded(child: Text(kLanguageNames[code]!, style: context.type.b)),
                              if (code == reading) Icon(AppIcons.check, size: 18, color: c.brand),
                            ],
                          ),
                        ),
                      ),
                  ],
                ),
              ),
          ],
          SectionLabel('settings.comfort'.tr, top: 16),
          EduCard(
            child: Column(
              children: [
                for (final (i, t) in toggles.indexed) ...[
                  if (i > 0) const Hr(indent: 14),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(t.$1.tr, style: context.type.ts),
                              Text(t.$2.tr, style: context.type.cap),
                            ],
                          ),
                        ),
                        const SizedBox(width: 12),
                        GlassSwitch(value: t.$3, label: t.$1.tr, onChanged: t.$4),
                      ],
                    ),
                  ),
                ],
              ],
            ),
          ),
          SectionLabel('settings.account'.tr, top: 16),
          EduCard(
            child: Column(
              children: [
                LinkRow(
                  icon: PhosphorIconsRegular.info,
                  label: 'menu.about',
                  onTap: () => Get.toNamed<void>(AppRoutes.about),
                ),
                const Hr(indent: 46),
                LinkRow(
                  icon: PhosphorIconsRegular.question,
                  label: 'menu.help',
                  onTap: () => Get.toNamed<void>(AppRoutes.help),
                ),
                const Hr(indent: 46),
                // The account (how you are reached, password, devices, your data) is on Profile; signing out is in both.
                LinkRow(
                  icon: PhosphorIconsRegular.signOut,
                  label: 'common.logout',
                  color: c.badText,
                  onTap: () => unawaited(signOut()),
                ),
              ],
            ),
          ),
        ],
      );
    });
  }
}

class _ThemeTile extends StatelessWidget {
  const _ThemeTile({required this.mode, required this.on, required this.onTap});

  final AppThemeMode mode;
  final bool on;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final (bg, bar, name) = switch (mode) {
      AppThemeMode.light => (AppColors.light.chalk, AppColors.light.paper, 'settings.theme_chalk'),
      AppThemeMode.amoled => (AppColors.amoled.chalk, AppColors.amoled.paper, 'settings.theme_amoled'),
      AppThemeMode.system => (null, context.app.brand, 'settings.theme_auto'),
    };
    return Pressable(
      selected: on,
      label: name.tr,
      excludeSemantics: true,
      onTap: () {
        Haptics.selection();
        onTap();
      },
      child: Padding(
        padding: const EdgeInsets.all(6),
        child: Column(
          children: [
            AnimatedContainer(
              duration: AppMotion.t2,
              curve: kEase,
              height: 64,
              decoration: BoxDecoration(
                color: bg,
                gradient: bg == null
                    ? LinearGradient(
                        colors: [AppColors.light.chalk, AppColors.light.chalk, AppColors.amoled.chalk, AppColors.amoled.chalk],
                        stops: const [0, .5, .5, 1],
                      )
                    : null,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: on ? c.ink : c.line2, width: on ? 2.5 : 1),
              ),
              child: Stack(
                children: [
                  Positioned(
                    left: 8,
                    top: 8,
                    child: Container(
                      width: 16,
                      height: 30,
                      decoration: BoxDecoration(
                        color: AppColors.subject('maths').fill,
                        borderRadius: const BorderRadius.horizontal(left: Radius.circular(2), right: Radius.circular(7)),
                      ),
                    ),
                  ),
                  Positioned(
                    left: 28,
                    top: 14,
                    child: Container(
                      width: 16,
                      height: 24,
                      decoration: BoxDecoration(
                        color: AppColors.subject('hindi').fill,
                        borderRadius: const BorderRadius.horizontal(left: Radius.circular(2), right: Radius.circular(7)),
                      ),
                    ),
                  ),
                  Positioned(
                    left: 8,
                    right: 8,
                    bottom: 8,
                    child: Container(
                      height: 12,
                      decoration: BoxDecoration(color: bar, borderRadius: BorderRadius.circular(7)),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 6),
            Text(
              name.tr,
              style: AppText.capB(color: c.ink, height: 1.2),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
          ],
        ),
      ),
    );
  }
}

class AboutView extends StatefulWidget {
  const AboutView({super.key});

  @override
  State<AboutView> createState() => _AboutViewState();
}

class _AboutViewState extends State<AboutView> {
  // The set-up already says all of it but who runs the school, so the card is there at once.
  SchoolInfo _school = SchoolInfo(
    name: AppConfig.schoolName,
    tagline: AppConfig.schoolTagline,
    address: SchoolConfig.schoolAddress,
    phone: SchoolConfig.schoolPhone,
    email: SchoolConfig.schoolEmail,
    website: '',
    principal: '',
    founded: 0,
    officeHours: '',
    about: '',
  );
  var _waiting = true;

  @override
  void initState() {
    super.initState();
    unawaited(_load());
  }

  Future<void> _load() async {
    final s = await Get.find<DirectoryRepository>().school().then<SchoolInfo?>((s) => s).catchError((Object _) => null);
    if (!mounted) return;
    setState(() {
      _school = s ?? _school;
      _waiting = false;
    });
  }

  /// What the school has told us; a new school's blank address or phone leaves its row out.
  List<Widget> _facts(SchoolInfo s) => [
    if (s.address.isNotEmpty)
      _Fact(
        icon: PhosphorIconsRegular.mapPin,
        title: s.address,
        sub: 'about.maps'.tr,
        onTap: () => openContact(Uri.https('www.google.com', '/maps/search/', {'api': '1', 'query': '${s.name}, ${s.address}'})),
      ),
    if (_waiting)
      Skeleton([SkeletonRow([context.type.ts], i: 1, lead: Icon(PhosphorIconsRegular.clock, size: 18, color: context.app.ink3))])
    else if (s.officeHours.isNotEmpty || s.principal.isNotEmpty)
      _Fact(
        icon: PhosphorIconsRegular.clock,
        title: s.officeHours.isNotEmpty ? 'about.office'.trp({'hours': s.officeHours}) : _principal(s),
        sub: s.officeHours.isNotEmpty && s.principal.isNotEmpty ? _principal(s) : null,
      ),
    if (s.phone.isNotEmpty)
      _Fact(
        icon: PhosphorIconsRegular.phone,
        title: s.phone,
        sub: s.email.isEmpty ? null : s.email,
        onTap: () => openContact(Uri(scheme: 'tel', path: s.phone)),
      )
    else if (s.email.isNotEmpty)
      _Fact(icon: PhosphorIconsRegular.envelopeSimple, title: s.email, onTap: () => openContact(Uri(scheme: 'mailto', path: s.email))),
  ];

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final s = _school;
    return PageFrame(
      leading: const BackGlass(),
      children: [
        // The school's name on its deep colour, as every page's title.
        Builder(
          builder: (context) => Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('about.for'.trp({'version': AppConfig.version.split('.').take(2).join('.')}), style: context.type.capB),
              const SizedBox(height: 6),
              Text(s.name, style: context.type.h1),
              const SizedBox(height: 6),
              Text(s.tagline, style: context.type.ts.copyWith(color: context.app.ink2)),
              const SizedBox(height: 20),
            ],
          ),
        ),
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
              // The school's own words about itself, unless they are the tagline already shown above.
              if (s.about.trim().isNotEmpty && s.about.trim() != s.tagline.trim()) ...[
                Text(s.about, style: context.type.s),
                const SizedBox(height: 16),
              ],
              if (_facts(s) case final facts when facts.isNotEmpty)
                EduCard(
                  child: Column(
                    children: [
                      for (final (i, f) in facts.indexed) ...[if (i > 0) const Hr(indent: 44), f],
                    ],
                  ),
                ),
              const SizedBox(height: 16),
              Wrap(
                alignment: WrapAlignment.center,
                spacing: 16,
                children: [
                  for (final (key, action) in [
                    ('about.privacy', () => Get.toNamed<void>(AppRoutes.help)),
                    ('about.terms', () => Get.toNamed<void>(AppRoutes.help)),
                    (
                      'about.licences',
                      () => showLicensePage(
                        context: context,
                        applicationName: 'Tangent',
                        applicationVersion: AppConfig.version,
                      ),
                    ),
                  ])
                    TextButton(
                      onPressed: action,
                      style: TextButton.styleFrom(foregroundColor: c.mariText, textStyle: AppText.capB()),
                      child: Text(key.tr),
                    ),
                ],
              ),
              // Long-press the version to open the design system (developer tool).
              GestureDetector(
                onLongPress: () {
                  Haptics.medium();
                  unawaited(Get.toNamed<void>(AppRoutes.designSystem));
                },
                child: Center(
                  child: Text(
                    'about.version'.trp({'version': AppConfig.version, 'build': '${AppConfig.build}'}),
                    textAlign: TextAlign.center,
                    style: context.type.cap,
                  ),
                ),
              ),
            ],
          ),
      ],
    );
  }
}

String _principal(SchoolInfo s) => s.founded > 0
    ? 'about.principal'.trp({'name': s.principal, 'year': '${s.founded}'})
    : 'about.principal_only'.trp({'name': s.principal});

class _Fact extends StatelessWidget {
  const _Fact({required this.icon, required this.title, this.sub, this.onTap});

  final IconData icon;
  final String title;
  final String? sub;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => Pressable(
    onTap: onTap,
    scale: onTap == null ? 1 : .985,
    child: Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 1),
            child: Icon(icon, size: 18, color: context.app.ink3),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: context.type.ts),
                if (sub != null) Text(sub!, style: context.type.cap),
              ],
            ),
          ),
        ],
      ),
    ),
  );
}

class HelpView extends StatefulWidget {
  const HelpView({super.key});

  @override
  State<HelpView> createState() => _HelpViewState();
}

class _HelpViewState extends State<HelpView> {
  final _query = TextEditingController();
  var _expanded = 1;
  // Help also opens from the sign-in page: signed out it reaches the office with the phone and email the brand gave.
  final _signedIn = Get.find<AuthService>().isLoggedIn;

  /// Each common question, who it is for and the part of the app it is about: one the school has not turned on is not asked about.
  static const _faqFor = <int, (List<UserRole>, String?)>{
    1: ([UserRole.parent], 'fees'),
    2: ([UserRole.parent, UserRole.student], 'attendance'),
    3: ([UserRole.parent], null),
    4: ([UserRole.parent, UserRole.student], 'homework'),
    5: ([UserRole.teacher], 'attendance'),
    6: ([UserRole.teacher], 'homework'),
    7: ([UserRole.teacher], 'timetable'),
    8: ([UserRole.driver], null),
    9: ([UserRole.driver], null),
    10: ([UserRole.driver], null),
  };

  String get _phone => _signedIn ? SchoolConfig.schoolPhone : AppConfig.schoolPhone;
  String get _email => _signedIn ? SchoolConfig.schoolEmail : AppConfig.schoolEmail;

  @override
  void dispose() {
    _query.dispose();
    super.dispose();
  }

  /// Opens the family's thread with the office, or calls it when there is none.
  void _chatOffice() {
    final chat = Get.isRegistered<ChatListController>() ? Get.find<ChatListController>() : null;
    final thread = chat?.threads.where((t) => t.title.toLowerCase().contains('office')).firstOrNull;
    if (thread != null) {
      unawaited(Get.toNamed<void>('/chat/${thread.id}'));
    } else if (_phone.isNotEmpty) {
      unawaited(openContact(Uri(scheme: 'tel', path: _phone)));
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.app;
    final q = _query.text.trim().toLowerCase();
    final role = Get.find<AuthService>().role;
    final mine = [for (final MapEntry(key: i, value: (who, part)) in _faqFor.entries) if (who.contains(role) && (part == null || SchoolConfig.has(part))) i];
    final faqs = [
      for (final i in mine)
        if (q.isEmpty || 'help.faq${i}_q'.own.tr.toLowerCase().contains(q) || 'help.faq${i}_a'.tr.toLowerCase().contains(q))
          i,
    ];
    final phone = _phone;
    final email = _email;
    final ways = [
      if (_signedIn && SchoolConfig.has('chat'))
        (PhosphorIconsRegular.chatCircle, 'help.chat_office', c.ink, c.chalk, _chatOffice),
      if (phone.isNotEmpty)
        (
          PhosphorIconsRegular.phone,
          'help.call',
          AppColors.subject('science').fill,
          AppColors.white,
          () => openContact(Uri(scheme: 'tel', path: phone)),
        ),
      if (email.isNotEmpty)
        (
          PhosphorIconsRegular.envelopeSimple,
          'help.email',
          AppColors.subject('maths').fill,
          AppColors.white,
          () => openContact(Uri(scheme: 'mailto', path: email)),
        ),
    ];
    return PageFrame(
      leading: const BackGlass(),
      children: [
        const PageTitle('help.title'),
        const SizedBox(height: 12),
        Field(
          controller: _query,
          hint: 'help.search',
          icon: PhosphorIconsRegular.magnifyingGlass,
          minHeight: 50,
          fill: c.paper2,
          borderless: true,
          onChanged: (_) => setState(() {}),
        ),
        if (ways.isNotEmpty) ...[
        SectionLabel('help.talk'.tr, top: 20),
        Row(
          children: [
            // Only the ways the school can be reached: chat where it has chat, a phone and an email it has given.
            for (final (i, t) in ways.indexed) ...[
              if (i > 0) const SizedBox(width: 8),
              Expanded(
                child: Pressable(
                  label: t.$2.tr,
                  excludeSemantics: true,
                  onTap: t.$5,
                  child: Container(
                    padding: const EdgeInsets.symmetric(vertical: 16, horizontal: 6),
                    decoration: BoxDecoration(
                      color: c.paper,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: c.line),
                    ),
                    child: Column(
                      children: [
                        Container(
                          width: 42,
                          height: 42,
                          decoration: BoxDecoration(color: t.$3, shape: BoxShape.circle),
                          child: Icon(t.$1, size: 18, color: t.$4),
                        ),
                        const SizedBox(height: 8),
                        Text(t.$2.tr, style: AppText.capB(color: c.ink, height: 1.2)),
                      ],
                    ),
                  ),
                ),
              ),
            ],
          ],
        ),
        ],
        if (mine.isNotEmpty) SectionLabel('help.common'.tr, top: 20),
        if (mine.isEmpty)
          const SizedBox.shrink()
        else if (faqs.isEmpty)
          Text('help.no_match'.tr, style: context.type.cap)
        else
          EduCard(
            child: Column(
              children: [
                for (final (n, i) in faqs.indexed) ...[
                  if (n > 0) const Hr(),
                  _Faq(
                    question: 'help.faq${i}_q'.own.tr,
                    answer: 'help.faq${i}_a'.tr,
                    open: _expanded == i || q.isNotEmpty,
                    onTap: () => setState(() => _expanded = _expanded == i ? 0 : i),
                  ),
                ],
              ],
            ),
          ),
        const SizedBox(height: 12),
        Btn(
          'help.report',
          kind: BtnKind.quiet,
          icon: PhosphorIconsRegular.flag,
          expand: true,
          onPressed: email.isEmpty
              ? null
              : () => openContact(
                  Uri(
                    scheme: 'mailto',
                    path: email,
                    query: 'subject=${Uri.encodeComponent('Tangent ${AppConfig.version}: problem report')}',
                  ),
                ),
        ),
      ],
    );
  }
}

class _Faq extends StatelessWidget {
  const _Faq({required this.question, required this.answer, required this.open, required this.onTap});

  final String question;
  final String answer;
  final bool open;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Pressable(
        expanded: open,
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Row(
            children: [
              Expanded(child: Text(question, style: context.type.ts)),
              AnimatedRotation(
                turns: open ? .5 : 0,
                duration: AppMotion.t2,
                curve: kEase,
                child: Icon(PhosphorIconsRegular.caretDown, size: 18, color: context.app.ink),
              ),
            ],
          ),
        ),
      ),
      if (context.reduceMotion)
        // No AnimatedSize at all when motion is off: one with no duration re-lays itself out mid-layout and throws.
        if (open) Padding(padding: const EdgeInsets.fromLTRB(16, 0, 16, 16), child: Text(answer, style: context.type.s)) else const SizedBox()
      else
        AnimatedSize(
          duration: AppMotion.t3,
          curve: const Cubic(.2, .8, .2, 1),
          alignment: Alignment.topCenter,
          child: open
              ? Padding(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                  child: Text(answer, style: context.type.s),
                )
              : const SizedBox(width: double.infinity),
        ),
    ],
  );
}
