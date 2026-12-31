/// A bus driver's day: their routes, each stop's riders, today's trips and the boarding marks (GET /v1/f/driver/day).
class DriverRoute {
  const DriverRoute({
    required this.id,
    required this.name,
    required this.vehicle,
    required this.stops,
    required this.trips,
    required this.marks,
    this.sessions = const [],
    this.papersDue = const [],
  });

  factory DriverRoute.fromJson(Map<String, dynamic> j) => DriverRoute(
    id: j['id'] as String,
    name: j['name'] as String? ?? '',
    vehicle: j['vehicle'] as String? ?? '',
    stops: [for (final s in (j['stops'] as List? ?? const [])) DriverStop.fromJson(Map<String, dynamic>.from(s as Map))],
    trips: [for (final t in (j['trips'] as List? ?? const [])) BusTrip.fromJson(Map<String, dynamic>.from(t as Map))],
    marks: [for (final m in (j['marks'] as List? ?? const [])) TripMark.fromJson(Map<String, dynamic>.from(m as Map))],
    sessions: [for (final s in (j['sessions'] as List? ?? const [])) TripSession.fromJson(Map<String, dynamic>.from(s as Map))],
    papersDue: [
      for (final d in (j['documentsDue'] as List? ?? const []))
        (name: '${(d as Map)['name']}', expiresOn: DateTime.parse('${d['expiresOn']}'), left: (d['left'] as num).toInt()),
    ],
  );

  final String id;
  final String name;
  final String vehicle;
  final List<DriverStop> stops;
  final List<BusTrip> trips;
  final List<TripMark> marks;

  /// The school's trips this route runs (morning, afternoon, late bus…), in the order they run.
  final List<TripSession> sessions;

  /// The papers this person carries for the route (the bus's and their licence, or an attendant's own) that run out soon or have.
  final List<({String name, DateTime expiresOn, int left})> papersDue;

  /// The trip under way now, if one is.
  BusTrip? get running => trips.where((t) => t.endedAt == null).firstOrNull;

  /// The stops as the bus reaches them going that way: home by their drop times, where the school gave every stop one.
  List<DriverStop> stopsGoing(String way) => way == 'from' && stops.every((s) => s.dropTime.isNotEmpty)
      ? ([...stops]..sort((a, b) => a.dropTime.compareTo(b.dropTime)))
      : stops;
}

/// One of the school's trips a day, offered from its time ("HH:MM", the school's clock).
class TripSession {
  const TripSession({required this.key, required this.name, required this.from, this.way = 'to'});

  factory TripSession.fromJson(Map<String, dynamic> j) => TripSession(
    key: j['key'] as String,
    name: j['name'] as String? ?? '',
    from: j['from'] as String? ?? '00:00',
    way: j['way'] as String? ?? 'to',
  );

  final String key;
  final String name;
  final String from;

  /// To school ('to') or home ('from').
  final String way;
}

class DriverStop {
  const DriverStop({required this.id, required this.name, required this.time, required this.riders, this.dropTime = '', this.lat, this.lng});

  factory DriverStop.fromJson(Map<String, dynamic> j) => DriverStop(
    id: j['id'] as String,
    name: j['name'] as String? ?? '',
    time: j['pickup'] as String? ?? j['time'] as String? ?? '',
    dropTime: j['dropTime'] as String? ?? '',
    lat: (j['lat'] as num?)?.toDouble(),
    lng: (j['lng'] as num?)?.toDouble(),
    riders: [for (final r in (j['riders'] is List ? j['riders'] as List : const [])) Rider.fromJson(Map<String, dynamic>.from(r as Map))],
  );

  final String id;
  final String name;
  final String time;
  final String dropTime;
  final List<Rider> riders;

  /// Where it is, once the office has placed it on the map.
  final double? lat;
  final double? lng;

  /// When the bus is here going that way: the pick-up time to school, the drop time home (empty when the school gave none).
  String timeFor(String way) => way == 'from' ? dropTime : time;
}

class Rider {
  const Rider({required this.id, required this.name, required this.className, this.way = 'both', this.calls = const []});

  factory Rider.fromJson(Map<String, dynamic> j) => Rider(
    id: j['id'] as String,
    name: j['name'] as String? ?? '',
    className: j['className'] as String? ?? '',
    way: j['way'] as String? ?? 'both',
    calls: [for (final c in (j['calls'] as List? ?? const [])) (name: '${(c as Map)['name']}', phone: '${c['phone']}')],
  );

  final String id;
  final String name;
  final String className;

  /// Picked up here ('to'), dropped here ('from'), or both.
  final String way;

  /// Whom to call about them: only where the school lets its bus crew see families' numbers.
  final List<({String name, String phone})> calls;

  /// Whether this rider is on a trip that goes [tripWay].
  bool rides(String tripWay) => way == 'both' || way == tripWay;
}

class BusTrip {
  const BusTrip({required this.id, required this.kind, required this.startedAt, this.name = '', this.endedAt, this.lateMinutes = 0});

  factory BusTrip.fromJson(Map<String, dynamic> j) => BusTrip(
    id: j['id'] as String,
    kind: j['kind'] as String? ?? 'morning',
    name: j['name'] as String? ?? '',
    startedAt: DateTime.parse(j['startedAt'] as String),
    endedAt: j['endedAt'] == null ? null : DateTime.parse(j['endedAt'] as String),
    lateMinutes: (j['lateMinutes'] as num?)?.toInt() ?? 0,
  );

  final String id;
  final String kind;
  final String name;
  final DateTime startedAt;
  final DateTime? endedAt;
  final int lateMinutes;
}

/// A child boarded, was dropped, or did not come, on one trip.
class TripMark {
  const TripMark({required this.tripId, required this.studentId, required this.event});

  factory TripMark.fromJson(Map<String, dynamic> j) => TripMark(tripId: j['tripId'] as String, studentId: j['studentId'] as String, event: j['event'] as String);

  final String tripId;
  final String studentId;
  final String event;
}
