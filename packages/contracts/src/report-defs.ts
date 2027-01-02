import { z } from 'zod';

/**
 * The report engine (module plan §4 D): a report is data, a source and what to show from it. The server builds its query from
 * the source's whitelisted fields only, so a school's own report can never read what its source does not offer.
 */
export type ReportFieldKind = 'text' | 'money' | 'number' | 'date';
export interface SourceField { label: string; kind: ReportFieldKind }
export interface ReportSource {
  label: string;
  /** The module the rows come from (a school without it does not see the report), and what reading them needs. */
  needs: string | null;
  see: string;
  /** The date a period narrows, and whether the rows belong to a class (the class filter). */
  dated: boolean;
  classed: boolean;
  /** A student source also offers the school's own student fields (`custom.<key>`). */
  custom?: boolean;
  fields: Record<string, SourceField>;
}

const f = (label: string, kind: ReportFieldKind = 'text'): SourceField => ({ label, kind });
const STUDENT = { student: f('Student'), admissionNo: f('Admission number'), class: f('Class'), rollNo: f('Roll number') };

export const REPORT_SOURCES = {
  students: {
    label: 'Students', needs: null, see: 'students.read', dated: true, classed: true, custom: true,
    fields: {
      ...STUDENT, givenName: f('Given name'), familyName: f('Family name'), grade: f('Grade', 'number'), section: f('Section'), gender: f('Gender'),
      dob: f('Date of birth', 'date'), age: f('Age', 'number'), category: f('Fee category'), status: f('Status'), admittedOn: f('Admitted on', 'date'),
      leftOn: f('Left on', 'date'), leavingReason: f('Reason for leaving'), transferTo: f('Went to'), guardian: f('Guardian'), phone: f('Phone'),
      address: f('Address'), house: f('House'), bloodGroup: f('Blood group'), medium: f('Medium'),
    },
  },
  payments: {
    label: 'Payments', needs: 'fees', see: 'fees.read', dated: true, classed: true,
    fields: {
      ...STUDENT, paidOn: f('Paid on', 'date'), receiptNo: f('Receipt'), head: f('Kind of fee'), fee: f('Fee'), method: f('Paid by'), reference: f('Reference'),
      bank: f('Bank'), status: f('Status'), clearedOn: f('Cleared on', 'date'), collector: f('Taken by'), amount: f('Amount', 'money'), category: f('Fee category'),
    },
  },
  invoices: {
    label: 'Fees billed', needs: 'fees', see: 'fees.read', dated: true, classed: true,
    fields: {
      ...STUDENT, category: f('Fee category'), head: f('Kind of fee'), fee: f('Fee'), dueOn: f('Due on', 'date'), month: f('Month'), full: f('Before concession', 'money'),
      concessionAmount: f('Concession', 'money'), concession: f('Concession given'), billed: f('Billed', 'money'), waived: f('Waived', 'money'), paid: f('Paid', 'money'),
      owed: f('Still owed', 'money'), overdue: f('Overdue'),
    },
  },
  certificates: {
    label: 'Certificates', needs: 'certificates', see: 'certificates.read', dated: true, classed: true,
    fields: { ...STUDENT, number: f('Number'), type: f('Kind'), typeName: f('Certificate'), state: f('State'), purpose: f('Purpose'), issuedOn: f('Issued on', 'date') },
  },
  attendance: {
    label: 'Attendance marks', needs: 'attendance', see: 'attendance.read', dated: true, classed: true,
    fields: { ...STUDENT, date: f('Date', 'date'), day: f('Day', 'number'), mark: f('Mark'), present: f('Present', 'number') },
  },
  marks: {
    label: 'Exam marks', needs: 'exams', see: 'exams.read', dated: true, classed: true,
    fields: { ...STUDENT, exam: f('Exam'), kind: f('Kind of exam'), subject: f('Subject'), teacher: f('Subject teacher'), score: f('Marks', 'number'), grade: f('Grade'), absent: f('Absent') },
  },
  papers: {
    label: 'Exam papers', needs: 'exams', see: 'exams.read', dated: true, classed: true,
    fields: { exam: f('Exam'), kind: f('Kind of exam'), class: f('Class'), subject: f('Subject'), date: f('Date', 'date'), time: f('Time'), room: f('Room'), invigilator: f('Invigilator'), maxMarks: f('Marks', 'number') },
  },
  syllabus: {
    label: 'Syllabus', needs: 'syllabus', see: 'syllabus.read', dated: true, classed: true,
    fields: { class: f('Class'), subject: f('Subject'), unit: f('Unit'), topic: f('Topic'), plannedFrom: f('Planned from', 'date'), plannedTo: f('Planned to', 'date'), state: f('State'), done: f('Done'), late: f('Late'), doneOn: f('Done on', 'date'), teacher: f('Taught by'), note: f('Note'), donePct: f('Done (%)', 'number') },
  },
  accidents: {
    label: 'Accidents', needs: 'health.accidents', see: 'health.read', dated: true, classed: true,
    fields: { ...STUDENT, date: f('Date', 'date'), place: f('Place'), what: f('What happened'), done: f('What was done'), by: f('Written by'), read: f('Read by the family') },
  },
  daycare: {
    label: 'Daycare', needs: 'daycare', see: 'daycare.read', dated: true, classed: true,
    fields: { ...STUDENT, date: f('Date', 'date'), plan: f('Plan'), inAt: f('Came in'), outAt: f('Went home'), lateMinutes: f('Minutes late', 'number'), lateCharge: f('Late charge', 'money') },
  },
  given: {
    label: 'Kits and uniforms given', needs: 'inventory.issue', see: 'stock.read', dated: true, classed: true,
    fields: { ...STUDENT, date: f('Date', 'date'), item: f('Item'), qty: f('Number', 'number'), charged: f('Charged', 'money'), by: f('Given by') },
  },
  books: {
    label: 'Library catalogue', needs: 'library', see: 'library.read', dated: true, classed: false,
    fields: { accession: f('Accession number'), title: f('Title'), author: f('Author'), isbn: f('ISBN'), category: f('Subject'), shelf: f('Shelf'), itemType: f('Kind of item'), copies: f('Copies', 'number'), addedOn: f('Added on', 'date') },
  },
  copies: {
    label: 'Library copies', needs: 'library', see: 'library.read', dated: true, classed: false,
    fields: { accession: f('Accession number'), addedOn: f('Added on', 'date'), title: f('Title'), author: f('Author'), edition: f('Edition'), publisher: f('Publisher'), year: f('Year', 'number'),
      pages: f('Pages', 'number'), language: f('Language'), classNo: f('Class number'), category: f('Subject'), itemType: f('Kind of item'), source: f('Source'), price: f('Price', 'money'), billNo: f('Bill number'),
      barcode: f('Barcode'), condition: f('Condition'), status: f('Where it is'), withdrawnOn: f('Withdrawn on', 'date'), why: f('Why withdrawn') },
  },
  loans: {
    label: 'Library loans', needs: 'library', see: 'library.read', dated: true, classed: true,
    fields: { issuedOn: f('Issued on', 'date'), accession: f('Accession number'), title: f('Title'), borrower: f('Borrower'), admissionNo: f('Admission number'), class: f('Class'),
      dueOn: f('Due on', 'date'), returnedOn: f('Returned on', 'date'), outcome: f('How it ended'), fine: f('Library fine', 'money'), fineNote: f('What happened to the fine') },
  },
  riders: {
    label: 'Bus riders', needs: 'transport', see: 'transport.read', dated: false, classed: true,
    fields: { ...STUDENT, route: f('Route'), stop: f('Stop'), rides: f('Rides'), dropRoute: f('Home by'), dropStop: f('Dropped at'), since: f('Rides since', 'date') },
  },
  staffAttendance: {
    label: 'Staff attendance', needs: 'staffAttendance', see: 'staffAttendance.read', dated: true, classed: false,
    fields: { name: f('Name'), designation: f('Designation'), department: f('Department'), date: f('Date', 'date'), day: f('Day', 'number'), status: f('Status'), late: f('Late') },
  },
  covers: {
    label: 'Lessons covered', needs: 'timetable.cover', see: 'timetable.read', dated: true, classed: true,
    fields: { date: f('Date', 'date'), period: f('Period'), time: f('Time'), class: f('Class'), subject: f('Subject'), teacher: f('Usual teacher'), coveredBy: f('Covered by'), givenBy: f('Arranged by') },
  },
  visitors: {
    label: 'Visitors', needs: 'visitors', see: 'visitors.read', dated: true, classed: false,
    fields: { date: f('Date', 'date'), name: f('Name'), phone: f('Phone'), purpose: f('Why they came'), host: f('To meet'), idType: f('Identity document'), idNumber: f('Document number'),
      photo: f('Photo taken'), vehicle: f('Vehicle'), badgeNo: f('Badge'), inAt: f('In'), outAt: f('Out') },
  },
  gatePasses: {
    label: 'Gate passes', needs: 'visitors.gatePass', see: 'visitors.read', dated: true, classed: true,
    fields: { ...STUDENT, number: f('Pass number'), date: f('Date', 'date'), leaveAt: f('Leaves at'), reason: f('Reason'), collector: f('Collected by'), returns: f('Comes back'),
      state: f('State'), outAt: f('Left at'), askedBy: f('Asked by') },
  },
  pickups: {
    label: 'Children collected', needs: 'visitors.pickup', see: 'visitors.read', dated: true, classed: true,
    fields: { ...STUDENT, date: f('Date', 'date'), at: f('Time'), collector: f('Collected by'), relation: f('Relation'), byCode: f('Showed the family’s code'), recordedBy: f('Checked by') },
  },
} satisfies Record<string, ReportSource>;
export type ReportSourceKey = keyof typeof REPORT_SOURCES;
export const REPORT_SOURCE_KEYS = Object.keys(REPORT_SOURCES) as ReportSourceKey[];

/** The tabs of the Reports page a report can sit on. */
export const REPORT_AREAS = ['Attendance', 'Fees', 'People', 'Learning', 'Registers', 'Government'] as const;
const FieldKey = z.string().regex(/^[a-zA-Z]+$|^custom\.[a-z0-9_]{1,40}$/, 'Choose a field');
export const ReportFilter = z.object({
  field: FieldKey,
  op: z.enum(['is', 'not', 'in', 'notIn', 'above', 'below', 'empty', 'filled']),
  /** `today` stands for the day the report is read. */
  value: z.union([z.string().max(80), z.number(), z.array(z.string().max(80)).max(30)]).optional(),
});
export type ReportFilter = z.infer<typeof ReportFilter>;
export const ReportDef = z.object({
  key: z.string().regex(/^[a-z0-9-]{2,40}$/, 'Use small letters, digits and dashes'),
  title: z.string().trim().min(2, 'Name the report').max(80),
  blurb: z.string().trim().max(300).default(''),
  area: z.enum(REPORT_AREAS).default('Registers'),
  source: z.enum(REPORT_SOURCE_KEYS as [ReportSourceKey, ...ReportSourceKey[]]),
  /** The fields shown, in order (grouped: the fields rows are grouped by). */
  columns: z.array(FieldKey).min(1, 'Choose what it shows').max(40),
  where: z.array(ReportFilter).max(10).default([]),
  /** One row per group of the columns, counting the rows in it and adding up the fields named in `sum`. */
  /** `countOf`: the count is of different values of this field (months unpaid), not of rows. */
  group: z.object({ count: z.string().trim().max(40).default(''), countOf: FieldKey.optional(), sum: z.array(FieldKey).max(8).default([]), avg: z.array(FieldKey).max(8).default([]) }).optional(),
  /** A register laid across: the columns stay down the side, each value of `across` becomes a column holding `value`. */
  /** `sumOf`: the total adds up this number instead of counting the cells (days present beside the day's marks). */
  pivot: z.object({ across: FieldKey, value: FieldKey, total: z.string().trim().max(40).default(''), sumOf: FieldKey.optional() }).optional(),
  sort: z.array(z.object({ field: FieldKey, desc: z.boolean().default(false) })).max(4).default([]),
  /** What it covers with no dates chosen. */
  period: z.enum(['all', 'today', 'month', 'year']).default('all'),
  /** Only the first rows (toppers). */
  limit: z.number().int().min(1).max(1000).optional(),
}).superRefine((d, ctx) => {
  const src = REPORT_SOURCES[d.source] as ReportSource;
  const known = (k: string) => k in src.fields || (!!src.custom && k.startsWith('custom.'));
  const all = [...d.columns, ...d.where.map((w) => w.field), ...(d.group?.sum ?? []), ...(d.group?.avg ?? []), ...(d.group?.countOf ? [d.group.countOf] : []), ...(d.pivot ? [d.pivot.across, d.pivot.value, ...(d.pivot.sumOf ? [d.pivot.sumOf] : [])] : []), ...d.sort.map((s) => s.field)];
  for (const k of all) if (!known(k)) ctx.addIssue({ code: 'custom', path: ['columns'], message: `${src.label} has no ${k}` });
  if (d.group && d.pivot) ctx.addIssue({ code: 'custom', path: ['pivot'], message: 'Group or lay across, not both' });
});
export type ReportDef = z.infer<typeof ReportDef>;
export const ReportDefs = z.array(ReportDef).max(60).refine((l) => new Set(l.map((x) => x.key)).size === l.length, 'Two reports have the same key');

/** The label of a field of a source, the school's own fields by their key until the server names them. */
export const fieldLabel = (source: ReportSourceKey, key: string): string => (REPORT_SOURCES[source].fields as Record<string, SourceField>)[key]?.label ?? key.replace(/^custom\./, '');

/** A register as the engine or a pack ships it, with the defaults filled in. */
export const reg = (d: Omit<ReportDef, 'where' | 'sort' | 'period' | 'blurb' | 'area'> & Partial<Pick<ReportDef, 'where' | 'sort' | 'period' | 'blurb' | 'area'>>): ReportDef =>
  ({ blurb: '', area: 'Registers', where: [], sort: [], period: 'all', ...d });
const ACTIVE = { field: 'status', op: 'is', value: 'active' } as const;

/** India: the registers a school keeps and an inspector asks for (module plan §4 D), and the returns it files. */

/** The registers every school keeps, whatever its country: money in, attendance, exams, people, library, transport and staff. A pack adds its country's own. */
export const BASE_REGISTERS: ReportDef[] = [
  reg({ key: 'day-book', title: 'Daily collection register', blurb: 'Every receipt of the day (or the dates chosen), with how it was paid and who took it.', source: 'payments', period: 'today',
    columns: ['receiptNo', 'paidOn', 'student', 'admissionNo', 'class', 'head', 'method', 'collector', 'amount'], sort: [{ field: 'paidOn', desc: false }, { field: 'receiptNo', desc: false }] }),
  reg({ key: 'collection-by-mode', title: 'Collection by mode', blurb: 'What came in by each way of paying.', source: 'payments', period: 'month', columns: ['method'], group: { count: 'Receipts', sum: ['amount'], avg: [] } }),
  reg({ key: 'collection-by-collector', title: 'Collection by collector', blurb: 'What each person at the desk took.', source: 'payments', period: 'today', columns: ['collector', 'method'], group: { count: 'Receipts', sum: ['amount'], avg: [] } }),
  reg({ key: 'head-wise-collection', title: 'Head-wise collection', blurb: 'What came in under each kind of fee.', source: 'payments', period: 'month', columns: ['head'], group: { count: 'Receipts', sum: ['amount'], avg: [] } }),
  reg({ key: 'concession-register', title: 'Concession register', blurb: 'Every fee billed for less than its full amount, and the concession that took it off.', source: 'invoices', period: 'year',
    columns: ['student', 'admissionNo', 'class', 'category', 'head', 'concession', 'full', 'concessionAmount', 'billed'], where: [{ field: 'concessionAmount', op: 'above', value: 0 }] }),
  reg({ key: 'cheque-register', title: 'Cheque register', blurb: 'Cheques taken, their bank and number, and whether they cleared.', source: 'payments', period: 'month',
    columns: ['paidOn', 'receiptNo', 'student', 'class', 'reference', 'bank', 'status', 'clearedOn', 'amount'], where: [{ field: 'method', op: 'is', value: 'cheque' }] }),
  reg({ key: 'defaulters', title: 'Defaulters', blurb: 'Students with fees past their due date: the months unpaid and what is owed.', source: 'invoices', area: 'Fees',
    columns: ['student', 'admissionNo', 'class'], where: [{ field: 'overdue', op: 'is', value: 'yes' }], group: { count: 'Months unpaid', countOf: 'month', sum: ['owed'], avg: [] } }),
  reg({ key: 'attendance-register', title: 'Monthly attendance register', blurb: 'Each student’s mark for every day of the month, in roll order, with the days present.', source: 'attendance', area: 'Attendance', period: 'month',
    columns: ['class', 'rollNo', 'student'], pivot: { across: 'day', value: 'mark', total: 'Days present', sumOf: 'present' } }),
  reg({ key: 'date-sheet', title: 'Date sheet', blurb: 'Every paper by its day and time, with the class, the room and who invigilates.', source: 'papers', area: 'Learning', period: 'year',
    columns: ['date', 'time', 'class', 'subject', 'room', 'invigilator'], sort: [{ field: 'date', desc: false }, { field: 'time', desc: false }] }),
  reg({ key: 'invigilation-duty', title: 'Invigilation duty', blurb: 'Each teacher’s papers to invigilate, day by day, with the room.', source: 'papers', area: 'Learning', period: 'year',
    columns: ['invigilator', 'date', 'time', 'room', 'class', 'subject'], where: [{ field: 'invigilator', op: 'filled' }], sort: [{ field: 'invigilator', desc: false }, { field: 'date', desc: false }] }),
  reg({ key: 'syllabus-coverage', title: 'Syllabus coverage', blurb: 'How much of the year’s syllabus each class has done, subject by subject.', source: 'syllabus', area: 'Learning',
    columns: ['class', 'subject'], group: { count: 'Topics', sum: [], avg: ['donePct'] } }),
  reg({ key: 'syllabus-by-teacher', title: 'Topics taught by each teacher', blurb: 'The topics each teacher marked as done, class by class.', source: 'syllabus', area: 'Learning',
    columns: ['teacher', 'class', 'subject'], where: [{ field: 'done', op: 'is', value: 'yes' }], group: { count: 'Topics', sum: [], avg: [] } }),
  reg({ key: 'syllabus-late', title: 'Topics running late', blurb: 'Topics whose planned time is over and that are not done yet.', source: 'syllabus', area: 'Learning',
    columns: ['class', 'subject', 'unit', 'topic', 'plannedTo', 'state'], where: [{ field: 'late', op: 'is', value: 'yes' }], sort: [{ field: 'plannedTo', desc: false }] }),
  reg({ key: 'accident-book', title: 'Accident book', blurb: 'Every accident, with what was done and whether the family has read it.', source: 'accidents', period: 'year',
    columns: ['date', 'student', 'class', 'place', 'what', 'done', 'by', 'read'], sort: [{ field: 'date', desc: true }] }),
  reg({ key: 'daycare-register', title: 'Daycare register', blurb: 'Who stayed each day, when they came in and went home, and any late charge.', source: 'daycare', period: 'month',
    columns: ['date', 'student', 'class', 'plan', 'inAt', 'outAt', 'lateMinutes', 'lateCharge'], sort: [{ field: 'date', desc: true }, { field: 'student', desc: false }] }),
  reg({ key: 'given-register', title: 'Kits and uniforms given', blurb: 'What each child was given, by whom, and what was charged.', source: 'given', period: 'year',
    columns: ['date', 'student', 'class', 'item', 'qty', 'charged', 'by'], sort: [{ field: 'date', desc: true }] }),
  reg({ key: 'strength-gender', title: 'Strength by gender', blurb: 'Boys and girls in each class.', source: 'students', area: 'People', columns: ['class', 'gender'], where: [ACTIVE], group: { count: 'Students', sum: [], avg: [] } }),
  reg({ key: 'strength-age', title: 'Strength by age', blurb: 'Students of each age, class by class.', source: 'students', area: 'People', columns: ['class', 'age'], where: [ACTIVE], group: { count: 'Students', sum: [], avg: [] } }),
  reg({ key: 'admission-register', title: 'Admission register', blurb: 'Every child ever admitted, by admission number, with when and why they left.', source: 'students',
    columns: ['admissionNo', 'admittedOn', 'student', 'dob', 'gender', 'guardian', 'address', 'class', 'leftOn', 'leavingReason'], sort: [{ field: 'admissionNo', desc: false }] }),
  reg({ key: 'result-analysis', title: 'Result analysis', blurb: 'The average in each subject of each exam, with the teacher who takes it.', source: 'marks', area: 'Learning',
    columns: ['exam', 'class', 'subject', 'teacher'], group: { count: 'Students', sum: [], avg: ['score'] } }),
  reg({ key: 'toppers', title: 'Toppers', blurb: 'The ten highest totals in each exam (choose a class for its own toppers).', source: 'marks', area: 'Learning',
    columns: ['exam', 'student', 'class'], group: { count: '', sum: ['score'], avg: [] }, limit: 10 }),
  reg({ key: 'accession-register', title: 'Library accession register', blurb: 'Every copy the library has had, by accession number.', source: 'copies',
    columns: ['accession', 'addedOn', 'title', 'author', 'classNo', 'source', 'price', 'condition', 'status'], sort: [{ field: 'addedOn', desc: false }, { field: 'accession', desc: false }] }),
  reg({ key: 'issue-register', title: 'Library issue register', blurb: 'Every loan: which copy went to whom, when it was due and when it came back.', source: 'loans', period: 'month',
    columns: ['issuedOn', 'accession', 'title', 'borrower', 'class', 'dueOn', 'returnedOn', 'outcome', 'fine'], sort: [{ field: 'issuedOn', desc: false }] }),
  reg({ key: 'route-strength', title: 'Route-wise strength', blurb: 'Riders on each route and stop, by the ways they ride.', source: 'riders', columns: ['route', 'stop', 'rides'], group: { count: 'Riders', sum: [], avg: [] } }),
  reg({ key: 'staff-attendance-register', title: 'Staff attendance register', blurb: 'Each member of staff’s mark for every day of the month.', source: 'staffAttendance', period: 'month',
    columns: ['name', 'designation'], pivot: { across: 'day', value: 'status', total: '' } }),
  reg({ key: 'arrangement-register', title: 'Arrangement register', blurb: 'The lessons covered on the day (or the dates chosen): whose class, which period and who took it.', source: 'covers', period: 'today',
    columns: ['date', 'period', 'time', 'class', 'subject', 'teacher', 'coveredBy', 'givenBy'], sort: [{ field: 'date', desc: false }, { field: 'time', desc: false }, { field: 'class', desc: false }] }),
  reg({ key: 'visitor-register', title: 'Visitor register', blurb: 'Everyone who came in on the day (or the dates chosen): who, why, whom they met, their document and their times.', source: 'visitors', period: 'today',
    columns: ['date', 'badgeNo', 'name', 'phone', 'purpose', 'host', 'idType', 'idNumber', 'inAt', 'outAt'], sort: [{ field: 'date', desc: false }, { field: 'inAt', desc: false }] }),
  reg({ key: 'gate-pass-register', title: 'Gate pass register', blurb: 'Every child who left early on a pass: when, why, who collected them and whether they came back.', source: 'gatePasses', period: 'month',
    columns: ['date', 'number', 'student', 'class', 'leaveAt', 'reason', 'collector', 'returns', 'outAt'], where: [{ field: 'state', op: 'in', value: ['approved', 'left'] }], sort: [{ field: 'date', desc: false }, { field: 'leaveAt', desc: false }] }),
  reg({ key: 'pickup-register', title: 'Pick-up register', blurb: 'Each child collected at the gate: by whom, at what time, and how they were checked.', source: 'pickups', period: 'today',
    columns: ['date', 'at', 'student', 'class', 'collector', 'relation', 'byCode', 'recordedBy'], sort: [{ field: 'date', desc: false }, { field: 'at', desc: false }] }),
];
