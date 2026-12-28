
import 'package:tangent/data/datasources/remote_datasource.dart';
import 'package:tangent/data/models/school_life.dart';

/// Staff attendance and leave, the class diary, parent-teacher meetings, gate passes and pick-up, invited visitors and
/// certificates: the five modules of the one shot, for every role that uses them, from the family API.
class SchoolLifeRepository {
  SchoolLifeRepository(this._r);

  final RemoteDataSource _r;

  Map<String, dynamic> _map(Object? j) => Map<String, dynamic>.from(j! as Map);
  List<Map<String, dynamic>> _list(Object? j) => [for (final x in j! as List) Map<String, dynamic>.from(x as Map)];

  Future<MyStaffDay> staffDay() async => MyStaffDay.fromJson(_map(await _r.get('/staff/me')));

  /// The member of staff's own service book, newest first.
  Future<List<ServiceEntry>> serviceBook() async => [for (final e in _list(await _r.list('/staff/service', of: 'people.serviceBook'))) ServiceEntry.fromJson(e)];

  /// The member of staff's own payslips for the months paid, newest first.
  Future<List<Payslip>> payslips() async => [for (final e in _list(await _r.list('/payslips', of: 'payroll.appSlips'))) Payslip.fromJson(e)];

  Future<MyStaffDay> checkIn({double? lat, double? lng, double? accuracy}) async =>
      MyStaffDay.fromJson(_map(await _r.post('/staff/check-in', {'lat': ?lat, 'lng': ?lng, 'accuracy': ?accuracy})));

  Future<MyStaffDay> checkOut({double? lat, double? lng, double? accuracy}) async =>
      MyStaffDay.fromJson(_map(await _r.post('/staff/check-out', {'lat': ?lat, 'lng': ?lng, 'accuracy': ?accuracy})));

  Future<void> askLeave({required String type, required String from, required String to, String? halfDay, String reason = ''}) =>
      _r.post('/staff/leave', {'type': type, 'from': from, 'to': to, 'halfDay': halfDay, 'reason': reason});

  Future<void> withdrawLeave(String id) => _r.post('/staff/leave/$id/withdraw', const {});

  Future<List<DiaryEntry>> diary(String studentId) async => [for (final e in _list(await _r.list('/diary/student/$studentId', of: 'diary'))) DiaryEntry.fromJson(e)];

  Future<void> acknowledge(String entryId, String studentId) => _r.post('/diary/$entryId/ack', {'studentId': studentId});

  /// The classes this teacher writes for, and the school's kinds of entry.
  Future<({List<DiaryClass> classes, List<Named> kinds})> diaryClasses() async {
    final j = _map(await _r.get('/diary/classes'));
    return (classes: [for (final c in _list(j['classes'])) DiaryClass.fromJson(c)], kinds: [for (final k in _list(j['kinds'])) (key: '${k['key']}', name: '${k['name']}')]);
  }

  Future<List<DiaryEntry>> classDiary(String classId) async => [for (final e in _list(await _r.list('/diary', of: 'diary', query: {'classId': classId}))) DiaryEntry.fromJson(e)];

  Future<void> writeDiary({required String classId, required String date, required String kind, required String text, String? subjectId, List<String> photos = const []}) async =>
      _r.post('/diary', {'classId': classId, 'date': date, 'kind': kind, 'subjectId': subjectId, 'text': text,
        'fileIds': [for (final path in photos.take(5)) await _r.client.upload(kind: 'diary_attachment', ownerId: classId, path: path)], 'remarks': const <Object>[]});

  Future<void> removeDiary(String id) => _r.delete('/diary/$id');

  Future<List<FamilyMeeting>> meetings() async => [for (final m in _list(await _r.list('/meetings', of: 'ptm'))) FamilyMeeting.fromJson(m)];

  Future<void> book({required String slotId, required String studentId, String? mode}) => _r.post('/meetings/book', {'slotId': slotId, 'studentId': studentId, 'mode': ?mode});

  Future<void> cancelBooking(String slotId) => _r.post('/meetings/slots/$slotId/cancel', const {});

  Future<List<TeacherMeeting>> myMeetings() async => [for (final m in _list(await _r.list('/meetings/mine', of: 'ptm'))) TeacherMeeting.fromJson(m)];

  Future<void> setSlot(String slotId, {bool? closed, String? link}) => _r.patch('/meetings/slots/$slotId', {'closed': ?closed, 'link': ?link});

  Future<GatePassView> gatePasses() async => GatePassView.fromJson(_map(await _r.get('/gate-pass')));

  Future<void> askGatePass({required String studentId, required DateTime leaveAt, required String reason, String? pickupId, String collector = ''}) =>
      _r.post('/gate-pass', {'studentId': studentId, 'leaveAt': leaveAt.toUtc().toIso8601String(), 'reason': reason, 'pickupId': pickupId, 'collector': collector, 'returns': false});

  Future<void> answerGatePass(String id, {required bool yes}) => _r.post('/gate-pass/$id/consent', {'yes': yes});

  Future<void> cancelGatePass(String id) => _r.post('/gate-pass/$id/cancel', const {});

  /// [photoPath]: their photo, uploaded first, for the gate to see it is them.
  Future<void> addPickupPerson({required List<String> studentIds, required String name, required String relation, String phone = '', String? photoPath}) async {
    final photo = photoPath == null ? null : await _r.client.upload(kind: 'pickup_photo', ownerId: 'pickup:${studentIds.first}', path: photoPath);
    await _r.post('/pickup-people', {'studentIds': studentIds, 'name': name, 'relation': relation, 'phone': phone, 'photoFileId': photo});
  }

  Future<void> removePickupPerson(String id) => _r.delete('/pickup-people/$id');

  Future<({List<Invite> invites, List<Named> purposes})> invites() async {
    final j = _map(await _r.get('/visitors'));
    return (invites: [for (final v in _list(j['visitors'])) Invite.fromJson(v)], purposes: [for (final p in _list(j['purposes'])) (key: '${p['key']}', name: '${p['name']}')]);
  }

  Future<void> invite({required String name, required String phone, required String purpose, required String expectedOn}) =>
      _r.post('/visitors', {'name': name, 'phone': phone, 'purpose': purpose, 'expectedOn': expectedOn});

  Future<void> cancelInvite(String id) => _r.post('/visitors/$id/cancel', const {});

  /// What a child chooses between (subjects, a stream, a club), with what is chosen and whether choosing is open.
  Future<List<SubjectOption>> options(String studentId) async => [for (final o in _list(await _r.list('/options', of: 'school.options', query: {'studentId': studentId}))) SubjectOption.fromJson(o)];

  Future<void> choose({required String optionId, required String studentId, required List<String> choiceIds}) =>
      _r.put('/options/$optionId', {'students': [{'studentId': studentId, 'choiceIds': choiceIds}]});

  /// What a parent may ask the school to correct on their child's record, and what they asked (people.corrections).
  Future<CorrectionsView> corrections(String studentId) async => CorrectionsView.fromJson(_map(await _r.get('/students/$studentId/corrections')));

  Future<void> askCorrection(String studentId, {required String field, required String value, String note = ''}) =>
      _r.post('/students/$studentId/corrections', {'field': field, 'value': value, 'note': note});

  Future<CertificatesView> certificates() async => CertificatesView.fromJson(_map(await _r.get('/certificates')));

  Future<void> requestCertificate({required String type, required String studentId, String purpose = '', bool duplicate = false, Map<String, dynamic>? leaving}) =>
      _r.post('/certificates', {'type': type, 'studentId': studentId, 'purpose': purpose, 'duplicate': duplicate, 'leaving': ?leaving});

  Future<void> cancelCertificate(String id) => _r.post('/certificates/$id/cancel', const {});
}
