import 'package:json_annotation/json_annotation.dart';

part 'campus.g.dart';

enum LeaveStatus {
  @JsonValue('pending')
  pending,
  @JsonValue('approved')
  approved,
  @JsonValue('rejected')
  rejected,

  /// Taken back by the parent before the school answered.
  @JsonValue('withdrawn')
  withdrawn,
}

enum RsvpStatus {
  @JsonValue('going')
  going,
  @JsonValue('maybe')
  maybe,
  @JsonValue('cant')
  cant,
}

/// A fee the family paid straight to the school's UPI ID: the office is looking for the money in the bank, or did not find it.
@JsonSerializable()
class FeeCheck {
  const FeeCheck({required this.status, this.utr = '', this.note = ''});

  factory FeeCheck.fromJson(Map<String, dynamic> json) => _$FeeCheckFromJson(json);

  /// `checking` or `not_received`.
  final String status;
  @JsonKey(defaultValue: '')
  final String utr;

  /// Why the office says it did not come.
  @JsonKey(defaultValue: '')
  final String note;

  Map<String, dynamic> toJson() => _$FeeCheckToJson(this);
}

@JsonSerializable()
class Installment {
  const Installment({
    required this.id,
    required this.title,
    required this.amount,
    required this.dueDate,
    required this.paid,
    this.paidOn,
    this.method,
    this.reference,
    this.balance,
    this.full,
    this.concession = '',
    this.check,
  });

  factory Installment.fromJson(Map<String, dynamic> json) =>
      _$InstallmentFromJson(json);

  final String id;
  final String title;
  /// In the school's currency, with its decimals (cents, fils).
  final num amount;
  final DateTime dueDate;
  final bool paid;
  final DateTime? paidOn;
  final String? method;
  final String? reference;

  /// What is still to pay after any part payments (null from an older server: all of it until paid).
  final num? balance;

  /// The fee before a concession, and the concession the school took off it; null where there was none.
  final num? full;
  @JsonKey(defaultValue: '')
  final String concession;

  final FeeCheck? check;

  /// The school is looking for this payment in its bank: nothing to pay meanwhile.
  bool get checking => !paid && check?.status == 'checking';

  /// What the family still owes on it: what Pay charges.
  num get due => paid ? 0 : (balance ?? amount);

  /// Paid so far, part payments at the desk included.
  num get paidSoFar => amount - due;

  Installment copyWith({
    bool? paid,
    DateTime? paidOn,
    String? method,
    String? reference,
  }) {
    return Installment(
      id: id,
      title: title,
      amount: amount,
      dueDate: dueDate,
      paid: paid ?? this.paid,
      paidOn: paidOn ?? this.paidOn,
      method: method ?? this.method,
      reference: reference ?? this.reference,
      balance: balance,
      full: full,
      concession: concession,
      check: check,
    );
  }

  Map<String, dynamic> toJson() => _$InstallmentToJson(this);
}

@JsonSerializable()
class Receipt {
  const Receipt({
    required this.id,
    required this.installmentId,
    required this.title,
    required this.amount,
    required this.paidOn,
    required this.method,
    required this.reference,
    this.number = '',
    this.lines = const [],
  });

  factory Receipt.fromJson(Map<String, dynamic> json) => _$ReceiptFromJson(json);

  final String id;
  final String installmentId;
  final String title;
  final num amount;
  final DateTime paidOn;
  final String method;
  final String reference;

  /// The receipt's number in the school's series; empty in sample data.
  @JsonKey(defaultValue: '')
  final String number;

  /// Every bill one payment covered, when it covered more than one (brothers' and sisters' too); empty for one bill.
  @JsonKey(defaultValue: <ReceiptLine>[])
  final List<ReceiptLine> lines;

  /// What the payment came to: all its lines, or the one bill.
  num get total => lines.isEmpty ? amount : lines.fold<num>(0, (a, l) => a + l.amount);

  Map<String, dynamic> toJson() => _$ReceiptToJson(this);
}

@JsonSerializable()
class ReceiptLine {
  const ReceiptLine({required this.title, required this.student, required this.amount});

  factory ReceiptLine.fromJson(Map<String, dynamic> json) => _$ReceiptLineFromJson(json);

  final String title;
  final String student;
  final num amount;

  Map<String, dynamic> toJson() => _$ReceiptLineToJson(this);
}

@JsonSerializable()
class FeeAccount {
  const FeeAccount({
    required this.studentId,
    required this.academicYear,
    required this.installments,
    required this.receipts,
  });

  factory FeeAccount.fromJson(Map<String, dynamic> json) =>
      _$FeeAccountFromJson(json);

  final String studentId;
  final String academicYear;
  final List<Installment> installments;
  final List<Receipt> receipts;

  FeeAccount copyWith({
    List<Installment>? installments,
    List<Receipt>? receipts,
  }) {
    return FeeAccount(
      studentId: studentId,
      academicYear: academicYear,
      installments: installments ?? this.installments,
      receipts: receipts ?? this.receipts,
    );
  }

  Map<String, dynamic> toJson() => _$FeeAccountToJson(this);
}

@JsonSerializable()
class Notice {
  const Notice({
    required this.id,
    required this.title,
    required this.body,
    required this.category,
    required this.audience,
    required this.pinned,
    required this.date,
    required this.author,
    required this.attachments,
    this.files = const [],
    this.needsAck = false,
    this.acked = false,
    this.number,
  });

  factory Notice.fromJson(Map<String, dynamic> json) => _$NoticeFromJson(json);

  final String id;
  final String title;
  final String body;
  final String category;
  final String audience;
  final bool pinned;
  final DateTime date;
  final String author;
  final List<String> attachments;

  /// The attached files with their ids (to open them); empty in sample data, which has names only.
  @JsonKey(defaultValue: <Map<String, dynamic>>[])
  final List<Map<String, dynamic>> files;

  /// The id of the attached file called [name], when the school's server sent it.
  String? fileId(String name) => files.where((f) => f['name'] == name).map((f) => '${f['id']}').firstOrNull;

  /// The school asks families to say they have read it; [acked] once they have.
  @JsonKey(defaultValue: false)
  final bool needsAck;
  @JsonKey(defaultValue: false)
  final bool acked;

  /// Its circular number, where the school numbers its circulars ("Circular No. 45/2026-27").
  final String? number;

  Map<String, dynamic> toJson() => _$NoticeToJson(this);
}

@JsonSerializable()
class Rsvp {
  const Rsvp({required this.userId, required this.status});

  factory Rsvp.fromJson(Map<String, dynamic> json) => _$RsvpFromJson(json);

  final String userId;
  final RsvpStatus status;

  Map<String, dynamic> toJson() => _$RsvpToJson(this);
}

@JsonSerializable()
class SchoolEvent {
  const SchoolEvent({
    required this.id,
    required this.title,
    required this.description,
    required this.date,
    required this.time,
    required this.venue,
    required this.category,
    required this.imageUrl,
    required this.rsvps,
    this.needsRsvp = true,
    this.rsvpBy,
  });

  factory SchoolEvent.fromJson(Map<String, dynamic> json) =>
      _$SchoolEventFromJson(json);

  final String id;
  final String title;
  final String description;
  final DateTime date;
  final String time;
  final String venue;
  final String category;
  final String imageUrl;
  final List<Rsvp> rsvps;

  /// Whether the school asks for a reply, and the last day it takes one (none: until the event).
  final bool needsRsvp;
  final DateTime? rsvpBy;

  SchoolEvent copyWith({List<Rsvp>? rsvps}) => SchoolEvent(
    id: id,
    title: title,
    description: description,
    date: date,
    time: time,
    venue: venue,
    category: category,
    imageUrl: imageUrl,
    rsvps: rsvps ?? this.rsvps,
    needsRsvp: needsRsvp,
    rsvpBy: rsvpBy,
  );

  Map<String, dynamic> toJson() => _$SchoolEventToJson(this);
}

@JsonSerializable()
class ChatThread {
  const ChatThread({
    required this.id,
    required this.title,
    required this.subtitle,
    required this.participantIds,
    required this.avatarUrl,
    required this.online,
  });

  factory ChatThread.fromJson(Map<String, dynamic> json) =>
      _$ChatThreadFromJson(json);

  final String id;
  final String title;
  final String subtitle;
  final List<String> participantIds;
  final String avatarUrl;
  final bool online;

  Map<String, dynamic> toJson() => _$ChatThreadToJson(this);
}

@JsonSerializable()
class ChatMessage {
  const ChatMessage({
    required this.id,
    required this.threadId,
    required this.senderId,
    required this.text,
    required this.sentAt,
    required this.read,
    this.files = const [],
  });

  factory ChatMessage.fromJson(Map<String, dynamic> json) =>
      _$ChatMessageFromJson(json);

  final String id;
  final String threadId;
  final String senderId;
  final String text;
  final DateTime sentAt;
  final bool read;

  /// Files sent with it (their ids, opened from the server).
  final List<String> files;

  Map<String, dynamic> toJson() => _$ChatMessageToJson(this);
}

@JsonSerializable()
class LibraryBook {
  const LibraryBook({
    required this.id,
    required this.title,
    required this.author,
    required this.category,
    required this.isbn,
    required this.available,
    required this.coverUrl,
    this.borrowedBy,
    this.dueDate,
    this.loanId,
    this.fine = 0,
    this.overdueDays = 0,
    this.renewalsLeft,
    this.waiting = 0,
  });

  factory LibraryBook.fromJson(Map<String, dynamic> json) =>
      _$LibraryBookFromJson(json);

  final String id;
  final String title;
  final String author;
  final String category;
  final String isbn;
  final bool available;
  final String coverUrl;
  final String? borrowedBy;
  final DateTime? dueDate;
  final String? loanId;

  /// What is owed on this loan so far, and how many days late it is.
  @JsonKey(defaultValue: 0)
  final num fine;
  @JsonKey(defaultValue: 0)
  final int overdueDays;
  final int? renewalsLeft;

  /// People waiting for a copy.
  @JsonKey(defaultValue: 0)
  final int waiting;

  LibraryBook copyWith({
    bool? available,
    String? borrowedBy,
    DateTime? dueDate,
    bool clearBorrow = false,
  }) {
    return LibraryBook(
      id: id,
      title: title,
      author: author,
      category: category,
      isbn: isbn,
      available: available ?? this.available,
      coverUrl: coverUrl,
      borrowedBy: clearBorrow ? null : borrowedBy ?? this.borrowedBy,
      dueDate: clearBorrow ? null : dueDate ?? this.dueDate,
      loanId: clearBorrow ? null : loanId,
      fine: clearBorrow ? 0 : fine,
      overdueDays: clearBorrow ? 0 : overdueDays,
      renewalsLeft: clearBorrow ? null : renewalsLeft,
      waiting: waiting,
    );
  }

  Map<String, dynamic> toJson() => _$LibraryBookToJson(this);
}

/// Whom a family calls about the bus: the attendant or the school office, as the school chose; never the driver, who is driving.
@JsonSerializable()
class BusContact {
  const BusContact({required this.name, required this.phone});

  factory BusContact.fromJson(Map<String, dynamic> json) => _$BusContactFromJson(json);

  final String name;
  final String phone;

  Map<String, dynamic> toJson() => _$BusContactToJson(this);
}

/// Where the bus is now.
@JsonSerializable()
class BusPlace {
  const BusPlace({required this.lat, required this.lng});

  factory BusPlace.fromJson(Map<String, dynamic> json) => _$BusPlaceFromJson(json);

  final double lat;
  final double lng;

  Map<String, dynamic> toJson() => _$BusPlaceToJson(this);
}

@JsonSerializable()
class BusStop {
  const BusStop({
    required this.name,
    required this.time,
    this.reached = false,
    this.isMine = false,
    this.lat,
    this.lng,
  });

  factory BusStop.fromJson(Map<String, dynamic> json) => _$BusStopFromJson(json);

  final String name;
  final String time;
  @JsonKey(defaultValue: false)
  final bool reached;

  /// The child's own stop.
  @JsonKey(defaultValue: false)
  final bool isMine;

  /// Where it is, once the office has placed it on the map.
  final double? lat;
  final double? lng;

  Map<String, dynamic> toJson() => _$BusStopToJson(this);
}

@JsonSerializable()
class TransportInfo {
  const TransportInfo({
    required this.studentId,
    required this.routeName,
    required this.busNumber,
    required this.etaMinutes,
    required this.progress,
    required this.stops,
    this.driverName = '',
    this.call,
    this.running = false,
    this.live = false,
    this.lastSeen,
    this.rides = '',
    this.routeId,
    this.bus,
  });

  factory TransportInfo.fromJson(Map<String, dynamic> json) =>
      _$TransportInfoFromJson(json);

  final String studentId;
  final String routeName;
  final String busNumber;
  final int etaMinutes;
  final double progress;
  final List<BusStop> stops;
  @JsonKey(defaultValue: '')
  final String driverName;
  final BusContact? call;

  /// A trip is under way now; [live] when the bus's position is fresh.
  @JsonKey(defaultValue: false)
  final bool running;
  @JsonKey(defaultValue: false)
  final bool live;
  final DateTime? lastSeen;

  /// The route it is about, as the live stream names it.
  final String? routeId;

  /// Where the bus is, while it is [live].
  final BusPlace? bus;

  /// How the child rides when it is not both ways from one stop ("Only to school"), in the reader's language; '' otherwise.
  @JsonKey(defaultValue: '')
  final String rides;

  Map<String, dynamic> toJson() => _$TransportInfoToJson(this);
}

/// A request the school's steps send this member of staff to decide (a child's leave or early pick-up, a colleague's leave):
/// the same as the admin's "Waiting for me". Read by hand: it is the server's approval row.
class WaitingRequest {
  const WaitingRequest({
    required this.id,
    required this.kind,
    required this.title,
    required this.subtitle,
    required this.from,
    this.note = '',
    this.files = const [],
    this.step,
  });

  factory WaitingRequest.fromJson(Map<String, dynamic> json) => WaitingRequest(
    id: json['id'] as String,
    kind: json['kind'] as String? ?? '',
    title: json['title'] as String? ?? '',
    subtitle: json['subtitle'] as String? ?? '',
    from: json['requesterName'] as String? ?? '',
    note: json['note'] as String? ?? '',
    files: [for (final f in (json['files'] as List?) ?? const []) LeaveFile.fromJson(Map<String, dynamic>.from(f as Map))],
    step: (json['step'] as Map?)?['at'] as int?,
  );

  final String id;
  final String kind;
  final String title;
  final String subtitle;

  /// Who asked.
  final String from;
  final String note;
  final List<LeaveFile> files;

  /// The step of the school's steps shown (1 is the first): sent with the answer, so a step a colleague took first is not
  /// taken again.
  final int? step;
}

@JsonSerializable()
class LeaveRequest {
  const LeaveRequest({
    required this.id,
    required this.studentId,
    required this.from,
    required this.to,
    required this.reason,
    required this.status,
    required this.appliedOn,
    this.reviewedBy,
    this.reviewNote,
    this.note,
    this.files = const [],
  });

  /// The request with the files the family attached (read by hand: the generated reader predates them).
  factory LeaveRequest.fromJson(Map<String, dynamic> json) {
    final r = _$LeaveRequestFromJson(json);
    return LeaveRequest(
      id: r.id, studentId: r.studentId, from: r.from, to: r.to, reason: r.reason, status: r.status, appliedOn: r.appliedOn,
      reviewedBy: r.reviewedBy, reviewNote: r.reviewNote, note: r.note,
      files: [for (final f in (json['files'] as List?) ?? const []) LeaveFile.fromJson(Map<String, dynamic>.from(f as Map))],
    );
  }

  final String id;
  final String studentId;
  final DateTime from;
  final DateTime to;
  final String reason;
  final LeaveStatus status;
  final DateTime appliedOn;
  final String? reviewedBy;
  final String? reviewNote;

  /// The family's note to the class teacher.
  final String? note;

  /// What the family attached (a doctor's note).
  @JsonKey(includeFromJson: false, includeToJson: false)
  final List<LeaveFile> files;

  LeaveRequest copyWith({LeaveStatus? status}) => LeaveRequest(
    id: id, studentId: studentId, from: from, to: to, reason: reason, status: status ?? this.status, appliedOn: appliedOn,
    reviewedBy: reviewedBy, reviewNote: reviewNote, note: note, files: files,
  );

  Map<String, dynamic> toJson() => _$LeaveRequestToJson(this);
}

@JsonSerializable()
class GalleryPhoto {
  const GalleryPhoto({
    required this.id,
    required this.url,
    required this.caption,
    this.tagged = const [],
    this.thumbUrl = '',
    this.video = false,
  });

  factory GalleryPhoto.fromJson(Map<String, dynamic> json) =>
      _$GalleryPhotoFromJson(json);

  final String id;
  final String url;
  final String caption;

  /// Its small copy, for covers and strips ('' until the school's upload made one).
  final String thumbUrl;

  @JsonKey(defaultValue: false)
  final bool video;

  /// What a list shows: the small copy when there is one ('' for a video without a picture of itself).
  String get small => thumbUrl.isNotEmpty || video ? thumbUrl : url;

  /// Students who appear in the photo.
  @JsonKey(defaultValue: <String>[])
  final List<String> tagged;

  Map<String, dynamic> toJson() => _$GalleryPhotoToJson(this);
}

@JsonSerializable()
class GalleryAlbum {
  const GalleryAlbum({
    required this.id,
    required this.title,
    required this.date,
    required this.blurb,
    required this.photos,
    this.yearLabel = '',
    this.downloads = true,
    this.shared = true,
    this.classId,
    this.mayAdd = false,
    this.mayShare = false,
  });

  factory GalleryAlbum.fromJson(Map<String, dynamic> json) =>
      _$GalleryAlbumFromJson(json);

  final String id;
  final String title;
  final DateTime date;
  final String blurb;
  final List<GalleryPhoto> photos;

  /// The school's academic year it belongs to ('2026–27'); empty in sample data.
  @JsonKey(defaultValue: '')
  final String yearLabel;

  /// Families may save its photos (the school switches it off with the gallery's downloads).
  @JsonKey(defaultValue: true)
  final bool downloads;

  /// Families see it; one being made is seen only by whoever adds to it.
  @JsonKey(defaultValue: true)
  final bool shared;

  /// The class it is for; null for the whole school.
  final String? classId;

  /// What the signed-in teacher may do with it (their role's gallery permissions).
  @JsonKey(defaultValue: false)
  final bool mayAdd;
  @JsonKey(defaultValue: false)
  final bool mayShare;

  int get videos => photos.where((p) => p.video).length;

  Map<String, dynamic> toJson() => _$GalleryAlbumToJson(this);
}

@JsonSerializable()
class AppNotification {
  const AppNotification({
    required this.id,
    required this.userId,
    required this.title,
    required this.body,
    required this.type,
    required this.date,
    required this.read,
    required this.route,
  });

  factory AppNotification.fromJson(Map<String, dynamic> json) =>
      _$AppNotificationFromJson(json);

  final String id;
  final String userId;
  final String title;
  final String body;
  final String type;
  final DateTime date;
  final bool read;
  final String route;

  AppNotification copyWith({bool? read}) => AppNotification(
    id: id,
    userId: userId,
    title: title,
    body: body,
    type: type,
    date: date,
    read: read ?? this.read,
    route: route,
  );

  Map<String, dynamic> toJson() => _$AppNotificationToJson(this);
}

/// A book a child (or a member of staff) borrowed and gave back: the library's history for this family.
class LibraryPastLoan {
  const LibraryPastLoan({required this.id, required this.title, required this.borrowedBy, required this.returnedOn, this.issuedOn, this.fine = 0});

  factory LibraryPastLoan.fromJson(Map<String, dynamic> j) => LibraryPastLoan(
    id: '${j['id']}',
    title: '${j['title'] ?? ''}',
    borrowedBy: '${j['borrowedBy'] ?? ''}',
    issuedOn: DateTime.tryParse('${j['issuedOn'] ?? ''}'),
    returnedOn: DateTime.tryParse('${j['returnedOn'] ?? ''}') ?? DateTime(2000),
    fine: (j['fine'] as num?) ?? 0,
  );

  final String id;
  final String title;
  final String borrowedBy;
  final DateTime? issuedOn;
  final DateTime returnedOn;
  final num fine;
}

/// A child's place in the queue for a title, or a copy set aside for them at the desk.
class LibraryHold {
  const LibraryHold({required this.id, required this.bookId, required this.title, required this.studentId, required this.ready});

  factory LibraryHold.fromJson(Map<String, dynamic> j) => LibraryHold(
    id: '${j['id']}',
    bookId: '${j['bookId'] ?? ''}',
    title: '${j['title'] ?? ''}',
    studentId: '${j['studentId'] ?? ''}',
    ready: j['status'] == 'ready',
  );

  final String id;
  final String bookId;
  final String title;
  final String studentId;
  final bool ready;
}

/// A file attached to a leave request.
class LeaveFile {
  const LeaveFile({required this.id, required this.name});

  factory LeaveFile.fromJson(Map<String, dynamic> j) => LeaveFile(id: '${j['id']}', name: '${j['name'] ?? ''}');

  final String id;
  final String name;
}
