import 'package:tangent/data/datasources/remote_datasource.dart';
import 'package:tangent/data/models/academics.dart';
import 'package:tangent/data/models/student.dart';

/// A student's birthday as the school shows it: the name and the day it is kept this year, never a birth date or an age.
typedef Birthday = ({String studentId, String name, String className, DateTime date, bool today, bool past});

/// One class of a teacher's day: its children, lessons, register, the homework they set it, how many of its marks are in and
/// whether they take its roll call.
typedef TeachClass = ({
  SchoolClass schoolClass,
  List<Student> students,
  List<TimetableDay> timetable,
  Map<String, AttendanceStatus> attendance,
  List<Homework> homework,
  int marks,
  bool rolls,
});

class DirectoryRepository {
  DirectoryRepository(this._remote);

  final RemoteDataSource _remote;

  /// Birthdays today and this week: a teacher's classes, or a family's own children.
  Future<List<Birthday>> birthdays() async => [
    for (final b in await _remote.get('/birthdays') as List)
      if (b case final Map<dynamic, dynamic> m)
        (
          studentId: '${m['studentId']}',
          name: '${m['name']}',
          className: '${m['className'] ?? ''}',
          date: DateTime.parse('${m['date']}'),
          today: m['today'] == true,
          past: m['past'] == true,
        ),
  ];

  /// Puts a new photo in place: a member of staff's or a parent's own ([kind]) at once.
  Future<void> setPhoto(String kind, String userId, String path) => _remote.client.upload(kind: kind, ownerId: userId, path: path);

  /// Sends a new photo of a student, from them or a parent; the office looks at it before the school uses it.
  Future<void> proposePhoto(String studentId, String path) async {
    final id = await _remote.client.upload(kind: 'student_photo', ownerId: 'pending:$studentId', path: path);
    await _remote.post('/students/$studentId/photo', {'fileId': id});
  }

  Future<Student> student(String id) async =>
      Student.fromJson(Map<String, dynamic>.from(await _remote.get('/students/$id') as Map));

  Future<List<Student>> studentsIn(String classId) async => _students(
    await _remote.get('/classes/$classId/students'),
  );

  Future<SchoolClass> schoolClass(String id) async => SchoolClass.fromJson(
    Map<String, dynamic>.from(await _remote.get('/classes/$id') as Map),
  );

  Future<List<SchoolClass>> classesForTeacher(String teacherId) async {
    final json = await _remote.get('/teachers/$teacherId/classes');
    return [
      for (final item in json as List)
        SchoolClass.fromJson(Map<String, dynamic>.from(item as Map)),
    ];
  }

  /// Everything a teacher's Home needs, one answer for all the classes they work with: a class at a time took a call or six for
  /// each, which a teacher of every class waited on in turn.
  Future<List<TeachClass>> teachDay() async => [
    for (final item in (await _remote.get('/teach/day') as List).cast<Map<dynamic, dynamic>>())
      (
        schoolClass: SchoolClass.fromJson(Map<String, dynamic>.from(item['class'] as Map)),
        students: await _students(item['students']),
        timetable: [for (final d in item['timetable'] as List) TimetableDay.fromJson(Map<String, dynamic>.from(d as Map))],
        attendance: {for (final e in (item['attendance'] as Map).entries) '${e.key}': attendanceStatusOf(e.value)},
        homework: [for (final h in item['homework'] as List) Homework.fromJson(Map<String, dynamic>.from(h as Map))],
        marks: (item['marks'] as num).toInt(),
        rolls: item['rolls'] == true,
      ),
  ];

  Future<Teacher> teacher(String id) async =>
      Teacher.fromJson(Map<String, dynamic>.from(await _remote.get('/teachers/$id') as Map));

  Future<Teacher?> teacherOrNull(String id) async => teacher(id);

  /// Display name for any account (parent, student or teacher), or null.
  Future<String?> userName(String userId) async {
    final json = await _remote.get('/users/$userId');
    return (json as Map)['name'] as String?;
  }

  Future<List<Teacher>> teachers() async {
    final json = await _remote.get('/teachers');
    return [
      for (final item in json as List)
        Teacher.fromJson(Map<String, dynamic>.from(item as Map)),
    ];
  }

  Future<SchoolInfo> school() async => SchoolInfo.fromJson(
    Map<String, dynamic>.from(await _remote.get('/school') as Map),
  );

  Future<List<Student>> _students(dynamic json) async => [
    for (final item in json as List)
      Student.fromJson(Map<String, dynamic>.from(item as Map)),
  ];
}
