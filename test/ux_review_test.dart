import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/config/app_config.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_theme.dart';
import 'package:tangent/core/translations/app_translations.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/utils/loadable.dart';
import 'package:tangent/core/utils/view_state.dart';
import 'package:tangent/core/widgets/states.dart';
import 'package:tangent/core/widgets/ui.dart';

class _Screen extends GetxController with Loadable {
  int? status;

  @override
  bool get watchRevision => false;

  @override
  Future<void> load() => run(() async {
    if (status != null) throw AppException('Server words', status: status);
  });
}

/// The UX review (December 2026): a refusal is not a breakage, and a crest is never a blank square.
void main() {
  setUp(() => Get.testMode = true);

  test('a 403 or 423 on a first load says whose it is, in the app’s own words, not the server’s', () async {
    for (final (status, key) in [(403, 'errors.forbidden'), (423, 'errors.unavailable'), (500, 'Server words')]) {
      final screen = _Screen()..status = status;
      await screen.load();
      expect(screen.state.value, ViewState.error);
      expect(screen.errorMessage.value, key);
    }
  });

  testWidgets('the refused card offers no Try again; a broken one does', (tester) async {
    Future<void> show(String key) => tester.pumpWidget(
      GetMaterialApp(
        translations: AppTranslations(),
        locale: const Locale('en'),
        theme: AppTheme.build(AppColors.light),
        home: Scaffold(body: SingleChildScrollView(child: ErrorState(messageKey: key, onRetry: () {}))),
      ),
    );
    await show('errors.forbidden');
    await tester.pump(const Duration(seconds: 2));
    expect(find.text('common.retry'.tr), findsNothing);
    expect(find.text('errors.forbidden_title'.tr), findsOneWidget);
    await show('errors.generic');
    await tester.pump(const Duration(seconds: 2));
    expect(find.text('common.retry'.tr), findsOneWidget);
  });

  test('the school’s crest letters: its logo text, else its name’s initials, else nothing', () {
    final mark = AppConfig.schoolMark;
    final name = AppConfig.schoolName;
    addTearDown(() {
      AppConfig.schoolMark = mark;
      AppConfig.schoolName = name;
    });
    AppConfig.schoolMark = '';
    AppConfig.schoolName = '';
    expect(SchoolMark.letters, '');
    AppConfig.schoolName = 'Sunrise Valley School';
    expect(SchoolMark.letters, 'SV');
    AppConfig.schoolMark = 'SVS';
    expect(SchoolMark.letters, 'SVS');
  });
}
