import 'dart:async';

import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/language_packs.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/services/session_bus.dart';
import 'package:tangent/core/services/storage_service.dart';
import 'package:tangent/core/theme/app_theme.dart';
import 'package:tangent/core/utils/app_locale.dart';

class ThemeService extends GetxService {
  ThemeService(this._storage);

  final StorageService _storage;

  final mode = AppThemeMode.system.obs;
  final textScale = 1.0.obs;
  final reduceMotion = false.obs;
  final locale = const Locale('en').obs;
  final notifyHomework = true.obs;
  final notifyFees = true.obs;

  void load() {
    final saved = _storage.read<String>(StorageKeys.themeMode);
    // Phones that chose the removed Blackboard theme keep a dark theme.
    mode.value = saved == 'dark'
        ? AppThemeMode.amoled
        : AppThemeMode.values.firstWhere((item) => item.name == saved, orElse: () => AppThemeMode.system);
    textScale.value = (_storage.read<num>(StorageKeys.textScale) ?? 1).toDouble();
    reduceMotion.value = _storage.read<bool>(StorageKeys.reduceMotion) ?? false;
    final code = _storage.read<String>(StorageKeys.locale) ?? 'en';
    locale.value = Locale(code);
    AppLocale.apply(code);
    notifyHomework.value = _storage.read<bool>(StorageKeys.notifyHomework) ?? true;
    notifyFees.value = _storage.read<bool>(StorageKeys.notifyFees) ?? true;
  }

  Future<void> setMode(AppThemeMode value) async {
    mode.value = value;
    await _storage.write(StorageKeys.themeMode, value.name);
  }

  Future<void> setTextScale(double value) async {
    textScale.value = value;
    await _storage.write(StorageKeys.textScale, value);
  }

  Future<void> setReduceMotion({required bool value}) async {
    reduceMotion.value = value;
    await _storage.write(StorageKeys.reduceMotion, value);
  }

  Future<void> setLocale(Locale value) async {
    locale.value = value;
    AppLocale.apply(value.languageCode);
    await _storage.write(StorageKeys.locale, value.languageCode);
    LanguagePacks.restore(value.languageCode);
    if (!Get.testMode) {
      unawaited(Get.updateLocale(value));
      unawaited(LanguagePacks.refresh(value.languageCode));
      unawaited(LanguagePacks.remember(value.languageCode));
      // What the server wrote (list names, dates) is fetched again in the new language.
      if (Get.isRegistered<AuthService>() && Get.find<AuthService>().isLoggedIn) unawaited(SchoolConfig.load().then((_) => Get.find<SessionBus>().bump()));
    }
  }

  Future<void> setNotify({bool? homework, bool? fees}) async {
    if (homework != null) {
      notifyHomework.value = homework;
      await _storage.write(StorageKeys.notifyHomework, homework);
    }
    if (fees != null) {
      notifyFees.value = fees;
      await _storage.write(StorageKeys.notifyFees, fees);
    }
  }
}
