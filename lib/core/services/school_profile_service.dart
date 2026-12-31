import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/painting.dart';
import 'package:flutter/services.dart';
import 'package:tangent/core/network/api_client.dart';
import 'package:tangent/core/config/app_config.dart';
import 'package:tangent/core/services/storage_service.dart';
import 'package:tangent/core/theme/app_colors.dart';

/// Reads the school's own name and tagline from its API at start-up, so the app follows what the school sets in its admin.
/// The app opens with the copy kept from the last answer, or on a first start the brand built into the school's own app, and takes
/// the new answer when it comes: a slow or failed call never leaves the phone on a blank screen.
class SchoolProfileService {
  const SchoolProfileService._();

  /// This start's answer, or its failure.
  static Future<void>? ready;

  static Future<void> start(StorageService storage) async {
    final built = jsonDecode(await rootBundle.loadString('assets/brand/brand.json')) as Map<String, dynamic>;
    if (built['logoUrl'] is String) AppConfig.builtInLogoId = '${built['logoId'] ?? ''}';
    final kept = storage.read<Map<dynamic, dynamic>>(StorageKeys.schoolProfile) ?? built;
    if (kept.isNotEmpty) apply(Map<String, dynamic>.from(kept));
    ready = load(storage);
  }

  static Future<void> load(StorageService storage) async {
    final client = appHttpClient(timeout: const Duration(seconds: 8));
    try {
      final base = AppConfig.apiBase.replaceAll(RegExp(r'/$'), '');
      final req = await client.getUrl(Uri.parse('$base/v1/brand')).timeout(const Duration(seconds: 8));
      req.headers
        ..set('x-school', AppConfig.schoolSlug)
        ..set('accept-language', storage.read<String>(StorageKeys.locale) ?? 'en');
      final res = await req.close().timeout(const Duration(seconds: 20));
      if (res.statusCode != 200) throw const HttpException('brand');
      final json = jsonDecode(await res.transform(utf8.decoder).join()) as Map<String, dynamic>;
      await storage.write(StorageKeys.schoolProfile, json);
      apply(json);
      // Every colour of the app as the console set it, kept for the next start.
      if (json['palette'] is Map) await storage.write(StorageKeys.palette, json['palette']);
    } on Object {
      // Offline or the school's server is down: the copy [start] applied stays, so the app still looks like the school.
    } finally {
      client.close(force: true);
    }
  }

  static void apply(Map<String, dynamic> json) {
    final name = json['name'];
    final tagline = json['tagline'];
    if (name is String && name.trim().isNotEmpty) AppConfig.schoolName = name.trim();
    if (tagline is String && tagline.trim().isNotEmpty) AppConfig.schoolTagline = tagline.trim();
    final color = json['color'];
    if (color is String && RegExp(r'^#[0-9a-fA-F]{6}$').hasMatch(color)) {
      AppConfig.schoolColor = Color(int.parse('FF${color.substring(1)}', radix: 16));
    }
    final palette = json['palette'];
    if (palette is Map) AppPalette.apply(Map<String, dynamic>.from(palette));
    final logo = json['logoText'];
    if (logo is String && logo.trim().isNotEmpty) AppConfig.schoolMark = logo.trim().toUpperCase();
    AppConfig.schoolLogoUrl = '${json['logoUrl'] ?? ''}';
    AppConfig.schoolLogoId = '${json['logoId'] ?? ''}';
    final splash = json['splash'];
    if (splash is Map) {
      AppConfig.splashGround = '${splash['ground'] ?? 'school'}';
      AppConfig.splashTagline = splash['tagline'] != false;
      AppConfig.splashPoweredBy = splash['poweredBy'] != false;
    }
    final signIn = json['signIn'];
    // A school still on one choice for the whole app ('password' or 'pin') reads as that choice for every role.
    AppConfig.signIn = signIn is Map
        ? {for (final e in signIn.entries) '${e.key}': SignInRule.from(e.value)}
        : {for (final r in const ['parent', 'student', 'teacher', 'driver']) r: SignInRule(pin: signIn == 'pin')};
    AppConfig.askRole = json['askRole'] == true;
    final roles = json['roles'];
    if (roles is List && roles.isNotEmpty) AppConfig.appRoles = roles.map((r) => '$r').toList();
    AppConfig.schoolPhone = '${json['phone'] ?? ''}'.trim();
    AppConfig.schoolEmail = '${json['email'] ?? ''}'.trim();
    applyPrivacy(json['privacy']);
  }

  /// The school's privacy notice, in the reader's language: the brand's before the sign-in, the school's set-up after it.
  static void applyPrivacy(Object? privacy) {
    if (privacy is Map) {
      AppConfig.privacyNotice = '${privacy['notice'] ?? ''}'.trim();
      AppConfig.privacyOfficer = [privacy['officerName'], privacy['officerEmail'], privacy['officerPhone']]
          .whereType<String>()
          .where((s) => s.trim().isNotEmpty)
          .join(' · ');
    }
  }
}
