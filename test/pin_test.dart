import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/config/app_config.dart';
import 'package:tangent/features/auth/controllers/login_controller.dart';
import 'package:tangent/features/auth/controllers/pin_controller.dart';
import 'package:tangent/features/auth/screens/login_view.dart';
import 'package:tangent/features/auth/widgets/account_sheets.dart';

import 'support/harness.dart';

/// Where Tangent sets a school's app to PINs: easy ones are refused as the server refuses them, and sign-in asks for the PIN.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('easy PINs are refused, as on the server', () {
    for (final p in ['111111', '123456', '654321', '121212', '123123', '012345']) {
      expect(easyPin(p), isTrue, reason: p);
    }
    for (final p in ['482915', '730264', '135790']) {
      expect(easyPin(p), isFalse, reason: p);
    }
  });

  tearDown(() {
    AppConfig.signIn = const {};
    AppConfig.appRoles = const ['parent', 'teacher'];
    AppConfig.askRole = false;
    Get.reset();
  });

  testWidgets('sign-in asks each role as the console set it: PIN or password, phone or email, a code instead or not', (tester) async {
    await bootApp();
    // Parents: their phone and a PIN. Staff: their email, a password, and a code instead allowed.
    AppConfig.appRoles = const ['parent', 'teacher'];
    AppConfig.signIn = const {'parent': SignInRule(by: 'phone', pin: true), 'teacher': SignInRule(by: 'email', codeInstead: true)};
    final login = Get.put(LoginController());
    await tester.pumpWidget(testApp(home: const LoginView()));
    await tester.pump(const Duration(milliseconds: 600));
    // The roles sign in differently, so the page asks who is signing in.
    expect(find.text('Parent'), findsOneWidget);
    expect(find.text('Staff'), findsOneWidget);
    expect(find.text('Mobile number'), findsOneWidget);
    expect(find.text('PIN'), findsOneWidget);
    expect(find.text('Forgot your PIN?'), findsOneWidget);
    expect(find.text('Password'), findsNothing);
    expect(find.text('Use a one-time code'), findsNothing);
    // Setting the first PIN asks for what parents sign in with, their phone, not "email or phone".
    unawaited(login.forgot());
    await tester.pump(const Duration(milliseconds: 600));
    expect(find.text('Mobile number'), findsNWidgets(2));
    expect(find.text('Email or phone number'), findsNothing);
    Get.back<void>();
    await tester.pump(const Duration(milliseconds: 600));

    login.role.value = 'teacher';
    await tester.pump(const Duration(milliseconds: 600));
    expect(find.text('Email'), findsOneWidget);
    expect(find.text('Password'), findsOneWidget);
    expect(find.text('Forgot your PIN?'), findsNothing);
    expect(find.text('Use a one-time code'), findsOneWidget);
    // A code with nothing typed asks for the email, as staff sign in with it.
    unawaited(login.requestCode());
    await tester.pump(const Duration(milliseconds: 600));
    await tester.pump(const Duration(milliseconds: 600)); // the problem is placed after a frame, then drawn
    expect(find.text('Enter an email'), findsOneWidget);
    expect(find.text('Enter your phone number or email'), findsNothing);
  });

  testWidgets('one way for every role: no question of who is signing in', (tester) async {
    await bootApp();
    AppConfig.signIn = const {'parent': SignInRule(), 'teacher': SignInRule()};
    Get.put(LoginController());
    await tester.pumpWidget(testApp(home: const LoginView()));
    await tester.pump(const Duration(milliseconds: 600));
    expect(find.text('Staff'), findsNothing);
    expect(find.text('Email or phone number'), findsOneWidget);
    expect(find.text('Password'), findsOneWidget);
    expect(find.text('Use a one-time code'), findsNothing);
    expect(find.textContaining('Set your password', findRichText: true), findsOneWidget);
  });

  testWidgets('where the school gives out passwords and PINs, no code is offered: the page says to ask the school', (tester) async {
    await bootApp();
    AppConfig.appRoles = const ['parent'];
    AppConfig.signIn = const {'parent': SignInRule(by: 'phone', pin: true, given: true)};
    final login = Get.put(LoginController());
    await tester.pumpWidget(testApp(home: const LoginView()));
    await tester.pump(const Duration(milliseconds: 600));
    expect(find.textContaining('Ask the school for yours', findRichText: true), findsOneWidget);
    expect(find.textContaining('Set your PIN', findRichText: true), findsNothing);
    unawaited(login.forgot());
    await tester.pump(const Duration(milliseconds: 600));
    expect(find.text('Ask the school'), findsOneWidget);
    expect(find.text('Send code'), findsNothing);
    Get.back<void>();
    await tester.pump(const Duration(milliseconds: 100));
    await tester.pump(const Duration(milliseconds: 600));
  });

  testWidgets('a person changes only what their role signs in with', (tester) async {
    await bootApp();
    await tester.pumpWidget(testApp(home: const SizedBox()));
    for (final (by, title, other) in [('phone', 'Phone number', 'New email'), ('email', 'Email', 'New phone number')]) {
      AppConfig.signIn = {'': SignInRule(by: by), 'parent': SignInRule(by: by)};
      unawaited(showContactChange());
      await tester.pump(const Duration(milliseconds: 600));
      expect(find.text(title), findsWidgets, reason: by);
      expect(find.text(other), findsNothing, reason: by);
      Get.back<void>();
      await tester.pump(const Duration(milliseconds: 600));
    }
  });

  testWidgets('the console can have the page always ask who is signing in, but never with one role', (tester) async {
    await bootApp();
    AppConfig.signIn = const {'parent': SignInRule(), 'teacher': SignInRule()};
    final login = Get.put(LoginController());
    await tester.pumpWidget(testApp(home: const LoginView()));
    await tester.pump(const Duration(milliseconds: 600));
    expect(find.text('Staff'), findsNothing);
    // Turned on while the page is open: it shows when the app comes back to it (_reloadRules).
    AppConfig.askRole = true;
    login.role.refresh();
    await tester.pump(const Duration(milliseconds: 600));
    expect(find.text('Parent'), findsOneWidget);
    await tester.tap(find.text('Staff'));
    await tester.pump(const Duration(milliseconds: 600));
    expect(login.role.value, 'teacher');
    expect(find.text('Password'), findsOneWidget);
    AppConfig.appRoles = const ['teacher'];
    login.role.refresh();
    await tester.pump(const Duration(milliseconds: 600));
    expect(find.text('Staff'), findsNothing);
  });
}
