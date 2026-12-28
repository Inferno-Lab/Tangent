import type { GradingScale, PaymentMethod } from './config.js';
import type { CustomFieldsSetting, FieldDef } from './fields.js';
import type { AddressFormat } from './address.js';
import type { GradingScheme } from './grading.js';
import { BASE_REGISTERS, reg as ENGINE_REG, type ReportDef } from './report-defs.js';
import type { AssessmentPart, AssessmentStructure } from './assessment.js';
import type { ListItem } from './lists.js';
import type { LearningGoal } from './syllabus.js';
import { localized } from './i18n.js';
import { DEFAULT_CERTIFICATE_TYPES, type CertificateType } from './certificates.js';
import { ROLE_TEMPLATES, type Permission, type RoleTemplate } from './permissions.js';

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
    board('cbse-9-10', 'Classes 9 and 10', [9, 10], [paper('internal', 'Internal assessment', 20, ['unit', 'notebook', 'enrichment', 'ma', 'homework']), paper('exam', 'Annual or board exam', 80, ['final', 'board'], { how: 'latest' })], CBSE_WORDS, { retakeUpTo: 2 }),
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
  { key: 'CBSE', name: 'CBSE', countries: ['IN'], settings: { 'exams.reevaluation': true, 'exams.types': IN_EXAMS, 'exams.structures': STRUCTURES.CBSE, 'grading.scale': scale(['A1', 91], ['A2', 81], ['B1', 71], ['B2', 61], ['C1', 51], ['C2', 41], ['D', 33], ['E', 0]), 'grading.passPct': 33,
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
/** A student's own number: an import may name the student by it instead of the admission number. */
const own = (f: FieldDef): FieldDef => ({ ...f, finds: true });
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

// india-pack: the 13 curricular goals of the foundation stage (national curriculum framework, 2022), by area of development.
const FOUNDATION_GOALS: LearningGoal[] = ([
  ['Physical development', ['Keeps healthy and safe habits', 'Uses the senses sharply', 'Has a fit and flexible body']],
  ['Social, emotional and ethical development', ['Understands and manages feelings and gets along with others', 'Enjoys being useful and helping', 'Cares for nature and living things']],
  ['Cognitive development', ['Makes sense of the world by observing and reasoning', 'Understands numbers, shapes and measures']],
  ['Language and literacy', ['Talks and listens well every day in two languages', 'Reads and writes with ease in the first language', 'Begins to read and write in a second language']],
  ['Aesthetic and cultural development', ['Expresses ideas and feelings through art, music and movement']],
  ['Learning habits', ['Pays attention, finishes work and joins in at school']],
] as [string, string[]][]).flatMap(([group, names]) => names.map((name) => ({ name, group }))).map((g, i) => ({ key: `cg${i + 1}`, ...g, grades: [-3, -2, -1, 0, 1, 2] }));
// The people who look after children's wellbeing and health read every child's record and family, and meet families.
const CARE: Permission[] = ['web.use', 'students.read', 'students.contacts', 'classes.all', 'attendance.read', 'exams.read', 'diary.read', 'notices.read', 'messages.read', 'messages.write',
  'meetings.read', 'meetings.manage', 'approvals.read'];
const TEACHES = ROLE_TEMPLATES.find((r) => r.key === 'teacher')!.permissions;

/**
 * The jobs schools in a country have (module plan §14): what they call the starting roles they share, and the ones they add.
 * A new school starts with these; the console's Starting roles stay the base, and a name the console changed is kept.
 */
export const ROLE_PACKS: Record<string, { names: { key: string; name: string }[]; add: RoleTemplate[] }> = {
  IN: {
    names: [{ key: 'office', name: 'Office superintendent' }, { key: 'exams_officer', name: 'Exam in-charge' }, { key: 'transport', name: 'Transport in-charge' }, { key: 'front_desk', name: 'Receptionist' }],
    add: [
      { key: 'pet', name: 'Physical education teacher', description: 'Games and physical education: their classes, sports days and the events they run.', permissions: [...TEACHES, 'events.write'] },
      { key: 'counsellor', name: 'Counsellor', description: 'Every child’s wellbeing: reads their record and attendance, and meets their family.', permissions: CARE },
      { key: 'nurse', name: 'Nurse', description: 'The sick room: reads every child’s record and family, and sends a child home with the office.', permissions: [...CARE, 'visitors.read'] },
    ],
  },
  GB: {
    names: [{ key: 'principal', name: 'Head teacher' }, { key: 'coordinator', name: 'Head of year' }, { key: 'accountant', name: 'Bursar' }],
    add: [{ key: 'senco', name: 'SENCo', description: 'Children with special educational needs: their records, progress and the meetings with their families.', permissions: [...CARE, 'homework.read'] }],
  },
  US: {
    names: [{ key: 'admissions', name: 'Registrar' }],
    add: [{ key: 'counselor', name: 'Counselor', description: 'Every student’s wellbeing and course choices: reads their record and grades, and meets their family.', permissions: CARE }],
  },
};

/** The starting roles of a new school in the country: the console's list, renamed and added to by the country's pack. */
export function rolesFor(country: string, roles: RoleTemplate[]): RoleTemplate[] {
  const pack = ROLE_PACKS[country];
  if (!pack) return roles;
  const builtIn = new Map(ROLE_TEMPLATES.map((r) => [r.key, r.name]));
  const keys = new Set(roles.map((r) => r.key));
  return [
    ...roles.map((r) => {
      const own = pack.names.find((n) => n.key === r.key);
      return own && builtIn.get(r.key) === r.name ? { ...r, name: own.name } : r;
    }),
    ...pack.add.filter((r) => !keys.has(r.key)),
  ];
}

const reg = ENGINE_REG;
const ACTIVE = { field: 'status', op: 'is', value: 'active' } as const;

/** India: the registers its schools keep and inspectors ask for beyond every school's own (module plan §4 D), and the returns it files. */
const IN_REGISTERS: ReportDef[] = [
  ...BASE_REGISTERS.filter((r) => r.key !== 'accession-register'),
  // The accession register in the columns an Indian school library keeps it in.
  reg({ key: 'accession-register', title: 'Library accession register', blurb: 'Every copy the library has had, by accession number, with its bill and withdrawal.', source: 'copies',
    columns: ['accession', 'addedOn', 'author', 'title', 'edition', 'publisher', 'year', 'pages', 'source', 'price', 'billNo', 'classNo', 'withdrawnOn', 'why'],
    sort: [{ field: 'addedOn', desc: false }, { field: 'accession', desc: false }] }),
  reg({ key: 'rte-register', title: 'RTE register', blurb: 'Children on an RTE free seat (section 12(1)(c)).', source: 'students',
    columns: ['admissionNo', 'student', 'class', 'gender', 'dob', 'admittedOn', 'guardian', 'phone', 'custom.social_category'], where: [{ field: 'category', op: 'is', value: 'rte' }, ACTIVE], sort: [{ field: 'admissionNo', desc: false }] }),
  reg({ key: 'rte-claim', title: 'RTE reimbursement claim', blurb: 'The fees each RTE child was not charged this year: what the school claims back from the state.', source: 'invoices', period: 'year',
    columns: ['student', 'admissionNo', 'class'], where: [{ field: 'category', op: 'is', value: 'rte' }], group: { count: '', sum: ['concessionAmount'], avg: [] } }),
  reg({ key: 'strength-category', title: 'Strength by category', blurb: 'Students in each social category, class by class.', source: 'students', area: 'People', columns: ['class', 'custom.social_category'], where: [ACTIVE], group: { count: 'Students', sum: [], avg: [] } }),
  reg({ key: 'tc-register', title: 'TC register', blurb: 'Every leaving certificate issued, by its number.', source: 'certificates',
    columns: ['number', 'issuedOn', 'student', 'admissionNo', 'class', 'purpose'], where: [{ field: 'type', op: 'is', value: 'transfer' }, { field: 'state', op: 'is', value: 'issued' }], sort: [{ field: 'number', desc: false }] }),
  reg({ key: 'tabulation-register', title: 'Tabulation register', blurb: 'Each student’s marks in every subject of each exam, in roll order, with the total.', source: 'marks', area: 'Learning', period: 'year',
    columns: ['class', 'exam', 'rollNo', 'student'], pivot: { across: 'subject', value: 'score', total: 'Total', sumOf: 'score' } }),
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
  ...BASE_REGISTERS,
  reg({ key: 'census-pupils', title: 'School census: pupils', blurb: 'The pupil details the school census asks for each term.', source: 'students', area: 'Government',
    columns: ['custom.upn', 'familyName', 'givenName', 'gender', 'dob', 'class', 'admittedOn', 'custom.sen', 'custom.fsm', 'custom.ethnicity', 'custom.first_language'], where: [ACTIVE] }),
];
const US_REGISTERS: ReportDef[] = [
  ...BASE_REGISTERS,
  reg({ key: 'state-enrollment', title: 'State enrollment report', blurb: 'Each student with the details state enrollment reporting asks for.', source: 'students', area: 'Government',
    columns: ['custom.state_id', 'familyName', 'givenName', 'gender', 'dob', 'grade', 'admittedOn', 'custom.iep', 'custom.plan_504', 'custom.english_learner', 'custom.home_language'], where: [ACTIVE] }),
  reg({ key: 'attendance-days', title: 'Attendance days by student', blurb: 'Days present this month, student by student, for state attendance reporting.', source: 'attendance', area: 'Attendance', period: 'month',
    columns: ['class', 'student'], group: { count: 'Days marked', sum: ['present'], avg: [] } }),
];

/** A document a route's vehicle, driver or attendant must hold (transport.documents). */
const busDoc = (key: string, name: string, of: 'vehicle' | 'driver' | 'attendant' = 'vehicle', remindDays = 30) => ({ key, name, of, remindDays });

/** A slice of pay from `from` taxed at `rate` per cent, or a slab's fixed `amount`. */
const band = (from: number, rate: number, amount = 0) => ({ from, rate, amount });
const payHead = (key: string, name: string, kind: 'earning' | 'deduction' = 'earning') => ({ key, name, kind });
const payRule = (key: string, name: string, kind: 'rate' | 'slab' | 'bands' | 'tax', r: Record<string, unknown>) =>
  ({ key, name, kind, on: [], rate: 0, employerRate: 0, ceiling: 0, onlyUpTo: 0, bands: [], employerBands: [], allowance: 0, cess: 0, noTaxUpTo: 0, month: 0, monthAmount: 0, ...r });
const slabs = (key: string, state: string, bands: [number, number][], feb = 0) =>
  payRule(key, `Professional tax (${state})`, 'slab', { bands: bands.map(([from, amount]) => band(from, 0, amount)), ...(feb ? { month: 2, monthAmount: feb } : {}) });

// India, 2026-27: EPF on basic and DA up to ₹15,000 (the school may pay on more), ESI for pay up to ₹21,000, and TDS under the
// new regime (₹75,000 standard deduction, no tax up to ₹12 lakh under section 87A, 4% cess).
// shortcut: no marginal relief just above ₹12 lakh and no surcharge above ₹50 lakh; add them when a school pays that much.
const IN_PAY_RULES = [
  payRule('epf', 'Provident fund (EPF)', 'rate', { on: ['basic', 'da'], rate: 12, employerRate: 12, ceiling: 15000 }),
  payRule('esi', 'State insurance (ESI)', 'rate', { rate: 0.75, employerRate: 3.25, onlyUpTo: 21000 }),
  payRule('tds', 'Income tax (TDS)', 'tax', { allowance: 75000, noTaxUpTo: 1200000, cess: 4,
    bands: [band(0, 0), band(400000, 5), band(800000, 10), band(1200000, 15), band(1600000, 20), band(2000000, 25), band(2400000, 30)] }),
];
// Professional tax is a state's: the school adds its own state's from these (monthly slabs; Maharashtra's are its men's, women earning up to ₹25,000 pay none).
const IN_PROFESSIONAL_TAX = [
  slabs('pt_ka', 'Karnataka', [[0, 0], [25000, 200]], 300), slabs('pt_mh', 'Maharashtra', [[0, 0], [7501, 175], [10001, 200]], 300),
  slabs('pt_gj', 'Gujarat', [[0, 0], [12000, 200]]), slabs('pt_wb', 'West Bengal', [[0, 0], [10001, 110], [15001, 130], [25001, 150], [40001, 200]]),
  slabs('pt_tg', 'Telangana', [[0, 0], [15001, 150], [20001, 200]]), slabs('pt_ap', 'Andhra Pradesh', [[0, 0], [15001, 150], [20001, 200]]),
  slabs('pt_as', 'Assam', [[0, 0], [15001, 180], [25001, 208]]),
];
// The UK, 2026-27: PAYE on pay above the £12,570 personal allowance, employee and employer National Insurance by the month's
// thresholds, and auto-enrolment's 5% and 3% on qualifying pay (£520 to £4,189 a month).
// shortcut: no taper of the allowance above £100,000, tax codes or the Teachers' Pension Scheme's tiers; the school edits the rules for those.
const GB_PAY_RULES = [
  payRule('paye', 'Income tax (PAYE)', 'tax', { allowance: 12570, bands: [band(0, 20), band(37700, 40), band(125140, 45)] }),
  payRule('ni', 'National Insurance', 'bands', { bands: [band(0, 0), band(1048, 8), band(4189, 2)], employerBands: [band(0, 0), band(417, 15)] }),
  payRule('pension', 'Workplace pension', 'bands', { bands: [band(0, 0), band(520, 5), band(4189, 0)], employerBands: [band(0, 0), band(520, 3), band(4189, 0)] }),
];
// The US, 2026: federal withholding for a single filer after the $16,100 standard deduction, Social Security up to its $184,500
// wage base (a twelfth a month) and Medicare. State income tax is each state's: flat-rate states below, the rest the school adds.
// shortcut: no W-4 allowances, filing status or the 0.9% additional Medicare tax; the school edits the rules for those.
const US_PAY_RULES = [
  payRule('federal', 'Federal income tax', 'tax', { allowance: 16100, bands: [band(0, 10), band(12400, 12), band(50400, 22), band(105700, 24), band(201775, 32), band(256225, 35), band(640600, 37)] }),
  payRule('ss', 'Social Security', 'rate', { rate: 6.2, employerRate: 6.2, ceiling: 15375 }),
  payRule('medicare', 'Medicare', 'rate', { rate: 1.45, employerRate: 1.45 }),
];
const flatState = (key: string, state: string, rate: number) => payRule(key, `${state} income tax`, 'tax', { bands: [band(0, rate)] });
const US_STATE_TAX = [flatState('st_az', 'Arizona', 2.5), flatState('st_co', 'Colorado', 4.4), flatState('st_il', 'Illinois', 4.95), flatState('st_ma', 'Massachusetts', 5),
  flatState('st_mi', 'Michigan', 4.25), flatState('st_pa', 'Pennsylvania', 3.07)];

export const COUNTRY_PACKS: Record<string, Record<string, unknown>> = {
  IN: {
    // The Supreme Court's and CBSE's bus-safety rules: the vehicle's papers, a speed governor, a verified driver and a woman attendant.
    'transport.needsAttendant': true, 'transport.attendantGender': 'female',
    // A teacher's eligibility (NCTE: B.Ed or D.El.Ed with CTET or the state's TET) and the papers a school keeps on its staff.
    'staff.qualifications': [{ key: 'bed', name: 'B.Ed' }, { key: 'deled', name: 'D.El.Ed' }, { key: 'med', name: 'M.Ed' }, { key: 'ntt', name: 'Nursery teacher training' },
      { key: 'ctet', name: 'CTET' }, { key: 'tet', name: 'State TET' }, { key: 'pg', name: 'Postgraduate degree' }, { key: 'ug', name: 'Graduate degree' }],
    'staff.documents': [{ key: 'police', name: 'Police verification', remindDays: 30 }, { key: 'medical', name: 'Medical fitness certificate', remindDays: 30 }],
    // Pay as Indian schools set it out; Form 16's Part B is the year's salary and tax the school deducted.
    'payroll.heads': [payHead('basic', 'Basic pay'), payHead('da', 'Dearness allowance'), payHead('hra', 'House rent allowance'), payHead('transport', 'Transport allowance'),
      payHead('special', 'Special allowance'), payHead('advance', 'Advance recovered', 'deduction')],
    'payroll.rules': IN_PAY_RULES, 'payroll.bankCodeName': 'IFSC', 'payroll.taxFormTitle': 'Form 16, Part B: salary and tax deducted', 'payroll.taxNumberField': 'pan',
    // The Maternity Benefit Act's 26 weeks, child care leave, leave on duty and a day off for one worked: the last three keep no balance.
    'staffLeave.types': [{ key: 'casual', name: 'Casual leave', days: 12, accrual: 'year', carry: 0, halfDays: true, paid: true },
      { key: 'sick', name: 'Sick leave', days: 10, accrual: 'year', carry: 0, halfDays: true, paid: true },
      { key: 'earned', name: 'Earned leave', days: 15, accrual: 'month', carry: 30, halfDays: false, paid: true },
      { key: 'maternity', name: 'Maternity leave', days: 182, accrual: 'year', carry: 0, halfDays: false, paid: true },
      { key: 'ccl', name: 'Child care leave', days: 0, accrual: 'year', carry: 0, halfDays: false, paid: true },
      { key: 'duty', name: 'Duty leave', days: 0, accrual: 'year', carry: 0, halfDays: true, paid: true },
      { key: 'comp', name: 'Compensatory off', days: 0, accrual: 'year', carry: 0, halfDays: true, paid: true },
      { key: 'unpaid', name: 'Unpaid leave', days: 0, accrual: 'year', carry: 0, halfDays: true, paid: false }],
    'library.classification': 'ddc',
    // NEP 2020: Class 1 at six on the cut-off day (31 March here; each state sets its own, which the school changes).
    'admissions.ageCutoff': '03-31', 'admissions.ageRules': [{ key: 'nep', grades: [1], minYears: 6, maxYears: 0 }, { key: 'foundational', grades: [-2, -1, 0], minYears: 3, maxYears: 0 }],
    // RTE 12(1)(c): a quarter of the entry class kept for children the state's portal allots.
    'admissions.categories': [{ key: 'rte', name: 'RTE (EWS/DG)', share: 25, refLabel: 'Allotment number' }],
    // A starter set in the style of Delhi's nursery points; each school publishes its own.
    'admissions.points': [{ key: 'near3', name: 'Lives within 3 km', points: 40, group: 'Distance' }, { key: 'near6', name: 'Lives 3 to 6 km away', points: 30, group: 'Distance' },
      { key: 'near10', name: 'Lives 6 to 10 km away', points: 20, group: 'Distance' }, { key: 'sibling', name: 'A sibling in the school', points: 20, group: '' },
      { key: 'alumni', name: 'A parent studied here', points: 10, group: '' }, { key: 'girl', name: 'Girl child', points: 5, group: '' }, { key: 'single', name: 'Single parent', points: 5, group: '' }],
    'admissions.stages': [{ key: 'applied', name: 'Applied', hint: 'Form received', needsDate: false, scored: false, tellFamily: false, takesSeat: false,
      documents: ['Birth certificate', 'Aadhaar card', 'Transfer certificate', 'Last report card', 'Caste certificate'] },
      { key: 'test', name: 'Entrance test', hint: 'Entrance test or interaction booked', needsDate: true, scored: true, documents: [], tellFamily: false, takesSeat: false },
      { key: 'offer', name: 'Offer', hint: 'Seat offered; the family is told', needsDate: false, scored: false, documents: [], tellFamily: true, takesSeat: true }],
    'admissions.acceptDays': 7,
    'transport.documents': [busDoc('registration', 'Registration certificate'), busDoc('fitness', 'Fitness certificate'), busDoc('permit', 'Permit'), busDoc('insurance', 'Insurance'),
      busDoc('puc', 'Pollution under control certificate', 'vehicle', 15), busDoc('speed_governor', 'Speed governor certificate'), busDoc('licence', 'Driving licence', 'driver'),
      busDoc('police', 'Police verification', 'driver', 60), busDoc('attendant_police', 'Attendant’s police verification', 'attendant', 60)],
    'privacy.consentAge': 18, 'privacy.consentRequired': true, 'privacy.photoConsent': true,
    'privacy.notice': '{school} keeps the personal data it needs to run the school: who your child is, their attendance, homework, results, fees and messages. We use it only for that, never for advertising, and we do not sell it. We follow the Digital Personal Data Protection Act, 2023: a parent or guardian consents for a child under 18. You may ask for a summary of your data, its correction or its erasure, and name someone to act for you; write to our grievance officer, below.',
    'fees.paymentMethods': [method('cash', 'Cash', 'cash'), method('upi', 'UPI', 'wallet'), method('card', 'Card', 'card'), method('netbanking', 'Net banking', 'bank'), method('cheque', 'Cheque', 'cheque')],
    // Wings as Indian schools name them; Nursery, LKG and UKG are grades -2 to 0.
    'classes.wings': [{ key: 'preprimary', name: 'Pre-primary', grades: [-2, -1, 0] }, { key: 'primary', name: 'Primary', grades: [1, 2, 3, 4, 5] },
      { key: 'middle', name: 'Middle', grades: [6, 7, 8] }, { key: 'secondary', name: 'Secondary', grades: [9, 10] }, { key: 'senior', name: 'Senior secondary', grades: [11, 12] }],
    // india-pack: the curricular goals of the national foundation stage (ages 3 to 8), said plainly, for topics to be tied to.
    'syllabus.goals': FOUNDATION_GOALS,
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
    'calendar.weekStarts': 'mon', 'calendar.weeklyOff': ['sun'], 'calendar.weeksOffDay': 'sat', 'calendar.weeksOff': ['2', '4'],
    // The Saturdays that are school days are half days: the timetable made for the school fills only their first lessons.
    'timetable.shortDays': [{ day: 'sat', lessons: 4 }], 'leave.reasons': ['Unwell', 'Family function', 'Travel', 'Appointment', 'Other'],
    'visitors.idTypes': ['Aadhaar card', 'Driving licence', 'Passport', 'Voter ID', 'PAN card', 'Other'],
    // The board's safety rules: every visitor's photo and document, and only the named people, with photos, collect a child.
    'visitors.require': ['photo', 'id'],
    'visitors.pickupNamedOnly': true,
    'visitors.pickupPhoto': true,
    'fees.refundApprovalAbove': 5000, 'app.languages': ['en', 'hi', 'gu', 'mr'], 'year.rollOrder': 'name',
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
      student: [id('birth_cert_no', 'Birth certificate number', 'B-2022:27-01234-000567'), own(id('aadhaar', 'Aadhaar number', '1234 5678 9012', '^\\d{12}$', 'An Aadhaar number has 12 digits.')), own(id('apaar', 'APAAR ID', '123456789012', '^\\d{12}$', 'An APAAR ID has 12 digits.')), doc(id('passport', 'Passport number', 'A1234567')),
        own(id('pen', 'PEN (UDISE+ student number)', '12345678901', '^\\d{11}$', 'A PEN has 11 digits.')),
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
        std('trust', 'Trust or society', 'text', 'Sunrise Education Trust'),
        std('management', 'Management', 'choice', [['private_unaided', 'Private unaided'], ['private_aided', 'Private aided'], ['government', 'Government'], ['central', 'Central government'], ['local_body', 'Local body']]),
        std('recognised_on', 'Recognised by the state on', 'date'), std('affiliated_until', 'Affiliation valid until', 'date')],
      staff: [id('pan', 'PAN', 'ABCDE1234F', '^[A-Z]{5}\\d{4}[A-Z]$', 'A PAN has 10 characters, like ABCDE1234F.'), id('aadhaar', 'Aadhaar number', '1234 5678 9012', '^\\d{12}$', 'An Aadhaar number has 12 digits.')],
    },
    // The transfer certificate as Indian boards ask for it (CBSE's about 25 facts), one under another.
    'certificates.types': certificates({ transfer: { name: 'Transfer certificate', text: 'Name: {student}\nAdmission number: {admissionNo}\nFather’s name: {father}\nMother’s name: {mother}\nNationality: {custom.nationality}\nSocial category: {custom.social_category}\nDate of birth: {dob} ({dobInWords})\nDate of admission: {admittedOn}\nClass last studied: {class} ({classInWords})\nLast exam and its result: {lastResult}\nSubjects studied: {subjects}\nQualified for promotion: {promoted}\nFees paid up to: {feesPaidUpTo}\nFee concession: {concession}\nWorking days: {workingDays}\nDays present: {daysPresent}\nNCC, scouts or games: {custom.activities}\nConduct: {custom.conduct}\nDate of application: {appliedOn}\nDate of leaving: {leftOn}\nReason for leaving: {leavingReason}\nDate of issue: {date}\nAffiliation number: {school.affiliation_no}\nUDISE code: {school.udise}' },
      bonafide: { name: 'Bonafide certificate' } }, [
      // A child who studied here (a state domicile or a scholarship asks for it), the date of birth on the admission register, and the
      // board's migration certificate the school hands on to a candidate moving to another board.
      { key: 'study', name: 'Study certificate', text: 'This is to certify that {student}, child of {guardian}, admission number {admissionNo}, studied at {school} from {admittedOn} to {leftOn}, last in {class}.', series: '', fee: 0, noDues: false, families: true, leavers: true, once: false, duplicates: true, duplicateFee: 0 },
      { key: 'dob', name: 'Date of birth certificate', text: 'This is to certify that the date of birth of {student}, admission number {admissionNo}, as entered in the admission register of {school}, is {dob} ({dobInWords}).', series: '', fee: 0, noDues: false, families: true, leavers: false, once: false, duplicates: true, duplicateFee: 0 },
      { key: 'migration', name: 'Migration certificate', text: 'The board’s migration certificate of {student}, admission number {admissionNo}, who passed {lastResult} from {school}, is handed on to the candidate on {date}.', series: 'MC-{yyyy}-{seq:4}', fee: 0, noDues: true, families: true, leavers: true, once: true, duplicates: false, duplicateFee: 0 },
    ]),
  },
  GB: {
    'library.classification': 'ddc',
    // Qualified teacher status and the checks KCSIE asks a school to keep on its staff (renewal is the school's policy).
    'staff.qualifications': [{ key: 'qts', name: 'Qualified teacher status (QTS)' }, { key: 'pgce', name: 'PGCE' }, { key: 'npqh', name: 'NPQH' }, { key: 'degree', name: 'Degree' }],
    'staff.documents': [{ key: 'dbs', name: 'Enhanced DBS check', remindDays: 60 }, { key: 'rtw', name: 'Right to work', remindDays: 60 }, { key: 'first_aid', name: 'First aid certificate', remindDays: 30 }],
    'payroll.heads': [payHead('salary', 'Salary'), payHead('tlr', 'TLR payment'), payHead('allowance', 'Allowance')],
    'payroll.rules': GB_PAY_RULES, 'payroll.bankCodeName': 'Sort code', 'payroll.taxFormTitle': 'P60: end of year certificate', 'payroll.taxNumberField': 'ni',
    // In England a family has about two weeks to accept a place, and a child starts Reception the September after turning four.
    'admissions.acceptDays': 14, 'admissions.ageCutoff': '08-31', 'admissions.ageRules': [{ key: 'reception', grades: [0], minYears: 4, maxYears: 5 }],
    // The usual oversubscription order (looked-after children, then siblings, then staff), as points; some schools keep pupil premium places.
    'admissions.points': [{ key: 'looked_after', name: 'Looked-after child, now or before', points: 100, group: '' }, { key: 'sibling', name: 'A sibling at the school', points: 50, group: '' },
      { key: 'staff', name: 'A parent works at the school', points: 25, group: '' }],
    'admissions.categories': [{ key: 'pp', name: 'Pupil premium', share: 10, refLabel: '' }],
    'admissions.stages': [{ key: 'applied', name: 'Applied', hint: 'Application received', needsDate: false, scored: false, tellFamily: false, takesSeat: false, documents: ['Birth certificate', 'Proof of address'] },
      { key: 'offer', name: 'Offer', hint: 'Place offered; the family is told', needsDate: false, scored: false, documents: [], tellFamily: true, takesSeat: true }],
    'transport.documents': [busDoc('mot', 'MOT certificate'), busDoc('insurance', 'Insurance'), busDoc('operator', 'Operator licence or section 19 permit'),
      busDoc('licence', 'Driving licence (D1 or D category)', 'driver'), busDoc('dbs', 'Enhanced DBS check', 'driver', 60), busDoc('escort_dbs', 'Escort’s enhanced DBS check', 'attendant', 60)],
    'privacy.consentAge': 13, 'privacy.consentRequired': true, 'privacy.photoConsent': true,
    'privacy.notice': "{school} is the controller of the personal data it keeps to educate and look after your child: who they are, their attendance, work, results, fees and messages. We use it under UK GDPR and the Data Protection Act 2018, for our public task and to keep children safe, never for advertising. You may ask for a copy of your data, its correction or erasure, and complain to the Information Commissioner's Office. Our data protection officer's details are below.",
    'fees.paymentMethods': [method('cash', 'Cash', 'cash'), method('card', 'Card', 'card'), method('bank', 'Bank transfer', 'bank'), method('direct-debit', 'Direct Debit', 'bank'), method('cheque', 'Cheque', 'cheque')],
    'calendar.weekStarts': 'mon', 'calendar.weeklyOff': ['sat', 'sun'], 'leave.reasons': ['Illness', 'Medical appointment', 'Family', 'Religious observance', 'Other'],
    // Key stages (Reception is grade 0, nursery -1); leave as schools give it (support staff take annual leave, teachers the holidays).
    'classes.wings': [{ key: 'eyfs', name: 'Early years', grades: [-1, 0] }, { key: 'ks1', name: 'Key stage 1', grades: [1, 2] }, { key: 'ks2', name: 'Key stage 2', grades: [3, 4, 5, 6] },
      { key: 'ks3', name: 'Key stage 3', grades: [7, 8, 9] }, { key: 'ks4', name: 'Key stage 4', grades: [10, 11] }, { key: 'sixth', name: 'Sixth form', grades: [12, 13] }],
    'classes.subjectKinds': [{ key: 'core', name: 'Core' }, { key: 'foundation', name: 'Foundation' }, { key: 'option', name: 'Option' }],
    'staffLeave.types': [{ key: 'annual', name: 'Annual leave (support staff)', days: 28, accrual: 'year', carry: 5, halfDays: true, paid: true },
      { key: 'sick', name: 'Sick leave', days: 0, accrual: 'year', carry: 0, halfDays: true, paid: true },
      { key: 'maternity', name: 'Maternity leave', days: 365, accrual: 'year', carry: 0, halfDays: false, paid: true },
      { key: 'paternity', name: 'Paternity leave', days: 14, accrual: 'year', carry: 0, halfDays: false, paid: true },
      { key: 'compassionate', name: 'Compassionate leave', days: 0, accrual: 'year', carry: 0, halfDays: true, paid: true },
      { key: 'unpaid', name: 'Unpaid leave', days: 0, accrual: 'year', carry: 0, halfDays: true, paid: false }],
    // Sibling and staff discounts, as independent schools give them (a bursary is set per child).
    'fees.concessions': [{ key: 'sibling', name: 'Sibling discount', who: 'sibling', fromChild: 2, categories: [], grades: [], heads: [], kind: 'percent', amount: 10 },
      { key: 'staff', name: 'Staff child', who: 'staff', fromChild: 2, categories: [], grades: [], heads: [], kind: 'percent', amount: 50 }],
    // A visitor wears a photo badge; a child goes home only with an adult the family named.
    'visitors.require': ['photo'], 'visitors.pickupNamedOnly': true,
    'visitors.idTypes': ['Passport', 'Driving licence', 'Citizen card', 'Other'],
    // Schools in England keep a morning and an afternoon register and report absence in sessions.
    'attendance.registers': 'ampm', 'attendance.pmFrom': '13:00',
    'vocab.words': { en: { student: { one: 'Pupil' }, guardian: { one: 'parent' }, principal: { one: 'head teacher' }, class: { one: 'form' } } }, 'fees.refundApprovalAbove': 100,
    'tax.name': 'VAT', 'tax.numberLabel': 'VAT registration number', 'tax.ratePct': 20, 'tax.inclusive': true, 'tax.yearStarts': '04-06', 'reports.registers': GB_REGISTERS,
    'people.addressFormat': [part('line1', 'Address line 1', '12 Park Road'), part('line2', 'Address line 2', 'Flat 4'), part('city', 'Town', 'Reading'), part('region', 'County', 'Berkshire'), part('postcode', 'Postcode', 'RG1 1AA', '^[A-Z]{1,2}\\d[A-Z\\d]? ?\\d[A-Z]{2}$', 'Like SW1A 1AA.')],
    'fields.custom': {
      // What the school census asks for.
      student: [own(id('upn', 'UPN', 'A12345678901B', '^[A-Z]\\d{11}[0-9A-Z]$', 'A UPN has 13 characters: a letter, 11 digits and a last digit or letter.')), id('uln', 'ULN', '1234567890', '^\\d{10}$', 'A ULN has 10 digits.'),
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
    'library.classification': 'ddc',
    // A state's teaching license and the checks a district keeps: each renews on its own cycle.
    'staff.qualifications': [{ key: 'license', name: 'State teaching license' }, { key: 'med', name: 'Master’s in education' }, { key: 'nbct', name: 'National Board Certification' }, { key: 'bachelor', name: 'Bachelor’s degree' }],
    'staff.documents': [{ key: 'license', name: 'Teaching license', remindDays: 90 }, { key: 'background', name: 'Background check', remindDays: 60 }, { key: 'tb', name: 'TB test', remindDays: 30 }],
    'payroll.heads': [payHead('base', 'Base salary'), payHead('stipend', 'Stipend')],
    'payroll.rules': US_PAY_RULES, 'payroll.bankCodeName': 'Routing number', 'payroll.taxFormTitle': 'W-2 summary: wages and tax withheld',
    // Most districts take kindergarten at five by 1 September; a school sets its own district's day.
    'admissions.ageCutoff': '09-01', 'admissions.ageRules': [{ key: 'k', grades: [0], minYears: 5, maxYears: 0 }], 'admissions.acceptDays': 10,
    'transport.documents': [busDoc('inspection', 'Annual school bus inspection'), busDoc('registration', 'Registration'), busDoc('insurance', 'Insurance'),
      busDoc('cdl', 'Commercial driver’s license (S endorsement)', 'driver'), busDoc('medical', 'DOT medical card', 'driver'), busDoc('background', 'Background check', 'driver', 60)],
    'privacy.consentAge': 13, 'privacy.consentRequired': true, 'privacy.photoConsent': true,
    'privacy.notice': "{school} keeps education records to run the school: who your child is, their attendance, work, grades, fees and messages. Under FERPA you may inspect your child's records, ask us to correct them, and consent before we share them, except as the law allows. We do not use them for advertising. For children under 13 we follow COPPA. Our records officer's details are below.",
    'fees.paymentMethods': [method('cash', 'Cash', 'cash'), method('card', 'Card', 'card'), method('check', 'Check', 'cheque'), method('ach', 'ACH transfer', 'bank')],
    'calendar.weekStarts': 'sun', 'calendar.weeklyOff': ['sat', 'sun'], 'leave.reasons': ['Sick', 'Medical appointment', 'Family', 'Religious holiday', 'Other'],
    // Elementary, middle and high school; leave as districts usually give it (FMLA's twelve weeks are unpaid).
    'classes.wings': [{ key: 'elementary', name: 'Elementary school', grades: [0, 1, 2, 3, 4, 5] }, { key: 'middle', name: 'Middle school', grades: [6, 7, 8] }, { key: 'high', name: 'High school', grades: [9, 10, 11, 12] }],
    'classes.subjectKinds': [{ key: 'core', name: 'Core' }, { key: 'elective', name: 'Elective' }, { key: 'honors', name: 'Honors' }, { key: 'ap', name: 'Advanced Placement' }],
    'staffLeave.types': [{ key: 'sick', name: 'Sick leave', days: 10, accrual: 'year', carry: 30, halfDays: true, paid: true },
      { key: 'personal', name: 'Personal days', days: 3, accrual: 'year', carry: 0, halfDays: true, paid: true },
      { key: 'bereavement', name: 'Bereavement leave', days: 0, accrual: 'year', carry: 0, halfDays: false, paid: true },
      { key: 'fmla', name: 'Family and medical leave (FMLA)', days: 60, accrual: 'year', carry: 0, halfDays: false, paid: false },
      { key: 'unpaid', name: 'Unpaid leave', days: 0, accrual: 'year', carry: 0, halfDays: true, paid: false }],
    // An elementary report card's learning behaviours, beside the grades.
    'results.areas': (['Works independently', 'Follows directions', 'Shows respect for others'] as const).map((name, i) => ({ key: `lb${i}`, name, group: 'Learning behaviors', grades: [0, 1, 2, 3, 4, 5], scale: ['Consistently', 'Usually', 'Rarely'] })),
    // A visitor's ID is scanned at the office; a child goes home only with an adult the family named.
    'visitors.require': ['id'], 'visitors.pickupNamedOnly': true,
    'visitors.idTypes': ['Driver’s license', 'State ID', 'Passport', 'Other'],
    'fees.refundApprovalAbove': 100, 'app.languages': ['en'], 'tax.name': 'Sales tax', 'tax.numberLabel': 'Tax ID',
    // Tuition paid in the calendar year, for the states that give a K-12 tuition credit or deduction.
    'fees.taxStatementTitle': 'Statement of tuition paid', 'fees.taxStatementNote': 'Tuition paid to the school in the year shown, for your tax records. It does not include fines or charges that are not tuition.',
    'fees.taxStatementHeads': ['tuition'], 'reports.registers': US_REGISTERS,
    'people.addressFormat': [part('line1', 'Street address', '1200 Oak Street'), part('line2', 'Apartment, suite', 'Apt 4B'), part('city', 'City', 'Springfield'), part('region', 'State', 'IL'), part('postcode', 'ZIP code', '62701', '^\\d{5}(-\\d{4})?$', 'A ZIP code has 5 digits, or 5 and 4.')],
    // What state enrolment reports ask for.
    'fields.custom': { student: [own(id('state_id', 'State student ID', '1234567890')), std('iep', 'Has an IEP', 'yesno'), std('plan_504', 'Has a 504 plan', 'yesno'),
      std('english_learner', 'English learner', 'yesno'), std('home_language', 'Home language', 'text', 'Spanish')],
      school: [id('nces_id', 'NCES school ID', '170993000943', '^\\d{12}$', 'An NCES school ID has 12 digits.'), id('state_school_id', 'State school ID', '0123')] },
    // A transcript: every year's courses and grades, as the next school or a college asks.
    'certificates.types': certificates({}, [{ key: 'transcript', name: 'Transcript', text: 'Student: {student}, born {dob}. State student ID: {custom.state_id}\nEnrolled at {school} since {admittedOn}.\n{results}\nAttendance this year: {attendancePct}.\nNCES school ID: {school.nces_id}', series: 'TR-{yyyy}-{seq:4}', fee: 0, noDues: false, families: true, leavers: true, once: false, duplicates: true, duplicateFee: 0 }]),
  },
  AE: {
    'library.classification': 'ddc',
    // No income tax: pay is basic with housing and transport, paid through the Wage Protection System to an IBAN.
    'payroll.heads': [payHead('basic', 'Basic salary'), payHead('housing', 'Housing allowance'), payHead('transport', 'Transport allowance')],
    'payroll.rules': [], 'payroll.bankCodeName': 'IBAN', 'payroll.taxFormTitle': 'Salary certificate',
    'transport.documents': [busDoc('registration', 'Vehicle registration (Mulkiya)'), busDoc('insurance', 'Insurance'), busDoc('rta', 'School transport permit'),
      busDoc('licence', 'Driving licence', 'driver'), busDoc('attendant_cert', 'Bus supervisor certificate', 'attendant')],
    'privacy.consentAge': 18, 'privacy.consentRequired': true, 'privacy.photoConsent': true,
    'privacy.notice': '{school} keeps the personal data it needs to run the school: who your child is, their attendance, work, results, fees and messages. We follow the Personal Data Protection Law (Federal Decree-Law No. 45 of 2021) and the rules of the education authority: a parent or guardian consents for a child under 18. You may ask for access to your data, its correction or erasure; write to our data protection officer, below.',
    'fees.paymentMethods': [method('cash', 'Cash', 'cash'), method('card', 'Card', 'card'), method('bank', 'Bank transfer', 'bank'), method('cheque', 'Cheque', 'cheque')],
    'calendar.weekStarts': 'mon', 'calendar.weeklyOff': ['sat', 'sun'], 'leave.reasons': ['Illness', 'Medical appointment', 'Family', 'Travel', 'Religious observance', 'Other'],
    // Schools end by 11:30 on Fridays (the Ministry and the KHDA), so Friday holds fewer lessons; a girls' or mixed bus has a
    // female supervisor (Dubai's school transport rules).
    'timetable.shortDays': [{ day: 'fri', lessons: 4 }], 'transport.needsAttendant': true, 'transport.attendantGender': 'female',
    'fees.refundApprovalAbove': 500, 'app.languages': ['en'],
    'tax.name': 'VAT', 'tax.numberLabel': 'TRN', 'tax.ratePct': 5, 'tax.inclusive': true,
    'people.addressFormat': [part('line1', 'Building and street', 'Villa 12, Street 7'), part('line2', 'Area', 'Al Barsha 2'), part('city', 'City', 'Dubai'), part('region', 'Emirate', 'Dubai'), part('postcode', 'P.O. Box', '123456')],
    'fields.custom': {
      student: [doc(own(id('emirates_id', 'Emirates ID', '784-1990-1234567-1', '^784\\d{12}$', 'An Emirates ID has 15 digits and starts 784.'))), doc(id('passport', 'Passport number', 'A1234567')), doc(id('visa', 'Residence visa number', '201/2026/1234567'))],
      staff: [doc(id('emirates_id', 'Emirates ID', '784-1990-1234567-1', '^784\\d{12}$', 'An Emirates ID has 15 digits and starts 784.')), doc(id('passport', 'Passport number', 'A1234567'))],
      // The licence the education regulator (KHDA, ADEK, SPEA or the ministry) issues, and the curriculum it is licensed for.
      school: [id('licence_no', 'Education licence number', '123456'), std('regulator', 'Regulator', 'text', 'KHDA')],
    },
  },
};

/** The curricula offered for a country: its own first, then those taught anywhere. */
/**
 * Values a country names for a setting, offered as a choice with "another" for the rest. Dates are named by the rule or the
 * places a published circular confirms; each state or district sets its own, so the school can always type its own.
 */
export const PACK_CHOICES: Record<string, Record<string, [value: string, label: string][]>> = {
  IN: {
    'admissions.ageCutoff': [['03-31', '31 March: NEP, Delhi and CBSE'], ['06-01', '1 June: Gujarat'], ['07-31', '31 July'], ['09-30', '30 September'], ['12-31', '31 December']],
  },
  US: {
    'admissions.ageCutoff': [['09-01', 'September 1: the most common'], ['08-01', 'August 1'], ['08-31', 'August 31'], ['09-30', 'September 30'], ['10-15', 'October 15'], ['12-01', 'December 1'], ['01-01', 'January 1']],
  },
};
export const packChoices = (country: string, key: string): [string, string][] | null => PACK_CHOICES[country]?.[key] ?? null;

/** Rows a country offers for a list setting beside the ones it starts with: each state's professional tax, a state's income tax. */
export const PACK_ROWS: Record<string, Record<string, { key: string; name: string }[]>> = {
  IN: { 'payroll.rules': IN_PROFESSIONAL_TAX },
  US: { 'payroll.rules': US_STATE_TAX },
};
/**
 * The rows a school may add to a list setting from its country: the pack's own (so a school that had the setting before the
 * pack filled it, or took one out, can add it back) and the extra ones a school picks from (a state's professional tax).
 */
export const packRows = (country: string, key: string): Record<string, unknown>[] => {
  const own = COUNTRY_PACKS[country]?.[key];
  const keyed = Array.isArray(own) ? own.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && typeof (r as { key?: unknown }).key === 'string') : [];
  return [...keyed, ...(PACK_ROWS[country]?.[key] ?? [])];
};

export const curriculaFor = (country: string): Curriculum[] =>
  [...CURRICULA.filter((c) => c.countries?.includes(country)), ...CURRICULA.filter((c) => !c.countries)];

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
      else mine[at] = { ...mine[at]!, kind: d.kind, options: d.options ?? mine[at]!.options, pattern: d.pattern, patternHint: d.patternHint, document: d.document, finds: d.finds, standard: true };
    }
    out[entity] = mine.slice(0, 30);
  }
  return out;
}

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
