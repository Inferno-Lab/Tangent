import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/services/language_packs.dart';

/// The app reads its texts in the school's own words (its bus is a van), and in Tangent's again once the school changes them back.
void main() {
  test('texts follow the words the school changed', () {
    Get
      ..addTranslations({'en': {}})
      ..locale = const Locale('en');
    LanguagePacks.useWords({
      'en': [
        [r'(?<![\p{L}\p{M}\p{N}_@{])[Bb]us(?=(?![\p{L}\p{M}\p{N}_]))', 'van'],
        [r'(?<![\p{L}\p{M}\p{N}_@{])[Cc]lass(?=(?![\p{L}\p{M}\p{N}_]))', 'Grade'],
      ],
    });
    expect('home.class_line'.tr, 'Grade @class');
    expect('transport.title'.tr, 'Van');
    expect('art.bus_fee'.tr, 'Bus, north route');
    LanguagePacks.useWords(null);
    expect('home.class_line'.tr, 'Class @class');
    expect('transport.title'.tr, 'Bus');
  });
}
