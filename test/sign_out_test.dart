import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/storage_service.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/theme/app_theme.dart';
import 'package:tangent/core/translations/app_translations.dart';
import 'package:tangent/data/models/user.dart';
import 'package:tangent/features/auth/bindings/auth_binding.dart';
import 'package:tangent/features/auth/screens/login_view.dart';

void main() {
  testWidgets('a late refusal after signing out leaves the sign-in page usable', (tester) async {
    tester.view
      ..devicePixelRatio = 1
      ..physicalSize = const Size(390, 844);
    addTearDown(tester.view.reset);
    addTearDown(Get.reset);
    final storage = Get.put(StorageService(memory: <String, dynamic>{}));
    final auth = Get.put(AuthService(storage));
    await tester.pumpWidget(
      GetMaterialApp(
        translations: AppTranslations(),
        locale: const Locale('en'),
        theme: AppTheme.build(AppColors.light),
        initialRoute: '/home',
        getPages: [
          GetPage(name: '/home', page: () => const Scaffold()),
          GetPage(name: AppRoutes.login, page: () => const LoginView(), binding: LoginBinding()),
        ],
      ),
    );
    auth.user.value = const AppUser(id: 'u', role: UserRole.parent, name: 'Joel', email: '', phone: '', avatarUrl: '', password: '', childIds: []);
    unawaited(auth.signOut());
    await tester.pump();
    await tester.pump(const Duration(seconds: 2));
    // A request sent before the sign-out is answered now: 401, and the app signs out again.
    unawaited(auth.signOut(server: false));
    await tester.pump();
    await tester.pump(const Duration(seconds: 2));
    await tester.enterText(find.byType(TextField).first, 'joel@example.com');
    await tester.pump(const Duration(seconds: 1));
    expect(tester.takeException(), isNull);
    expect(find.text('joel@example.com'), findsOneWidget);
  });

  test('whoever signs in next on the phone finds no search and no lesson of the last person', () async {
    Get.testMode = true;
    addTearDown(Get.reset);
    final storage = Get.put(
      StorageService(
        memory: {
          StorageKeys.recentSearches: ['Aarav'],
          StorageKeys.lessonsEnd: {'mon': 905},
        },
      ),
    );
    final auth = Get.put(AuthService(storage));
    auth.user.value = const AppUser(id: 'u', role: UserRole.teacher, name: 'Joel', email: '', phone: '', avatarUrl: '', password: '', childIds: []);
    await auth.signOut();
    expect([storage.read<Object>(StorageKeys.recentSearches), storage.read<Object>(StorageKeys.lessonsEnd)], [null, null]);
  });
}
