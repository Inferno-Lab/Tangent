import type { GradingScale, PaymentMethod } from './config.js';
import type { CustomFieldsSetting, FieldDef } from './fields.js';
import type { AddressFormat } from './address.js';
import type { GradingScheme } from './grading.js';
import type { ReportDef } from './report-defs.js';
import type { AssessmentPart, AssessmentStructure } from './assessment.js';
import type { ListItem } from './lists.js';
import { localized } from './i18n.js';
import { DEFAULT_CERTIFICATE_TYPES, type CertificateType } from './certificates.js';

/**
 * Starter packs (docs/one-shot-plan.md §3.2): what a new school starts with, from its country and its curriculum, so it
 * has nothing to set up and changes only what is different for it. A country pack sets how money is taken, the week and the
 * words; a curriculum pack sets grading. The school's own settings win over both, and every value can be changed later.
 */
export interface Curriculum {
  key: string;
  name: string;
  /** Countries it is offered in first; null for every country. */
  countries: string[] | null;
  settings: Record<string, unknown>;
}

const scale = (...rows: [string, number][]): GradingScale => rows.map(([grade, minPct]) => ({ grade, minPct }));
/** A scheme of grades with points (CBSE's grade points, an American GPA). */
const pointsScheme = (key: string, name: string, passPct: number, rows: [string, number, number][], grades?: number[]): GradingScheme =>
  ({ key, name, kind: 'points', passPct, bands: rows.map(([grade, minPct, points]) => ({ grade, minPct, points })), ...(grades ? { grades } : {}) });

/**
 * How an Indian school's year is decided (docs/module-plan.md §4 F): the board's parts and pass marks, and the RTE rule that no
 * child in classes 1 to 8 is held back, save in 5 and 8 after failing a re-exam as well. Every number is the school's to change.
 */
// The three usual kinds stay (a school's exams and its old system's marks name them); the board's own are added.
const IN_EXAMS: ListItem[] = [
  { key: 'unit', name: 'Unit test' }, { key: 'term', name: 'Term exam' }, { key: 'final', name: 'Final exam' }, { key: 'board', name: 'Board exam' },
  { key: 'notebook', name: 'Notebook' }, { key: 'enrichment', name: 'Subject enrichment' }, { key: 'ma', name: 'Multiple assessment' }, { key: 'practical', name: 'Practical' },
  { key: 'reexam', name: 'Re-exam' },
];
const paper = (key: string, name: string, max: number, kinds: string[], x: Partial<AssessmentPart> = {}): AssessmentPart => ({ key, name, max, kinds, how: 'average', best: 1, passPct: 0, ...x });
const struct = (key: string, name: string, grades: number[], parts: AssessmentPart[], x: Partial<AssessmentStructure> = {}): AssessmentStructure => ({
  key, name, grades, subjectKinds: [], parts, passPct: 33, overallPct: 0, graceMarks: 0, graceSubjects: 0, retakeUpTo: 0, minAttendancePct: 0, detention: 'yes', retakeKind: '', words: {}, ...x });
const promoted = { passed: 'Promoted', grace: 'Promoted with grace', retake: 'Re-exam', repeat: 'Detained' };
/** Classes 1 to 8 under the RTE Act: a term's tests and work, then the half-yearly and annual exams. */
const elementary = (board: string, passPct: number): AssessmentStructure[] => {
  // The two exams are parts of their own, so the year waits for the second.
  const parts = [paper('internal', 'Internal assessment', 20, ['unit', 'notebook', 'enrichment']), paper('term', 'Half-yearly exam', 40, ['term']), paper('final', 'Annual exam', 40, ['final'])];
  return [struct(`${board}-1-8`, 'Classes 1 to 8', [1, 2, 3, 4, 6, 7], parts, { passPct, detention: 'never', words: promoted }),
    struct(`${board}-5-8`, 'Classes 5 and 8', [5, 8], parts, { passPct, detention: 'afterRetake', retakeKind: 'reexam', words: promoted })];
};
const board = (key: string, name: string, grades: number[], parts: AssessmentPart[], words: AssessmentStructure['words'], x: Partial<AssessmentStructure> = {}) =>
  struct(key, name, grades, parts, { retakeKind: 'reexam', minAttendancePct: 75, words, ...x });
const theory = (max: number, passPct: number) => paper('theory', 'Theory', max, ['final', 'board'], { how: 'latest', passPct });
const CBSE_WORDS = { passed: 'Pass', grace: 'Pass with grace', retake: 'Compartment', repeat: 'Essential repeat' };
const CISCE_WORDS = { passed: 'Pass', grace: 'Pass with grace', retake: 'Improvement exam', repeat: 'Repeat the year' };
const STATE_WORDS = { passed: 'Pass', grace: 'Pass with grace', retake: 'Supplementary exam', repeat: 'Repeat the year' };
const STRUCTURES: Record<'CBSE' | 'ICSE' | 'State', AssessmentStructure[]> = {
  CBSE: [...elementary('cbse', 33),
    board('cbse-9-10', 'Classes 9 and 10', [9, 10], [paper('internal', 'Internal assessment', 20, ['unit', 'notebook', 'enrichment', 'ma']), paper('exam', 'Annual or board exam', 80, ['final', 'board'], { how: 'latest' })], CBSE_WORDS, { retakeUpTo: 2 }),
    board('cbse-11-12', 'Classes 11 and 12', [11, 12], [theory(80, 33), paper('internal', 'Internal assessment', 20, ['unit', 'ma'], { passPct: 33 })], CBSE_WORDS, { retakeUpTo: 1 }),
    board('cbse-11-12-lab', 'Classes 11 and 12, with a practical', [11, 12], [theory(70, 33), paper('practical', 'Practical', 30, ['practical'], { how: 'latest', passPct: 33 })], CBSE_WORDS, { retakeUpTo: 1, subjectKinds: ['practical'] })],
  ICSE: [...elementary('cisce', 33),
    board('icse-9-10', 'Classes 9 and 10', [9, 10], [paper('internal', 'Internal assessment', 20, ['unit', 'practical', 'ma']), paper('exam', 'Annual or board exam', 80, ['final', 'board'], { how: 'latest' })], CISCE_WORDS, { retakeUpTo: 2 }),
    board('isc-11-12', 'Classes 11 and 12', [11, 12], [theory(80, 35), paper('internal', 'Project work', 20, ['ma'])], CISCE_WORDS, { passPct: 35, retakeUpTo: 2 }),
    board('isc-11-12-lab', 'Classes 11 and 12, with a practical', [11, 12], [theory(70, 35), paper('practical', 'Practical', 30, ['practical'], { how: 'latest', passPct: 35 })], CISCE_WORDS, { passPct: 35, retakeUpTo: 2, subjectKinds: ['practical'] })],
  State: [...elementary('state', 35),
    board('state-9-10', 'Classes 9 and 10', [9, 10], [paper('internal', 'Internal assessment', 20, ['unit', 'ma']), paper('exam', 'Annual or board exam', 80, ['final', 'board'], { how: 'latest' })], STATE_WORDS, { passPct: 35, retakeUpTo: 3 }),
    board('state-11-12', 'Classes 11 and 12', [11, 12], [theory(100, 35)], STATE_WORDS, { passPct: 35, retakeUpTo: 3 }),
    board('state-11-12-lab', 'Classes 11 and 12, with a practical', [11, 12], [theory(70, 35), paper('practical', 'Practical', 30, ['practical'], { how: 'latest', passPct: 35 })], STATE_WORDS, { passPct: 35, retakeUpTo: 3, subjectKinds: ['practical'] })],
};

export const CURRICULA: Curriculum[] = localized([
  { key: 'CBSE', name: 'CBSE', countries: ['IN'], settings: { 'exams.types': IN_EXAMS, 'exams.structures': STRUCTURES.CBSE, 'grading.scale': scale(['A1', 91], ['A2', 81], ['B1', 71], ['B2', 61], ['C1', 51], ['C2', 41], ['D', 33], ['E', 0]), 'grading.passPct': 33,
    'grading.schemes': [pointsScheme('cgpa', 'Grade points (CGPA)', 33, [['A1', 91, 10], ['A2', 81, 9], ['B1', 71, 8], ['B2', 61, 7], ['C1', 51, 6], ['C2', 41, 5], ['D', 33, 4], ['E', 0, 0]], [9, 10])] } },
  { key: 'ICSE', name: 'CISCE (ICSE and ISC)', countries: ['IN'], settings: { 'exams.types': IN_EXAMS, 'exams.structures': STRUCTURES.ICSE, 'grading.scale': scale(['A+', 90], ['A', 75], ['B', 60], ['C', 45], ['D', 33], ['E', 0]), 'grading.passPct': 33 } },
  { key: 'State', name: 'State board', countries: ['IN'], settings: { 'exams.types': IN_EXAMS, 'exams.structures': STRUCTURES.State, 'grading.scale': scale(['A+', 90], ['A', 75], ['B', 60], ['C', 45], ['D', 35], ['E', 0]), 'grading.passPct': 35 } },
  { key: 'British', name: 'English national curriculum (GCSE, A level)', countries: null, settings: { 'grading.scale': scale(['9', 90], ['8', 80], ['7', 70], ['6', 60], ['5', 50], ['4', 40], ['3', 30], ['2', 20], ['1', 10], ['U', 0]), 'grading.passPct': 40 } },
  { key: 'Cambridge', name: 'Cambridge International', countries: null, settings: { 'grading.scale': scale(['A*', 90], ['A', 80], ['B', 70], ['C', 60], ['D', 50], ['E', 40], ['U', 0]), 'grading.passPct': 40 } },
  { key: 'IB', name: 'International Baccalaureate', countries: null, settings: { 'grading.scale': scale(['7', 80], ['6', 70], ['5', 60], ['4', 50], ['3', 40], ['2', 25], ['1', 0]), 'grading.passPct': 50 } },
  { key: 'American', name: 'American (letter grades)', countries: null, settings: { 'grading.scale': scale(['A', 90], ['B', 80], ['C', 70], ['D', 60], ['F', 0]), 'grading.passPct': 60,
    'grading.schemes': [pointsScheme('gpa', 'GPA (4.0)', 60, [['A', 90, 4], ['B', 80, 3], ['C', 70, 2], ['D', 60, 1], ['F', 0, 0]], [9, 10, 11, 12])] } },
  { key: 'International', name: 'Other international', countries: null, settings: {} },
  { key: 'Other', name: 'Other', countries: null, settings: {} },
]);

const method = (key: string, name: string, kind: PaymentMethod['kind']): PaymentMethod => ({ key, name, kind });
/** An identity number a country's schools keep (§3.3.6), as one of the school's own fields with the format it must have. */
const part = (key: AddressFormat[number]['key'], label: string, example: string, pattern?: string, patternHint?: string) => ({ key, label, example, ...(pattern ? { pattern, patternHint } : {}) });
const id = (key: string, label: string, example: string, pattern?: string, patternHint?: string): FieldDef => ({ key, label, kind: 'text', example, standard: true, ...(pattern ? { pattern, patternHint } : {}) });
/** An ID document that runs out (a passport, a visa): its issuer and expiry are kept beside its number. */
const doc = (f: FieldDef): FieldDef => ({ ...f, document: true });
/** A standard field of another kind: a yes or no, a date, a line, or a choice from a list ([key, name] pairs). */
const std = (key: string, label: string, kind: FieldDef['kind'], choices?: [string, string][] | string): FieldDef =>
  ({ key, label, kind, standard: true, ...(Array.isArray(choices) ? { options: choices.map(([k, name]) => ({ key: k, name })) } : choices ? { example: choices } : {}) });

/** A country's ways: how money is taken there, the school week and the words families expect. */
/** A pack's certificates: the starter ones with the country's own names and wording, and any it adds. */
const certificates = (own: Record<string, Partial<CertificateType>>, more: CertificateType[] = []): CertificateType[] =>
  [...DEFAULT_CERTIFICATE_TYPES.map((t) => ({ ...t, ...own[t.key] })), ...more];

/**
 * The fee heads a school in the country usually bills, offered on Fees → Fee structure until it has them. Tuition keeps the key
 * `tuition` the pack's tax certificate counts; a deposit is paid back when the child leaves.
 */
export interface StarterHead { key: string; name: string; concession: boolean; refundable: boolean }
const head = (key: string, name: string, concession = false, refundable = false): StarterHead => ({ key, name, concession, refundable });
export const STARTER_FEE_HEADS: Record<string, StarterHead[]> = {
  IN: [head('registration', 'Registration fee'), head('admission', 'Admission fee'), head('tuition', 'Tuition fee', true), head('annual', 'Annual charges', true), head('caution_deposit', 'Caution deposit', false, true)],
  GB: [head('registration', 'Registration fee'), head('acceptance_deposit', 'Acceptance deposit', false, true), head('tuition', 'Tuition fees', true)],
  US: [head('application', 'Application fee'), head('enrollment', 'Enrollment fee'), head('tuition', 'Tuition', true)],
  AE: [head('registration', 'Registration fee'), head('tuition', 'Tuition fees', true)],
};

/** A register a pack ships (report-defs.ts), with the engine's defaults filled in. */
const reg = (d: Omit<ReportDef, 'where' | 'sort' | 'period' | 'blurb' | 'area'> & Partial<Pick<ReportDef, 'where' | 'sort' | 'period' | 'blurb' | 'area'>>): ReportDef =>
  ({ blurb: '', area: 'Registers', where: [], sort: [], period: 'all', ...d });
const ACTIVE = { field: 'status', op: 'is', value: 'active' } as const;

/** India: the registers a school keeps and an inspector asks for (module plan §4 D), and the returns it files. */
const IN_REGISTERS: ReportDef[] = [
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
  reg({ key: 'rte-register', title: 'RTE register', blurb: 'Children on an RTE free seat (section 12(1)(c)).', source: 'students',
    columns: ['admissionNo', 'student', 'class', 'gender', 'dob', 'admittedOn', 'guardian', 'phone', 'custom.social_category'], where: [{ field: 'category', op: 'is', value: 'rte' }, ACTIVE], sort: [{ field: 'admissionNo', desc: false }] }),
  reg({ key: 'rte-claim', title: 'RTE reimbursement claim', blurb: 'The fees each RTE child was not charged this year: what the school claims back from the state.', source: 'invoices', period: 'year',
    columns: ['student', 'admissionNo', 'class'], where: [{ field: 'category', op: 'is', value: 'rte' }], group: { count: '', sum: ['concessionAmount'], avg: [] } }),
  reg({ key: 'attendance-register', title: 'Monthly attendance register', blurb: 'Each student’s mark for every day of the month, in roll order, with the days present.', source: 'attendance', area: 'Attendance', period: 'month',
    columns: ['class', 'rollNo', 'student'], pivot: { across: 'day', value: 'mark', total: 'Days present', sumOf: 'present' } }),
  reg({ key: 'date-sheet', title: 'Date sheet', blurb: 'Every paper by its day and time, with the class, the room and who invigilates.', source: 'papers', area: 'Learning', period: 'year',
    columns: ['date', 'time', 'class', 'subject', 'room', 'invigilator'], sort: [{ field: 'date', desc: false }, { field: 'time', desc: false }] }),
  reg({ key: 'invigilation-duty', title: 'Invigilation duty', blurb: 'Each teacher’s papers to invigilate, day by day, with the room.', source: 'papers', area: 'Learning', period: 'year',
    columns: ['invigilator', 'date', 'time', 'room', 'class', 'subject'], where: [{ field: 'invigilator', op: 'filled' }], sort: [{ field: 'invigilator', desc: false }, { field: 'date', desc: false }] }),
  reg({ key: 'tabulation', title: 'Tabulation register', blurb: 'Each student’s marks in every subject of each exam, in roll order, with the total.', source: 'marks', area: 'Learning', period: 'year',
    columns: ['class', 'exam', 'rollNo', 'student'], pivot: { across: 'subject', value: 'score', total: 'Total', sumOf: 'score' } }),
  reg({ key: 'strength-category', title: 'Strength by category', blurb: 'Students in each social category, class by class.', source: 'students', area: 'People', columns: ['class', 'custom.social_category'], where: [ACTIVE], group: { count: 'Students', sum: [], avg: [] } }),
  reg({ key: 'strength-gender', title: 'Strength by gender', blurb: 'Boys and girls in each class.', source: 'students', area: 'People', columns: ['class', 'gender'], where: [ACTIVE], group: { count: 'Students', sum: [], avg: [] } }),
  reg({ key: 'strength-age', title: 'Strength by age', blurb: 'Students of each age, class by class.', source: 'students', area: 'People', columns: ['class', 'age'], where: [ACTIVE], group: { count: 'Students', sum: [], avg: [] } }),
  reg({ key: 'tc-register', title: 'TC register', blurb: 'Every leaving certificate issued, by its number.', source: 'certificates',
    columns: ['number', 'issuedOn', 'student', 'admissionNo', 'class', 'purpose'], where: [{ field: 'type', op: 'is', value: 'transfer' }, { field: 'state', op: 'is', value: 'issued' }], sort: [{ field: 'number', desc: false }] }),
  reg({ key: 'admission-register', title: 'Admission register', blurb: 'Every child ever admitted, by admission number, with when and why they left.', source: 'students',
    columns: ['admissionNo', 'admittedOn', 'student', 'dob', 'gender', 'guardian', 'address', 'class', 'leftOn', 'leavingReason'], sort: [{ field: 'admissionNo', desc: false }] }),
  reg({ key: 'tabulation-register', title: 'Tabulation register', blurb: 'Each student’s marks in every subject of each exam, with the total.', source: 'marks', area: 'Learning',
    columns: ['exam', 'class', 'rollNo', 'student'], pivot: { across: 'subject', value: 'score', total: 'Total' } }),
  reg({ key: 'result-analysis', title: 'Result analysis', blurb: 'The average in each subject of each exam, with the teacher who takes it.', source: 'marks', area: 'Learning',
    columns: ['exam', 'class', 'subject', 'teacher'], group: { count: 'Students', sum: [], avg: ['score'] } }),
  reg({ key: 'toppers', title: 'Toppers', blurb: 'The ten highest totals in each exam (choose a class for its own toppers).', source: 'marks', area: 'Learning',
    columns: ['exam', 'student', 'class'], group: { count: '', sum: ['score'], avg: [] }, limit: 10 }),
  reg({ key: 'accession-register', title: 'Library accession register', blurb: 'Every book and item, by accession number.', source: 'books',
    columns: ['accession', 'addedOn', 'title', 'author', 'isbn', 'category', 'shelf', 'copies'], sort: [{ field: 'accession', desc: false }] }),
  reg({ key: 'route-strength', title: 'Route-wise strength', blurb: 'Riders on each route and stop.', source: 'riders', columns: ['route', 'stop'], group: { count: 'Riders', sum: [], avg: [] } }),
  reg({ key: 'staff-attendance-register', title: 'Staff attendance register', blurb: 'Each member of staff’s mark for every day of the month.', source: 'staffAttendance', period: 'month',
    columns: ['name', 'designation'], pivot: { across: 'day', value: 'status', total: '' } }),
  reg({ key: 'udise-students', title: 'UDISE+ student profile', blurb: 'The pupil details UDISE+ asks for, one row a child, from each student’s record.', source: 'students', area: 'Government',
    columns: ['custom.pen', 'student', 'gender', 'dob', 'class', 'section', 'rollNo', 'admissionNo', 'admittedOn', 'custom.social_category', 'custom.religion', 'custom.minority', 'custom.mother_tongue',
      'custom.cwsn', 'custom.cwsn_type', 'custom.bpl', 'custom.aadhaar', 'custom.apaar', 'guardian', 'phone', 'address'], where: [ACTIVE], sort: [{ field: 'grade', desc: false }, { field: 'section', desc: false }, { field: 'rollNo', desc: false }] }),
  reg({ key: 'board-registration', title: 'Board registration list, IX and XI', blurb: 'The candidates the board registers, with the details its form asks for.', source: 'students', area: 'Government',
    columns: ['class', 'rollNo', 'student', 'dob', 'gender', 'guardian', 'custom.social_category', 'custom.cwsn', 'custom.aadhaar', 'custom.apaar'], where: [ACTIVE, { field: 'grade', op: 'in', value: ['9', '11'] }] }),
  reg({ key: 'board-loc', title: 'List of candidates, X and XII', blurb: 'The candidates the school sends for the board exams.', source: 'students', area: 'Government',
    columns: ['class', 'rollNo', 'student', 'dob', 'gender', 'guardian', 'custom.social_category', 'custom.cwsn', 'custom.aadhaar', 'custom.apaar'], where: [ACTIVE, { field: 'grade', op: 'in', value: ['10', '12'] }] }),
];

/** The UK and the US: the returns their states ask for, from the same standard fields. */
const GB_REGISTERS: ReportDef[] = [
  reg({ key: 'census-pupils', title: 'School census: pupils', blurb: 'The pupil details the school census asks for each term.', source: 'students', area: 'Government',
    columns: ['custom.upn', 'familyName', 'givenName', 'gender', 'dob', 'class', 'admittedOn', 'custom.sen', 'custom.fsm', 'custom.ethnicity', 'custom.first_language'], where: [ACTIVE] }),
  reg({ key: 'attendance-sessions', title: 'Attendance by session codes', blurb: 'Each pupil’s attendance code for every day of the month.', source: 'attendance', area: 'Attendance', period: 'month',
    columns: ['class', 'student'], pivot: { across: 'day', value: 'mark', total: 'Present', sumOf: 'present' } }),
];
const US_REGISTERS: ReportDef[] = [
  reg({ key: 'state-enrollment', title: 'State enrollment report', blurb: 'Each student with the details state enrollment reporting asks for.', source: 'students', area: 'Government',
    columns: ['custom.state_id', 'familyName', 'givenName', 'gender', 'dob', 'grade', 'admittedOn', 'custom.iep', 'custom.plan_504', 'custom.english_learner', 'custom.home_language'], where: [ACTIVE] }),
  reg({ key: 'attendance-days', title: 'Attendance days by student', blurb: 'Days present this month, student by student, for state attendance reporting.', source: 'attendance', area: 'Attendance', period: 'month',
    columns: ['class', 'student'], group: { count: 'Days marked', sum: ['present'], avg: [] } }),
];

export const COUNTRY_PACKS: Record<string, Record<string, unknown>> = {
  IN: {
    'privacy.consentAge': 18, 'privacy.consentRequired': true, 'privacy.photoConsent': true,
    'privacy.notice': '{school} keeps the personal data it needs to run the school: who your child is, their attendance, homework, results, fees and messages. We use it only for that, never for advertising, and we do not sell it. We follow the Digital Personal Data Protection Act, 2023: a parent or guardian consents for a child under 18. You may ask for a summary of your data, its correction or its erasure, and name someone to act for you; write to our grievance officer, below.',
    'fees.paymentMethods': [method('cash', 'Cash', 'cash'), method('upi', 'UPI', 'wallet'), method('card', 'Card', 'card'), method('netbanking', 'Net banking', 'bank'), method('cheque', 'Cheque', 'cheque')],
    // Wings as Indian schools name them; Nursery, LKG and UKG are grades -2 to 0.
    'classes.wings': [{ key: 'preprimary', name: 'Pre-primary', grades: [-2, -1, 0] }, { key: 'primary', name: 'Primary', grades: [1, 2, 3, 4, 5] },
      { key: 'middle', name: 'Middle', grades: [6, 7, 8] }, { key: 'secondary', name: 'Secondary', grades: [9, 10] }, { key: 'senior', name: 'Senior secondary', grades: [11, 12] }],
    // Co-scholastic areas on the boards' scales (3 points to class 8, 5 from 9), and height and weight written in each term.
    'results.areas': [
      ...(['Work education', 'Art education', 'Health and physical education', 'Discipline'] as const).flatMap((name, i) => [
        { key: `co${i}_1_8`, name, group: 'Co-scholastic areas', grades: [1, 2, 3, 4, 5, 6, 7, 8], scale: ['A', 'B', 'C'] },
        { key: `co${i}_9_12`, name, group: 'Co-scholastic areas', grades: [9, 10, 11, 12], scale: ['A', 'B', 'C', 'D', 'E'] }]),
      { key: 'height', name: 'Height (cm)', group: 'Health status', grades: [], scale: [] }, { key: 'weight', name: 'Weight (kg)', group: 'Health status', grades: [], scale: [] },
    ],
    // The NEP Holistic Progress Card to class 8, the board's report card after; one layout, a heading each.
    'documents.templates': { reportCard: { size: 'A4', blocks: [
      { kind: 'school' },
      { kind: 'heading', text: 'Holistic Progress Card: {exam}', wings: ['preprimary', 'primary', 'middle'] },
      { kind: 'heading', text: 'Report card: {exam}', wings: ['secondary', 'senior'] },
      { kind: 'fact', text: 'Student', value: '{student} ({admissionNo})' },
      { kind: 'fact', text: 'Class and roll number', value: '{class} · {rollNo}' },
      { kind: 'fact', text: 'Date of birth', value: '{dob}' },
      { kind: 'fact', text: 'Mother', value: '{mother}', when: 'mother' },
      { kind: 'fact', text: 'Father', value: '{father}', when: 'father' },
      { kind: 'rule' },
      { kind: 'items' },
      { kind: 'rule' },
      { kind: 'fact', text: 'Overall', value: '{percent}% · grade {grade}', bold: true, wings: ['secondary', 'senior'] },
      { kind: 'fact', text: 'Overall grade', value: '{grade}', bold: true, wings: ['preprimary', 'primary', 'middle'] },
      { kind: 'fact', text: 'Result', value: '{result}' },
      { kind: 'text', text: '{remark}', when: 'remark' },
      { kind: 'signatures', value: 'Class teacher\n{@Principal}\n{@Guardian}' },
    ] } },
    // A subject's kind decides its structure (one with a practical is marked 70 and 30) and how the report card lists it.
    'classes.subjectKinds': [{ key: 'scholastic', name: 'Scholastic' }, { key: 'practical', name: 'With a practical' }, { key: 'language1', name: 'First language' },
      { key: 'language2', name: 'Second language' }, { key: 'language3', name: 'Third language' }, { key: 'additional', name: 'Additional subject' },
      { key: 'coscholastic', name: 'Co-scholastic' }, { key: 'internal', name: 'Internal only' }],
    'calendar.weekStarts': 'mon', 'calendar.weeklyOff': ['sun'], 'leave.reasons': ['Unwell', 'Family function', 'Travel', 'Appointment', 'Other'],
    'visitors.idTypes': ['Aadhaar card', 'Driving licence', 'Passport', 'Voter ID', 'PAN card', 'Other'],
    'fees.refundApprovalAbove': 5000, 'app.languages': ['en', 'hi', 'gu'],
    'tax.name': 'GST', 'tax.numberLabel': 'GSTIN', 'tax.code': '999293', 'tax.codeLabel': 'SAC', 'tax.ratePct': 18, 'tax.inclusive': true,
    // An RTE free seat (Right to Education Act, section 12(1)(c)): the child pays nothing on any head that takes concessions; the
    // school claims it back from the state (the RTE register).
    'fees.categories': [{ key: 'rte', name: 'RTE free seat' }], 'reports.registers': IN_REGISTERS,
    'fees.concessions': [{ key: 'rte', name: 'RTE free seat', who: 'category', fromChild: 2, categories: ['rte'], grades: [], heads: [], kind: 'percent', amount: 100 }],
    // The tuition fee certificate parents file for section 80C: April to March, tuition alone.
    'tax.yearStarts': '04-01', 'fees.taxStatementHeads': ['tuition'], 'fees.taxStatementTitle': 'Tuition fee certificate (section 80C)',
    'fees.taxStatementNote': 'Certified that the amounts above were paid as tuition fees for the full-time education of the child named. They do not include any development fee, donation, transport or other charge.',
    'tax.split': [{ name: 'CGST', sharePct: 50 }, { name: 'SGST', sharePct: 50 }],
    'people.addressFormat': [part('line1', 'House and street', '12, Park Street'), part('line2', 'Area or locality', 'Near the post office'), part('city', 'City or town', 'Pune'), part('region', 'State', 'Maharashtra'), part('postcode', 'PIN code', '411001', '^\\d{6}$', 'A PIN code has 6 digits.')],
    'fields.custom': {
      // What the UDISE+ student form, the admission register and the TC ask for.
      student: [id('aadhaar', 'Aadhaar number', '1234 5678 9012', '^\\d{12}$', 'An Aadhaar number has 12 digits.'), id('apaar', 'APAAR ID', '123456789012', '^\\d{12}$', 'An APAAR ID has 12 digits.'), doc(id('passport', 'Passport number', 'A1234567')),
        id('pen', 'PEN (UDISE+ student number)', '12345678901', '^\\d{11}$', 'A PEN has 11 digits.'),
        std('social_category', 'Social category', 'choice', [['general', 'General'], ['sc', 'SC'], ['st', 'ST'], ['obc', 'OBC'], ['ews', 'EWS']]),
        std('religion', 'Religion', 'choice', [['hindu', 'Hindu'], ['muslim', 'Muslim'], ['christian', 'Christian'], ['sikh', 'Sikh'], ['buddhist', 'Buddhist'], ['jain', 'Jain'], ['parsi', 'Parsi'], ['other', 'Other']]),
        std('minority', 'From a minority community', 'yesno'), std('mother_tongue', 'Mother tongue', 'text', 'Marathi'), std('nationality', 'Nationality', 'text', 'Indian'),
        std('cwsn', 'Child with special needs', 'yesno'), std('cwsn_type', 'Kind of special need', 'text', 'Low vision'), std('bpl', 'Below the poverty line', 'yesno'),
        std('rte', 'Admitted under the RTE quota', 'yesno'), std('previous_school', 'Previous school', 'text', 'Green Field School, Pune'), std('previous_tc_no', 'Previous school’s TC number', 'text', '2025/118'),
        std('previous_tc_date', 'Previous school’s TC date', 'date'), std('first_class', 'Class first admitted to', 'text', 'Class 1'), id('caste_certificate', 'Caste certificate number', 'MH/2025/123456'),
        // What a transfer certificate says beside the record, filled in before it is issued.
        std('activities', 'NCC, scouts or games', 'text', 'NCC cadet, school football team'), std('conduct', 'Conduct', 'text', 'Good')],
      // Each parent at admission, as the admission form and UDISE+ ask.
      guardian: [std('occupation', 'Occupation', 'text', 'Engineer'), std('qualification', 'Highest qualification', 'text', 'Graduate'), std('annual_income', 'Yearly income', 'number', '360000')],
      // The numbers a board and UDISE+ know the school by, printed on a TC and in the returns.
      school: [id('affiliation_no', 'Board affiliation number', '1130123'), id('school_code', 'Board school code', '12345'), id('udise', 'UDISE code', '27251234567', '^\\d{11}$', 'A UDISE code has 11 digits.'),
        std('trust', 'Trust or society', 'text', 'Sunrise Education Trust')],
      staff: [id('pan', 'PAN', 'ABCDE1234F', '^[A-Z]{5}\\d{4}[A-Z]$', 'A PAN has 10 characters, like ABCDE1234F.'), id('aadhaar', 'Aadhaar number', '1234 5678 9012', '^\\d{12}$', 'An Aadhaar number has 12 digits.')],
    },
    // The transfer certificate as Indian boards ask for it (CBSE's about 25 facts), one under another.
    'certificates.types': certificates({ transfer: { name: 'Transfer certificate', text: 'Name: {student}\nAdmission number: {admissionNo}\nFather’s name: {father}\nMother’s name: {mother}\nNationality: {custom.nationality}\nSocial category: {custom.social_category}\nDate of birth: {dob} ({dobInWords})\nDate of admission: {admittedOn}\nClass last studied: {class} ({classInWords})\nLast exam and its result: {lastResult}\nSubjects studied: {subjects}\nQualified for promotion: {promoted}\nFees paid up to: {feesPaidUpTo}\nFee concession: {concession}\nWorking days: {workingDays}\nDays present: {daysPresent}\nNCC, scouts or games: {custom.activities}\nConduct: {custom.conduct}\nDate of application: {appliedOn}\nDate of leaving: {leftOn}\nReason for leaving: {leavingReason}\nDate of issue: {date}\nAffiliation number: {school.affiliation_no}\nUDISE code: {school.udise}' } }),
  },
  GB: {
    'privacy.consentAge': 13, 'privacy.consentRequired': true, 'privacy.photoConsent': true,
    'privacy.notice': "{school} is the controller of the personal data it keeps to educate and look after your child: who they are, their attendance, work, results, fees and messages. We use it under UK GDPR and the Data Protection Act 2018, for our public task and to keep children safe, never for advertising. You may ask for a copy of your data, its correction or erasure, and complain to the Information Commissioner's Office. Our data protection officer's details are below.",
    'fees.paymentMethods': [method('cash', 'Cash', 'cash'), method('card', 'Card', 'card'), method('bank', 'Bank transfer', 'bank'), method('direct-debit', 'Direct Debit', 'bank'), method('cheque', 'Cheque', 'cheque')],
    'calendar.weekStarts': 'mon', 'calendar.weeklyOff': ['sat', 'sun'], 'leave.reasons': ['Illness', 'Medical appointment', 'Family', 'Religious observance', 'Other'],
    'visitors.idTypes': ['Passport', 'Driving licence', 'Citizen card', 'Other'],
    // Schools in England keep a morning and an afternoon register and report absence in sessions.
    'attendance.registers': 'ampm', 'attendance.pmFrom': '13:00',
    'vocab.words': { en: { student: { one: 'Pupil' }, guardian: { one: 'parent' }, principal: { one: 'head teacher' }, class: { one: 'form' } } }, 'fees.refundApprovalAbove': 100,
    'tax.name': 'VAT', 'tax.numberLabel': 'VAT registration number', 'tax.ratePct': 20, 'tax.inclusive': true, 'tax.yearStarts': '04-06', 'reports.registers': GB_REGISTERS,
    'people.addressFormat': [part('line1', 'Address line 1', '12 Park Road'), part('line2', 'Address line 2', 'Flat 4'), part('city', 'Town', 'Reading'), part('region', 'County', 'Berkshire'), part('postcode', 'Postcode', 'RG1 1AA', '^[A-Z]{1,2}\\d[A-Z\\d]? ?\\d[A-Z]{2}$', 'Like SW1A 1AA.')],
    'fields.custom': {
      // What the school census asks for.
      student: [id('upn', 'UPN', 'A12345678901B', '^[A-Z]\\d{11}[0-9A-Z]$', 'A UPN has 13 characters: a letter, 11 digits and a last digit or letter.'), id('uln', 'ULN', '1234567890', '^\\d{10}$', 'A ULN has 10 digits.'),
        id('former_upn', 'Former UPN', 'A12345678901B'), std('ethnicity', 'Ethnicity', 'text', 'White British'), std('first_language', 'First language', 'text', 'English'),
        std('sen', 'SEN provision', 'choice', [['n', 'No special educational need'], ['k', 'SEN support'], ['e', 'Education, health and care plan']]),
        std('fsm', 'Eligible for free school meals', 'yesno'), std('service_child', 'Service child', 'yesno'),
        // What a leaving report and a reference say beside the record.
        std('conduct', 'Behaviour', 'text', 'Excellent'), std('activities', 'Clubs, sport and responsibilities', 'text', 'School council, netball team')],
      guardian: [std('parental_responsibility', 'Has parental responsibility', 'yesno')],
      school: [id('urn', 'URN', '100000', '^\\d{6}$', 'A URN has 6 digits.'), id('dfe_number', 'DfE number', '123/4567', '^\\d{3}/?\\d{4}$', 'A DfE number is the authority’s 3 digits and the school’s 4.')],
      staff: [id('ni', 'National Insurance number', 'QQ 12 34 56 C', '^[A-Z]{2}\\d{6}[A-D]$', 'Like QQ123456C.')],
    },
    // A leaving report and a reference, as schools in England write them for the next school or an employer.
    'certificates.types': certificates({
      transfer: { name: 'Leaving report', text: '{student} attended {school} from {admittedOn} to {leftOn}, leaving from {class}.\nAttendance this year: {attendancePct} ({daysPresent} of {workingDays} days).\nSubjects: {subjects}\nLast results: {lastResult}\nBehaviour: {custom.conduct}\nClubs, sport and responsibilities: {custom.activities}\nUPN: {custom.upn}. School URN: {school.urn}.' },
    }, [{ key: 'reference', name: 'Reference', text: 'I am pleased to write about {student}, a pupil at {school} since {admittedOn}, now in {class}.\nAttendance this year: {attendancePct}.\nBehaviour: {custom.conduct}\nClubs, sport and responsibilities: {custom.activities}\nLast results: {lastResult}\nWritten for {purpose}.', series: '', fee: 0, noDues: false, families: true, leavers: true, once: false, duplicates: true, duplicateFee: 0 }]),
  },
  US: {
    'privacy.consentAge': 13, 'privacy.consentRequired': true, 'privacy.photoConsent': true,
    'privacy.notice': "{school} keeps education records to run the school: who your child is, their attendance, work, grades, fees and messages. Under FERPA you may inspect your child's records, ask us to correct them, and consent before we share them, except as the law allows. We do not use them for advertising. For children under 13 we follow COPPA. Our records officer's details are below.",
    'fees.paymentMethods': [method('cash', 'Cash', 'cash'), method('card', 'Card', 'card'), method('check', 'Check', 'cheque'), method('ach', 'ACH transfer', 'bank')],
    'calendar.weekStarts': 'sun', 'calendar.weeklyOff': ['sat', 'sun'], 'leave.reasons': ['Sick', 'Medical appointment', 'Family', 'Religious holiday', 'Other'],
    'visitors.idTypes': ['Driver’s license', 'State ID', 'Passport', 'Other'],
    'fees.refundApprovalAbove': 100, 'app.languages': ['en'], 'tax.name': 'Sales tax', 'tax.numberLabel': 'Tax ID',
    // Tuition paid in the calendar year, for the states that give a K-12 tuition credit or deduction.
    'fees.taxStatementTitle': 'Statement of tuition paid', 'fees.taxStatementNote': 'Tuition paid to the school in the year shown, for your tax records. It does not include fines or charges that are not tuition.',
    'fees.taxStatementHeads': ['tuition'], 'reports.registers': US_REGISTERS,
    'people.addressFormat': [part('line1', 'Street address', '1200 Oak Street'), part('line2', 'Apartment, suite', 'Apt 4B'), part('city', 'City', 'Springfield'), part('region', 'State', 'IL'), part('postcode', 'ZIP code', '62701', '^\\d{5}(-\\d{4})?$', 'A ZIP code has 5 digits, or 5 and 4.')],
    // What state enrolment reports ask for.
    'fields.custom': { student: [id('state_id', 'State student ID', '1234567890'), std('iep', 'Has an IEP', 'yesno'), std('plan_504', 'Has a 504 plan', 'yesno'),
      std('english_learner', 'English learner', 'yesno'), std('home_language', 'Home language', 'text', 'Spanish')],
      school: [id('nces_id', 'NCES school ID', '170993000943', '^\\d{12}$', 'An NCES school ID has 12 digits.'), id('state_school_id', 'State school ID', '0123')] },
    // A transcript: every year's courses and grades, as the next school or a college asks.
    'certificates.types': certificates({}, [{ key: 'transcript', name: 'Transcript', text: 'Student: {student}, born {dob}. State student ID: {custom.state_id}\nEnrolled at {school} since {admittedOn}.\n{results}\nAttendance this year: {attendancePct}.\nNCES school ID: {school.nces_id}', series: 'TR-{yyyy}-{seq:4}', fee: 0, noDues: false, families: true, leavers: true, once: false, duplicates: true, duplicateFee: 0 }]),
  },
  AE: {
    'privacy.consentAge': 18, 'privacy.consentRequired': true, 'privacy.photoConsent': true,
    'privacy.notice': '{school} keeps the personal data it needs to run the school: who your child is, their attendance, work, results, fees and messages. We follow the Personal Data Protection Law (Federal Decree-Law No. 45 of 2021) and the rules of the education authority: a parent or guardian consents for a child under 18. You may ask for access to your data, its correction or erasure; write to our data protection officer, below.',
    'fees.paymentMethods': [method('cash', 'Cash', 'cash'), method('card', 'Card', 'card'), method('bank', 'Bank transfer', 'bank'), method('cheque', 'Cheque', 'cheque')],
    'calendar.weekStarts': 'mon', 'calendar.weeklyOff': ['sat', 'sun'], 'leave.reasons': ['Illness', 'Medical appointment', 'Family', 'Travel', 'Religious observance', 'Other'],
    'fees.refundApprovalAbove': 500, 'app.languages': ['en'],
    'tax.name': 'VAT', 'tax.numberLabel': 'TRN', 'tax.ratePct': 5, 'tax.inclusive': true,
    'people.addressFormat': [part('line1', 'Building and street', 'Villa 12, Street 7'), part('line2', 'Area', 'Al Barsha 2'), part('city', 'City', 'Dubai'), part('region', 'Emirate', 'Dubai'), part('postcode', 'P.O. Box', '123456')],
    'fields.custom': {
      student: [doc(id('emirates_id', 'Emirates ID', '784-1990-1234567-1', '^784\\d{12}$', 'An Emirates ID has 15 digits and starts 784.')), doc(id('passport', 'Passport number', 'A1234567')), doc(id('visa', 'Residence visa number', '201/2026/1234567'))],
      staff: [doc(id('emirates_id', 'Emirates ID', '784-1990-1234567-1', '^784\\d{12}$', 'An Emirates ID has 15 digits and starts 784.')), doc(id('passport', 'Passport number', 'A1234567'))],
      // The licence the education regulator (KHDA, ADEK, SPEA or the ministry) issues, and the curriculum it is licensed for.
      school: [id('licence_no', 'Education licence number', '123456'), std('regulator', 'Regulator', 'text', 'KHDA')],
    },
  },
};

/** The curricula offered for a country: its own first, then those taught anywhere. */
export const curriculaFor = (country: string): Curriculum[] =>
  [...CURRICULA.filter((c) => c.countries?.includes(country)), ...CURRICULA.filter((c) => !c.countries)];

/** What a new school starts with: its country's pack, then its curriculum's (curriculum wins where both set a value). */
export function packSettings(country: string, curriculum: string): Record<string, unknown> {
  return { ...(COUNTRY_PACKS[country] ?? {}), ...(CURRICULA.find((c) => c.key === curriculum)?.settings ?? {}) };
}

/**
 * The school's fields with every standard field its country's pack declares kept: one taken out comes back hidden, and each keeps
 * the pack's key, kind and format, so what reads it by key (an export, a document, a return) always finds it.
 */
export function keepStandardFields(value: CustomFieldsSetting, country: string): CustomFieldsSetting {
  const pack = (COUNTRY_PACKS[country]?.['fields.custom'] ?? {}) as CustomFieldsSetting;
  const out: CustomFieldsSetting = { ...value };
  for (const [entity, defs] of Object.entries(pack) as [keyof CustomFieldsSetting, FieldDef[] | undefined][]) {
    const mine = [...(value[entity] ?? [])];
    for (const d of defs ?? []) {
      const at = mine.findIndex((f) => f.key === d.key);
      if (at < 0) mine.push({ ...d, hidden: true });
      else mine[at] = { ...mine[at]!, kind: d.kind, options: d.options ?? mine[at]!.options, pattern: d.pattern, patternHint: d.patternHint, document: d.document, standard: true };
    }
    out[entity] = mine.slice(0, 30);
  }
  return out;
}

/** A pack's version: a fingerprint of what it gives, so any change to a pack is a new version without anyone numbering it. */
export function packVersion(country: string, curriculum: string): string {
  let h = 0x811c9dc5;
  for (const ch of JSON.stringify(packSettings(country, curriculum))) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** What a school was last given from the packs (kept in its meta `packs.given`). */
export interface PackGiven { country: string; curriculum: string; version: string; at: string }

/**
 * The example for a school's own field or address part when its saved setting has none (saved before examples existed):
 * the country pack's, by key, else null.
 */
export function packExample(country: string, what: 'address' | 'field', key: string): string | null {
  const pack = COUNTRY_PACKS[country];
  if (!pack) return null;
  if (what === 'address') return ((pack['people.addressFormat'] as AddressFormat | undefined) ?? []).find((p) => p.key === key)?.example ?? null;
  return Object.values((pack['fields.custom'] as Record<string, FieldDef[]> | undefined) ?? {}).flat().find((f) => f.key === key)?.example ?? null;
}
