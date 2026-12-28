import { z } from 'zod';
import { MoneyOrZero } from './locale.js';
import { localized } from './i18n.js';

/** One column of an import: the template header, what people see, and an example for the template's second row. */
export interface ImportColumn {
  key: string;
  label: string;
  required?: boolean;
  example: string;
  /** Other names this column goes by in exports from other systems and in people's own sheets (matched loosely). */
  aliases?: string[];
  /** The only values it takes: the template offers them as a dropdown, and the importer accepts them (and its own variants). */
  options?: readonly string[];
  /** A school list (§3.6.5) the column's values come from: the school's own template offers that list instead of `options`. */
  list?: 'attendance.statuses' | 'lists.genders' | 'lists.bloodGroups' | 'lists.relationships' | 'fees.categories' | 'library.itemTypes' | 'classes.mediums' | 'classes.subjectKinds' | 'diary.kinds' | 'health.kinds' | 'inventory.kinds' | 'syllabus.states' | 'exams.types' | 'fees.plans' | 'transport.slabs';
  /** Other ways the school writes an item of its list (its key, its letter): taken without asking what they mean. */
  takes?: readonly string[];
}

export const PERIOD_KINDS = ['period', 'break', 'lunch', 'recess', 'assembly'] as const;
export const PAY_METHODS = ['cash', 'upi', 'card', 'netbanking', 'cheque'] as const;
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

/** One kind of data a school brings in. Order matters: structure first, then people, then everything that refers to them. */
export interface ImportKind {
  key: string;
  label: string;
  blurb: string;
  /** The module or feature the data belongs to; a school without it does not see this importer (core = every school). */
  module: string;
  columns: ImportColumn[];
  /** The columns that say "this is the same row as before": a second import updates instead of adding again. */
  matchOn: string[];
}

const c = (key: string, label: string, example: string, extra: Partial<ImportColumn> = {}): ImportColumn => ({ key, label, example, ...extra });
const req = (key: string, label: string, example: string, aliases: string[] = []): ImportColumn => ({ key, label, example, required: true, aliases });

export const IMPORT_KINDS: ImportKind[] = localized([
  { key: 'years', label: 'Academic years', blurb: 'The year the school is in, and earlier ones for history.', module: 'core', matchOn: ['label'],
    columns: [req('label', 'Year', '2026-27', ['academic year', 'session']), req('starts_on', 'Starts on', '2026-04-01', ['start date', 'from']), req('ends_on', 'Ends on', '2027-03-31', ['end date', 'to']), c('current', 'Current year', 'yes', { aliases: ['is current', 'active'], options: ['yes', 'no'] })] },
  { key: 'terms', label: 'Terms', blurb: 'Terms or semesters inside a year.', module: 'core', matchOn: ['year', 'name'],
    columns: [req('year', 'Year', '2026-27', ['academic year', 'session']), req('name', 'Term', 'Term 1', ['term name', 'semester']), req('starts_on', 'Starts on', '2026-04-01', ['start date', 'from']), req('ends_on', 'Ends on', '2026-09-30', ['end date', 'to'])] },
  { key: 'reporting_periods', label: 'Reporting periods', blurb: 'Stretches the school reports on (quarters, half terms), apart from its terms.', module: 'core', matchOn: ['year', 'name'],
    columns: [req('year', 'Year', '2026-27', ['academic year', 'session']), req('name', 'Period', 'Quarter 1', ['period name', 'quarter', 'marking period']), req('starts_on', 'Starts on', '2026-04-01', ['start date', 'from']), req('ends_on', 'Ends on', '2026-06-30', ['end date', 'to'])] },
  { key: 'holidays', label: 'Holidays', blurb: 'Days the school is closed.', module: 'core', matchOn: ['name', 'starts_on'],
    columns: [req('name', 'Holiday', 'Diwali break', ['holiday', 'occasion', 'title']), req('starts_on', 'From', '2026-11-08', ['date', 'start date', 'from date']), c('ends_on', 'To', '2026-11-12', { aliases: ['end date', 'to date'] })] },
  { key: 'subjects', label: 'Subjects', blurb: 'Subjects taught, with periods a week.', module: 'core', matchOn: ['name'],
    columns: [req('name', 'Subject', 'Mathematics', ['subject name', 'subject']), c('per_week', 'Periods a week', '6', { aliases: ['periods', 'periods per week'] })] },
  { key: 'periods', label: 'Periods and bells', blurb: 'The bell timetable: lessons and breaks.', module: 'core', matchOn: ['number'],
    columns: [req('number', 'Number', '1', ['period', 'period no']), req('label', 'Name', 'Period 1', ['period name']), req('starts_at', 'Starts at', '08:00', ['start', 'from']), req('ends_at', 'Ends at', '08:40', ['end', 'to']), c('kind', 'Kind', 'period', { aliases: ['type'], options: PERIOD_KINDS })] },
  { key: 'staff', label: 'Staff', blurb: 'Teachers and office staff. Invitations go out at go-live, not now.', module: 'core', matchOn: ['email'],
    columns: [req('name', 'Name', 'Kavita Iyer', ['employee name', 'staff name', 'full name']), req('email', 'Email', 'kavita@school.in', ['email id', 'e-mail', 'official email']), c('phone', 'Phone', '9822011002', { aliases: ['mobile', 'mobile no', 'contact'] }), c('designation', 'Designation', 'Teacher', { aliases: ['post', 'role title'] }), c('department', 'Department', 'Science'), c('joined_on', 'Joined on', '2019-06-10', { aliases: ['date of joining', 'doj', 'joining date'] }), c('role', 'Role', 'Teacher', { aliases: ['access role'] }), c('subjects', 'Subjects taught', 'Mathematics; Science', { aliases: ['subjects', 'teaches'] }), c('machine_id', 'Number on the attendance machine', '1042', { aliases: ['machine id', 'biometric id', 'device id', 'punch id', 'enroll no', 'enrollment no', 'card no'] })] },
  { key: 'classes', label: 'Classes and sections', blurb: 'Every class and section, with its class teacher.', module: 'core', matchOn: ['class'],
    columns: [req('class', 'Class', '8 A', ['class name', 'class-section', 'batch', 'standard division']), c('grade', 'Grade', '8', { aliases: ['standard', 'std'] }), c('section', 'Section', 'A', { aliases: ['division', 'div'] }), c('class_teacher', 'Class teacher email', 'kavita@school.in', { aliases: ['class teacher', 'teacher email'] }), c('medium', 'Medium', 'English', { aliases: ['medium of instruction', 'language medium'], list: 'classes.mediums' })] },
  { key: 'class_subjects', label: 'Subjects in each grade', blurb: 'What every grade is taught, or one class where it differs: the lessons a week, the board’s code and whether it has exams.', module: 'core', matchOn: ['for', 'subject'],
    columns: [req('for', 'Grade or class', '8', ['class', 'grade', 'standard', 'std']), req('subject', 'Subject', 'Mathematics', ['subject name', 'course']), c('per_week', 'Lessons a week', '6', { aliases: ['periods per week', 'periods', 'weekly periods'] }),
      c('code', 'Code', '041', { aliases: ['subject code', 'course code'] }), c('kind', 'Kind', '', { aliases: ['type', 'category'], list: 'classes.subjectKinds' }), c('credits', 'Credits', '', { aliases: ['credit hours', 'units'] }),
      c('examined', 'In exams', 'yes', { aliases: ['exam', 'examined'], options: ['yes', 'no'] })] },
  { key: 'options', label: 'Options and streams', blurb: 'What students choose between: a second language, a stream, an elective. One row for each choice, with its subjects and places.', module: 'school.options', matchOn: ['option', 'choice'],
    columns: [req('option', 'Option', 'Second language', ['group', 'option group', 'block']), req('choice', 'Choice', 'Sanskrit', ['name', 'stream']), req('grades', 'Grades', '9; 10', ['classes', 'grade']), c('subjects', 'Subjects', 'Sanskrit', { aliases: ['subject'] }),
      c('places', 'Places', '40', { aliases: ['capacity', 'seats'] }), c('choose', 'How many to choose', '1', { aliases: ['choose', 'pick'] }), c('chosen_by', 'Who chooses', 'families', { options: ['office', 'families'] }),
      c('opens_on', 'Choosing opens', '2026-04-01', {}), c('closes_on', 'Choosing closes', '2026-04-15', {})] },
  { key: 'students', label: 'Students and families', blurb: 'Students with their guardians; brothers and sisters are joined by the guardian’s phone.', module: 'core', matchOn: ['admission_no'],
    columns: [c('admission_no', 'Admission number', '2019/0412', { aliases: ['admission no', 'admn no', 'adm no', 'sr no', 'scholar no', 'gr no'] }), c('name', 'Student name', 'Aarav Sharma', { aliases: ['student name', 'full name', 'name of student'] }), req('class', 'Class', '8 A', ['class name', 'class-section', 'batch', 'standard division']), c('roll_no', 'Roll number', '12', { aliases: ['roll', 'roll no'] }), req('dob', 'Date of birth', '2012-04-18', ['date of birth', 'birth date', 'd.o.b']),
      c('blood_group', 'Blood group', 'B+', { list: 'lists.bloodGroups' }), c('house', 'House', 'Emerald'), c('address', 'Address', '42 Baner Road, Pune'), c('admitted_on', 'Admitted on', '2019-06-10', { aliases: ['admission date', 'date of admission', 'doa'] }), c('status', 'Status', 'active', { options: ['active', 'left', 'transferred', 'graduated'] }),
      req('guardian_name', 'Guardian name', 'Priya Sharma', ['father name', "father's name", 'parent name', 'mother name', 'guardian']), c('guardian_phone', 'Guardian phone', '9822011002', { aliases: ['father mobile', 'parent mobile', 'mobile', 'phone', 'contact no', 'sms mobile'] }), c('guardian_email', 'Guardian email', 'priya@example.com', { aliases: ['parent email', 'father email', 'email'] }), c('relation', 'Relation', 'Mother', { list: 'lists.relationships' }),
      c('guardian2_name', 'Second guardian', 'Rohan Sharma', { aliases: ['mother name', "mother's name"] }), c('guardian2_phone', 'Second guardian phone', '9822011003', { aliases: ['mother mobile'] }), c('guardian2_relation', 'Second relation', 'Father'), c('gender', 'Gender', 'Female', { aliases: ['sex'], options: ['Female', 'Male', 'Another gender', 'Prefer not to say'], list: 'lists.genders' }), c('given_name', 'Given name', 'Aarav'), c('family_name', 'Family name', 'Sharma'), c('name_local', 'Name in a second script', 'لينا حداد', { aliases: ['local name', 'name in arabic', 'name in hindi'] }), c('fee_category', 'Fee category', '', { aliases: ['fee group'], list: 'fees.categories' })] },
  { key: 'admissions', label: 'Admissions in progress', blurb: 'Open enquiries and applications, so the pipeline does not restart.', module: 'people.admissions', matchOn: ['child_name', 'phone'],
    columns: [req('child_name', 'Child', 'Ira Rao', ['student name', 'child name', 'applicant']), req('grade_sought', 'Grade', '3', ['class', 'grade applied', 'class sought']), req('guardian_name', 'Guardian', 'Meera Rao', ['parent name', 'father name']), c('phone', 'Phone', '9822011010', { aliases: ['mobile', 'contact'] }), c('email', 'Email', 'meera@example.com'), c('source', 'Source', 'website'), c('stage', 'Stage', 'Applied', { aliases: ['status'] }), c('test_on', 'Stage day', '2026-12-02', { aliases: ['test on', 'test date', 'interview date'] }), c('note', 'Note', 'Sibling in 6 B')] },
  { key: 'fee_heads', label: 'Fee heads', blurb: 'The kinds of fee the school charges (tuition, transport…), in the order they are shown, and which take concessions.', module: 'fees', matchOn: ['name'],
    columns: [req('name', 'Fee head', 'Tuition', ['head', 'fee type', 'category']), c('order', 'Order', '1', { aliases: ['sort', 'position'] }), c('concession', 'Concessions apply', 'yes', { aliases: ['waivable', 'concession'], options: ['yes', 'no'] }),
      c('refundable', 'Paid back when the student leaves (a deposit)', 'no', { aliases: ['refundable', 'deposit', 'caution money'], options: ['yes', 'no'] })] },
  { key: 'fee_structures', label: 'Fee structures', blurb: 'What each grade pays, per fee head and due date.', module: 'fees', matchOn: ['year', 'grade', 'title', 'option_choice'],
    columns: [c('grade', 'Grade (blank for all)', '8'), req('head', 'Fee head', 'tuition', ['fee head', 'fee type', 'category']), req('title', 'Fee', 'Term 2 tuition', ['fee name', 'particular', 'description']), req('amount', 'Amount', '18500', ['fee amount', 'amount (rs)']), req('due_on', 'Due on', '2026-11-10', ['due date', 'last date']), c('fee_category', 'Fee category (blank for everyone)', '', { aliases: ['fee group'], list: 'fees.categories' }),
      c('plan', 'Paid in parts (blank: in one go)', '', { aliases: ['installments', 'instalments'], list: 'fees.plans' }), c('option_choice', 'Only for those who chose (option: choice)', '', { aliases: ['stream'] }), c('year', 'School year (blank: this year)', ''),
      c('at_admission', 'Only when a student is admitted', 'no', { aliases: ['admission fee', 'one time', 'one-time', 'at admission'], options: ['yes', 'no'] })] },
  { key: 'fee_dues', label: 'Opening dues', blurb: 'What each student owes on day one, reconciled to the last unit against the old system.', module: 'fees', matchOn: ['admission_no', 'title'],
    columns: [req('admission_no', 'Admission number', '2019/0412', ['admission no', 'admn no', 'adm no']), req('head', 'Fee head', 'tuition', ['fee head', 'fee type', 'category']), req('title', 'Fee', 'Term 2 tuition', ['fee name', 'particular', 'description']), req('amount', 'Amount', '18500', ['fee amount', 'due amount', 'balance']), req('due_on', 'Due on', '2026-11-10', ['due date', 'last date']), c('waived', 'Waived', '0', { aliases: ['concession', 'discount'] })] },
  { key: 'payments', label: 'Payment history', blurb: 'Past payments with the school’s own receipt numbers.', module: 'fees', matchOn: ['receipt_no', 'admission_no', 'fee_title'],
    columns: [req('receipt_no', 'Receipt number', 'RCPT-2026-0412', ['receipt no', 'receipt', 'voucher no']), req('admission_no', 'Admission number', '2019/0412', ['admission no', 'admn no', 'adm no']), req('fee_title', 'Fee', 'Term 1 tuition', ['fee name', 'particular', 'fee']), req('amount', 'Amount', '18500', ['paid amount', 'amount paid']), req('paid_on', 'Paid on', '2026-06-10', ['payment date', 'date', 'receipt date']), c('method', 'Method', 'upi', { aliases: ['mode', 'payment mode'], options: PAY_METHODS }), c('reference', 'Reference', 'UTR 4412', { aliases: ['transaction id', 'cheque no'] })] },
  { key: 'attendance', label: 'Past attendance', blurb: 'Daily attendance from before the move, for year reports.', module: 'attendance', matchOn: ['date', 'admission_no'],
    columns: [req('date', 'Date', '2026-10-14', ['attendance date', 'day']), req('admission_no', 'Admission number', '2019/0412', ['admission no', 'admn no', 'adm no']), { ...req('status', 'Status', 'present', ['attendance', 'mark']), options: ['present', 'absent', 'late', 'leave'], list: 'attendance.statuses' }] },
  { key: 'marks', label: 'Past marks', blurb: 'Exams and marks, so history and ranks carry over; a board’s results file may name students by a number of their own, such as an ID.', module: 'exams', matchOn: ['exam', 'class', 'subject', 'admission_no'],
    columns: [req('exam', 'Exam', 'Unit test 1', ['exam name', 'assessment']), req('class', 'Class', '8 A', ['class name', 'batch']), req('subject', 'Subject', 'Mathematics', ['subject name']), req('admission_no', 'Admission number', '2019/0412', ['admission no', 'admn no', 'adm no']), req('score', 'Score', '72', ['marks', 'marks obtained']), c('max_marks', 'Out of', '100', { aliases: ['maximum marks', 'max marks', 'total marks'] }), c('starts_on', 'Exam from', '2026-07-20'), c('ends_on', 'Exam to', '2026-07-24'),
      c('kind', 'Kind of exam', 'Unit test', { aliases: ['exam type', 'assessment type'], list: 'exams.types' })] },
  { key: 'timetable', label: 'Timetable', blurb: 'Who teaches what, when: from the old system or the printed sheet.', module: 'timetable', matchOn: ['class', 'day', 'period'],
    columns: [req('class', 'Class', '8 A', ['class name', 'batch']), { ...req('day', 'Day', 'Monday', ['weekday']), options: WEEKDAYS }, req('period', 'Period', '1', ['period no']), req('subject', 'Subject', 'Mathematics', ['subject name']), req('teacher', 'Teacher email', 'kavita@school.in', ['teacher', 'teacher email']), c('room', 'Room', 'B-204')] },
  { key: 'homework', label: 'Homework given', blurb: 'Homework already set and who handed it in, so the year’s work carries over.', module: 'homework', matchOn: ['class', 'subject', 'title', 'set_on', 'admission_no'],
    columns: [req('class', 'Class', '8 A', ['class name', 'batch', 'standard division']), req('subject', 'Subject', 'Mathematics', ['subject name']), req('title', 'Homework', 'Ratios worksheet 5A', ['title', 'topic', 'assignment', 'assignment name']),
      req('set_on', 'Given on', '2026-10-05', ['assigned on', 'date', 'assigned date']), req('due_on', 'Due on', '2026-10-07', ['due date', 'submission date', 'last date']),
      c('instructions', 'Instructions', 'Questions 1 to 10. Show your working.', { aliases: ['description', 'details', 'note'] }), c('out_of', 'Out of', '20', { aliases: ['max marks', 'maximum marks', 'total marks'] }),
      c('teacher_email', 'Teacher’s email', 'kavita@school.in', { aliases: ['teacher', 'assigned by'] }), c('admission_no', 'Admission number', '2019/0412', { aliases: ['admission no', 'admn no', 'adm no'] }),
      c('handed_on', 'Handed in on', '2026-10-06', { aliases: ['submitted on', 'submission', 'submitted date'] }), c('score', 'Score', '17', { aliases: ['marks', 'marks obtained'] }), c('feedback', 'Feedback', 'Good working.', { aliases: ['remark', 'remarks', 'comment'] })] },
  { key: 'health_notes', label: 'Allergies and conditions', blurb: 'What every teacher must know about a child: allergies, conditions and what to do.', module: 'health', matchOn: ['admission_no', 'kind', 'text'],
    columns: [req('admission_no', 'Admission number', 'SV-1042', ['admission no', 'adm no', 'student id', 'gr no']), c('kind', 'Kind', 'Allergy', { aliases: ['type', 'category'], list: 'health.kinds' }), req('text', 'What it is', 'Peanuts', ['allergy', 'condition', 'details']), c('action', 'What to do', 'Call the family at once', { aliases: ['treatment', 'instructions'] })] },
  { key: 'stock_items', label: 'Stock', blurb: 'Uniforms, books and kits with how many are in stock today.', module: 'inventory', matchOn: ['name'],
    columns: [req('name', 'Item', 'Summer uniform, size 26', ['item name', 'product']), c('kind', 'Kind', 'Uniform', { aliases: ['category', 'type'], list: 'inventory.kinds' }), c('unit', 'Counted in', 'pieces', { aliases: ['unit'] }), c('price', 'Price', '650', { aliases: ['rate', 'cost', 'mrp'] }), c('qty', 'In stock', '40', { aliases: ['quantity', 'stock', 'opening stock'] }), c('low_at', 'Low at', '5', { aliases: ['reorder level', 'minimum'] })] },
  { key: 'syllabus', label: 'Syllabus', blurb: 'What each class learns this year, with when each topic is planned. The import adds topics and never marks one as taught unless the file says so.', module: 'syllabus', matchOn: ['class', 'subject', 'unit', 'topic'],
    columns: [req('class', 'Class', '8 A', ['class name', 'batch', 'standard division']), req('subject', 'Subject', 'Science', ['subject name', 'learning area', 'area']), c('unit', 'Unit', 'Light', { aliases: ['chapter', 'theme', 'unit name'] }),
      req('topic', 'Topic', 'Reflection and mirrors', ['title', 'lesson', 'name']), c('detail', 'Details', 'Activity 3: a periscope from card.', { aliases: ['description', 'notes', 'activity'] }), c('from', 'Planned from', '2026-07-01', { aliases: ['start', 'planned from', 'start date'] }),
      c('to', 'Planned to', '2026-07-31', { aliases: ['end', 'planned to', 'end date', 'target date'] }), c('state', 'State', 'Not started', { aliases: ['status'], list: 'syllabus.states' }), c('done_on', 'Done on', '2026-07-24', { aliases: ['completed on', 'taught on'] })] },
  { key: 'diary', label: 'Class diary', blurb: 'What each class did and was told to bring, day by day.', module: 'diary', matchOn: ['date', 'class', 'kind', 'subject', 'text'],
    columns: [req('date', 'Date', '2026-10-05', ['day', 'diary date']), req('class', 'Class', '8 A', ['class name', 'batch', 'standard division']), req('text', 'Entry', 'Bring a torch for Thursday’s science lab.', ['note', 'diary', 'message', 'description']),
      c('kind', 'Kind', 'Note to families', { aliases: ['type', 'category'], list: 'diary.kinds' }), c('subject', 'Subject', 'Science', { aliases: ['subject name'] }), c('teacher_email', 'Teacher’s email', 'kavita@school.in', { aliases: ['teacher', 'written by'] })] },
  { key: 'library_loans', label: 'Library loans', blurb: 'Books students have out now.', module: 'library', matchOn: ['admission_no', 'title', 'due_on'],
    columns: [req('admission_no', 'Admission number', '2019/0412', ['admission no', 'admn no', 'adm no']), req('title', 'Book', 'Wings of Fire', ['book title', 'book name']), req('due_on', 'Due on', '2026-11-20', ['due date', 'return by']), c('returned_on', 'Returned on', '')] },
  { key: 'library_books', label: 'Library catalogue', blurb: 'Every title the library has, with its copies and shelf.', module: 'library', matchOn: ['title', 'author'],
    columns: [req('title', 'Title', 'Wings of Fire', ['book title', 'book name', 'name']), c('author', 'Author', 'A. P. J. Abdul Kalam', { aliases: ['writer', 'author name'] }), c('isbn', 'ISBN', '9788173711466'),
      c('category', 'Category', 'Biography', { aliases: ['subject', 'genre'] }), c('shelf', 'Shelf', 'B-3', { aliases: ['rack', 'location'] }), c('copies', 'Copies', '3', { aliases: ['quantity', 'qty', 'no of copies'] }),
      c('item_type', 'Item type', 'Book', { aliases: ['type', 'item'], list: 'library.itemTypes' }),
      // One code a copy, in the order of its copies: each copy's label (the first is also the title's).
      c('barcode', 'Barcodes of its copies', '', { aliases: ['barcode', 'barcodes', 'accession no', 'accession number', 'label'] }),
      c('publisher', 'Publisher', 'Universities Press', { aliases: ['publisher name', 'published by'] }), c('edition', 'Edition', '1st', { aliases: ['ed'] }),
      c('year', 'Year', '1999', { aliases: ['year of publication', 'published'] }), c('class_no', 'Class number', '920 KAL', { aliases: ['call number', 'call no', 'ddc', 'class no'] }),
      c('price', 'Price', '250', { aliases: ['cost', 'mrp', 'amount'] })] },
  { key: 'student_options', label: 'What students chose', blurb: 'Each student’s stream, second language or elective.', module: 'school.options', matchOn: ['admission_no', 'option', 'choice'],
    columns: [req('admission_no', 'Admission number', '2019/0412', ['admission no', 'admn no', 'adm no']), req('option', 'Option', 'Second language', ['group', 'option group', 'block']), req('choice', 'Choice', 'Sanskrit', ['stream', 'subject'])] },
  { key: 'contacts', label: 'Family phone numbers', blurb: 'A contact list (a phone’s, or a class WhatsApp group’s): each name is matched to a family that has no phone yet, so it can sign in.', module: 'core', matchOn: ['phone'],
    columns: [req('name', 'Name', 'Priya Sharma', ['contact name', 'display name', 'parent name', 'guardian name', 'first name']), req('phone', 'Phone', '9822011002', ['mobile', 'mobile phone', 'phone 1 - value', 'number', 'contact']),
      c('student', 'Child', 'Aarav Sharma', { aliases: ['child', 'student name', 'ward'] }), c('class', 'Class', '8 A', { aliases: ['class name', 'section'] })] },
  { key: 'transport_routes', label: 'Bus routes and stops', blurb: 'Each route’s stops in order with their times, its bus and its driver.', module: 'transport', matchOn: ['route', 'stop'],
    columns: [req('route', 'Route', 'Route 4 · Baner', ['route name', 'bus route', 'route no']), req('stop', 'Stop', 'Baner Gaon', ['stop name', 'pickup point', 'stage']),
      c('order', 'Order', '1', { aliases: ['stop no', 'sequence', 'position'] }), c('pickup', 'Pick-up time', '07:10', { aliases: ['pickup', 'morning', 'pick up'] }),
      c('drop', 'Drop time', '14:55', { aliases: ['drop', 'evening', 'drop off'] }), c('vehicle', 'Bus', 'MH12 AB 1234', { aliases: ['bus no', 'vehicle no', 'bus number', 'vehicle'] }),
      c('driver_email', 'Driver’s email', 'driver@school.in', { aliases: ['driver', 'driver email'] }),
      c('band', 'Band (where riders pay by their stop)', '0 to 5 km', { aliases: ['slab', 'fee slab', 'distance band'], list: 'transport.slabs' })] },
  { key: 'transport', label: 'Bus riders', blurb: 'Which route each student takes, and their stop.', module: 'transport', matchOn: ['admission_no'],
    columns: [req('admission_no', 'Admission number', '2019/0412', ['admission no', 'admn no', 'adm no']), req('route', 'Route', 'Route 4 · Baner', ['route name', 'bus route', 'route no']),
      c('stop', 'Stop', 'Baner Gaon', { aliases: ['stop name', 'pickup point', 'stage'] })] },
  { key: 'leave_balances', label: 'Staff leave balances', blurb: 'Leave each member of staff has left from the old system, added to this year’s balance.', module: 'staffAttendance.leave', matchOn: ['email', 'type', 'year'],
    columns: [req('email', 'Staff email', 'sam.lee@school.org', ['email', 'teacher email', 'staff']), req('type', 'Leave type', 'Casual leave', ['leave', 'leave type']),
      req('days', 'Days', '4.5', ['balance', 'days left', 'opening balance']), c('year', 'Leave year', '', { aliases: ['session', 'academic year'] }), c('note', 'Note', 'From the old system')] },
  { key: 'pickup_people', label: 'Who may collect each child', blurb: 'The people each family named to collect their child, from the old register.', module: 'visitors.pickup', matchOn: ['admission_no', 'name'],
    columns: [req('admission_no', 'Admission number', '2019/0412', ['admission no', 'admn no', 'adm no']), req('name', 'Name', 'Alex Morgan', ['pickup person', 'collector']),
      req('relation', 'Relation', 'Uncle', ['relationship', 'who']), c('phone', 'Phone', '', { aliases: ['mobile', 'contact'] })] },
]);

export function importKind(key: string): ImportKind | undefined {
  return IMPORT_KINDS.find((k) => k.key === key);
}

/** The table of a file once read: its header row and data rows, plus how its columns map onto the kind's columns. */
export const ImportInput = z.object({
  kind: z.string().min(1).max(40),
  /** CSV text (a sheet saved as CSV, or another system's export), or the file as a data URL (an .xlsx straight from Excel or Sheets) ... */
  csv: z.string().max(25_000_000).optional(),
  /** ... or rows typed into the quick-entry grid, keyed by column. */
  rows: z.array(z.record(z.string(), z.string().max(2000))).max(20_000).optional(),
  /** File column name -> import column key (or '' to leave it out). Missing: matched automatically or remembered. */
  mapping: z.record(z.string(), z.string()).optional(),
  /** Per import column: a value in the file -> what it means ("M" -> "Male"); matched ignoring case and spaces at the ends. */
  values: z.record(z.string(), z.record(z.string().max(200), z.string().max(200))).optional(),
  fileName: z.string().max(200).default(''),
  /** The school's upload this came from, if any. */
  uploadId: z.string().max(60).optional(),
}).refine((v) => !!v.csv !== !!v.rows, { message: 'Send a file or typed rows, not both.' });
export type ImportInput = z.infer<typeof ImportInput>;

/** The most rows a preview sends back: a year of attendance was 130,000 rows and 15 MB, for a grid that shows 100. */
export const PREVIEW_ROWS = 1000;

export interface ImportRowCheck {
  line: number;
  values: Record<string, string>;
  action: 'create' | 'update' | 'skip';
  errors: string[];
  /** The errors that belong to one column, by its key: a form shows each under its own field. */
  fields?: Record<string, string>;
}

export interface ImportPreview {
  kind: string;
  /** Which system the file looks like it came from (tangent, fedena, entab, sheet). */
  source: string;
  headers: string[];
  mapping: Record<string, string>;
  /** The value mapping in use (sent, remembered, or none). */
  values: Record<string, Record<string, string>>;
  /** Per column with fixed choices: values in the file that are none of them (at most 30 a column), to map. */
  unmatched: Record<string, string[]>;
  /** Required columns nothing maps to: the import cannot go ahead until each has a column. */
  missing: string[];
  /** Every row of a file up to PREVIEW_ROWS; past that the rows with problems first, then the first good ones (`partial`). */
  rows: ImportRowCheck[];
  /** The file has more rows than came back: `counts` covers all of them, `rows` only some, so cells are fixed in the file. */
  partial: boolean;
  counts: { create: number; update: number; skip: number; total: number };
  /** Totals to check against the old system: rows per class, money per fee head, and so on. */
  totals: { label: string; value: string }[];
  /** The kind's columns as this school has them: its lists and its own fields (§3.6.3). */
  columns: ImportColumn[];
}

export interface ImportBatchRow {
  id: string;
  kind: string;
  source: string;
  fileName: string;
  created: number;
  updated: number;
  skipped: number;
  totals: { label: string; value: string }[];
  notes: string[];
  byName: string;
  at: string;
  undoneAt: string | null;
  /** Only the newest batch that is not undone, within 30 days, can be undone. */
  canUndo: boolean;
}

export const UploadCreate = z.object({
  fileName: z.string().trim().min(1).max(200),
  note: z.string().trim().max(500).default(''),
  content: z.string().min(1).max(25_000_000),
});
export type UploadCreate = z.infer<typeof UploadCreate>;

export interface UploadRow { id: string; fileName: string; note: string; rows: number; uploadedBy: string; at: string; status: 'new' | 'imported' | 'set_aside'; batchId: string | null; setAsideReason: string }

/** What the school edits itself in Classes and calendar: the same kinds and columns as the importers, behind a console lock each. */
export const SETUP_KINDS = localized([
  { key: 'years', lock: 'calendar.schoolEdits' }, { key: 'terms', lock: 'calendar.schoolEdits' }, { key: 'reporting_periods', lock: 'calendar.schoolEdits' }, { key: 'holidays', lock: 'calendar.schoolEdits' },
  { key: 'classes', lock: 'classes.schoolEdits' }, { key: 'subjects', lock: 'classes.schoolEdits' }, { key: 'class_subjects', lock: 'classes.schoolEdits' }, { key: 'options', lock: 'classes.schoolEdits' }, { key: 'periods', lock: 'classes.schoolEdits' },
  { key: 'fee_structures', lock: 'feeStructures.schoolEdits' },
] as const);

/** One kind's rows in the template's columns, plus the row id for removing it. */
export interface SetupSection { kind: string; label: string; locked: boolean; columns: ImportColumn[]; rows: (Record<string, string> & { id: string })[] }

export const SetupSave = z.object({ row: z.record(z.string(), z.string().max(500)) });
export type SetupSave = z.infer<typeof SetupSave>;

/** Go-live for one class: how many families there are, how many were invited to the app and how many have signed in. */
export interface ActivationClass { classId: string; className: string; students: number; families: number; invited: number; signedIn: number; consented: number }
export interface Activation {
  staff: { total: number; invited: number; signedIn: number };
  families: { total: number; invited: number; signedIn: number; consented: number };
  classes: ActivationClass[];
}
/** Tangent's team ticks a go-live item that cannot be counted, or types the old system's total dues to reconcile against. */
export const ReadinessMark = z.union([
  z.object({ key: z.enum(['config_reviewed', 'staff_trained']), done: z.boolean() }),
  z.object({ key: z.literal('old_dues'), amount: MoneyOrZero().nullable() }),
]);
export type ReadinessMark = z.infer<typeof ReadinessMark>;

export const FamilyInvite = z.object({ classId: z.string().max(60).optional() });
export type FamilyInvite = z.infer<typeof FamilyInvite>;
/** One letter home: which child, and the last digits of the phone the family signs in with (letters travel in school bags). */
export interface LetterRow { studentId: string; student: string; admissionNo: string; className: string; guardian: string; phoneEnd: string }

/** The console's Migration workspace for one school: what can be imported, what was, what the school sent, and how ready it is to go live. */
/** A big import running in the background: its state, and once done, what it did (or why it failed). */
export interface ImportRunRow { id: string; kind: string; fileName: string; rows: number; status: 'running' | 'done' | 'failed'; created: number | null; updated: number | null; skipped: number | null; error: string | null; by: string; startedAt: string; doneAt: string | null }

export interface MigrationView {
  kinds: ImportKind[];
  batches: ImportBatchRow[];
  /** Big imports in the background, newest first. */
  runs: ImportRunRow[];
  uploads: UploadRow[];
  /** Worked out from the school's data; `manual` items are ticked by Tangent's team; `fees` compares with the old system's total. */
  readiness: { key: string; label: string; done: boolean; detail: string; manual?: boolean }[];
  /** The fee dues still open here, and the old system's total the team typed in to compare (null until then). */
  dues?: { outstanding: number; oldSystem: number | null };
  students: number;
  studentLimit: number;
}

/** Where an imported file came from, as the import engine recognises it, in words. */
export const IMPORT_SOURCES: Record<string, string> = { tangent: 'Tangent template', fedena: 'Fedena export', entab: 'Entab export', sheet: 'The school’s own sheet', typed: 'Typed or fixed here' };
