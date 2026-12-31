import 'dart:io';
import 'dart:ui';

import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:tangent/core/network/api_client.dart';
import 'package:tangent/core/services/auth_service.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/services/session_bus.dart';
import 'package:tangent/core/services/storage_service.dart';
import 'package:tangent/core/services/theme_service.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/utils/app_locale.dart';
import 'package:tangent/core/utils/loadable.dart';
import 'package:tangent/core/utils/view_state.dart';
import 'package:tangent/data/datasources/remote_datasource.dart';
import 'package:tangent/data/models/user.dart';

class _Screen extends GetxController with Loadable {
  bool fail = false;

  @override
  Future<void> load() => run(() async {
    if (fail) throw const AppException('errors.network');
  });
}

/// An English page once had Hindi marks on its roll call: the app's own words changed at once, while the school's (its marks,
/// its list names) came from the phone's last copy, whatever language that was in. One screen reads in one language.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(initializeDateFormatting);
  HttpServer? server;
  var port = 0;

  // A school that names its marks, and everything else, in the language it is asked in.
  Future<void> up() async {
    server = await HttpServer.bind(InternetAddress.loopbackIPv4, port);
    port = server!.port;
    server!.listen((req) async {
      final lang = req.headers.value('accept-language');
      req.response
        ..headers.contentType = ContentType('application', 'json', charset: 'utf-8')
        ..write(switch (req.uri.path) {
          '/v1/config' =>
            '{"settings":{"app.languages":["en","hi"],"attendance.statuses":[{"key":"present","name":"${lang == 'hi' ? 'हाज़िर' : 'Here'}","meaning":"present"}]}}',
          '/v1/i18n/app/hi' => '{"common.retry":"फिर कोशिश करें"}',
          _ => '{"in":"$lang"}',
        });
      await req.response.close();
    });
  }

  Future<void> down() async => server?.close(force: true);

  late ThemeService theme;
  late RemoteDataSource remote;
  setUp(() async {
    Get.testMode = true;
    HttpOverrides.global = null;
    port = 0;
    await up();
    final storage = Get.put(StorageService(memory: <String, dynamic>{}));
    theme = Get.put(ThemeService(storage));
    Get.put(SessionBus());
    remote = Get.put(RemoteDataSource(ApiClient(storage: storage, base: 'http://127.0.0.1:$port', school: 's')));
    Get.put(AuthService(storage)).user.value = const AppUser(id: 'u', role: UserRole.teacher, name: 'A', email: '', phone: '', avatarUrl: '', password: '', childIds: []);
  });
  tearDown(() async {
    await down();
    SchoolConfig.lay(const {}, 'parent');
    AppLocale.apply('en');
    Get.reset();
  });

  String mark() => SchoolConfig.attendanceMarks.first.name;

  test('the school’s words change with the app’s, or neither does', () async {
    expect(await theme.setLocale(const Locale('hi')), isTrue);
    expect(mark(), 'हाज़िर');

    // No connection, and nothing kept in English: the page stays whole in Hindi, and the person is told.
    await down();
    expect(await theme.setLocale(const Locale('en')), isFalse);
    expect((theme.locale.value.languageCode, AppLocale.code, mark()), ('hi', 'hi', 'हाज़िर'));

    await up();
    expect(await theme.setLocale(const Locale('en')), isTrue);
    expect((AppLocale.code, mark()), ('en', 'Here'));

    // Both languages are on the phone now: they change without a connection too.
    await down();
    expect(await theme.setLocale(const Locale('hi')), isTrue);
    expect((AppLocale.code, mark()), ('hi', 'हाज़िर'));
    await SchoolConfig.restore();
    expect(mark(), 'हाज़िर');
  });

  test('an answer kept on the phone is only shown in the language it came in', () async {
    await theme.setLocale(const Locale('hi'));
    expect((await remote.get('/v1/f/notices') as Map)['in'], 'hi');
    await theme.setLocale(const Locale('en'));
    await down();
    await expectLater(remote.get('/v1/f/notices'), throwsA(isA<AppException>()));
    await theme.setLocale(const Locale('hi'));
    expect((await remote.get('/v1/f/notices') as Map)['in'], 'hi');
  });

  test('what a screen shows from the server does not stay up in the language read before', () async {
    final screen = _Screen();
    await screen.load();
    expect(screen.state.value, ViewState.success);
    AppLocale.apply('hi');
    screen.fail = true;
    await screen.load();
    expect(screen.state.value, ViewState.error);
  });
}
