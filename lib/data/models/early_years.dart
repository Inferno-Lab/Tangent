// A young child's days as the app reads them: the week's topics, the daily report, progress cards, health, daycare, the menu
// and handing children over. Shapes follow the family API (docs/API_CONTRACT.md, Early years).
import 'package:tangent/data/models/school_life.dart' show Named, ShownFile, shownFiles;

DateTime? _time(Object? v) => v is String && v.isNotEmpty ? DateTime.tryParse(v)?.toLocal() : null;
List<Map<String, dynamic>> _list(Object? v) => [for (final x in (v as List? ?? const [])) Map<String, dynamic>.from(x as Map)];
Map<String, String> _words(Object? v) => {for (final e in (v as Map? ?? const {}).entries) '${e.key}': '${e.value ?? ''}'};
List<Named> _named(Object? v) => [for (final x in _list(v)) (key: '${x['key']}', name: '${x['name']}')];
String _s(Object? v) => v == null ? '' : '$v';


/// A label and what was written for it.
typedef Line = ({String name, String value});
List<Line> _lines(Object? v, [String name = 'name', String value = 'value']) => [for (final x in _list(v)) (name: _s(x[name]), value: _s(x[value]))];

// ── The syllabus ─────────────────────────────────────────────────────────────

class Topic {
  Topic.fromJson(Map<String, dynamic> j)
    : id = _s(j['id']), classId = _s(j['classId']), className = _s(j['className']), subject = _s(j['subjectName'] ?? j['subject']), unit = _s(j['unit']),
      title = _s(j['title']), detail = _s(j['detail']), state = _s(j['state']), stateName = _s(j['stateName']), late = j['late'] == true,
      done = j['done'] == true || j['means'] == 'done', note = _s(j['note']), files = shownFiles(j['files']);

  final String id, classId, className, subject, unit, title, detail, state, stateName, note;
  final bool late, done;
  final List<ShownFile> files;
}

/// The week's topics: a teacher's with the states they can be in, a family's with none.
class TopicWeek {
  TopicWeek.fromJson(Map<String, dynamic> j) : from = _s(j['from']), to = _s(j['to']), states = _named(j['states']), topics = _list(j['topics']).map(Topic.fromJson).toList();

  final String from, to;
  final List<Named> states;
  final List<Topic> topics;
}

// ── The daily report ─────────────────────────────────────────────────────────

/// One thing the report asks: a choice, a tick, a number, a time or words.
class DailyItem {
  DailyItem.fromJson(Map<String, dynamic> j)
    : key = _s(j['key']), name = _s(j['name']), kind = _s(j['kind']), choices = [for (final c in _list(j['choices'])) (key: _s(c['value']), name: _s(c['label']))];

  final String key, name, kind;
  final List<Named> choices;
}

class DailyChild {
  DailyChild.fromJson(Map<String, dynamic> j)
    : id = _s(j['studentId']), name = _s(j['name']), present = j['present'] as bool?, values = _words(j['values']), note = _s(j['note']), files = shownFiles(j['files']),
      alerts = [for (final a in (j['alerts'] as List? ?? const [])) '$a'], sentAt = _time(j['sentAt']);

  final String id, name, note;
  final bool? present;
  final Map<String, String> values;
  final List<ShownFile> files;
  final List<String> alerts;
  final DateTime? sentAt;

  bool get filled => values.values.any((v) => v.isNotEmpty) || note.isNotEmpty || files.isNotEmpty;
}

class DailyPage {
  DailyPage.fromJson(Map<String, dynamic> j) : items = _list(j['items']).map(DailyItem.fromJson).toList(), children = _list(j['students']).map(DailyChild.fromJson).toList(), sendAt = j['sendAt'] as String?;

  final List<DailyItem> items;
  final List<DailyChild> children;

  /// Goes out by itself at this time; null when the teacher sends it.
  final String? sendAt;
}

class DailyDay {
  DailyDay.fromJson(Map<String, dynamic> j) : date = _s(j['date']), by = _s(j['by']), lines = _lines(j['items']), note = _s(j['note']), files = shownFiles(j['files']);

  final String date, by, note;
  final List<Line> lines;
  final List<ShownFile> files;
}

// ── Progress ─────────────────────────────────────────────────────────────────

typedef Skill = ({String key, String name, String group});
typedef Level = ({String key, String name, String picture});
List<Level> _levels(Object? v) => [for (final l in _list(v)) (key: _s(l['key']), name: _s(l['name']), picture: _s(l['picture']))];

class ProgressChild {
  ProgressChild.fromJson(Map<String, dynamic> j)
    : id = _s(j['studentId']), name = _s(j['name']), ratings = _words(j['ratings']), remark = _s(j['remark']), own = _words(j['child']), notes = (j['observations'] as num? ?? 0).toInt(), sentAt = _time(j['sentAt']);

  final String id, name, remark;
  final Map<String, String> ratings, own;
  final int notes;
  final DateTime? sentAt;
}

class ProgressPage {
  ProgressPage.fromJson(Map<String, dynamic> j)
    : terms = [for (final t in _list(j['terms'])) (key: _s(t['id']), name: _s(t['name']))], termId = _s(j['termId']),
      skills = [for (final s in _list(j['skills'])) (key: _s(s['key']), name: _s(s['name']), group: _s(s['group']))], levels = _levels(j['levels']), asks = _named(j['childAsks']),
      children = _list(j['students']).map(ProgressChild.fromJson).toList();

  final List<Named> terms, asks;
  final String termId;
  final List<Skill> skills;
  final List<Level> levels;
  final List<ProgressChild> children;
}

/// What a teacher saw a child do, on a day.
class Observation {
  Observation.fromJson(Map<String, dynamic> j) : on = _s(j['on']), child = _s(j['studentName']), skill = _s(j['skillName'] ?? j['skill']), text = _s(j['text']), files = shownFiles(j['files']), by = _s(j['by']);

  final String on, child, skill, text, by;
  final List<ShownFile> files;
}

class ProgressCard {
  ProgressCard.fromJson(Map<String, dynamic> j)
    : term = _s(j['term']), termId = _s(j['termId']), year = _s(j['year']), remark = _s(j['remark']), levels = _levels(j['levels']),
      groups = [
        for (final g in _list(j['groups']))
          (name: _s(g['name']), skills: [for (final s in _list(g['skills'])) (name: _s(s['name']), level: _s(s['level']), picture: _s(s['picture']))]),
      ],
      child = _lines(j['child'], 'ask', 'answer'), measures = _lines(j['measures']), notes = _list(j['observations']).map(Observation.fromJson).toList(),
      parent = [for (final p in _list(j['parent'])) (key: _s(p['key']), ask: _s(p['ask']), answer: _s(p['answer']))],
      attendance = switch (j['attendance']) { {'present': final num p, 'days': final num d} => (present: p.toInt(), days: d.toInt()), _ => null };

  final String term, termId, year, remark;
  final List<Level> levels;
  final List<({String name, List<({String name, String level, String picture})> skills})> groups;
  final List<Line> child, measures;
  final List<Observation> notes;
  final List<({String key, String ask, String answer})> parent;
  final ({int present, int days})? attendance;
}

// ── Health ───────────────────────────────────────────────────────────────────

class HealthNote {
  HealthNote.fromJson(Map<String, dynamic> j) : child = _s(j['studentName'] ?? j['name']), kind = _s(j['kindName']), alert = j['alert'] == true, text = _s(j['text']), action = _s(j['action']), by = _s(j['by']);

  final String child, kind, text, action, by;
  final bool alert;
}

class Medicine {
  Medicine.fromJson(Map<String, dynamic> j)
    : id = _s(j['id']), child = _s(j['studentName']), name = _s(j['name']), dose = _s(j['dose']), times = [for (final t in (j['times'] as List? ?? const [])) '$t'], from = _s(j['from']), to = _s(j['to']),
      reason = _s(j['reason']), status = _s(j['status']), note = _s(j['note']), today = [for (final d in _list(j['today'])) (time: _s(d['time']), givenAt: _time(d['givenAt']), by: _s(d['by']))];

  final String id, child, name, dose, from, to, reason, note;
  final List<String> times;

  /// `asked` the school has not answered, `waiting` the family has not agreed, `agreed`, `declined` or `stopped`.
  final String status;
  final List<({String time, DateTime? givenAt, String by})> today;
}

class Accident {
  Accident.fromJson(Map<String, dynamic> j)
    : id = _s(j['id']), child = _s(j['studentName']), at = _time(j['at']), place = _s(j['place']), what = _s(j['what']), done = _s(j['done']), by = _s(j['by']), files = shownFiles(j['files']), read = j['readAt'] != null;

  final String id, child, place, what, done, by;
  final DateTime? at;
  final List<ShownFile> files;
  final bool read;
}

class ClassHealth {
  ClassHealth.fromJson(Map<String, dynamic> j)
    : canWrite = j['canWrite'] == true, notes = _list(j['notes']).map(HealthNote.fromJson).toList(), medicine = _list(j['medicine']).map(Medicine.fromJson).toList(),
      accidents = _list(j['accidents']).map(Accident.fromJson).toList();

  final bool canWrite;
  final List<HealthNote> notes;
  final List<Medicine> medicine;
  final List<Accident> accidents;
}

class ChildHealth extends ClassHealth {
  ChildHealth.fromJson(super.j)
    : parts = {for (final p in (j['parts'] as List? ?? const [])) '$p'}, canAsk = j['canAsk'] == true, kinds = _named(j['kinds']),
      checkups = [for (final c in _list(j['checkups'])) (on: _s(c['on']), lines: _lines(c['items']), note: _s(c['note']))], super.fromJson();

  /// What the school shows families: notes, medicine, accidents, checkups.
  final Set<String> parts;
  final bool canAsk;
  final List<Named> kinds;
  final List<({String on, List<Line> lines, String note})> checkups;

  bool get isEmpty => notes.isEmpty && medicine.isEmpty && accidents.isEmpty && checkups.isEmpty;
}

// ── Daycare, the menu and handing over ───────────────────────────────────────

class DaycareChild {
  DaycareChild.fromJson(Map<String, dynamic> j)
    : id = _s(j['studentId']), name = _s(j['studentName']), className = _s(j['className']), plan = _s(j['planName']), from = _s(j['from']), to = _s(j['to']), inAt = _s(j['in']), outAt = _s(j['out']);

  final String id, name, className, plan, from, to, inAt, outAt;
}

class DaycareBooking {
  DaycareBooking.fromJson(Map<String, dynamic> j)
    : id = _s(j['id']), plan = _s(j['planName']), from = _s(j['from']), to = j['to'] as String?, days = [for (final d in (j['days'] as List? ?? const [])) '$d'], note = _s(j['note']), status = _s(j['status']);

  final String id, plan, from, note;
  final String? to;
  final List<String> days;

  /// `asked`, `on`, `declined` or `ended`.
  final String status;
}

typedef DaycarePlan = ({String key, String name, String from, String to, String by, num price});

class ChildDaycare {
  ChildDaycare.fromJson(Map<String, dynamic> j)
    : plans = [for (final p in _list(j['plans'])) (key: _s(p['key']), name: _s(p['name']), from: _s(p['from']), to: _s(p['to']), by: _s(p['by']), price: p['price'] as num? ?? 0)], canAsk = j['canAsk'] == true,
      bookings = _list(j['bookings']).map(DaycareBooking.fromJson).toList(),
      days = [for (final d in _list(j['days'])) (date: _s(d['date']), inAt: _s(d['in']), outAt: _s(d['out']), late: d['lateCharge'] as num? ?? 0)];

  final List<DaycarePlan> plans;
  final bool canAsk;
  final List<DaycareBooking> bookings;
  final List<({String date, String inAt, String outAt, num late})> days;
}

class MenuWeek {
  MenuWeek.fromJson(Map<String, dynamic> j) : meals = _named(j['meals']), days = [for (final d in _list(j['days'])) (date: _s(d['date']), open: d['open'] == true, meals: _words(d['meals']))];

  final List<Named> meals;
  final List<({String date, bool open, Map<String, String> meals})> days;

  /// What is served on a day, in the school's order of meals.
  List<Line> on(String date) => [
    for (final d in days.where((d) => d.date == date))
      for (final m in meals)
        if ((d.meals[m.key] ?? '').isNotEmpty) (name: m.name, value: d.meals[m.key]!),
  ];
}

typedef Collector = ({String id, String name, String relation, String photo});

class HandoverChild {
  HandoverChild.fromJson(Map<String, dynamic> j)
    : id = _s(j['studentId']), name = _s(j['name']), photo = _s(j['photoUrl']), collectedBy = _s((j['collected'] as Map?)?['name']), collectedAt = _time((j['collected'] as Map?)?['at']),
      people = [for (final p in _list(j['people'])) (id: _s(p['id']), name: _s(p['name']), relation: _s(p['relation']), photo: _s(p['photoUrl']))];

  final String id, name, photo, collectedBy;
  final DateTime? collectedAt;
  final List<Collector> people;

  bool get gone => collectedAt != null;
}

class HandoverClass {
  HandoverClass.fromJson(Map<String, dynamic> j)
    : id = _s(j['classId']), name = _s(j['className']), needCode = j['needCode'] == true, namedOnly = j['namedOnly'] == true, children = _list(j['students']).map(HandoverChild.fromJson).toList();

  final String id, name;

  /// The family's code of the day is asked for; only someone the family named may collect.
  final bool needCode, namedOnly;
  final List<HandoverChild> children;
}
