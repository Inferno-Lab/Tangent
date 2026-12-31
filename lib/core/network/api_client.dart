import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/foundation.dart';
import 'package:get/get.dart';
import 'package:tangent/core/config/app_config.dart';
import 'package:tangent/core/services/connectivity_service.dart';
import 'package:tangent/core/services/session_bus.dart';
import 'package:tangent/core/services/storage_service.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/utils/clock.dart';

/// Talks to the school's API. Every call names the school, carries the signed-in person's token and, when the token
/// has expired, asks for a new one once and repeats the call. Family routes live under `/v1/f`; the sign-in routes
/// (`/v1/auth/...`) are reached with their full path.
/// The app as the school's server should name its signed-in device: the app and the phone's system ("Tangent app, Android").
String get appUserAgent => 'Tangent/${AppConfig.version} (${Platform.operatingSystem} ${Platform.operatingSystemVersion})';

/// Every request the app makes says what it is (Settings → Signed-in devices reads it).
HttpClient appHttpClient({Duration? timeout}) => HttpClient()
  ..userAgent = appUserAgent
  ..connectionTimeout = timeout;

class ApiClient {
  ApiClient({
    StorageService? storage,
    String? base,
    String? school,
    this.onSignedOut,
    this.onLocked,
    Duration timeout = const Duration(seconds: 20),
  }) : _storage = storage ?? Get.find<StorageService>(),
       _base = (base ?? AppConfig.apiBase).replaceAll(RegExp(r'/$'), ''),
       _school = school ?? AppConfig.schoolSlug,
       _timeout = timeout;

  final StorageService _storage;
  final String _base;
  final String _school;
  final Duration _timeout;

  /// Called when the session cannot be renewed, so the app can show the sign-in screen.
  final void Function()? onSignedOut;

  /// Called when the school answers 423: a module or feature was taken away, so the app reloads what the school has.
  final void Function()? onLocked;

  Future<String?>? _refreshing;

  /// The person's language: the server's own words (errors, list names, dates, PDFs) come back in it.
  String get _language => _storage.read<String>(StorageKeys.locale) ?? 'en';

  bool get hasSession => _storage.read<String>(StorageKeys.accessToken) != null;

  Future<void> saveTokens(Map<String, dynamic> tokens) async {
    await _storage.write(StorageKeys.accessToken, tokens['accessToken']);
    await _storage.write(StorageKeys.refreshToken, tokens['refreshToken']);
  }

  Future<void> clearTokens() async {
    await _storage.remove(StorageKeys.accessToken);
    await _storage.remove(StorageKeys.refreshToken);
  }

  // What the app keeps for offline use: Home, the timetable, fees, homework, notices, attendance and events.
  static final _cachePaths = RegExp(
    r'^/v1/f/(me|school|notices|events|attendance/today|students/[^/]+/(fees|attendance)|classes/[^/]+/(timetable|homework))$',
  );
  static bool _cacheable(String path) => _cachePaths.hasMatch(path);

  // Writes that can wait for the network: a teacher's attendance, marked in a classroom with no signal.
  static bool _queueable(String path) => path == '/attendance';
  static const _outboxKey = 'outbox';

  Future<void> _queue(String path, Map<String, dynamic> body, Map<String, dynamic>? query) async {
    final list = [...(_storage.read<List<dynamic>>(_outboxKey) ?? const [])];
    // The query keeps the day the marks were for: sent tomorrow, they are still today's register.
    list.add({'path': path, 'body': body, 'query': query});
    await _storage.write(_outboxKey, list);
  }

  /// Whether anything waits to be sent (a teacher signing out is warned first).
  bool get hasOutbox => (_storage.read<List<dynamic>>(_outboxKey) ?? const []).isNotEmpty;

  /// Throws away what was queued (the person signed out: it is never sent under someone else's account).
  Future<void> clearOutbox() => _storage.remove(_outboxKey);

  /// Sends what was queued while offline, oldest first. Returns how many went through and the messages of those the school
  /// refused (a day locked meanwhile, say), so the person is told instead of losing them quietly.
  Future<({int sent, List<String> refused})> flushOutbox() async {
    final list = [...(_storage.read<List<dynamic>>(_outboxKey) ?? const [])];
    var sent = 0;
    final refused = <String>[];
    while (list.isNotEmpty) {
      final item = Map<String, dynamic>.from(list.first as Map);
      final query = item['query'] is Map ? Map<String, dynamic>.from(item['query'] as Map) : null;
      try {
        await _send('POST', item['path'] as String, query: query, body: Map<String, dynamic>.from(item['body'] as Map), canQueue: false);
        sent++;
      } on AppException catch (e) {
        if (e.message == 'errors.network') break;
        refused.add(e.message);
      }
      list.removeAt(0);
      await _storage.write(_outboxKey, list);
    }
    return (sent: sent, refused: refused);
  }

  /// Uploads a file straight to the school's storage (the API hands out a short-lived address), then tells the API it
  /// arrived; the API checks it is what it says. Returns the file's ID.
  Future<String> upload({required String kind, required String ownerId, required String path}) async {
    final file = File(path);
    final name = path.split(RegExp(r'[\\/]')).last;
    final ext = name.split('.').last.toLowerCase();
    final mime = const {'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'png': 'image/png', 'webp': 'image/webp', 'pdf': 'application/pdf', 'mp4': 'video/mp4', 'mov': 'video/quicktime', 'webm': 'video/webm'}[ext];
    if (mime == null) throw const AppException('errors.file_type');
    // Sent from the disk as it is read: a video is too big to hold.
    final bytes = await file.length();
    final start = Map<String, dynamic>.from(
      await _send('POST', '/v1/files', body: {'kind': kind, 'ownerId': ownerId, 'name': name, 'mime': mime, 'bytes': bytes}) as Map,
    );
    final up = Map<String, dynamic>.from(start['upload'] as Map);
    final client = appHttpClient(timeout: _timeout);
    try {
      final req = await client.openUrl(up['method'] as String, Uri.parse(up['url'] as String));
      Map<String, dynamic>.from(up['headers'] as Map).forEach((k, v) => req.headers.set(k, '$v'));
      req.contentLength = bytes;
      // Two minutes for a photo, and longer the bigger it is (a slow phone line sends about 1 MB in five seconds).
      final long = Duration(seconds: 120 + bytes ~/ 200000);
      await req.addStream(file.openRead()).timeout(long);
      final res = await req.close().timeout(long);
      await res.drain<void>();
      if (res.statusCode >= 300) throw const AppException('errors.upload');
    } on AppException {
      rethrow;
    } on Object {
      throw const AppException('errors.upload');
    } finally {
      client.close(force: true);
    }
    final id = start['fileId'] as String;
    await _send('POST', '/v1/files/$id/done', body: const {});
    return id;
  }

  /// The small picture lists show for an uploaded photo or video; without one they show the photo itself, or a plain tile.
  Future<void> thumb(String id, Uint8List jpeg) => _send('POST', '/v1/files/$id/thumb', body: {'data': 'data:image/jpeg;base64,${base64Encode(jpeg)}'});

  static final _public = RegExp(r'^/v1/auth/(login|verify|code|refresh|reset/start|reset/finish)$');

  static final _quiet = RegExp(r'^/v1/auth/|/(position|typing|read|link|calendar-link|order|devices|prefs)$|/devices/');

  /// [language]: asked for ahead of a change of language, which waits for the answer (ThemeService.setLocale).
  Future<dynamic> get(String path, {Map<String, dynamic>? query, String? language}) => _send('GET', path, query: query, language: language);

  Future<dynamic> post(String path, Map<String, dynamic> body, {Map<String, dynamic>? query}) => _send('POST', path, query: query, body: body);

  Future<dynamic> patch(String path, Map<String, dynamic> body) => _send('PATCH', path, body: body);
  Future<dynamic> put(String path, Map<String, dynamic> body) => _send('PUT', path, body: body);

  Future<dynamic> delete(String path) => _send('DELETE', path);

  /// A public file's bytes (a script's font): no sign-in, no cache of its own (the caller keeps it).
  Future<Uint8List> bytes(String path) async {
    if (_base.isEmpty) throw const AppException('errors.remote_unconfigured');
    final client = appHttpClient(timeout: _timeout);
    try {
      final res = await (await client.getUrl(_uri(path, null)).timeout(_timeout)).close().timeout(_timeout);
      if (res.statusCode != 200) throw const AppException('errors.remote_unconfigured');
      final out = BytesBuilder(copy: false);
      await res.forEach(out.add).timeout(const Duration(minutes: 1));
      return out.takeBytes();
    } finally {
      client.close();
    }
  }

  /// Any other method (DELETE, PUT), for the few calls that need one.
  Future<dynamic> send(String method, String path, [Map<String, dynamic>? body]) => _send(method, path, body: body);

  /// Opens the school's event stream (server-sent events) for the signed-in person; the caller reads it line by line.
  /// An expired token is renewed once first, as for any call.
  Future<HttpClientResponse> openStream() async {
    if (_base.isEmpty || _school.isEmpty) throw const AppException('errors.remote_unconfigured');
    for (var attempt = 0; attempt < 2; attempt++) {
      final req = await appHttpClient().getUrl(_uri('/stream', null)).timeout(_timeout);
      req.headers
        ..set('x-school', _school)
        ..set('accept-language', _language)
        ..set('accept', 'text/event-stream');
      final token = _storage.read<String>(StorageKeys.accessToken);
      if (token != null) req.headers.set('authorization', 'Bearer $token');
      final res = await req.close().timeout(_timeout);
      if (res.statusCode == 200) return res;
      await res.drain<void>();
      if (res.statusCode != 401 || !await _renew()) throw const AppException('errors.network');
    }
    throw const AppException('errors.network');
  }

  /// Opens the school's live line (a WebSocket) and says who is calling: in the first message, since an address is logged.
  Future<WebSocket> openLive() async {
    if (_base.isEmpty || _school.isEmpty) throw const AppException('errors.remote_unconfigured');
    final ws = await WebSocket.connect('${_base.replaceFirst('http', 'ws')}/v1/live', customClient: appHttpClient(timeout: _timeout)).timeout(_timeout);
    return ws
      ..pingInterval = const Duration(seconds: 20)
      ..add(jsonEncode({'type': 'hello', 'school': _school, 'token': _storage.read<String>(StorageKeys.accessToken) ?? ''}));
  }

  Uri _uri(String path, Map<String, dynamic>? query) {
    final full = path.startsWith('/v1/') ? path : '/v1/f$path';
    final q = {
      for (final e in (query ?? const <String, dynamic>{}).entries)
        if (e.value != null) e.key: '${e.value}',
    };
    return Uri.parse('$_base$full').replace(queryParameters: q.isEmpty ? null : q);
  }

  Future<dynamic> _send(String method, String path, {Map<String, dynamic>? query, Map<String, dynamic>? body, bool retried = false, bool canQueue = true, String? language}) async {
    if (_base.isEmpty || _school.isEmpty) throw const AppException('errors.remote_unconfigured');
    // Only signing in needs no token: signing out, a new password and the rest of /v1/auth are the signed-in person's.
    final open = _public.hasMatch(path);
    final uri = _uri(path, query);
    // Every answer is in a language, so its kept copy is that language's: one kept in Hindi never fills an English screen.
    final lang = language ?? _language;
    final kept = '$lang|$uri';
    final client = appHttpClient(timeout: _timeout);
    final started = Clock.now();
    final hasToken = _storage.read<String>(StorageKeys.accessToken) != null;
    _logRequest(method: method, uri: uri, body: body, retried: retried, authed: hasToken && !open);
    try {
      final req = await client.openUrl(method, uri).timeout(_timeout);
      req.headers
        ..set('x-school', _school)
        ..set('accept-language', lang)
        ..set('accept', 'application/json');
      final token = _storage.read<String>(StorageKeys.accessToken);
      if (token != null && !open) req.headers.set('authorization', 'Bearer $token');
      if (body != null) {
        req.headers.contentType = ContentType.json;
        req.add(utf8.encode(jsonEncode(body)));
      }
      final res = await req.close().timeout(_timeout);
      final text = await res.transform(utf8.decoder).join().timeout(_timeout);
      final ms = Clock.now().difference(started).inMilliseconds;
      final json = text.trim().isEmpty ? null : jsonDecode(text);
      _logResponse(method: method, uri: uri, status: res.statusCode, ms: ms, body: text);
      if (res.statusCode >= 200 && res.statusCode < 300) {
        if (method == 'GET' && _cacheable(uri.path)) {
          unawaited(_storage.writeCache(kept, jsonEncode({'at': Clock.now().toIso8601String(), 'body': text})));
        }
        // The person changed the language while this was on its way: asked again in the one they read now.
        if (method == 'GET' && language == null && lang != _language) return await _send(method, path, query: query);
        if (Get.isRegistered<ConnectivityService>()) Get.find<ConnectivityService>().lastSynced.value = null;
        // A change on the server: every open screen reloads, as after a write to the sample data. Not for sign-in, the
        // bus's position, typing, read receipts, share links or a saved preference, which change nothing on screen.
        if (method != 'GET' && !_quiet.hasMatch(uri.path) && Get.isRegistered<SessionBus>()) Get.find<SessionBus>().bump();
        return json;
      }
      if (res.statusCode == 401 && !open && !retried && await _renew()) {
        return await _send(method, path, query: query, body: body, retried: true, canQueue: canQueue, language: language);
      }
      if (res.statusCode == 401 && !open) {
        await clearTokens();
        onSignedOut?.call();
      }
      if (res.statusCode == 423) onLocked?.call();
      // A change refused because the screen was out of date (the thing is gone, or someone got there first): every open
      // screen reloads too, so the stale row goes. A form's own error (400) changes nothing there.
      if ((res.statusCode == 404 || res.statusCode == 409) && method != 'GET' && !_quiet.hasMatch(uri.path) &&
          Get.isRegistered<SessionBus>()) {
        Get.find<SessionBus>().bump();
      }
      final message = json is Map && json['message'] is String ? json['message'] as String : 'errors.network';
      final fields = json is Map && json['fields'] is Map ? {for (final e in (json['fields'] as Map).entries) '${e.key}': '${e.value}'} : const <String, String>{};
      throw AppException(message, status: res.statusCode, fields: fields);
    } on AppException {
      rethrow;
    } on Object catch (error) {
      final ms = Clock.now().difference(started).inMilliseconds;
      _logBlock(() => [
        'API ERROR',
        '  method:   $method',
        '  url:      $uri',
        '  duration: ${ms}ms',
        '  error:    $error',
      ]);
      // No network: the last copy of this screen's data, said to be from then; attendance waits to be sent.
      if (method == 'GET' && _cacheable(uri.path)) {
        final saved = await _storage.readCache(kept);
        if (saved != null) {
          final copy = jsonDecode(saved) as Map<String, dynamic>;
          if (Get.isRegistered<ConnectivityService>()) {
            Get.find<ConnectivityService>().lastSynced.value = DateTime.tryParse(copy['at'] as String? ?? '');
          }
          final body = copy['body'] as String? ?? '';
          return body.isEmpty ? null : jsonDecode(body);
        }
      }
      if (method == 'POST' && canQueue && _queueable(path) && body != null) {
        await _queue(path, body, query);
        return {'queued': true};
      }
      throw const AppException('errors.network');
    } finally {
      client.close(force: true);
    }
  }

  void _logRequest({
    required String method,
    required Uri uri,
    required Map<String, dynamic>? body,
    required bool retried,
    required bool authed,
  }) {
    _logBlock(() => [
      'API REQUEST${retried ? ' (retry)' : ''}',
      '  method:  $method',
      '  url:     $uri',
      '  school:  $_school',
      '  auth:    ${authed ? 'Bearer …' : 'none'}',
      if (body != null) ..._bodyLines(uri, body),
    ]);
  }

  void _logResponse({
    required String method,
    required Uri uri,
    required int status,
    required int ms,
    required String body,
  }) {
    _logBlock(() => [
      'API RESPONSE',
      '  method:   $method',
      '  url:      $uri',
      '  status:   $status',
      '  duration: ${ms}ms',
      ..._bodyLines(uri, _tryDecode(body)),
    ]);
  }

  // Signing in and setting a password or PIN: both ways, these carry nothing but secrets (a PIN, a code, an authenticator's key).
  static final _secret = RegExp(r'^/v1/auth/|/me/pin$');

  static List<String> _bodyLines(Uri uri, dynamic value) => [
    '  body:',
    if (_secret.hasMatch(uri.path)) '    (not shown)' else
      for (final line in _pretty(_safeJson(value)).split('\n')) '    $line',
  ];

  /// Debug builds only: debugPrint writes to the phone's log in a release build too, and these are families' records.
  static void _logBlock(List<String> Function() block) {
    if (!kDebugMode) return;
    final lines = block();
    debugPrint('┌── ${lines.first}');
    for (final line in lines.skip(1)) {
      debugPrint('│$line');
    }
    debugPrint('└────────────────────────────────');
  }

  /// Keeps tokens and codes in any other answer out of the console.
  static dynamic _safeJson(dynamic value) {
    const hide = {'password', 'refreshToken', 'accessToken', 'code', 'otp', 'token'};
    if (value is Map) {
      return {
        for (final e in value.entries)
          '${e.key}': hide.contains('${e.key}') ? '…' : _safeJson(e.value),
      };
    }
    if (value is List) return [for (final item in value) _safeJson(item)];
    return value;
  }

  static dynamic _tryDecode(String text) {
    final trimmed = text.trim();
    if (trimmed.isEmpty) return '(empty)';
    try {
      return jsonDecode(trimmed);
    } on Object {
      return trimmed;
    }
  }

  static String _pretty(dynamic value) {
    if (value is String) {
      return value.length <= 2000 ? value : '${value.substring(0, 2000)}…';
    }
    try {
      final encoded = const JsonEncoder.withIndent('  ').convert(value);
      return encoded.length <= 4000 ? encoded : '${encoded.substring(0, 4000)}…';
    } on Object {
      return '$value';
    }
  }

  /// One renewal at a time, however many calls found the token expired.
  Future<bool> _renew() async {
    _refreshing ??= _doRenew().whenComplete(() => _refreshing = null);
    return (await _refreshing) != null;
  }

  Future<String?> _doRenew() async {
    final refresh = _storage.read<String>(StorageKeys.refreshToken);
    if (refresh == null) return null;
    try {
      final tokens = await _send('POST', '/v1/auth/refresh', body: {'refreshToken': refresh, 'client': 'mobile'}, retried: true);
      if (tokens is! Map<String, dynamic>) return null;
      await saveTokens(tokens);
      return tokens['accessToken'] as String?;
    } on Object {
      return null;
    }
  }
}
