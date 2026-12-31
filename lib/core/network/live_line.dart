import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:tangent/core/utils/clock.dart';

/// The driver's phone's own line to the school (a WebSocket): one message at a time, each answered with how it went.
/// [send] answers null whenever there is no line (an older server, no network, a dropped one), and the caller sends that
/// message as an ordinary call instead, so nothing is lost.
class LiveLine {
  LiveLine(this._open);

  final Future<WebSocket> Function() _open;
  WebSocket? _ws;
  Completer<int?>? _answer;
  DateTime _tried = DateTime(2000);

  bool get isOpen => _ws != null;

  Future<int?> send(Map<String, dynamic> message) async {
    try {
      final ws = _ws ?? await _connect();
      if (ws == null) return null;
      final answer = _answer = Completer<int?>();
      ws.add(jsonEncode(message));
      return await answer.future.timeout(const Duration(seconds: 10));
    } on Object {
      close();
      return null;
    }
  }

  /// A line that could not be opened is tried again a minute later, not at every message.
  Future<WebSocket?> _connect() async {
    if (Clock.now().difference(_tried) < const Duration(minutes: 1)) return null;
    _tried = Clock.now();
    final ws = _ws = await _open();
    ws.listen(
      (raw) {
        final m = jsonDecode('$raw');
        if (m is! Map) return;
        if (m['type'] == 'sent') _done(m['status'] as int?);
        // Its last word (a sign-in to renew, say): the closing itself may reach the phone much later.
        if (m['type'] == 'refused' && identical(_ws, ws)) close();
      },
      onDone: () => identical(_ws, ws) ? close() : null,
      onError: (Object _) => identical(_ws, ws) ? close() : null,
    );
    return ws;
  }

  void _done(int? status) {
    final a = _answer;
    if (a != null && !a.isCompleted) a.complete(status);
  }

  void close() {
    final ws = _ws;
    _ws = null;
    _done(null);
    unawaited(ws?.close().catchError((Object _) {}));
  }
}
