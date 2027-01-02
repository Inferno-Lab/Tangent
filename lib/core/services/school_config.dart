import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:get/get.dart';
import 'package:tangent/core/config/app_config.dart';
import 'package:tangent/core/services/language_packs.dart';
import 'package:tangent/core/services/school_profile_service.dart';
import 'package:tangent/core/services/session_bus.dart';
import 'package:tangent/core/services/storage_service.dart';
import 'package:tangent/core/services/theme_service.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/utils/app_locale.dart';
import 'package:tangent/core/utils/schedule.dart';
import 'package:tangent/core/widgets/toast.dart';
import 'package:tangent/data/datasources/remote_datasource.dart';

/// A notice or event category the school keeps (console: Notices / Events → categories), drawn in one of four tones.
/// One of the school's roll call marks: its key, the school's name for it and what it means (present, absent, late, half_day, leave).
typedef AttendanceMark = ({String key, String name, String meaning});

class SchoolCategory {
  const SchoolCategory(this.key, this.name, this.tone);
  final String key;
  final String name;

  /// `v` violet, `g` green, `a` amber, `c` coral.
  final String tone;
}

/// A house the school has (console: People → Houses).
class SchoolHouse {
  const SchoolHouse(this.key, this.name, this.color);
  final String key;
  final String name;
  final Color color;
}

/// What Tangent set up for this school in the console (`/v1/config`): who may use the app, what each role sees, the modules,
/// and the school's own lists and rules. The last copy is kept on the phone, so the app opens offline with the school's own
/// setup; [stale] says when it could not be refreshed.
abstract final class SchoolConfig {
  static Map<String, dynamic> _json = const {};
  static Map<String, dynamic> _settings = const {};

  /// The role the app is laid out for (set by the shell from the signed-in person).
  static String role = 'parent';

  /// The bottom tabs, Home cards and quick buttons of [role], already limited to what the school has.
  static final dock = <String>[].obs;

  /// How many tabs the bar holds beside More (contracts: APP_DOCK_TABS).
  static const dockTabs = 3;
  static final home = <String>[].obs;
  static final quick = <String>[].obs;

  /// Roles the school lets sign in to the app.
  static final roles = <String>[].obs;

  /// The languages the app offers (console: The app → Languages offered).
  static final languages = <String>['en'].obs;

  /// Empty only before anything has loaded; then the modules the school has.
  static final modules = <String>[].obs;

  /// Features inside those modules (like fees.onlinePayment).
  static final features = <String>[].obs;

  /// True when the school could not be reached and the app shows the setup it saved last time.
  static final stale = false.obs;

  /// Fees go straight to the school's UPI ID, and the office confirms each one (else the provider's page takes them).
  static bool payByUpi = false;

  static bool has(String module) => modules.contains(module);

  /// Whether the school has a feature: a family cannot pay in the app, hand in homework or start a chat without its feature.
  static bool hasFeature(String key) => features.contains(key);

  /// The family's page for leaving early and for who collects their children: there while the school has either.
  static bool get leavesOrCollects => hasFeature('visitors.gatePass') || hasFeature('visitors.pickup');

  /// A guard for an action a screen should already have hidden: true when the school has [key], otherwise says so plainly
  /// (a toast). Only ever `if (!SchoolConfig.allows(key)) return`: deciding what a screen shows is [hasFeature], or the toast
  /// pops on every build (`test/design_rules_test.dart`).
  static bool allows(String key) {
    if (hasFeature(key)) return true;
    ToastHelper.show('common.not_at_school');
    return false;
  }

  /// Sets settings directly, for tests that need one rule without loading a whole config.
  @visibleForTesting
  static set debugSettings(Map<String, dynamic> settings) => _settings = settings;

  static T _s<T>(String key, T fallback) => _settings[key] is T ? _settings[key] as T : fallback;

  /// The days the school's timetable keeps lessons under, in order: mon…sun for a week, mon-a…sun-b for A/B weeks, d1…dN for
  /// a cycle of days (the server's `timetable.keys`; sample content: the seven weekdays).
  static List<String> get timetableKeys {
    final tt = _json['timetable'];
    final keys = tt is Map ? tt['keys'] : null;
    return keys is List && keys.isNotEmpty ? keys.map((k) => '$k').toList() : const ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  }

  /// A subject's name as the school writes it, by the key the app's routes use ("s6fdm78a9f" → "Mathematics"); null when the
  /// school's setup does not have it.
  static String? subjectNameOf(String key) {
    final names = _json['subjects'];
    final name = names is Map ? names[key] : null;
    return name is String && name.isNotEmpty ? name : null;
  }

  /// The timetable day a date uses for A/B weeks and cycles of days (which holidays move on), from the server; null for a
  /// weekly timetable, or a date it did not send (closed, or too far away).
  static String? cycleKey(DateTime date) {
    final tt = _json['timetable'];
    final dates = tt is Map ? tt['dates'] : null;
    if (dates is! Map) return null;
    final d = '${date.year.toString().padLeft(4, '0')}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}';
    final k = dates[d];
    return k is String ? k : '';
  }
  /// One of the school's notice categories (Notices → Settings) by its key: its name in the school's words and its colour
  /// ('v', 'g', 'a' or 'c'); null for a key the school no longer has.
  static ({String name, String tone})? noticeCategory(String key) {
    for (final c in _list('notices.categories')) {
      if (c['key'] == key) return (name: '${c['name'] ?? key}', tone: '${c['tone'] ?? 'v'}');
    }
    return null;
  }

  /// Whether families may ask in the app about [area] ('health': tell of an allergy, ask for a medicine; 'daycare': a place).
  static bool familiesAsk(String area) => _s('$area.familiesAsk', true);

  /// Whether a family may type how much of its fees it pays in the app (fees.anyAmount); off, each fee is paid whole.
  /// So too where the server does not say: an older one would leave the typed amount out and charge the whole fee.
  static bool get anyAmount => _s('fees.anyAmount', false);

  static List<Map<String, dynamic>> _list(String key) =>
      [for (final e in (_settings[key] as List?) ?? const []) Map<String, dynamic>.from(e as Map)];

  /// Where the school is and how it writes money and dates (the school's settings; the wizard sets them from its country).
  /// How homework comes in from the app (console: Homework): 'photo', 'text' or both. Never empty.
  static List<String> get handInWith {
    final ways = [for (final w in (_settings['homework.handInWith'] as List?) ?? const ['photo', 'text']) '$w'];
    return ways.isEmpty ? const ['photo', 'text'] : ways;
  }

  static String get currency => _s<String>('school.currency', 'USD');
  static String get country => _s<String>('school.country', '');
  /// The day the country's tax year starts, month-day (04-01 in India): the fee certificate for tax covers a year from it.
  static String get taxYearStarts => _s<String>('tax.yearStarts', '01-01');
  /// The school's locale in the form intl takes ("en_IN" from "en-IN").
  static String get locale => _s<String>('school.locale', 'en').replaceAll('-', '_');

  static String get schoolName => '${(_json['school'] as Map?)?['name'] ?? ''}';
  static String get schoolAddress => '${(_json['school'] as Map?)?['address'] ?? ''}';
  static String get schoolPhone => '${(_json['school'] as Map?)?['phone'] ?? ''}';
  static String get schoolEmail => '${(_json['school'] as Map?)?['email'] ?? ''}';

  /// The school's current year as it writes it ("2026–27"), which may start in any month; empty before it has one.
  static String get schoolYear => '${_json['year'] ?? ''}'.replaceAll('-', '–');

  static String get privacyNotice => '${(_json['privacy'] as Map?)?['notice'] ?? ''}';
  static String get privacyOfficer => '${(_json['privacy'] as Map?)?['officerName'] ?? ''}';
  static String get privacyOfficerEmail => '${(_json['privacy'] as Map?)?['officerEmail'] ?? ''}';
  static String get privacyOfficerPhone => '${(_json['privacy'] as Map?)?['officerPhone'] ?? ''}';

  /// Whether people consent to the privacy notice before using the app, and are asked about photos too.
  static bool get consentRequired => _s('privacy.consentRequired', false);
  static bool get photoConsent => _s('privacy.photoConsent', false);

  static List<SchoolCategory> categories(String kind) => [
    for (final c in _list('$kind.categories')) SchoolCategory('${c['key']}', '${c['name']}', '${c['tone']}'),
  ];
  static SchoolCategory? category(String kind, String key) => categories(kind).firstWhereOrNull((c) => c.key == key);

  static List<SchoolHouse> get houses => [
    for (final h in _list('people.houses'))
      SchoolHouse('${h['key']}', '${h['name']}', Color(int.parse('FF${'${h['color']}'.substring(1)}', radix: 16))),
  ];
  static SchoolHouse? house(String? nameOrKey) {
    final k = (nameOrKey ?? '').trim().toLowerCase();
    return houses.firstWhereOrNull((h) => h.key == k || h.name.toLowerCase() == k);
  }

  /// The marks the school's roll call uses (Attendance → Settings), in its order: the key kept, the school's name for it and
  /// what it means (present, absent, late, half_day, leave).
  static List<AttendanceMark> get attendanceMarks {
    final own = [for (final m in _list('attendance.statuses')) (key: '${m['key']}', name: '${m['name']}', meaning: '${m['meaning']}')];
    return own.isNotEmpty ? own : [for (final m in const ['present', 'absent', 'late']) (key: m, name: 'attendance.$m'.tr, meaning: m)];
  }

  /// A mark by its key; a meaning's own name ("present") stands for the school's first mark with it, as on the server.
  static AttendanceMark? markOf(String key) =>
      attendanceMarks.firstWhereOrNull((m) => m.key == key) ?? attendanceMarks.firstWhereOrNull((m) => m.meaning == key);

  /// Whether the school marks lateness at all: one that marks only present and absent reads "late" nowhere.
  static bool get marksLate => markOf('late') != null;

  /// The school's leave reasons (a school list), each in the reader's language where the school named it there; retired ones are
  /// not offered. A list of plain words (sample content, an older server) reads as it is. The server takes any of these names.

  static List<String> get leaveReasons => _names('leave.reasons', const ['Other']);

  /// Short replies staff pick when answering (the school's list, in the reader's language); empty when the school has none.
  static List<String> get quickReplies => _names('chat.quickReplies', const []);

  /// When teachers answer messages ("08:00" to "16:00"), or null for any time.
  static ({String from, String to})? get officeHours {
    final h = _settings['chat.officeHours'];
    return h is Map && h['from'] is String && h['to'] is String ? (from: h['from'] as String, to: h['to'] as String) : null;
  }

  static List<String> _names(String key, List<dynamic> fallback) {
    final lang = Get.locale?.languageCode ?? 'en';
    final out = <String>[];
    for (final r in _s<List<dynamic>>(key, fallback)) {
      if (r is String) {
        out.add(r);
      } else if (r is Map && r['active'] != false) {
        final names = r['names'];
        final own = names is Map ? names[lang] : null;
        out.add(own is String && own.isNotEmpty ? own : '${r['name'] ?? r['key'] ?? ''}');
      }
    }
    return out.where((e) => e.isNotEmpty).toList();
  }

  /// The first weekday of every week grid, any day the school chose ([DateTime.monday] is 1 … [DateTime.sunday] is 7).
  static int get weekStarts {
    final i = const ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].indexOf(_s('calendar.weekStarts', 'mon'));
    return i < 0 ? DateTime.monday : i + 1;
  }

  /// How far into the school's week a day is, 0 on its first: also the blanks before a month's first day.
  static int dayOfWeek(DateTime d) => (d.weekday - weekStarts) % 7;

  /// Grades from the lowest percentage that earns each, highest first.
  static List<(String, double)> get gradingScale => [
    for (final g in _list('grading.scale')) ('${g['grade']}', (g['minPct'] as num).toDouble()),
  ]..sort((a, b) => b.$2.compareTo(a.$2));
  static String gradeFor(double pct) => gradingScale.firstWhereOrNull((g) => pct >= g.$2)?.$1 ?? '';
  static double get passPct => _s<num>('grading.passPct', 33).toDouble();

  static bool get showRank => _s('results.showRank', false);
  static bool get showClassProgress => _s('homework.showClassProgress', false);
  static bool get showGoing => _s('events.showGoing', false);

  /// Who hands homework in from the app: `parent`, `student` or `either`.
  static String get handedInBy => _s('homework.handedInBy', 'either');

  /// The school's own rule for a new password (console: Security), as the server checks it.
  static int get passwordMinLength => _s<num>('security.passwordMinLength', 8).toInt();

  static int get libraryMaxLoans => _s<num>('library.maxLoans', 3).toInt();
  static int get defaultMaxMarks => _s<num>('exams.defaultMaxMarks', 100).toInt();

  /// Whether new homework is marked out of a number (else only checked), and what it is out of (admin: Homework settings).
  static bool get homeworkMarked => _s('homework.marked', true);
  static int get homeworkMarks => _s<num>('homework.defaultMarks', 20).toInt();
  static int get libraryMaxRenewals => _s<num>('library.maxRenewals', 1).toInt();

  /// Whether a teacher adds photos to a child's daily report.
  static bool get dailyPhotos => _s('daily.photos', true);

  /// What a family opens of the syllabus, the menu and health is the school's to choose; a module it keeps to itself is not
  /// there for them at all.
  static List<String> get _keptFromFamilies => [
    if (!_s('syllabus.families', false)) 'syllabus',
    if (!_s('menu.families', true)) 'menu',
    if (!_s('health.familiesAsk', true) && _s<List<dynamic>>('health.families', const ['notes']).isEmpty) 'health',
  ];

  /// What families (and teachers) see of the bus: `live`, `route` or `none` (its office's own view is [busShared]'s).
  static String get busShown => _s('transport.families', 'live');

  /// Whether anyone may see where the bus is: families, or the office on the web. If not, the driver's phone does not share it.
  static bool get busShared => busShown == 'live' || _s('transport.officeLive', true);

  /// Whether the driver and the attendant mark each child on, off or absent; without it they see only who is at each stop.
  static bool get crewMarks => _s('transport.crewMarks', true);

  /// Who a family calls about the bus: `office`, `attendant` or `none`.
  static String get familyCalls => _s('transport.familyCalls', 'office');

  /// Lays the app out for [r] (a role key) from the loaded config.
  static void applyRole(String r) {
    role = r;
    modules.assignAll(List<String>.from((_json['modules'] as List?) ?? const []));
    features.assignAll(List<String>.from((_json['features'] as List?) ?? const []));
    // The bus as the school shows it: the crew runs its trips either way.
    if (r != 'driver' && busShown != 'live') features.remove('transport.liveBus');
    if (r != 'driver' && busShown == 'none') modules.remove('transport');
    if (r == 'parent' || r == 'student') modules.removeWhere(_keptFromFamilies.contains);
    final layout = Map<String, dynamic>.from(((_json['app'] as Map?)?['layout'] as Map?)?[r] as Map? ?? const {});
    // Three tabs and More: a fourth, from a setup saved before the bar held three, is in More.
    dock.assignAll(List<String>.from((layout['dock'] as List?) ?? const ['home']).where((k) => k != 'transport' || has('transport')).take(dockTabs));
    home.assignAll(List<String>.from((layout['home'] as List?) ?? const []));
    quick.assignAll(List<String>.from((layout['quick'] as List?) ?? const []).where((k) => k != 'transport' || has('transport')));
  }

  /// A school's config without a server.
  @visibleForTesting
  static void lay(Map<String, dynamic> json, String role) {
    _json = json;
    _settings = Map<String, dynamic>.from((json['settings'] as Map?) ?? const {});
    applyRole(role);
  }

  /// The set-up names the school's lists (attendance marks, leave reasons, notice categories) in the reader's language, so each
  /// language has its own copy: one kept in Hindi under every language put Hindi marks on an English roll call.
  static Future<Map<String, dynamic>?> _kept(String lang) async {
    final saved = await Get.find<StorageService>().readCache('school.config.$lang');
    return saved == null ? null : Map<String, dynamic>.from(jsonDecode(saved) as Map);
  }

  /// Before the first frame: the copy saved at the last start, so the app opens laid out.
  static Future<void> restore() async {
    final saved = await _kept(AppLocale.code);
    if (saved != null) await use(saved);
  }

  static Future<void> load() async {
    final lang = AppLocale.code;
    // One quiet retry for a blip (a phone waking, a lift between floors) before saying anything.
    final json = await read(lang, again: true);
    // Changed while it was asked: the change brought its own copy, in the language the person reads now.
    if (json != null && lang == AppLocale.code) await use(json);
  }

  /// The set-up in [lang] from the school, else the phone's copy in that language; null with neither.
  static Future<Map<String, dynamic>?> read(String lang, {bool again = false}) async {
    Future<Map<String, dynamic>> ask() async => Map<String, dynamic>.from(await Get.find<RemoteDataSource>().get('/v1/config', language: lang) as Map);
    try {
      final json = await (again ? ask().catchError((Object _) => Future<Map<String, dynamic>>.delayed(const Duration(seconds: 3), ask)) : ask());
      await Get.find<StorageService>().writeCache('school.config.$lang', jsonEncode(json));
      stale.value = false;
      return json;
    } on Object {
      stale.value = true;
      return _kept(lang);
    }
  }

  /// Lays the app out from [json], in the language the app reads in.
  static Future<void> use(Map<String, dynamic> json) async {
    _json = json;
    payByUpi = _json['payBy'] == 'upi';
    LanguagePacks.useWords(json['words']);
    // One school name for every screen: the config's, also where the sign-in's brand load did not run (offline, a deep link).
    if (schoolName.trim().isNotEmpty) AppConfig.schoolName = schoolName.trim();
    SchoolProfileService.applyPrivacy(json['privacy']);
    final names = json['subjects'];
    AppColors.setSchoolSubjects(names is Map ? {for (final e in names.entries) '${e.key}': '${e.value}'} : const {});
    _settings = Map<String, dynamic>.from((json['settings'] as Map?) ?? const {});
    roles.assignAll(List<String>.from(((json['app'] as Map?)?['roles'] as List?) ?? const []));
    final had = {...modules, ...features};
    applyRole(role);
    // A page that opened before this came (a first sign-in) or while the school had less decided what to load without it.
    if (!setEquals(had, {...modules, ...features}) && Get.isRegistered<SessionBus>()) Get.find<SessionBus>().bump();
    final langs = List<String>.from((_settings['app.languages'] as List?) ?? const ['en']);
    if (langs.isNotEmpty) languages.assignAll(langs);
    // Someone whose language the school does not offer gets the school's default language (or the first one offered).
    final theme = Get.find<ThemeService>();
    if (!languages.contains(theme.locale.value.languageCode)) {
      final fallback = '${(json['school'] as Map?)?['language'] ?? ''}';
      await theme.setLocale(Locale(languages.contains(fallback) ? fallback : languages.first));
    } else if (!Get.testMode) {
      unawaited(LanguagePacks.refresh(theme.locale.value.languageCode));
      unawaited(LanguagePacks.remember(theme.locale.value.languageCode));
    }
    const days = {'mon': DateTime.monday, 'tue': DateTime.tuesday, 'wed': DateTime.wednesday, 'thu': DateTime.thursday, 'fri': DateTime.friday, 'sat': DateTime.saturday, 'sun': DateTime.sunday};
    weeklyOffDays
      ..clear()
      ..addAll(List<String>.from((_settings['calendar.weeklyOff'] as List?) ?? const ['sun']).map((d) => days[d]).whereType<int>());
    closedDates
      ..clear()
      ..addAll([for (final d in json['closed'] as List? ?? const []) ?DateTime.tryParse('$d')]);
  }
}
