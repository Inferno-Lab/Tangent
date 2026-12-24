import { localizedLabels, tx } from './i18n.js';

/** A school's activity log in words: every action its server writes (audit-words.test.ts fails on one that is missing). */
export const SCHOOL_AUDIT_WORDS: Record<string, string> = localizedLabels({
  'account.email': 'Changed their email', 'account.phone': 'Changed their phone number',
  'admission.applied': 'Took in an admission form', 'admission.changed': 'Changed an enquiry', 'admission.enquiry': 'Added an enquiry',
  'admission.enrolled': 'Enrolled a new student', 'admission.moved': 'Moved an enquiry to another stage', 'admission.drawn': 'Drew lots for a grade’s applications', 'admission.fee_paid': 'An application fee was paid online', 'staff.service_added': 'Added to a service book', 'payroll.pay_set': 'Set a member of staff’s pay', 'payroll.run_made': 'Worked out a month’s pay', 'payroll.run_sent': 'Sent a month’s pay to be approved', 'payroll.run_approved': 'Approved a month’s pay', 'payroll.run_paid': 'Paid a month’s pay', 'payroll.run_removed': 'Removed a month’s pay before it was approved', 'staff.service_changed': 'Changed a service book line', 'staff.service_removed': 'Removed a service book line', 'admission.slot': 'Set a time for a test or interaction', 'admission.slot_removed': 'Removed a time for a test or interaction',
  'approval.approve': 'Approved a request', 'approval.reject': 'Turned down a request', 'approval.step': 'Approved one step of a request', 'approval.undo': 'Took back a decision',
  'attendance.marked': 'Marked attendance', 'attendance.condonation_asked': 'Asked the school to excuse low attendance', 'attendance.period': 'Marked a period’s attendance', 'attendance.reminded': 'Reminded teachers to mark attendance',
  'auth.authenticator_added': 'Added an authenticator', 'auth.password_reset': 'Reset their password', 'auth.refresh_replayed': 'A stolen sign-in was stopped', 'auth.signed_in': 'Signed in',
  'option.chosen': 'Chose options for students',
  'certificate.cancelled': 'Cancelled a certificate request', 'certificate.requested': 'Asked for a certificate', 'certificate.revoked': 'Cancelled an issued certificate',
  'contact.revealed': 'Looked at a family’s contact details',
  'diary.removed': 'Removed a diary entry', 'diary.written': 'Wrote in the diary',
  'event.removed': 'Removed an event', 'event.saved': 'Saved an event',
  'result.rated': 'Rated areas beside the marks', 'result.waived': 'Let a student sit the finals with low attendance', 'result.released': 'Sent the year’s results to families', 'result.cardsMade': 'Made report cards for many classes', 'result.takenBack': 'Took the year’s results back',
  'exam.changed': 'Changed an exam', 'exam.created': 'Added an exam', 'exam.marked': 'Entered exam marks', 'exam.published': 'Published exam results', 'exam.remarks': 'Wrote report card remarks',
  'exam.removed': 'Removed an exam', 'exam.reopened': 'Opened exam marks again', 'exam.sent_to_check': 'Sent exam results to be checked', 'exam.recheck_asked': 'Asked for a recheck',
  'family.invited': 'Invited families to the app', 'family.reminded': 'Reminded families about the app',
  'fee.assigned': 'Billed a fee', 'fee.cancel_asked': 'Asked to cancel an invoice', 'fee.concession_given': 'Gave a concession', 'fee.concession_taken': 'Took back a concession', 'fee.reminded': 'Sent fee reminders', 'fee.waiver_asked': 'Asked for a fee waiver',
  'fees.heads': 'Changed the fee types', 'fees.lateFines': 'Added late fines',
  'files.sent': 'Sent files to Tangent',
  'form.removed': 'Removed a form', 'form.saved': 'Saved a form',
  'gallery.album.deleted': 'Deleted an album', 'gallery.album.hidden': 'Hid an album', 'gallery.album.published': 'Shared an album', 'gallery.album.saved': 'Saved an album',
  'gallery.photo.removed': 'Removed a photo', 'gallery.photo.reported': 'Reported a photo', 'gallery.photo.tagged': 'Tagged students in a photo', 'gallery.report.kept': 'Kept a reported photo',
  'gatePass.agreed': 'Agreed to a gate pass', 'gatePass.asked': 'Asked for a gate pass', 'gatePass.cancelled': 'Cancelled a gate pass', 'gatePass.out': 'Let a student out at the gate', 'gatePass.refused': 'Said no to a gate pass',
  'homework.changed': 'Changed homework', 'homework.drafted': 'Saved homework as a draft', 'homework.marked': 'Marked homework', 'homework.removed': 'Removed homework',
  'homework.returned': 'Sent homework back to a student', 'homework.set': 'Gave homework',
  'idCards.printed': 'Printed ID cards',
  'library.book.deleted': 'Deleted a book', 'library.book.saved': 'Saved a book', 'library.damaged': 'Took back a damaged book', 'library.issued': 'Lent a book',
  'library.lost': 'Marked a book as lost', 'library.copy': 'Changed a copy of a book', 'library.renewed': 'Renewed a book', 'library.returned': 'Took back a book',
  'meeting.booked': 'Booked a meeting time', 'meeting.register': 'Marked who came to a meeting', 'event.results': 'Kept who took part in an event', 'meeting.cancelled': 'Cancelled a meeting time', 'meeting.created': 'Set up parent-teacher meetings', 'meeting.removed': 'Removed parent-teacher meetings', 'meeting.saved': 'Changed parent-teacher meetings',
  'message.handed': 'Handed a conversation to a colleague', 'message.sent': 'Sent a message', 'message.started': 'Started a conversation',
  'notice.deleted': 'Deleted a notice', 'notice.draft': 'Saved a notice as a draft', 'notice.edited': 'Changed a notice', 'notice.edited_for_approval': 'Changed a notice and sent it for approval',
  'notice.pending': 'Sent a notice for approval', 'notice.published': 'Sent out a notice', 'notice.reminded': 'Reminded families about a notice', 'notice.scheduled': 'Scheduled a notice',
  'payment.recorded': 'Recorded a payment', 'cheque.cleared': 'Marked a cheque cleared', 'cheque.bounced': 'Marked a cheque bounced', 'fees.creditPaidBack': 'Paid credit back', 'photos.import': 'Added student photos',
  'pickup.named': 'Named someone who may collect a child', 'pickup.recorded': 'Recorded a pick-up', 'pickup.removed': 'Removed someone who may collect a child',
  'privacy.consent.withdrawn': 'Took back their privacy consent', 'privacy.consented': 'Agreed to the privacy notice', 'privacy.declined': 'Turned down a data request', 'privacy.done': 'Finished a data request',
  'privacy.exported': 'Downloaded a person’s data', 'privacy.request': 'Added a data request',
  'receipt.cancel_asked': 'Asked to cancel a receipt', 'reconciliation.resolved': 'Settled an online payment', 'upi.received': 'Found a family’s payment in the bank', 'upi.not_received': 'Did not find a family’s payment in the bank',
  'refund.rejected': 'Turned down a refund', 'refund.requested': 'Asked for a refund', 'refund.sent': 'Sent a refund',
  'report.scheduled': 'Set a report to arrive by email', 'report.unscheduled': 'Stopped a report by email',
  'role.removed': 'Removed a role', 'role.saved': 'Saved a role',
  'room.booked': 'Booked a room', 'room.removed': 'Removed a room', 'room.saved': 'Saved a room', 'room.unbooked': 'Freed a booked room',
  'school.exported': 'Exported everything', 'settings.changed': 'Changed settings', 'setup.removed': 'Removed something from the school’s set-up', 'setup.saved': 'Changed the school’s set-up',
  'staff.added': 'Added a staff member', 'staff.changed': 'Changed a staff member', 'staff.imported': 'Imported staff', 'staff.invited': 'Invited staff to sign in', 'staff.reminded': 'Reminded staff to sign in',
  'staffAttendance.marked': 'Marked staff attendance',
  'staffLeave.adjusted': 'Changed a leave balance', 'staffLeave.asked': 'Asked for leave', 'staffLeave.cancelled': 'Cancelled leave', 'staffLeave.recorded': 'Recorded a colleague’s leave',
  'student.account': 'Gave a student a sign-in', 'student.created': 'Added a student', 'student.correction_asked': 'Asked to correct a child’s record', 'student.edited': 'Changed a student’s details', 'student.guardians': 'Changed a student’s guardians',
  'student.late': 'Recorded a late arrival', 'student.leave': 'Recorded a student’s leave', 'student.left': 'Marked a student as left', 'student.moved': 'Moved a student to another class', 'student.rejoined': 'Brought a student back', 'student.siblingLinked': 'Linked a brother or sister', 'student.siblingUnlinked': 'Took away a brother or sister link',
  'students.imported': 'Imported students',
  'timetable.cover_day': 'Arranged a day’s substitutes', 'timetable.cover_removed': 'Removed a substitute', 'timetable.cover_set': 'Set a substitute', 'timetable.published': 'Published the timetable',
  'timetable.slot_changed': 'Changed a lesson', 'timetable.slot_freed': 'Freed a lesson', 'timetable.slot_placed': 'Placed a lesson', 'timetable.generated': 'Made the timetable', 'timetable.times': 'Changed the period times',
  'transport.billed': 'Billed bus fees', 'transport.documents': 'Changed a bus’s documents', 'transport.delay': 'Told families the bus is late', 'transport.rider': 'Changed a student’s bus', 'transport.route.deleted': 'Deleted a bus route', 'transport.route.saved': 'Saved a bus route',
  'visitor.changed': 'Changed a visitor', 'visitor.in': 'Checked in a visitor', 'visitor.invited': 'Invited a visitor', 'visitor.out': 'Checked out a visitor',
  'year.draft.deleted': 'Deleted a draft year', 'year.drafted': 'Drafted the next year', 'year.promoted': 'Moved students up a year', 'year.promotion.undone': 'Undid moving students up', 'year.started': 'Started the new year',
});

/** The names of a log line's details (`key: value`), by the key the server stores. */
const DETAIL_WORDS: Record<string, string> = localizedLabels({
  added: 'New', address: 'Address', admissionNo: 'Admission number', after: 'Now', amount: 'Amount', before: 'Before', bloodGroup: 'Blood group', bookings: 'Bookings', by: 'By', child: 'Child', class: 'Class', classId: 'Class', classes: 'Classes', collector: 'Collected by',
  copies: 'Copies', count: 'How many', created: 'Added', date: 'Date', day: 'Day', days: 'Days', detained: 'Staying in their class', dob: 'Date of birth', due: 'Due', end: 'Until', entries: 'Entries', every: 'How often',
  families: 'Families', family: 'From the family', familyName: 'Family name', feeCategory: 'Fee category', fields: 'Changed', file: 'File', files: 'Files', fine: 'Fine', from: 'From', gender: 'Gender', givenName: 'Given name', half: 'Half day', house: 'House', keys: 'Settings', kind: 'Kind', label: 'Name', left: 'Left', leftOn: 'Left on', looksAfter: 'Looks after', marks: 'Marked',
  moved: 'Moved', name: 'Name', nameLocal: 'Name in the local script', note: 'Note', number: 'Number', office: 'By the office', online: 'Online', part: 'Part of the day', people: 'People', period: 'Period', periods: 'Periods', permissions: 'Permissions', photos: 'Photos', reason: 'Reason',
  receipt: 'Receipt', remarks: 'Remarks', role: 'Role', rollNo: 'Roll number', rows: 'Rows', rule: 'Rule', skipped: 'Left out', start: 'From', status: 'Status', step: 'Step', stops: 'Stops', student: 'Student', students: 'Students',
  subject: 'Subject', teacher: 'Teacher', teachers: 'Teachers', title: 'Title', to: 'To', type: 'Type', updated: 'Updated', who: 'Who', year: 'Year',
});

/** Fixed values stored as keys, in words. */
const DETAIL_VALUES: Record<string, string> = localizedLabels({
  access: 'See their data', am: 'Morning', casual: 'Casual leave', correction: 'Correct their data', draft: 'Draft', earned: 'Earned leave', erasure: 'Erase their data', false: 'No', first: 'First half',
  full: 'Full day', month: 'Every month', monthly: 'Every month', open: 'Open', pm: 'Afternoon', published: 'Published', second: 'Second half', sick: 'Sick leave', true: 'Yes', week: 'Every week', weekly: 'Every week',
});

export const detailWord = (key: string) => DETAIL_WORDS[key];
export const detailValue = (value: string) => DETAIL_VALUES[value] ?? tx(value);
