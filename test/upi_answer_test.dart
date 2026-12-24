import 'package:flutter_test/flutter_test.dart';
import 'package:tangent/data/repositories/campus_repository.dart';

void main() {
  test('reads what a UPI app answers, however it spells it', () {
    expect(readUpiAnswer('txnId=AXI1&responseCode=00&Status=SUCCESS&txnRef=ord1&ApprovalRefNo=412345678901'), (answer: UpiAnswer.paid, utr: '412345678901'));
    expect(readUpiAnswer('Status=Success&txnRef=ord1&approvalRefNo=412345678901'), (answer: UpiAnswer.paid, utr: '412345678901'));
    // Paid, but the app gives no number (or not a whole one): the family is asked for it.
    expect(readUpiAnswer('status=success&ApprovalRefNo=null'), (answer: UpiAnswer.paid, utr: ''));
    expect(readUpiAnswer('txnId=undefined&Status=FAILURE&responseCode=ZA'), (answer: UpiAnswer.failed, utr: ''));
    // Still on its way, backed out, or nonsense: never a failure, since money may have moved.
    for (final raw in ['Status=SUBMITTED&ApprovalRefNo=', null, '', 'undefined', '&&=']) {
      expect(readUpiAnswer(raw), (answer: UpiAnswer.unknown, utr: ''), reason: '$raw');
    }
  });
}
