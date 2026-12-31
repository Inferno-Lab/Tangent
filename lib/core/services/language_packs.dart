import 'dart:async';
import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/storage_service.dart';
import 'package:tangent/core/translations/app_translations.dart';
import 'package:tangent/core/translations/languages.dart';
import 'package:tangent/data/datasources/remote_datasource.dart';

/// Languages beyond the built-in English (docs/one-shot-plan.md §3.5.3): a pack per language from the server
/// (`/v1/i18n/app/<lang>`, the console's Languages page over `assets/i18n/<lang>.json`), kept on the phone so the app still
/// speaks it offline, and taken from the bundled file on sample content. A word a pack lacks reads in English.
abstract final class LanguagePacks {
  static String _key(String lang) => 'i18n.app.$lang';

  /// The pack kept from last time, at once (before the first frame).
  static void restore(String lang) {
    if (lang == 'en') return;
    final kept = Get.find<StorageService>().read<Map<String, dynamic>>(_key(lang));
    if (kept != null) _use(lang, kept);
  }

  /// The newest pack, then kept for next time; a failure keeps what the phone has. Whether the app can speak [lang] now.
  static Future<bool> refresh(String lang) async {
    if (lang == 'en') return true;
    try {
      final Object? fresh = Get.isRegistered<RemoteDataSource>() ? await Get.find<RemoteDataSource>().get('/v1/i18n/app/$lang') : null;
      if (fresh is! Map) return _texts.containsKey(lang);
      final pack = Map<String, dynamic>.from(fresh);
      _use(lang, pack);
      await Get.find<StorageService>().write(_key(lang), pack);
      if (Get.locale?.languageCode == lang) await Get.forceAppUpdate();
    } on Object {
      // Offline: the kept one stays.
      restore(lang);
    }
    unawaited(_font(lang));
    return _texts.containsKey(lang);
  }

  static final _loaded = <String>{};

  /// The Noto font a language's script needs that the app does not bundle (Tamil, Thai…): fetched once from the school's
  /// server, kept on the phone, and loaded so every text role can fall back to it (AppText's fontFamilyFallback).
  static Future<void> _font(String lang) async {
    final family = kLanguageFonts[lang];
    if (family == null || _loaded.contains(family) || !Get.isRegistered<RemoteDataSource>()) return;
    final storage = Get.find<StorageService>();
    try {
      final loader = FontLoader(family);
      for (final weight in ['400Regular', '700Bold']) {
        var b64 = storage.read<String>('font.${family}_$weight');
        if (b64 == null) {
          final bytes = await Get.find<RemoteDataSource>().client.bytes('/v1/i18n/fonts/${family}_$weight');
          b64 = base64Encode(bytes);
          await storage.write('font.${family}_$weight', b64);
        }
        loader.addFont(Future.value(ByteData.sublistView(base64Decode(b64))));
      }
      await loader.load();
      _loaded.add(family);
      await Get.forceAppUpdate();
    } on Object {
      // Offline: the phone's own font writes the script until the next start.
    }
  }

  /// The school learns the person's language, so its messages reach them in it (a signed-in account on a real school only).
  static Future<void> remember(String lang) async {
    if (!Get.isRegistered<RemoteDataSource>() || !Get.isRegistered<AuthService>() || !Get.find<AuthService>().isLoggedIn) return;
    try {
      await Get.find<RemoteDataSource>().client.send('PUT', '/v1/me/prefs', {'key': 'language', 'value': lang});
    } on Object {
      // Offline: the next start says it again.
    }
  }

  /// Each language as Tangent words it, before the school's own words.
  static final _texts = <String, Map<String, String>>{'en': english};
  static var _words = <String, List<(RegExp, String)>>{};

  static void _use(String lang, Map<String, dynamic> pack) {
    _texts[lang] = pack.map((k, v) => MapEntry(k, '$v'));
    _lay(lang);
  }

  /// The words the school changed (its bus is a van), per language as [pattern, its word] from the config: every text reads
  /// in them. A word it changed back is Tangent's again.
  static void useWords(Object? json) {
    final before = _words.keys.toSet();
    _words = {
      if (json is Map)
        for (final MapEntry(:key, :value) in json.entries)
          if (value is List && value.isNotEmpty) '$key': [for (final w in value) (RegExp('${(w as List)[0]}', unicode: true), '${w[1]}')],
    };
    before.union(_words.keys.toSet()).where(_texts.containsKey).forEach(_lay);
  }

  /// The app's own terms of use speak of other things.
  static final _aside = RegExp(r'^about\.');

  static void _lay(String lang) {
    final words = _words[lang] ?? const [];
    Get.addTranslations({
      lang: words.isEmpty ? _texts[lang]! : _texts[lang]!.map((k, v) => MapEntry(k, _aside.hasMatch(k) ? v : words.fold(v, _say))),
    });
  }

  static String _say(String text, (RegExp, String) word) => text.replaceAllMapped(word.$1, (m) {
    final own = word.$2, first = m[0]![0];
    if (own.isEmpty || first == first.toLowerCase()) return own.isEmpty || own == own.toUpperCase() ? own : own[0].toLowerCase() + own.substring(1);
    return own[0].toUpperCase() + own.substring(1);
  });
}
