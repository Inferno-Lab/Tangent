import 'package:flutter_test/flutter_test.dart';
import 'package:tangent/data/models/school_life.dart';

// The check-in card shows check-out only where the school asks for it (staffAttendance.checkOut) and while it is open.
void main() {
  test('a staff day reads whether check-out works now and whether it needs where the phone is', () {
    final day = MyStaffDay.fromJson({
      'closed': false, 'checkIn': '2026-11-20T02:32:00.000Z', 'checkOut': null, 'canCheckIn': false, 'why': '',
      'canCheckOut': true, 'outWhy': '', 'needsPlace': true, 'needsPlaceOut': true, 'window': {'from': '07:00', 'until': '11:00'},
    });
    expect(day.canCheckOut, isTrue);
    expect(day.needsPlaceOut, isTrue);
    expect(day.opens, '07:00');

    // An older server sends neither: no check-out button, no location asked for it.
    final old = MyStaffDay.fromJson({'closed': false, 'checkIn': '2026-11-20T02:32:00.000Z', 'canCheckIn': false, 'why': ''});
    expect(old.canCheckOut, isFalse);
    expect(old.needsPlaceOut, isFalse);
    expect(old.outWhy, '');
  });
}
