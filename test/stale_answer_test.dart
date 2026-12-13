import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:get/get.dart';
import 'package:tangent/core/network/api_client.dart';
import 'package:tangent/core/services/session_bus.dart';
import 'package:tangent/core/services/storage_service.dart';
import 'package:tangent/core/utils/app_exception.dart';

/// A change the server refuses because the screen was out of date (404: gone, 409: someone got there first) reloads every
/// open screen, as a change that worked does, so the stale row goes and is not pressed again. A form's own error does not.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('a write refused as out of date reloads the open screens', () async {
    // Real calls: the test binding's stand-in client answers every request with 400.
    HttpOverrides.global = null;
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    addTearDown(() => server.close(force: true));
    server.listen((req) async {
      final status = int.parse(req.uri.pathSegments.last);
      req.response
        ..statusCode = status
        ..headers.contentType = ContentType.json
        ..write('{"code":"x","message":"Someone has already decided this request."}');
      await req.response.close();
    });
    final bus = Get.put(SessionBus());
    addTearDown(Get.reset);
    final client = ApiClient(storage: StorageService(memory: <String, dynamic>{}), base: 'http://127.0.0.1:${server.port}', school: 's');

    Future<int> bumps(Future<dynamic> Function() call) async {
      final before = bus.revision.value;
      await expectLater(call(), throwsA(isA<AppException>()));
      return bus.revision.value - before;
    }

    expect(await bumps(() => client.post('/requests/apr_1/decision/409', const {})), 1);
    expect(await bumps(() => client.post('/notices/ntc_1/acknowledge/404', const {})), 1);
    expect(await bumps(() => client.delete('/things/404')), 1);
    // A form's own error, a read, and signing in change nothing on screen.
    expect(await bumps(() => client.post('/leave/400', const {})), 0);
    expect(await bumps(() => client.get('/notices/404')), 0);
    expect(await bumps(() => client.post('/v1/auth/login/409', const {})), 0);
  });

  test('a write that worked reloads the open screens, and saving a preference does not', () async {
    HttpOverrides.global = null;
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    addTearDown(() => server.close(force: true));
    server.listen((req) async {
      req.response
        ..statusCode = 200
        ..headers.contentType = ContentType.json
        ..write('{}');
      await req.response.close();
    });
    final bus = Get.put(SessionBus());
    addTearDown(Get.reset);
    final client = ApiClient(storage: StorageService(memory: <String, dynamic>{}), base: 'http://127.0.0.1:${server.port}', school: 's');
    Future<int> bumps(Future<dynamic> Function() call) async {
      final before = bus.revision.value;
      await call();
      return bus.revision.value - before;
    }

    expect(await bumps(() => client.post('/leave', const {})), 1);
    // The language the school writes to someone in: every start and resume says it again, and nothing on screen changes
    // (a new language reloads once itself, after the school's setup comes back in it).
    expect(await bumps(() => client.send('PUT', '/v1/me/prefs', const {'key': 'language', 'value': 'hi'})), 0);
  });
}
