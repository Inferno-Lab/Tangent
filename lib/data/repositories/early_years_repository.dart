import 'package:tangent/data/datasources/remote_datasource.dart';
import 'package:tangent/data/models/early_years.dart';

/// A young child's days: topics, the daily report, progress cards, health, daycare, the menu and handing over. The same calls the
/// admin's modules answer, as a teacher or a family has them (docs/API_CONTRACT.md, Early years).
class EarlyYearsRepository {
  EarlyYearsRepository(this._r);

  final RemoteDataSource _r;

  Map<String, dynamic> _map(Object? j) => Map<String, dynamic>.from(j! as Map);
  List<Map<String, dynamic>> _list(Object? j) => [for (final x in j! as List) Map<String, dynamic>.from(x as Map)];

  /// Photos picked on the phone, sent up for [ownerId] (a class or a child), at most five to a record.
  Future<List<String>> _upload(String kind, String ownerId, List<String> photos) async => [for (final path in photos.take(5)) await _r.client.upload(kind: kind, ownerId: ownerId, path: path)];

  Future<TopicWeek> topicWeek() async => TopicWeek.fromJson(_map(await _r.get('/syllabus/week')));
  Future<void> markTopic(String id, {required String classId, required String state, required String note, required List<String> fileIds, required List<String> photos}) async =>
      _r.post('/syllabus/$id/mark', {'state': state, 'note': note, 'fileIds': [...fileIds, ...await _upload('syllabus_attachment', classId, photos)].take(5).toList()});
  Future<TopicWeek> learning(String studentId) async => TopicWeek.fromJson(_map(await _r.get('/syllabus/student/$studentId')));

  Future<DailyPage> dailyClass(String classId, String date) async => DailyPage.fromJson(_map(await _r.get('/daily/class', query: {'classId': classId, 'date': date})));
  Future<DailyPage> fillDaily(String classId, String date, List<({String studentId, Map<String, String> values, String? note, List<String>? fileIds})> rows, {List<String> photos = const []}) async {
    final added = await _upload('daily_photo', classId, photos);
    return DailyPage.fromJson(_map(await _r.put('/daily/class', {
      'classId': classId,
      'date': date,
      'rows': [
        for (final r in rows)
          {'studentId': r.studentId, 'values': r.values, 'note': ?r.note, if (r.fileIds != null || added.isNotEmpty) 'fileIds': [...?r.fileIds, ...added]},
      ],
    })));
  }

  /// Sends the filled reports; how many families were told.
  Future<int> sendDaily(String classId, String date) async => (_map(await _r.post('/daily/class/send', {'classId': classId, 'date': date}))['sent'] as num? ?? 0).toInt();
  Future<({List<DailyDay> days})> daily(String studentId) async {
    final j = _map(await _r.get('/daily/student/$studentId'));
    return (days: [for (final d in _list(j['days'])) DailyDay.fromJson(d)]);
  }

  Future<ProgressPage> progressClass(String classId, {String? termId}) async => ProgressPage.fromJson(_map(await _r.get('/progress/class', query: {'classId': classId, 'termId': ?termId})));
  Future<ProgressPage> rate(String classId, String termId, {required String studentId, required Map<String, String> ratings, required String remark, required Map<String, String> own}) async => ProgressPage.fromJson(
    _map(await _r.put('/progress/class', {
      'classId': classId,
      'termId': termId,
      'rows': [
        {'studentId': studentId, 'ratings': ratings, 'remark': remark, 'child': own},
      ],
    })),
  );
  Future<void> observe({required String studentId, required String on, required String skill, required String text, required List<String> photos}) async => _r.post('/progress/notes', {
    'studentId': studentId, 'on': on, 'skill': skill, 'text': text, 'fileIds': await _upload('observation_photo', studentId, photos), 'onCard': true,
  });

  Future<({List<ProgressCard> cards, List<Observation> notes, bool canAnswer})> progress(String studentId) async {
    final j = _map(await _r.get('/progress/student/$studentId'));
    return (cards: [for (final c in _list(j['cards'])) ProgressCard.fromJson(c)], notes: [for (final n in _list(j['notes'])) Observation.fromJson(n)], canAnswer: j['canAnswer'] == true);
  }

  Future<void> answerCard(String studentId, String termId, Map<String, String> answers) => _r.post('/progress/student/$studentId/answers', {'termId': termId, 'answers': answers});

  Future<ClassHealth> classHealth() async => ClassHealth.fromJson(_map(await _r.get('/health/class')));
  Future<void> give(String medicineId, String? time) => _r.post('/health/medicine/$medicineId/give', {'time': time, 'note': ''});
  Future<void> accident({required String studentId, required DateTime at, required String place, required String what, required String done, required List<String> photos}) async => _r.post('/health/accidents', {
    'studentId': studentId, 'at': at.toUtc().toIso8601String(), 'place': place, 'what': what, 'done': done, 'fileIds': await _upload('health_photo', studentId, photos),
  });
  Future<ChildHealth> health(String studentId) async => ChildHealth.fromJson(_map(await _r.get('/health/student/$studentId')));
  Future<void> addHealthNote(String studentId, {required String kind, required String text, required String action}) => _r.post('/health/notes', {'studentId': studentId, 'kind': kind, 'text': text, 'action': action});
  Future<void> askMedicine(String studentId, {required String name, required String dose, required List<String> times, required String from, required String to, required String reason}) =>
      _r.post('/health/medicine', {'studentId': studentId, 'name': name, 'dose': dose, 'times': times, 'from': from, 'to': to, 'reason': reason});
  Future<void> answerMedicine(String id, {required bool yes, String note = ''}) => _r.post('/health/medicine/$id/answer', {'yes': yes, 'note': note});
  Future<void> readAccident(String id) => _r.post('/health/accidents/$id/read', const {});

  Future<List<DaycareChild>> daycareToday() async => [for (final d in _list(await _r.list('/daycare/day', of: 'daycare'))) DaycareChild.fromJson(d)];
  Future<void> daycareMark(String studentId, {required bool arrived}) => _r.post('/daycare/day/$studentId/${arrived ? 'in' : 'out'}', const {});
  Future<ChildDaycare> daycare(String studentId) async => ChildDaycare.fromJson(_map(await _r.get('/daycare/student/$studentId')));
  Future<void> askDaycare(String studentId, {required String plan, required String from, required List<String> days, required String note}) =>
      _r.post('/daycare/bookings', {'studentId': studentId, 'plan': plan, 'from': from, 'to': null, 'days': days, 'note': note});
  Future<void> endDaycare(String id) => _r.delete('/daycare/bookings/$id');

  Future<MenuWeek> menu() async => MenuWeek.fromJson(_map(await _r.get('/menu')));

  Future<List<HandoverClass>> handover() async => [for (final c in _list(await _r.list('/handover', of: 'visitors.handover'))) HandoverClass.fromJson(c)];
  Future<void> handOver({required String studentId, required String name, String? pickupId, String code = ''}) => _r.post('/handover', {'studentId': studentId, 'pickupId': pickupId, 'name': name, 'code': code});
}
