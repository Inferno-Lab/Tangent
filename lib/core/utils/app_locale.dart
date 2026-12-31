import 'package:intl/intl.dart';
import 'package:tangent/core/translations/languages.dart';

/// What follows the person's language outside the words themselves: every `DateFormat` in the app, and whether a text role's
/// letter spacing applies.
abstract final class AppLocale {
  /// Letter spacing suits Latin, Greek and Cyrillic; it pulls joined scripts (Devanagari, Gujarati, Arabic…) apart.
  static bool tracked = true;

  /// The language the app reads in now.
  static String code = 'en';

  static void apply(String code) {
    AppLocale.code = code;
    tracked = !kLanguageFonts.containsKey(code) && !const {'hi', 'mr', 'ne', 'gu', 'ar', 'ur', 'fa', 'zh', 'ja', 'ko'}.contains(code);
    // intl throws on a language it has no dates for (Hausa, Yoruba): those read English dates.
    final known = DateFormat.localeExists(code) ? code : 'en';
    DateFormat.useNativeDigitsByDefaultFor(known, false);
    Intl.defaultLocale = known;
  }
}
