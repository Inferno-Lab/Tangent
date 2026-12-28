import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/app_exception.dart';
import 'package:tangent/core/utils/media_picture.dart';
import 'package:tangent/data/datasources/remote_datasource.dart';
import 'package:tangent/data/models/campus.dart';
import 'package:tangent/data/models/student.dart';
import 'package:url_launcher/url_launcher.dart';

/// What a UPI app said: the payment failed, it says paid (only the school's bank can confirm that), nothing certain, or no app opened.
enum UpiAnswer { failed, paid, unknown, noApp }

/// Reads a UPI app's answer (`txnId=…&Status=SUCCESS&ApprovalRefNo=412345678901…`): apps spell the names and the words their own way.
({UpiAnswer answer, String utr}) readUpiAnswer(String? raw) {
  final said = <String, String>{};
  for (final part in (raw ?? '').split('&')) {
    final at = part.indexOf('=');
    if (at > 0) said[part.substring(0, at).trim().toLowerCase()] = part.substring(at + 1).trim();
  }
  final status = (said['status'] ?? '').toLowerCase();
  final number = said['approvalrefno'] ?? '';
  return (
    answer: status.startsWith('fail') ? UpiAnswer.failed : status.startsWith('success') ? UpiAnswer.paid : UpiAnswer.unknown,
    utr: RegExp(r'^\d{12}$').hasMatch(number) ? number : '',
  );
}

class FeeRepository {
  FeeRepository(this._remote);

  final RemoteDataSource _remote;

  Future<FeeAccount?> forStudent(String studentId) async {
    final json = await _remote.ifOn<dynamic>('fees', null, () => _remote.get('/students/$studentId/fees'));
    return json == null ? null : FeeAccount.fromJson(Map<String, dynamic>.from(json as Map));
  }

  /// A checkout for what is still owed on [installmentId]: the order's id and the provider's page to open.
  /// Several installments of the child go in one checkout, paid on one receipt. [amount] is what the family typed instead: the
  /// server puts it on these first, then on the child's other fees.
  Future<({String id, String url})> order({required String studentId, required List<String> installmentIds, num? amount}) async {
    final by = {'studentId': studentId, 'amount': ?amount, if (SchoolConfig.payByUpi) 'payBy': 'upi'};
    final json = Map<String, dynamic>.from(await (installmentIds.length == 1
        ? _remote.post('/fees/${installmentIds.first}/order', by)
        : _remote.post('/fees/order', {...by, 'invoiceIds': installmentIds})) as Map);
    return (id: json['orderId'] as String, url: json['url'] as String);
  }

  /// Opens the provider's checkout in the browser (no payment SDK in the app); false when nothing could open it.
  Future<bool> openCheckout(String url) => launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication).catchError((Object _) => false);

  static const _upi = MethodChannel('tangent/upi');

  /// Opens the school's `upi://pay` link in Google Pay, or in any UPI app, and gives what that app answered. Android hands the
  /// answer back; an iPhone never does, so there it is always [UpiAnswer.unknown] once an app opened.
  Future<({UpiAnswer answer, String utr})> openUpi(String url, {required bool googlePay}) async {
    if (defaultTargetPlatform == TargetPlatform.android) {
      try {
        return readUpiAnswer(await _upi.invokeMethod<String>('pay', {'url': url, 'googlePay': googlePay}));
      } on PlatformException catch (e) {
        return (answer: e.code == 'no_app' ? UpiAnswer.noApp : UpiAnswer.unknown, utr: '');
      }
    }
    // Google Pay on an iPhone takes the same link behind its own name: gpay://upi/pay?…
    final ok = await launchUrl(Uri.parse(googlePay ? 'gpay://${url.replaceFirst('://', '/')}' : url), mode: LaunchMode.externalApplication).catchError((Object _) => false);
    return (answer: ok ? UpiAnswer.unknown : UpiAnswer.noApp, utr: '');
  }

  /// Tells the school what the phone says about a UPI order: it failed, or it was paid and this is its 12-digit number ([utr]).
  Future<void> upiTold(String orderId, {String? utr}) =>
      _remote.post('/orders/$orderId/upi', utr == null ? {'outcome': 'failed'} : {'outcome': 'paid', 'utr': utr});

  /// Where an order stands: `created` until the provider's webhook answers, then `paid` (with its [receipt]), `failed`, or
  /// `review` (paid, but the fee was settled another way meanwhile: the office refunds or receipts it).
  Future<({String status, Receipt? receipt})> orderStatus(String orderId) async {
    final json = Map<String, dynamic>.from(await _remote.get('/orders/$orderId') as Map);
    final receipt = json['receipt'];
    return (status: '${json['status']}', receipt: receipt is Map ? Receipt.fromJson(Map<String, dynamic>.from(receipt)) : null);
  }
}

class NoticeRepository {
  NoticeRepository(this._remote);

  final RemoteDataSource _remote;

  Future<List<Notice>> all() async {
    final json = await _remote.list('/notices', of: 'notices');
    return [
      for (final item in json)
        Notice.fromJson(Map<String, dynamic>.from(item as Map)),
    ];
  }

  /// A teacher's notice, sent now: to one of their classes ([who] `class` for its families and students, `parents` or
  /// `students` for only those), or to everyone when [classId] is null (someone who publishes to the school). Photos picked
  /// on the phone ([photos], paths) are uploaded first and go with it. Returns the notice's status (`pending` when the school
  /// asks for approval).
  Future<String> post(Notice notice, {required String by, String? classId, String who = 'class', List<String> photos = const []}) async {
    final fileIds = [for (final path in photos.take(5)) await _remote.client.upload(kind: 'notice_attachment', ownerId: 'new:$by', path: path)];
    final json = await _remote.post('/notices', {
      'title': notice.title,
      'body': notice.body,
      'category': notice.category,
      'pinned': notice.pinned,
      'needsAck': notice.needsAck,
      'publish': true,
      'fileIds': fileIds,
      if (classId == null) 'audience': 'everyone'
      else if (who == 'class') ...{'audience': 'class', 'classId': classId}
      else ...{'audience': who, 'targets': {'classes': [classId]}},
    });
    return '${(json as Map?)?['status'] ?? 'published'}';
  }

  /// The school's notice categories this person may post in (Notices → Settings), as (key, name, tone) in its own words.
  Future<List<({String key, String name, String tone})>> categories() async {
    final json = await _remote.list('/notices/categories', of: 'notices.teacherPosts');
    return [
      for (final c in json)
        (key: '${(c as Map)['key']}', name: '${c['name']}', tone: '${c['tone']}'),
    ];
  }

  Future<void> read(String id) => _remote.post('/notices/$id/read', const {});

  /// "I have read this", for a notice that asks for it.
  Future<void> acknowledge(String id) => _remote.post('/notices/$id/acknowledge', const {});
}

class EventRepository {
  EventRepository(this._remote);

  final RemoteDataSource _remote;

  Future<List<SchoolEvent>> all() async {
    final json = await _remote.list('/events', of: 'events');
    return [
      for (final item in json)
        SchoolEvent.fromJson(Map<String, dynamic>.from(item as Map)),
    ];
  }

  Future<void> rsvp({
    required String eventId,
    required String userId,
    required RsvpStatus status,
  }) => _remote.post('/events/$eventId/rsvp', {
    'userId': userId,
    'status': status.name,
  });
}

class ChatRepository {
  ChatRepository(this._remote);

  final RemoteDataSource _remote;

  Future<List<ChatThread>> threadsFor(String userId) async {
    final json = await _remote.list('/users/$userId/threads', of: 'chat');
    return [
      for (final item in json)
        ChatThread.fromJson(Map<String, dynamic>.from(item as Map)),
    ];
  }

  Future<List<ChatMessage>> messages(String threadId) async {
    final json = await _remote.list('/threads/$threadId/messages', of: 'chat');
    return [
      for (final item in json)
        ChatMessage.fromJson(Map<String, dynamic>.from(item as Map)),
    ];
  }

  Future<void> send({
    required String threadId,
    required String senderId,
    required String text,
    List<String> fileIds = const [],
  }) => _remote.post('/threads/$threadId/messages', {
    'senderId': senderId,
    'text': text,
    if (fileIds.isNotEmpty) 'fileIds': fileIds,
  });

  /// One round trip for the inbox, so the list does not wait per thread.
  Future<({List<ChatThread> threads, List<ChatMessage> messages})> inbox(
    String userId,
  ) async {
    final threads = await threadsFor(userId);
    final json = await _remote.get('/users/$userId/messages');
    return (
      threads: threads,
      messages: [
        for (final item in json as List)
          ChatMessage.fromJson(Map<String, dynamic>.from(item as Map)),
      ],
    );
  }

  /// Tells the other side this person is typing.
  Future<void> typing(String threadId) => _remote.post('/threads/$threadId/typing', const {});

  /// Takes back one's own message (it shows as deleted to both sides).
  Future<void> delete(String messageId) => _remote.client.send('DELETE', '/messages/$messageId');

  /// Reports someone else's message to the school office.
  Future<void> report(String messageId, String reason) => _remote.post('/messages/$messageId/report', {'reason': reason});

  Future<void> markRead({required String threadId, required String userId}) =>
      _remote.post('/threads/$threadId/read', {'userId': userId});

  /// Who this family (or student) may start a conversation with: the school's rule (Messages → Settings), as the server applies it.
  Future<List<Teacher>> contacts() async => [
    for (final c in (await _remote.list('/contacts', of: 'chat')).cast<Map<dynamic, dynamic>>())
      Teacher(id: '${c['id']}', userId: '${c['id']}', name: '${c['name']}', subject: '${c['subjectId'] ?? ''}', email: '', phone: '', avatarUrl: '', classIds: const []),
  ];

  /// Opens (or finds) a one-to-one thread with [teacher]; returns its id.
  Future<String> start({
    required String userId,
    required Teacher teacher,
  }) async {
    final json = await _remote.post('/threads', {
      'userId': userId,
      'teacherId': teacher.id,
    });
    return (json as Map)['id'] as String;
  }
}

class LibraryRepository {
  LibraryRepository(this._remote);

  final RemoteDataSource _remote;

  Future<List<LibraryBook>> all() async => (await shelf()).books;

  /// The catalogue with what this family has out, what it gave back, and its places in the queue.
  Future<({List<LibraryBook> books, List<LibraryPastLoan> history, List<LibraryHold> holds})> shelf() async {
    final json = await _remote.get('/library/books');
    final map = json is Map ? Map<String, dynamic>.from(json) : <String, dynamic>{'books': json};
    List<Map<String, dynamic>> list(String k) => [for (final x in (map[k] as List?) ?? const []) Map<String, dynamic>.from(x as Map)];
    return (
      books: [for (final b in list('books')) LibraryBook.fromJson(b)],
      history: [for (final h in list('history')) LibraryPastLoan.fromJson(h)],
      holds: [for (final r in list('reservations')) LibraryHold.fromJson(r)],
    );
  }

  /// Gives up a place in the queue (or a copy held at the desk).
  Future<void> cancelHold(String id) => _remote.delete('/library/reservations/$id');

  Future<void> reserve({required String bookId, required String studentId}) =>
      _remote.post('/library/books/$bookId/reserve', {'studentId': studentId});

  Future<void> renew(String bookId) =>
      _remote.post('/library/books/$bookId/renew', const {});
}

class TransportRepository {
  TransportRepository(this._remote);

  final RemoteDataSource _remote;

  Future<TransportInfo?> forStudent(String studentId) async {
    final json = await _remote.get('/students/$studentId/transport');
    return json is Map ? TransportInfo.fromJson(Map<String, dynamic>.from(json)) : null;
  }
}

class LeaveRepository {
  LeaveRepository(this._remote);

  final RemoteDataSource _remote;

  Future<List<LeaveRequest>> forStudent(String studentId) async {
    final json = await _remote.list('/students/$studentId/leave', of: 'attendance.leave');
    return [
      for (final item in json)
        LeaveRequest.fromJson(Map<String, dynamic>.from(item as Map)),
    ];
  }

  /// Sends the request, with the file [attachment] (a photo or a PDF) uploaded first for the child.
  Future<void> apply(LeaveRequest request, {String? attachment}) async {
    final fileId = attachment == null ? null : await _remote.client.upload(kind: 'leave_attachment', ownerId: 'leave:${request.studentId}', path: attachment);
    await _remote.post('/leave', {...request.toJson(), 'fileIds': [?fileId]});
  }

  /// Takes back a request the school has not answered yet.
  Future<void> withdraw(String id) => _remote.post('/leave/$id/withdraw', const {});
}

/// The requests the school's steps send a member of staff (Approvals → Settings says who takes each), decided in the app.
class RequestsRepository {
  RequestsRepository(this._remote);

  final RemoteDataSource _remote;

  Future<List<WaitingRequest>> waiting() async {
    final json = await _remote.get('/requests');
    return [for (final item in json as List) WaitingRequest.fromJson(Map<String, dynamic>.from(item as Map))];
  }

  /// Approves, or declines saying why (whoever asked is told).
  Future<void> decide(String id, {required bool approve, String? note, int? step}) =>
      _remote.post('/requests/$id/decision', {'decision': approve ? 'approve' : 'reject', 'note': ?note, 'step': ?step});
}

class GalleryRepository {
  GalleryRepository(this._remote);

  final RemoteDataSource _remote;

  Future<List<GalleryAlbum>> all() async {
    final json = await _remote.list('/gallery', of: 'gallery');
    return [
      for (final item in json)
        GalleryAlbum.fromJson(Map<String, dynamic>.from(item as Map)),
    ];
  }

  /// Tells the school office something is wrong with a photo; it shows in the admin's reports.
  Future<void> report(String photoId, String reason) => _remote.post('/photos/$photoId/report', {'reason': reason});

  /// A teacher's new album, for one of their classes (or the whole school, for a role that shares albums). Returns its id.
  Future<String> create({required String title, String? classId}) async =>
      '${(await _remote.post('/albums', {'title': title, 'classId': classId}) as Map)['id']}';

  /// Adds a photo or a video from the phone, with the small picture lists show for it.
  Future<void> add(String albumId, String path) async {
    final id = await _remote.client.upload(kind: 'gallery', ownerId: albumId, path: path);
    final small = await MediaPicture.of(path);
    if (small == null) return;
    // The photo is there either way: without its small copy a list shows the photo itself.
    try {
      await _remote.client.thumb(id, small);
    } on AppException catch (_) {}
  }

  Future<void> share(String albumId, {required bool shared}) => _remote.post('/albums/$albumId/publish', {'published': shared});

  /// Who is in it: a photo of a child whose family has not agreed to photos is kept from families.
  Future<void> tag(String photoId, List<String> studentIds) => _remote.post('/photos/$photoId/tags', {'studentIds': studentIds});

  Future<void> remove(String photoId) => _remote.client.delete('/v1/files/$photoId');
}

class NotificationRepository {
  NotificationRepository(this._remote);

  final RemoteDataSource _remote;

  Future<List<AppNotification>> forUser(String userId) async {
    final json = await _remote.get('/users/$userId/notifications');
    return [
      for (final item in json as List)
        AppNotification.fromJson(Map<String, dynamic>.from(item as Map)),
    ];
  }

  Future<void> dismiss(String id) =>
      _remote.post('/notifications/$id/dismiss', {});

  /// Brings back one dismissed by mistake.
  Future<void> restore(String id) => _remote.post('/notifications/$id/restore', const {});

  /// The one the person opened.
  Future<void> markRead(String id) => _remote.post('/notifications/$id/read', const {});

  Future<void> markAllRead(String userId) =>
      _remote.post('/users/$userId/notifications/read', {});
}
