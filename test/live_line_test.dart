import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:tangent/core/network/api_client.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/services/storage_service.dart';
import 'package:tangent/data/datasources/remote_datasource.dart';
import 'package:tangent/data/repositories/driver_repository.dart';
import 'package:tangent/features/driver/controllers/driver_controller.dart';

/// Where the bus is, from the driver's phone: over the live line, and as an ordinary call whenever there is none.
void main() {
  late HttpServer server;
  late DriverRepository repo;
  final said = <Map<String, dynamic>>[];
  final calls = <String>[];
  var opened = 0;

  /// What the server answers a position with on the line; null: no answer, the line drops.
  int? answer;

  /// Whether this server has the line at all (one from before it answers 404).
  var hasLine = true;

  setUp(() async {
    said.clear();
    calls.clear();
    opened = 0;
    answer = 200;
    hasLine = true;
    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    unawaited(
      server.forEach((req) async {
        if (req.uri.path == '/v1/live' && hasLine) {
          opened++;
          final ws = await WebSocketTransformer.upgrade(req);
          ws.listen((raw) {
            final m = jsonDecode('$raw') as Map<String, dynamic>;
            said.add(m);
            if (m['type'] != 'position') return;
            answer == null ? unawaited(ws.close()) : ws.add(jsonEncode({'type': 'sent', 'status': answer}));
            // The server's goodbye, as Tangent's host passes it on: the message, and nothing of the socket closing.
            if (answer == 401) ws.add(jsonEncode({'type': 'refused', 'status': 401}));
          });
          return;
        }
        if (req.method == 'POST') calls.add(req.uri.path);
        req.response.statusCode = req.uri.path == '/v1/live' ? 404 : 200;
        await req.response.close();
      }),
    );
    final client = ApiClient(storage: StorageService(memory: <String, dynamic>{}), base: 'http://127.0.0.1:${server.port}', school: 'greenfield');
    await client.saveTokens({'accessToken': 'access-1', 'refreshToken': 'refresh-1'});
    repo = DriverRepository(RemoteDataSource(client));
  });
  tearDown(() async {
    repo.hangUp();
    await server.close(force: true);
  });

  Future<void> drive() => repo.position('t1', lat: 18.5, lng: 73.8);
  const post = '/v1/f/driver/trips/t1/position';

  test('each position goes over one line, which says once who is calling', () async {
    await drive();
    await drive();
    expect(said, [
      {'type': 'hello', 'school': 'greenfield', 'token': 'access-1'},
      {'type': 'position', 'trip': 't1', 'lat': 18.5, 'lng': 73.8},
      {'type': 'position', 'trip': 't1', 'lat': 18.5, 'lng': 73.8},
    ]);
    expect([opened, calls, repo.live], [1, isEmpty, true]);
    repo.hangUp();
    expect(repo.live, isFalse);
  });

  test('a server without the line gets ordinary calls, and is not asked for one at every position', () async {
    hasLine = false;
    await drive();
    hasLine = true;
    await drive();
    expect([opened, calls, repo.live], [0, [post, post], false]);
  });

  test('a line that drops loses nothing: that position goes as a call', () async {
    answer = null;
    await drive();
    expect([calls, repo.live], [[post], false]);
  });

  test('a trip that ended is not sent twice; a sign-in to renew goes as a call, which renews it, and lets the line go', () async {
    answer = 409;
    await drive();
    expect([calls, repo.live], [isEmpty, true]);
    answer = 401;
    await drive();
    await pumpEventQueue();
    expect([calls, repo.live], [[post], false]);
  });

  test('the driver is told who sees the bus: families, the office, or nobody', () {
    addTearDown(() => SchoolConfig.lay(const {}, 'parent'));
    String told(String families, {required bool office}) {
      SchoolConfig.lay({'settings': {'transport.families': families, 'transport.officeLive': office}}, 'driver');
      return DriverController().endBody;
    }

    expect(told('live', office: false), 'driver.end_body');
    expect(told('none', office: true), 'driver.end_body_office');
    expect(told('route', office: false), 'driver.end_body_none');
    expect(SchoolConfig.busShared, isFalse);
  });
}
