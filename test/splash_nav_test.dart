import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'dart:ui' show ImageByteFormat, PictureRecorder;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/app.dart';
import 'package:tangent/core/config/app_config.dart';
import 'package:tangent/core/routes/app_routes.dart';
import 'package:tangent/core/services/school_profile_service.dart';
import 'package:tangent/core/services/storage_service.dart';
import 'package:tangent/core/theme/app_colors.dart';
import 'package:tangent/core/widgets/ui/avatar.dart';
import 'package:tangent/features/auth/controllers/splash_controller.dart';
import 'package:tangent/features/auth/screens/onboarding_view.dart';
import 'package:tangent/features/auth/screens/splash_view.dart';

import 'support/harness.dart';

/// The opening alone, which never goes on to the next page.
class _Stays extends SplashController {
  _Stays() {
    known.value = true;
  }

  @override
  // ignore: must_call_super
  void onReady() {}
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  // A step each for the people the school uses the app for; these tests walk all three.
  Future<void> bootAll() async {
    await bootApp();
    final roles = AppConfig.appRoles;
    addTearDown(() => AppConfig.appRoles = roles);
    AppConfig.appRoles = ['student', 'parent', 'teacher', 'driver'];
  }

  Future<void> splash(WidgetTester tester) async {
    await tester.pumpWidget(const TangentApp());
    await tester.pump();
    // Plain chalk until the window size settles, then the mark.
    await tester.pump(const Duration(milliseconds: 200));
    expect(find.text('Tangent'), findsNothing);
    await tester.pump(const Duration(milliseconds: 2400));
    await tester.pump(const Duration(milliseconds: 800));
  }

  testWidgets('the first run goes from the splash to the three steps', (tester) async {
    await bootAll();
    Get.testMode = false;
    await real(tester, () => Get.find<StorageService>().write(StorageKeys.onboardingSeen, false));
    await splash(tester);
    expect(Get.currentRoute, AppRoutes.onboarding);
    expect(find.text('Know where to be before the bell.'), findsOneWidget);
  });

  testWidgets('once the steps are seen, the splash goes to sign-in', (tester) async {
    await bootApp();
    Get.testMode = false;
    await real(tester, () => Get.find<StorageService>().write(StorageKeys.onboardingSeen, true));
    await splash(tester);
    expect(Get.currentRoute, AppRoutes.login);
  });

  group('the school’s splash', () {
    late HttpServer server;
    late Map<String, dynamic> brand;
    var logos = 0;

    setUp(() async {
      logos = 0;
      brand = {'name': 'Lantern House', 'tagline': 'Make your dreams come true', 'logoText': 'lh'};
      server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
      server.listen((r) async {
        logos++;
        r.response.headers.contentType = ContentType('image', 'png');
        r.response.add(base64Decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='));
        await r.response.close();
      });
    });
    tearDown(() async {
      await server.close(force: true);
      SchoolProfileService.apply(const {'splash': {'ground': 'school', 'tagline': true, 'poweredBy': true}});
      AppConfig.schoolName = AppConfig.schoolTagline = AppConfig.schoolMark = '';
    });

    Future<void> show(WidgetTester tester, {Size size = const Size(390, 844), double text = 1}) async {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await bootApp();
      SchoolProfileService.apply(brand);
      Get.put<SplashController>(_Stays());
      await tester.pumpWidget(testApp(home: MediaQuery(data: MediaQueryData(size: size, textScaler: TextScaler.linear(text)), child: const SplashView())));
      await tester.pump(const Duration(milliseconds: 200));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 1900));
    }

    Color ground(WidgetTester tester) =>
        tester.widget<ColoredBox>(find.byKey(const ValueKey('ground'))).color;

    Future<void> end(WidgetTester tester) => tester.pumpWidget(const SizedBox());

    testWidgets('says the school’s name and tagline, with its letters while it has no logo', (tester) async {
      await show(tester);
      expect(find.text('Lantern House'), findsOneWidget);
      expect(find.text('Make your dreams come true'), findsOneWidget);
      expect(find.text('Powered by Tangent'), findsOneWidget);
      expect(find.text('LH'), findsOneWidget);
      expect(ground(tester), AppColors.light.brand, reason: 'a school that chose nothing, or a server that does not say, gets its own colour');
      await end(tester);
    });

    testWidgets('stands on the ground the console chose, without the lines that are off', (tester) async {
      brand['splash'] = {'ground': 'night', 'tagline': false, 'poweredBy': false};
      await show(tester);
      expect(ground(tester), AppColors.amoled.chalk);
      expect(find.text('Make your dreams come true'), findsNothing);
      expect(find.text('Powered by Tangent'), findsNothing);
      brand['splash'] = {'ground': 'theme', 'tagline': true};
      await end(tester);
      await show(tester);
      expect(ground(tester), AppColors.light.chalk);
      await end(tester);
    });

    testWidgets('a long name in large text fits a small phone', (tester) async {
      brand
        ..['name'] = 'The Shree Swaminarayan International Higher Secondary School of Ahmedabad City'
        ..['tagline'] = 'A place where every child is known, heard, stretched and sent home happy, every single day of the school year. Always!';
      await show(tester, size: const Size(320, 568), text: 1.6);
      expect(tester.takeException(), isNull);
      await end(tester);
    });

    testWidgets('a first start without the school’s answer still opens, with no name to show', (tester) async {
      brand.clear();
      await show(tester);
      expect(tester.takeException(), isNull);
      expect(find.byType(Icon), findsOneWidget);
      await end(tester);
    });

    void copies() {
      HttpOverrides.global = null;
      keepPicturesInFiles();
    }

    // Its drawing is looked at on a phone: a test cannot unpack a picture it fetched.
    testWidgets('asks for the school’s logo once', (tester) async {
      copies();
      brand
        ..['logoUrl'] = 'http://127.0.0.1:${server.port}/first.png'
        ..['logoId'] = 'fil_logo';
      await show(tester);
      await settle(tester);
      expect(logos, 1);
      await end(tester);
    });

    testWidgets('a logo with a ground of its own fills the tile, any other stands on white', (tester) async {
      Future<bool?> own(Color ground, {double wide = 40}) => tester.runAsync(() async {
        final record = PictureRecorder();
        final at = Canvas(record)..drawRect(Rect.fromLTWH(0, 0, wide, 40), Paint()..color = ground);
        at.drawCircle(const Offset(20, 20), 12, Paint()..color = AppColors.light.brand);
        final png = await (await record.endRecording().toImage(wide.toInt(), 40)).toByteData(format: ImageByteFormat.png);
        return SchoolMark.hasOwnGround(MemoryImage(png!.buffer.asUint8List()));
      });
      expect(await own(AppColors.light.ink), isTrue);
      expect(await own(AppColors.white), isFalse);
      expect(await own(Colors.transparent), isFalse);
      expect(await own(AppColors.light.ink, wide: 120), isFalse, reason: 'a wide one would be cut to a square');
      expect(await tester.runAsync(() => SchoolMark.hasOwnGround(MemoryImage(Uint8List(3)))), isFalse, reason: 'a file that is no picture');
    });

    testWidgets('a logo that cannot load leaves the letters', (tester) async {
      copies();
      brand
        ..['logoUrl'] = 'http://127.0.0.1:1/logo.png'
        ..['logoId'] = 'fil_none';
      await show(tester);
      await settle(tester);
      expect(find.text('LH'), findsOneWidget);
      await end(tester);
    });
  });

  Widget steps() {
    Get.put(OnboardingController());
    return testApp(
    pages: [
      GetPage(name: AppRoutes.onboarding, page: () => const OnboardingView()),
      GetPage(name: AppRoutes.login, page: () => const Scaffold(body: Text('Login ready'))),
    ],
    );
  }

  testWidgets('Next walks the steps, Back returns, Skip reaches sign-in', (tester) async {
    await bootAll();
    Get.testMode = false;
    await tester.pumpWidget(steps());
    await tester.pump();
    expect(find.text('Know where to be before the bell.'), findsOneWidget);
    await tester.tap(find.text('Next'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 700));
    expect(find.text('Every child, at one glance.'), findsOneWidget);
    await tester.tap(find.bySemanticsLabel('Back'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 700));
    expect(find.text('Know where to be before the bell.'), findsOneWidget);
    await tester.tap(find.text('Skip'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    expect(Get.currentRoute, AppRoutes.login);
    expect(find.text('Login ready'), findsOneWidget);
    expect(Get.find<StorageService>().read<bool>(StorageKeys.onboardingSeen), isTrue);
  });

  testWidgets('the last step says Get started and has no Skip', (tester) async {
    await bootAll();
    Get.testMode = false;
    await tester.pumpWidget(steps());
    await tester.pump();
    for (var i = 0; i < 2; i++) {
      await tester.tap(find.text('Next'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 700));
    }
    expect(find.text('Attendance in six taps.'), findsOneWidget);
    expect(find.text('Get started'), findsOneWidget);
    await tester.tap(find.text('Get started'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    expect(Get.currentRoute, AppRoutes.login);
  });

  testWidgets('the steps fit a small phone', (tester) async {
    await bootAll();
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(steps());
    await tester.pump();
    await tester.pump(const Duration(seconds: 3));
    expect(tester.takeException(), isNull);
    expect(find.text('Know where to be before the bell.'), findsOneWidget);
    expect(find.text('Skip'), findsOneWidget);
    expect(find.text('Next'), findsOneWidget);
  });

  testWidgets('a school whose students have no app starts with the parents’ step', (tester) async {
    await bootAll();
    AppConfig.appRoles = ['parent', 'teacher', 'driver'];
    await tester.pumpWidget(steps());
    await tester.pump();
    expect(find.text('Know where to be before the bell.'), findsNothing);
    expect(find.text('Every child, at one glance.'), findsOneWidget);
    await tester.tap(find.text('Next'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 700));
    expect(find.text('Get started'), findsOneWidget);
  });

  testWidgets('a school whose app is for drivers alone goes straight to sign-in', (tester) async {
    await bootAll();
    Get.testMode = false;
    AppConfig.appRoles = ['driver'];
    await real(tester, () => Get.find<StorageService>().write(StorageKeys.onboardingSeen, false));
    await splash(tester);
    expect(Get.currentRoute, AppRoutes.login);
  });
}
