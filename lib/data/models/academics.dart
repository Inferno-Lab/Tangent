import 'package:get/get_utils/get_utils.dart';
import 'package:json_annotation/json_annotation.dart';

part 'academics.g.dart';

enum AttendanceStatus {
  @JsonValue('present')
  present,
  @JsonValue('absent')
  absent,
  @JsonValue('late')
  lateArrival,
  @JsonValue('holiday')
  holiday,
}

/// What a day's mark means, from the server's meaning: a half day counts as attended and authorised leave as away, as the
/// school's figures count them; anything new reads as not there rather than failing to load.
AttendanceStatus attendanceStatusOf(Object? v) => switch (v) {
  'present' || 'half_day' => AttendanceStatus.present,
  'late' => AttendanceStatus.lateArrival,
  'holiday' => AttendanceStatus.holiday,
  _ => AttendanceStatus.absent,
};

enum PeriodKind {
  @JsonValue('class')
  klass,
  @JsonValue('break')
  breakTime,
  @JsonValue('recess')
  recess,
}

enum HomeworkStatus {
  @JsonValue('pending')
  pending,
  @JsonValue('submitted')
  submitted,
  @JsonValue('graded')
  graded,

  /// The teacher sent it back to be done again, with a note.
  @JsonValue('returned')
  returned,
}

extension HomeworkToDo on HomeworkStatus {
  /// Still to be done: never handed in, or sent back to be done again.
  bool get toDo => this == HomeworkStatus.pending || this == HomeworkStatus.returned;

  /// The tab it shows under (a returned one is to do again).
  HomeworkStatus get shown => this == HomeworkStatus.returned ? HomeworkStatus.pending : this;
}

enum ExamStatus {
  @JsonValue('upcoming')
  upcoming,
  @JsonValue('completed')
  completed,
}

@JsonSerializable()
class AttendanceDay {
  const AttendanceDay({
    required this.studentId,
    required this.date,
    required this.status,
    this.label,
  });

  factory AttendanceDay.fromJson(Map<String, dynamic> json) =>
      _$AttendanceDayFromJson(json);

  final String studentId;
  final DateTime date;
  @JsonKey(fromJson: attendanceStatusOf)
  final AttendanceStatus status;

  /// The school's own name for the mark ("Half day", "Medical"), when it has one.
  final String? label;

  Map<String, dynamic> toJson() => _$AttendanceDayToJson(this);
}

@JsonSerializable()
class PeriodSlot {
  const PeriodSlot({
    required this.id,
    required this.subject,
    required this.start,
    required this.end,
    required this.room,
    required this.kind,
    this.teacherId,
    this.covering = false,
  });

  factory PeriodSlot.fromJson(Map<String, dynamic> json) =>
      _$PeriodSlotFromJson(json);

  final String id;
  final String subject;
  final String? teacherId;
  final String start;
  final String end;
  final String room;
  final PeriodKind kind;

  /// Today's lesson taken by someone other than its usual teacher (a cover arranged for the day).
  @JsonKey(defaultValue: false)
  final bool covering;

  Map<String, dynamic> toJson() => _$PeriodSlotToJson(this);
}

@JsonSerializable()
class TimetableDay {
  const TimetableDay({
    required this.classId,
    required this.day,
    required this.periods,
  });

  factory TimetableDay.fromJson(Map<String, dynamic> json) =>
      _$TimetableDayFromJson(json);

  final String classId;
  final String day;
  final List<PeriodSlot> periods;

  Map<String, dynamic> toJson() => _$TimetableDayToJson(this);
}

@JsonSerializable()
class HomeworkSubmission {
  const HomeworkSubmission({
    required this.studentId,
    required this.status,
    this.submittedAt,
    this.fileName,
    this.marks,
    this.grade,
    this.feedback,
    this.returnNote,
    this.answer,
  });

  factory HomeworkSubmission.fromJson(Map<String, dynamic> json) =>
      _$HomeworkSubmissionFromJson(json);

  final String studentId;
  final HomeworkStatus status;
  final DateTime? submittedAt;
  final String? fileName;
  final int? marks;
  final String? grade;
  final String? feedback;

  /// Why the teacher sent it back, when the status is returned.
  final String? returnNote;

  /// What was written in the app, when the work was handed in as a written answer.
  final String? answer;

  HomeworkSubmission copyWith({
    HomeworkStatus? status,
    DateTime? submittedAt,
    String? fileName,
    int? marks,
    String? grade,
    String? feedback,
  }) {
    return HomeworkSubmission(
      studentId: studentId,
      status: status ?? this.status,
      submittedAt: submittedAt ?? this.submittedAt,
      fileName: fileName ?? this.fileName,
      marks: marks ?? this.marks,
      grade: grade ?? this.grade,
      feedback: feedback ?? this.feedback,
      returnNote: status == HomeworkStatus.submitted ? null : returnNote,
      answer: answer,
    );
  }

  Map<String, dynamic> toJson() => _$HomeworkSubmissionToJson(this);
}

@JsonSerializable()
class Homework {
  const Homework({
    required this.id,
    required this.classId,
    required this.subject,
    required this.title,
    required this.description,
    required this.assignedOn,
    required this.dueOn,
    required this.teacherId,
    required this.maxMarks,
    required this.attachments,
    this.files = const [],
    required this.submissions,
    this.graded = true,
    this.breakName,
  });

  factory Homework.fromJson(Map<String, dynamic> json) => _$HomeworkFromJson(json);

  final String id;
  final String classId;
  final String subject;
  final String title;
  final String description;
  final DateTime assignedOn;
  final DateTime dueOn;
  final String teacherId;
  final int maxMarks;

  /// false: checked when handed in, with no marks ("graded" then means checked).
  @JsonKey(defaultValue: true)
  final bool graded;

  /// The holiday it was set for, when it is holiday homework (the school's own name for the break).
  final String? breakName;
  final List<String> attachments;

  /// The attached files with their ids (to open them); empty in sample data, which has names only.
  @JsonKey(defaultValue: <Map<String, dynamic>>[])
  final List<Map<String, dynamic>> files;

  /// The id of the attached file called [name], when the school's server sent it.
  String? fileId(String name) => files.where((f) => f['name'] == name).map((f) => '${f['id']}').firstOrNull;
  final List<HomeworkSubmission> submissions;

  HomeworkSubmission? forStudent(String studentId) {
    for (final submission in submissions) {
      if (submission.studentId == studentId) return submission;
    }
    return null;
  }

  Homework copyWith({List<HomeworkSubmission>? submissions}) => Homework(
    id: id,
    classId: classId,
    subject: subject,
    title: title,
    description: description,
    assignedOn: assignedOn,
    dueOn: dueOn,
    teacherId: teacherId,
    maxMarks: maxMarks,
    graded: graded,
    breakName: breakName,
    attachments: attachments,
    files: files,
    submissions: submissions ?? this.submissions,
  );

  Map<String, dynamic> toJson() => _$HomeworkToJson(this);
}

@JsonSerializable()
class Exam {
  const Exam({
    required this.id,
    required this.name,
    required this.classId,
    required this.startDate,
    required this.endDate,
    required this.status,
    required this.subjects,
    this.papers = const [],
  });

  factory Exam.fromJson(Map<String, dynamic> json) => _$ExamFromJson(json);

  final String id;
  final String name;
  final String classId;
  final DateTime startDate;
  final DateTime endDate;
  final ExamStatus status;
  final List<String> subjects;

  /// Each paper's day, time and room, as the school set them.
  @JsonKey(defaultValue: <ExamPaper>[])
  final List<ExamPaper> papers;

  Map<String, dynamic> toJson() => _$ExamToJson(this);
}

@JsonSerializable()
class ExamPaper {
  const ExamPaper({required this.subject, this.date, this.subjectName = '', this.startsAt = '', this.endsAt = '', this.room = '', this.maxMarks = 0});

  factory ExamPaper.fromJson(Map<String, dynamic> json) => _$ExamPaperFromJson(json);

  final String subject;
  @JsonKey(defaultValue: '')
  final String subjectName;

  /// Null while the school has not set the paper's day.
  final DateTime? date;
  @JsonKey(defaultValue: '')
  final String startsAt;
  @JsonKey(defaultValue: '')
  final String endsAt;
  @JsonKey(defaultValue: '')
  final String room;
  @JsonKey(defaultValue: 0)
  final int maxMarks;

  /// "10:00–12:30", as much of it as the school set.
  String get hours => [startsAt, endsAt].where((t) => t.isNotEmpty).join('–');

  Map<String, dynamic> toJson() => _$ExamPaperToJson(this);
}

@JsonSerializable()
class SubjectMark {
  const SubjectMark({
    required this.subject,
    required this.marks,
    required this.maxMarks,
    required this.grade,
    this.absent = false,
    this.recheck = '',
    this.reevaluation = '',
  });

  factory SubjectMark.fromJson(Map<String, dynamic> json) =>
      _$SubjectMarkFromJson(json);

  final String subject;

  /// Null where the student was absent, or the subject is graded without marks.
  final num? marks;
  final int maxMarks;
  final String grade;
  final bool absent;

  /// Where a recheck the family asked for stands: '' (none), pending, approved, done or rejected.
  @JsonKey(defaultValue: '')
  final String recheck;

  /// Where a re-evaluation (the paper marked again) stands, the same way.
  @JsonKey(defaultValue: '')
  final String reevaluation;

  /// What a family reads: the marks, "Absent", or the grade of a subject that has no marks.
  String get shown => marks != null ? '$marks/$maxMarks' : absent ? 'results.absent'.tr : grade;

  Map<String, dynamic> toJson() => _$SubjectMarkToJson(this);
}

@JsonSerializable()
class TrendPoint {
  const TrendPoint({required this.label, required this.percent});

  factory TrendPoint.fromJson(Map<String, dynamic> json) =>
      _$TrendPointFromJson(json);

  final String label;
  final double percent;

  Map<String, dynamic> toJson() => _$TrendPointToJson(this);
}

@JsonSerializable()
class ExamResult {
  const ExamResult({
    required this.id,
    required this.examId,
    required this.studentId,
    required this.overallPercent,
    required this.grade,
    required this.rank,
    required this.totalStudents,
    required this.subjects,
    required this.trend,
    this.recheckUntil,
    this.recheckFee = 0,
    this.reevaluation = false,
    this.reevaluationFee = 0,
  });

  factory ExamResult.fromJson(Map<String, dynamic> json) =>
      _$ExamResultFromJson(json);

  final String id;
  final String examId;
  final String studentId;
  final double overallPercent;
  final String grade;
  final int rank;
  final int totalStudents;
  final List<SubjectMark> subjects;
  final List<TrendPoint> trend;

  /// The last day a family may ask for a subject to be rechecked (yyyy-MM-dd); null when the school does not offer it now.
  final String? recheckUntil;

  /// What each recheck costs, in the school's currency (0: free).
  @JsonKey(defaultValue: 0)
  final num recheckFee;

  /// Whether the school also marks a paper again on request, in the same days, and what that costs.
  @JsonKey(defaultValue: false)
  final bool reevaluation;
  @JsonKey(defaultValue: 0)
  final num reevaluationFee;

  Map<String, dynamic> toJson() => _$ExamResultToJson(this);
}

/// A whole year's result as the school sent it: every subject, the whole, what the report rates beside the marks and what follows.
class YearResult {
  const YearResult({
    required this.yearId,
    required this.year,
    required this.pct,
    required this.grade,
    required this.gpa,
    required this.outcome,
    required this.passed,
    required this.attended,
    required this.remark,
    required this.subjects,
    required this.areas,
  });

  factory YearResult.fromJson(Map<String, dynamic> j) {
    final rated = j['areas'] as Map? ?? const {};
    final terms = j['terms'] as List? ?? const [];
    final byTerm = j['termPcts'] as Map? ?? const {};
    // Under a subject: its parts where it has more than one, then where it stood each term.
    String detail(Map<dynamic, dynamic> s) => [
      if ((s['parts'] as List? ?? const []).length > 1)
        for (final p in s['parts'] as List) '${(p as Map)['name']} ${p['got'] ?? '–'} / ${p['max']}',
      if (terms.length > 1)
        for (final t in terms)
          if (((byTerm['${(t as Map)['id']}'] as Map?)?['subjects'] as Map?)?['${s['subjectId']}'] case final num v) '${t['name']} $v%',
    ].join(' · ');
    return YearResult(
      yearId: j['yearId'] as String,
      year: j['year'] as String? ?? '',
      pct: j['pct'] as num?,
      grade: j['grade'] as String? ?? '',
      gpa: j['gpa'] as num?,
      outcome: j['outcomeName'] as String? ?? '',
      passed: j['outcome'] == 'passed' || j['outcome'] == 'grace',
      attended: j['attendancePct'] as num?,
      remark: j['remark'] as String? ?? '',
      subjects: [
        for (final s in j['subjects'] as List? ?? const [])
          (
            name: '${(s as Map)['name']}',
            got: s['total'] == null ? null : (s['total'] as num) + (s['grace'] as num? ?? 0),
            max: s['max'] as num? ?? 0,
            grade: '${s['grade'] ?? ''}',
            passed: s['pass'] == true,
            detail: detail(s),
          ),
      ],
      areas: [
        for (final a in j['areaList'] as List? ?? const [])
          for (final (id, term) in terms.isEmpty ? [('', '')] : [for (final t in terms) ('${(t as Map)['id']}', '${t['name']}')])
            if ((rated[id] as Map?)?[(a as Map)['key']] case final String value) (name: '${a['name']}', term: term, value: value),
      ],
    );
  }

  final String yearId;
  final String year;
  final num? pct;
  final String grade;
  final num? gpa;

  /// What follows, in the reader's words: passed, to retake, to repeat.
  final String outcome;
  final bool passed;
  final num? attended;
  final String remark;
  final List<({String name, num? got, num max, String grade, bool passed, String detail})> subjects;
  final List<({String name, String term, String value})> areas;
}

/// A student's attendance this year by term, against the minimum to sit the finals, and the family's request to excuse it.
class AttendanceStanding {
  const AttendanceStanding({
    required this.terms,
    required this.workingDays,
    required this.present,
    required this.pct,
    required this.minPct,
    required this.short,
    required this.excused,
    required this.request,
    required this.note,
    required this.canAsk,
  });

  factory AttendanceStanding.fromJson(Map<String, dynamic> json) {
    final r = json['request'] as Map?;
    return AttendanceStanding(
      terms: [
        for (final t in (json['terms'] as List? ?? const []).cast<Map<dynamic, dynamic>>())
          (name: '${t['name']}', present: (t['present'] as num?)?.toInt() ?? 0, workingDays: (t['workingDays'] as num?)?.toInt() ?? 0),
      ],
      workingDays: (json['workingDays'] as num?)?.toInt() ?? 0,
      present: (json['present'] as num?)?.toInt() ?? 0,
      pct: json['pct'] as num?,
      minPct: json['minPct'] as num? ?? 0,
      short: json['short'] == true,
      excused: json['excused'] == true,
      request: r == null ? '' : '${r['status']}',
      note: r == null ? '' : '${r['note'] ?? ''}',
      canAsk: json['canAsk'] == true,
    );
  }

  final List<({String name, int present, int workingDays})> terms;
  final int workingDays;
  final int present;
  final num? pct;

  /// The % the school asks to sit the finals; 0: none.
  final num minPct;
  final bool short;
  final bool excused;

  /// Where the family's request stands: '' (none), pending, approved or rejected, with the school's reason when declined.
  final String request;
  final String note;
  final bool canAsk;
}

/// A class's report-card ratings beside the marks, as its teacher keeps them: the terms, the areas the school rates (each with
/// its scale, or none for a sentence), and every child's ratings by term and their remark for the year.
class ReportAreas {
  const ReportAreas({required this.className, required this.terms, required this.areas, required this.released, required this.students});

  factory ReportAreas.fromJson(Map<String, dynamic> j) => ReportAreas(
    className: j['className'] as String? ?? '',
    terms: [for (final t in j['terms'] as List? ?? const []) (id: '${(t as Map)['id']}', name: '${t['name']}')],
    areas: [
      for (final a in j['areas'] as List? ?? const [])
        (key: '${(a as Map)['key']}', name: '${a['name']}', group: '${a['group'] ?? ''}', scale: [for (final v in a['scale'] as List? ?? const []) '$v']),
    ],
    released: j['releasedAt'] != null,
    students: [
      for (final s in j['students'] as List? ?? const [])
        ReportAreasStudent(
          id: '${(s as Map)['studentId']}',
          name: '${s['name']}',
          rollNo: '${s['rollNo'] ?? ''}',
          remark: '${s['remark'] ?? ''}',
          ratings: {
            for (final e in (s['areas'] as Map? ?? const {}).entries)
              '${e.key}': {for (final r in (e.value as Map).entries) '${r.key}': '${r.value}'},
          },
        ),
    ],
  );

  final String className;
  final List<({String id, String name})> terms;
  final List<({String key, String name, String group, List<String> scale})> areas;

  /// The year's results are out to families: nothing changes until the office takes them back.
  final bool released;
  final List<ReportAreasStudent> students;
}

class ReportAreasStudent {
  const ReportAreasStudent({required this.id, required this.name, required this.rollNo, required this.remark, required this.ratings});

  final String id;
  final String name;
  final String rollNo;
  final String remark;

  /// What each area was rated, by term id ('' where the school has no terms) and area key.
  final Map<String, Map<String, String>> ratings;
}
