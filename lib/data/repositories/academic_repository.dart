import 'package:tangent/core/services/school_config.dart';
import 'package:tangent/core/utils/status.dart';
import 'package:tangent/data/datasources/remote_datasource.dart';
import 'package:tangent/data/models/academics.dart';

class AttendanceRepository {
  AttendanceRepository(this._remote);

  final RemoteDataSource _remote;

  Future<List<AttendanceDay>> forStudent(String studentId) async {
    final json = await _remote.list('/students/$studentId/attendance', of: 'attendance');
    return [
      for (final item in json)
        AttendanceDay.fromJson(Map<String, dynamic>.from(item as Map)),
    ];
  }

  Future<AttendanceSummary> summary(String studentId, {DateTime? month}) async {
    final days = await forStudent(studentId);
    return AttendanceSummary.from(days);
  }

  Future<AttendanceStanding> standing(String studentId) async =>
      AttendanceStanding.fromJson(Map<String, dynamic>.from(await _remote.get('/attendance/standing', query: {'studentId': studentId}) as Map));

  /// A parent asks the school to excuse attendance below its minimum; it goes to the school's steps in Approvals.
  Future<AttendanceStanding> askExcuse(String studentId, String reason) async =>
      AttendanceStanding.fromJson(Map<String, dynamic>.from(await _remote.post('/attendance/standing', {'studentId': studentId, 'reason': reason}) as Map));

  Future<Map<String, AttendanceStatus>> todayForClass(
    List<String> studentIds,
  ) async {
    final json = await _remote.ifOn<dynamic>('attendance', const <String, dynamic>{},
        () => _remote.get('/attendance/today', query: {'students': studentIds.join(',')}));
    return {
      for (final e in (json as Map).entries)
        e.key as String: attendanceStatusOf(e.value),
    };
  }

  /// A class's register for one day as the school keeps it: each student's mark by the school's own key (null: not marked
  /// yet), with leave the school approved already filled in and named. `savedOnce`: once a mark is saved it is
  /// the office's to correct, not this teacher's (`fixed`: this one already is).
  Future<({bool savedOnce, Map<String, ({String? mark, bool onLeave, bool fixed})> marks})> rollCall(String classId, String date) async {
    final json = Map<String, dynamic>.from(await _remote.get('/attendance/roll', query: {'classId': classId, 'date': date}) as Map);
    final savedOnce = json['mayChange'] == false;
    final kept = savedOnce && json['submitted'] == true;
    return (
      savedOnce: savedOnce,
      marks: {
        for (final m in (json['marks'] as List? ?? const []))
          '${(m as Map)['studentId']}': (mark: m['status'] as String?, onLeave: m['onLeave'] == true, fixed: kept && m['status'] != null),
      },
    );
  }

  /// Marks a class's register for [date], every student by the school's mark key. True when it waits on the phone to be
  /// sent (no signal); it is still that day's register when it goes.
  Future<bool> markDay(String date, Map<String, String> byStudent) async {
    final r = await _remote.post('/attendance', byStudent, query: {'date': date});
    return r is Map && r['queued'] == true;
  }
}

class TimetableRepository {
  TimetableRepository(this._remote);

  final RemoteDataSource _remote;

  Future<List<TimetableDay>> forClass(String classId) async {
    final json = await _remote.list('/classes/$classId/timetable', of: 'timetable');
    return [
      for (final item in json)
        TimetableDay.fromJson(Map<String, dynamic>.from(item as Map)),
    ];
  }
}

class HomeworkRepository {
  HomeworkRepository(this._remote);

  final RemoteDataSource _remote;

  Future<List<Homework>> forClass(String classId) async {
    final json = await _remote.list('/classes/$classId/homework', of: 'homework');
    return [
      for (final item in json)
        Homework.fromJson(Map<String, dynamic>.from(item as Map)),
    ];
  }

  /// What a class has on a day: whether it is busy, and the exam papers it sits (subject key and exam name).
  Future<({bool busy, List<({String subject, String exam})> papers})> dayLoad(String classId, String day) async {
    final json = Map<String, dynamic>.from(await _remote.get('/classes/$classId/homework-day?day=$day') as Map);
    return (
      busy: json['busy'] == true,
      papers: [for (final p in json['papers'] as List) (subject: (p as Map)['subject'] as String, exam: p['exam'] as String)],
    );
  }

  /// The subjects this person may set homework for in a class (null: any the class takes; the school's homework.setBy), and
  /// every subject the class takes, for a school that keeps no timetable to read them from.
  Future<({List<String>? mine, List<String> takes})> subjectsFor(String classId) async {
    final json = await _remote.get('/classes/$classId/homework-subjects') as Map;
    final subjects = json['subjects'];
    return (
      mine: subjects == null ? null : [for (final s in subjects as List) s as String],
      takes: [for (final s in (json['takes'] as List? ?? const [])) s as String],
    );
  }

  Future<Homework?> byId(String id) async {
    final json = await _remote.get('/homework/$id');
    return Homework.fromJson(Map<String, dynamic>.from(json as Map));
  }

  /// Hands work in: photos of it (each goes to the school's storage first, then the hand-in names them), a written answer, or both.
  Future<void> submit({
    required String homeworkId,
    required String studentId,
    required String fileName,
    List<String> filePaths = const [],
    String answer = '',
  }) async {
    final fileIds = [
      for (final path in filePaths.take(5)) await _remote.client.upload(kind: 'homework_submission', ownerId: '$homeworkId:$studentId', path: path),
    ];
    await _remote.post('/homework/$homeworkId/submissions', {
      'studentId': studentId,
      'fileName': fileName,
      'fileIds': fileIds,
      'answer': answer,
    });
  }

  Future<void> grade({
    required String homeworkId,
    required String studentId,
    required int? marks,
    required String grade,
    required String feedback,
  }) => _remote.post('/homework/$homeworkId/grades', {
    'studentId': studentId,
    'marks': marks,
    'grade': grade,
    'feedback': feedback,
  });

  /// Sets homework; the photos picked on the phone ([photos], paths) are uploaded first and go with it.
  Future<void> assign(Homework homework, {List<String> photos = const []}) async {
    final fileIds = [for (final path in photos.take(5)) await _remote.client.upload(kind: 'homework_attachment', ownerId: 'new:${homework.teacherId}', path: path)];
    await _remote.post('/homework', {...homework.toJson(), 'fileIds': fileIds});
  }
}

class ExamRepository {
  ExamRepository(this._remote);

  final RemoteDataSource _remote;

  Future<List<Exam>> forClass(String classId) async {
    final json = await _remote.list('/classes/$classId/exams', of: 'exams');
    return [
      for (final item in json)
        Exam.fromJson(Map<String, dynamic>.from(item as Map)),
    ];
  }

  Future<ExamResult?> result({
    required String examId,
    required String studentId,
  }) async {
    final json = await _remote.get('/results/$examId/$studentId');
    return ExamResult.fromJson(Map<String, dynamic>.from(json as Map));
  }

  /// Asks the school to check one subject's marks again (a parent, within the days the school allows); [again]: to mark the paper again.
  Future<void> askRecheck({required String examId, required String studentId, required String subject, String reason = '', bool again = false}) =>
      _remote.post('/results/$examId/$studentId/recheck', {'subject': subject, 'reason': reason, 'kind': again ? 'reevaluate' : 'verify'});

  Future<List<ExamResult>> resultsFor(String studentId) async {
    final json = await _remote.list('/students/$studentId/results', of: 'exams.resultsInApp');
    return [
      for (final item in json)
        ExamResult.fromJson(Map<String, dynamic>.from(item as Map)),
    ];
  }

  /// The years whose result the school has sent out, newest first.
  Future<List<YearResult>> yearsFor(String studentId) async => [
    for (final item in await _remote.list('/results/year', of: 'exams.reportCards', query: {'studentId': studentId}))
      YearResult.fromJson(Map<String, dynamic>.from(item as Map)),
  ];

  /// The marks entered so far and what the subject is marked out of; a subject graded without marks also has its grades
  /// to pick from and the grades given so far. Also the exams open in the subject (one per part it is marked in), the one
  /// these marks are of, and the subjects this teacher may mark here (null: every one).
  Future<
    ({
      Map<String, num> marks,
      Set<String> skips,
      int maxMarks,
      List<String> grades,
      Map<String, String> gradeMarks,
      List<({String id, String name})> exams,
      String? examId,
      List<String>? markable,
    })
  >
  marksDraft(String classId, String subject, {String? examId}) async {
    final json = Map<String, dynamic>.from(
      await _remote.ifOn<dynamic>('exams', const <String, dynamic>{},
          () => _remote.get('/classes/$classId/marks', query: {'subject': subject, 'examId': ?examId})) as Map,
    );
    return (
      marks: {for (final e in (json['marks'] as Map? ?? const {}).entries) e.key as String: e.value as num},
      skips: {for (final id in (json['skips'] as List? ?? const [])) '$id'},
      maxMarks: (json['maxMarks'] as num?)?.toInt() ?? SchoolConfig.defaultMaxMarks,
      grades: [for (final g in (json['grades'] as List? ?? const []) ) '$g'],
      gradeMarks: {for (final e in (json['gradeMarks'] as Map? ?? const {}).entries) e.key as String: '${e.value}'},
      exams: [for (final e in json['exams'] as List? ?? const []) (id: '${(e as Map)['id']}', name: '${e['name']}')],
      examId: json['examId'] as String?,
      markable: (json['markable'] as List?)?.map((s) => '$s').toList(),
    );
  }

  /// A class's ratings beside the marks and each child's remark, for its teacher (exams.reportCards).
  Future<ReportAreas> reportAreas(String classId) async =>
      ReportAreas.fromJson(Map<String, dynamic>.from(await _remote.get('/classes/$classId/report-areas') as Map));

  /// Saves one child's ratings for a term and their remark (area ''); an empty value takes one away.
  Future<ReportAreas> rate(String classId, {required String? termId, required List<({String studentId, String area, String value})> ratings}) async =>
      ReportAreas.fromJson(Map<String, dynamic>.from(await _remote.put('/classes/$classId/report-areas', {
        'termId': termId,
        'ratings': [for (final r in ratings) {'studentId': r.studentId, 'area': r.area, 'value': r.value}],
      }) as Map));

  Future<void> saveMarks({
    required String classId,
    required String subject,
    required Map<String, num> values,
    String? examId,
    Map<String, String> grades = const {},
  }) => _remote.post('/classes/$classId/marks', {
    'subject': subject,
    'examId': ?examId,
    'values': values,
    if (grades.isNotEmpty) 'grades': grades,
  });
}
