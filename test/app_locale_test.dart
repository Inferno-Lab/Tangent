import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:tangent/core/utils/app_locale.dart';

void main() {
  test('letter spacing never pulls a joined script apart', () async {
    await initializeDateFormatting();
    addTearDown(() => AppLocale.apply('en'));
    for (final code in ['hi', 'mr', 'ne', 'gu', 'bn', 'ta', 'ar', 'ur']) {
      AppLocale.apply(code);
      expect(AppLocale.tracked, isFalse, reason: code);
    }
    AppLocale.apply('en');
    expect(AppLocale.tracked, isTrue);
  });
}
