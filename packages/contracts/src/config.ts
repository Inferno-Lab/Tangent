import { z } from 'zod';
import { GradeNo } from './grades.js';
import type { AppMode } from './theme.js';
import { COUNTRIES, MoneyOrZero, isCurrency, isLocale, isZone } from './locale.js';
import { localizedLabels, VOCAB_CONCEPTS, isLanguage, tx, type Vocabulary } from './i18n.js';
import { DEFAULT_BLOOD_GROUPS, DEFAULT_GENDERS, DEFAULT_LEAVE_REASONS, DEFAULT_RELATIONSHIPS, ListItem, schoolList } from './lists.js';
import { CustomFieldsSetting, CustomValues } from './fields.js';
import { WorkflowsSetting } from './workflows.js';
import { BASE_REGISTERS, ReportDefs } from './report-defs.js';
import { MONTH_WEEKS } from './cycles.js';
import { TransportDocType } from './campus.js';
import { AdmissionCategory, AdmissionStages, AgeRule, DEFAULT_ADMISSION_STAGES, MONTH_DAY, PointRule, SeatRule } from './admissions.js';
import { TimetableCycle } from './cycles.js';
import { STUDENT_FORM_FIELDS, StudentPaper } from './student-form.js';
import { AddressFormat, DEFAULT_ADDRESS_FORMAT } from './address.js';
import { GradingSchemes } from './grading.js';
import { AssessmentStructures, ReportAreas } from './assessment.js';
import { Concessions, FeePlans } from './fee-plans.js';
import { DocTemplates } from './templates.js';
import { DEFAULT_LEAVE_TYPES, LeaveTypes, readPlace, STAFF_CHECK_IN, StaffDocType } from './staff-time.js';
import { DEFAULT_DIARY_KINDS, DIARY_WRITERS } from './diary.js';
import { DEFAULT_SYLLABUS_STATES, LearningGoals, SyllabusStates } from './syllabus.js';
import { DEFAULT_DAILY_ITEMS, DailyItems } from './daily.js';
import { DEFAULT_CHILD_ASKS, DEFAULT_PARENT_ASKS, DEFAULT_PROGRESS_LEVELS, DEFAULT_PROGRESS_SKILLS, PROGRESS_PARTS, ProgressAsks, ProgressLevels, ProgressSkills } from './progress.js';
import { CheckupItems, DEFAULT_CHECKUP_ITEMS, DEFAULT_HEALTH_KINDS, HEALTH_PARTS, HealthKinds } from './health.js';
import { CentrePaperTypes, DEFAULT_CENTRE_PAPERS, DaycarePlans } from './centre.js';
import { DEFAULT_ID_TYPES, DEFAULT_VISITOR_PURPOSES } from './visitors.js';
import { CertificateTypes, DEFAULT_CERTIFICATE_TYPES } from './certificates.js';
import { PAY_DAY_BASES, PayHeads, PayRules } from './payroll.js';


/** Attendance marks the data model knows; a school picks which it uses (`attendance.statuses`). */
/**
 * What an attendance mark means: every count and percentage works on these, whatever the school calls its marks. `leave` is
 * an authorised absence (on leave, medical, a school trip elsewhere); `absent` is one that was not authorised.
 */
export const ATTENDANCE_MARKS = ['present', 'absent', 'late', 'half_day', 'leave'] as const;
export type AttendanceMark = (typeof ATTENDANCE_MARKS)[number];
export const MARK_MEANING_LABELS: Record<AttendanceMark, string> = localizedLabels({ present: 'Present', late: 'Late', half_day: 'Half day', leave: 'Away, authorised', absent: 'Absent, not authorised' });

/** One of the school's own attendance marks: its name, what it means, and the code it is written as (a register's letter). */
export const AttendanceMarkDef = z.object({
  key: z.string().regex(/^[a-z0-9-_]{1,24}$/),
  name: z.string().trim().min(1, 'Name the mark').max(30),
  meaning: z.enum(ATTENDANCE_MARKS),
  code: z.string().trim().max(3).default(''),
});
export type AttendanceMarkDef = z.infer<typeof AttendanceMarkDef>;
const OLD_MARKS: Record<string, [string, string]> = { present: ['Present', 'P'], absent: ['Absent', 'A'], late: ['Late', 'L'], half_day: ['Half day', 'H'], leave: ['On leave', 'V'] };
const AttendanceMarks = z.preprocess(
  (v) => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? { key: x, name: OLD_MARKS[x]?.[0] ?? x, meaning: x, code: OLD_MARKS[x]?.[1] ?? '' } : x)) : v),
  z.array(AttendanceMarkDef).min(2).max(20)
    .refine((l) => l.some((m) => m.meaning === 'present') && l.some((m) => m.meaning === 'absent'), 'Keep at least one mark for present and one for absent')
    .refine((l) => new Set(l.map((m) => m.key)).size === l.length, 'Two marks have the same key'),
);
export const DEFAULT_ATTENDANCE_MARKS: AttendanceMarkDef[] = [
  { key: 'present', name: 'Present', meaning: 'present', code: 'P' }, { key: 'absent', name: 'Absent', meaning: 'absent', code: 'A' },
  { key: 'late', name: 'Late', meaning: 'late', code: 'L' }, { key: 'leave', name: 'On leave', meaning: 'leave', code: 'V' },
];
/** Staff marks: approved leave fills in the first that means authorised absence; a late check-in the first that means late. */
export const DEFAULT_STAFF_MARKS: AttendanceMarkDef[] = [
  { key: 'present', name: 'Present', meaning: 'present', code: 'P' }, { key: 'absent', name: 'Absent', meaning: 'absent', code: 'A' },
  { key: 'late', name: 'Late', meaning: 'late', code: 'L' }, { key: 'half_day', name: 'Half day', meaning: 'half_day', code: 'H' },
  { key: 'leave', name: 'On leave', meaning: 'leave', code: 'V' }, { key: 'duty', name: 'On duty elsewhere', meaning: 'present', code: 'D' },
];
/** Whether the school has a mark with this meaning: one without a late mark sees “late” nowhere. */
export const usesMark = (marks: readonly AttendanceMarkDef[], meaning: AttendanceMark): boolean => marks.some((m) => m.meaning === meaning);
/** A place in a ranked list, shared on a tie (1, 2, 2, 4): the one home of rank for exams and the year's result. */
export const rankAmong = (all: readonly number[], mine: number): number => all.filter((p) => p > mine).length + 1;
/** The meanings that count as a day at school: the one home of that rule (attendance %, registers, eligibility). */
export const PRESENT_MARKS: readonly AttendanceMark[] = ['present', 'late', 'half_day'];
/** The same rule in SQL, for a column holding a mark's meaning. */
export const presentSql = (col: string): string => `${col} in (${PRESENT_MARKS.map((m) => `'${m}'`).join(',')})`;
/** A share of days present as a percentage to one decimal; null with no marked days. */
export const attendancePct = (present: number, days: number): number | null => (days ? Math.round((present / days) * 1000) / 10 : null);
/** The meaning of a mark the school uses; a meaning's own name (an app sending "present") stands for the first mark with it. */
export function markMeaning(marks: readonly AttendanceMarkDef[], key: string): AttendanceMark | null {
  return marks.find((m) => m.key === key)?.meaning ?? ((ATTENDANCE_MARKS as readonly string[]).includes(key) && marks.some((m) => m.meaning === key) ? (key as AttendanceMark) : null);
}

/** A category of notices or events: its name, and the tone (a theme colour pair) it is drawn in. */
export const CATEGORY_TONES = ['v', 'g', 'a', 'c'] as const;
export const CATEGORY_TONE_LABELS: Record<(typeof CATEGORY_TONES)[number], string> = localizedLabels({ v: 'Violet', g: 'Green', a: 'Amber', c: 'Coral' });
const CATEGORY = z.object({
  key: z.string().regex(/^[a-z0-9-]{1,24}$/), name: z.string().trim().min(1).max(24), tone: z.enum(CATEGORY_TONES),
  /** The roles (by key) whose people may use it, where the list says who (notices: who posts a Fees or Holiday notice); none: everyone. */
  roles: z.array(z.string().min(1).max(40)).max(30).optional(),
});
export type Category = z.infer<typeof CATEGORY>;

/** What the app's splash screen stands on: the school's brand colour, the app's own light or dark, or black. */
export const SPLASH_GROUNDS = ['school', 'theme', 'night'] as const;
export type SplashGround = (typeof SPLASH_GROUNDS)[number];

/** The app's roles (config-engine's APP_ROLES is the same list). */
export const APP_ROLE_KEYS = ['parent', 'student', 'teacher', 'driver'] as const;
/** How homework comes in from the app: photos of the work, or an answer written in it. */
export const HAND_IN_WITH = ['photo', 'text'] as const;
export type AppRoleKey = (typeof APP_ROLE_KEYS)[number];
/**
 * The tabs a role has in the app's bottom bar beside More, which is always the last: four in all. A layout may name one more,
 * in order of importance: it stands in where the school does not have one before it.
 */
export const APP_DOCK_TABS = 3;
const APP_LAYOUT = z.object({ dock: z.array(z.string()).max(APP_DOCK_TABS + 1), home: z.array(z.string()).max(12), quick: z.array(z.string()).max(6) });
export type AppLayout = z.infer<typeof APP_LAYOUT>;
export const DEFAULT_APP_LAYOUT: Record<AppRoleKey, AppLayout> = {
  parent: { dock: ['home', 'academics', 'chat', 'fees'], home: ['dayRibbon', 'dueStack', 'attendance', 'nextExam', 'homework', 'notices', 'events'], quick: ['payFees', 'applyLeave', 'messageTeacher', 'timetable'] },
  student: { dock: ['home', 'homework', 'timetable', 'chat'], home: ['dayRibbon', 'homework', 'nextExam', 'notices', 'events'], quick: ['homework', 'timetable', 'events'] },
  teacher: { dock: ['home', 'classes', 'chat', 'timetable'], home: ['checkIn', 'dayRibbon', 'notices', 'events'], quick: ['markAttendance', 'assignHomework', 'grade', 'postNotice'] },
  driver: { dock: ['home', 'trips', 'chat'], home: ['checkIn'], quick: [] },
};

/**
 * How one role signs in to the app (app.signIn): with its phone, its email or either; with a password or a 6-digit PIN; whether a
 * one-time code is asked after a right password or PIN; and whether a code can be used instead of them. A code that sets a
 * forgotten (or first) password or PIN is always there: it sets the secret, it never signs anyone in by itself.
 */
export const SIGN_IN_WITH = ['phone', 'email', 'both'] as const;
export const SIGN_IN_SECRETS = ['password', 'pin'] as const;
export const AppSignInRule = z.object({
  with: z.enum(SIGN_IN_WITH).default('both'),
  secret: z.enum(SIGN_IN_SECRETS).default('password'),
  codeAfter: z.boolean().default(false),
  codeInstead: z.boolean().default(false),
});
export type AppSignInRule = z.infer<typeof AppSignInRule>;
/** A role's rule as it applies now: `given` when the school hands out the passwords and PINs itself (security.schoolGivesSecrets), so no code is ever sent. */
export type SignInRuleNow = AppSignInRule & { given?: boolean };
export const DEFAULT_SIGN_IN_RULE: AppSignInRule = { with: 'both', secret: 'password', codeAfter: false, codeInstead: false };
export const DEFAULT_APP_SIGN_IN: Record<AppRoleKey, AppSignInRule> = Object.fromEntries(APP_ROLE_KEYS.map((r) => [r, DEFAULT_SIGN_IN_RULE])) as Record<AppRoleKey, AppSignInRule>;
// One choice for the whole app ('password' or 'pin') was saved before each role had its own: it reads as that for every role.
export const AppSignIn = z.preprocess(
  (v) => (typeof v === 'string' ? Object.fromEntries(APP_ROLE_KEYS.map((r) => [r, { ...DEFAULT_SIGN_IN_RULE, secret: v }])) : v),
  z.object({ parent: AppSignInRule.prefault({}), student: AppSignInRule.prefault({}), teacher: AppSignInRule.prefault({}), driver: AppSignInRule.prefault({}) }),
);
/**
 * Whether `identifier` (an email has an @) is one the rule takes for this person. Someone with no email on their account still
 * signs in with their phone where the role uses email (and the other way round), so no one is locked out by what they lack.
 */
export const signInTakes = (rule: AppSignInRule, identifier: string, has: { email: string | null; phone: string | null }): boolean =>
  rule.with === 'both' || (rule.with === 'email') === identifier.includes('@') || (rule.with === 'email' ? !has.email : !has.phone);

/**
 * How a role signs in, said to the person (the letters home, the invite): the identifier the rule takes, how the first
 * password or PIN is set, and a code after or instead, as the console set them. `phoneEnd`: the last digits of their phone.
 */
export function signInSteps(rule: SignInRuleNow, phoneEnd = ''): string {
  const id = rule.with === 'email' ? tx('Sign in with the email the school has for you.')
    : rule.with === 'phone' ? (phoneEnd ? tx('Sign in with your phone number ending {phoneEnd}.', { phoneEnd }) : tx('Sign in with the phone number the school has for you.'))
    : phoneEnd ? tx('Sign in with your phone number ending {phoneEnd} or the email the school has for you.', { phoneEnd }) : tx('Sign in with the phone number or email the school has for you.');
  if (rule.given) return [id, rule.secret === 'pin' ? tx('The school gives you your 6-digit PIN.') : tx('The school gives you your password.')].join(' ');
  return [id,
    rule.secret === 'pin' ? tx('The first time, tap “Set your PIN” and type the code we send you.') : tx('The first time, tap “Set your password” and type the code we send you.'),
    rule.codeAfter && tx('Each time you sign in, we also send you a code to type.'),
    rule.codeInstead && tx('You can also sign in with a one-time code instead.'),
  ].filter(Boolean).join(' ');
}

/** Every setting a school can change (config layer 4). Defaults here are the platform defaults (layer 1). */
/** Whether a number-series pattern is one a school may use: some text, at most one {seq}, only known tokens, short enough to print. */
export function seriesProblem(pattern: string): string | null {
  if (!pattern.trim()) return 'Write the pattern, like RCPT-{yyyy}-{seq:5}.';
  if ((pattern.match(/\{seq/g) ?? []).length > 1) return 'Use {seq} once.';
  const unknown = (pattern.match(/\{[^}]*\}/g) ?? []).find((t) => !/^\{(yyyy|year|yy|mm|ay|seq(:\d{1,2})?)\}$/.test(t));
  if (unknown) return `${unknown} is not a token. Use {yyyy}, {yy}, {mm}, {ay} or {seq}.`;
  return pattern.length > 40 ? 'Keep the pattern under 40 characters.' : null;
}
/** The settings that hold a number series' pattern (each module declares its own in its building blocks). */
export const NUMBER_SERIES = ['fees.receiptPrefix', 'people.admissionNumber', 'certificates.number', 'visitors.badgeNumber', 'visitors.gatePassNumber', 'notices.number'] as const;
const seriesCheck = (v: string, ctx: z.RefinementCtx) => {
  const problem = seriesProblem(v);
  if (problem) ctx.addIssue({ code: 'custom', message: problem });
};

/** What kind of money a payment method is: reports and reconciliation group by it, whatever the school calls the method. */
export const PAYMENT_KINDS = ['cash', 'card', 'bank', 'cheque', 'wallet', 'online', 'other'] as const;
export const PAYMENT_KIND_LABELS: Record<(typeof PAYMENT_KINDS)[number], string> = localizedLabels({ cash: 'Cash', card: 'Card', bank: 'Bank transfer', cheque: 'Cheque', wallet: 'Wallet or app', online: 'Online', other: 'Other' });
export const PaymentMethod = z.object({
  key: z.string().regex(/^[a-z0-9-]{1,24}$/),
  name: z.string().trim().min(1, 'Name the method').max(30),
  kind: z.enum(PAYMENT_KINDS),
});
export type PaymentMethod = z.infer<typeof PaymentMethod>;
// Schools saved before methods had names kept plain keys: each is read as the method it always was.
// india-pack: keys saved before methods had names, read as the methods they were.
const OLD_METHODS: Record<string, [string, PaymentMethod['kind']]> = { cash: ['Cash', 'cash'], upi: ['UPI', 'wallet'], card: ['Card', 'card'], netbanking: ['Net banking', 'bank'], cheque: ['Cheque', 'cheque'] };
const PaymentMethods = z.preprocess(
  (v) => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? { key: x, name: OLD_METHODS[x]?.[0] ?? x, kind: OLD_METHODS[x]?.[1] ?? 'other' } : x)) : v),
  z.array(PaymentMethod).min(1, 'Keep at least one way to pay').max(16),
);
/** A school anywhere starts with these; a country's pack adds its own (UPI in India, direct debit in the United Kingdom). */
export const DEFAULT_PAYMENT_METHODS: PaymentMethod[] = [
  { key: 'cash', name: 'Cash', kind: 'cash' }, { key: 'card', name: 'Card', kind: 'card' }, { key: 'bank', name: 'Bank transfer', kind: 'bank' }, { key: 'cheque', name: 'Cheque', kind: 'cheque' },
];

/**
 * A late fee: a percentage of what is still owed or a fixed amount, charged once, every day, week or month it stays unpaid
 * after the grace days, never more than the cap in all (0: no cap), on the fee heads named (none: every head but fines).
 */
export const LateRule = z.object({
  kind: z.enum(['percent', 'fixed']),
  amount: z.number().min(0).max(1_000_000),
  every: z.enum(['once', 'day', 'week', 'month']),
  graceDays: z.number().int().min(0).max(90).default(0),
  cap: z.number().min(0).max(100_000_000).default(0),
  heads: z.array(z.string().max(40)).max(20).default([]),
}).refine((r) => r.kind === 'fixed' || r.amount <= 25, { message: 'A late fee is at most 25% each time', path: ['amount'] });
export type LateRule = z.infer<typeof LateRule>;

/** One library item type's own rules (library.typeRules, by the type's key); a rule left out is the library's own. */
export const LibraryTypeRule = z.object({
  loanDays: z.number().int().min(1).max(365).optional(),
  finePerDay: z.number().min(0).max(100_000).optional(),
  maxRenewals: z.number().int().min(0).max(10).optional(),
});
export type LibraryTypeRule = z.infer<typeof LibraryTypeRule>;
/**
 * A kind of library member: staff, or students of some year groups (none: every year), with its own loan days and how many
 * items one may have out. A borrower is the first kind that fits; with none, the library's own numbers.
 */
export const LibraryMember = z.object({
  key: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(40),
  staff: z.boolean().default(false),
  grades: z.array(GradeNo).max(20).default([]),
  loanDays: z.number().int().min(1).max(365),
  maxLoans: z.number().int().min(1).max(50),
});
export type LibraryMember = z.infer<typeof LibraryMember>;

/** One of the school's bus trips a day (morning, afternoon, late bus, activity bus), and from when the app offers it. */
export const TripSession = z.object({
  key: z.string().trim().min(1).max(32).regex(/^[a-z0-9_-]+$/),
  name: z.string().trim().min(1).max(40),
  from: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  /** To school or home; not said: a trip offered before noon goes to school. */
  way: z.enum(['to', 'from']).optional(),
});
export type TripSession = z.infer<typeof TripSession>;
/** Whether a trip takes children to school or home. */
export const tripWay = (s: Pick<TripSession, 'from' | 'way'>): 'to' | 'from' => s.way ?? (s.from < '12:00' ? 'to' : 'from');
export const DEFAULT_TRIP_SESSIONS: TripSession[] = [{ key: 'morning', name: 'Morning', from: '00:00' }, { key: 'afternoon', name: 'Afternoon', from: '12:00' }];

export const SchoolSettingsSchema = z.object({
  'school.name': z.string().min(2).max(80),
  'school.shortName': z.string().min(2).max(20),
  'school.tagline': z.string().max(120).default(''),
  'school.place': z.string().max(60).default(''),
  'school.phone': z.string().max(24).default(''),
  'school.email': z.string().max(120).default(''),
  'school.address': z.string().max(240).default(''),
  // The school's own numbers (affiliation, registration, government codes), by the keys of fields.custom.school.
  'school.numbers': CustomValues.default({}),
  'school.language': z.string().refine(isLanguage, 'Pick a language from the list').default('en'),
  // Where the school is and how it writes dates, numbers and money (locale.ts). The wizard sets them from the country.
  'school.country': z.string().trim().refine((c) => c === '' || COUNTRIES.includes(c), 'Choose a country from the list').default(''),
  'school.timezone': z.string().refine(isZone, 'Choose a time zone from the list').default('UTC'),
  'school.locale': z.string().refine(isLocale, 'Write a locale like en-GB').default('en'),
  'school.currency': z.string().trim().toUpperCase().refine(isCurrency, 'Write a currency code like USD or EUR').default('USD'),
  'brand.color': z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #6A4CF5'),
  'brand.logoText': z.string().max(2).default(''),
  'approvals.notice': z.enum(['required', 'off']).default('required'),
  'approvals.results': z.enum(['required', 'off']).default('off'),
  'exams.recheckDays': z.number().int().min(0).max(60).default(0),
  'exams.recheckFee': z.number().min(0).max(100_000).default(0),
  'exams.reevaluation': z.boolean().default(false),
  'exams.reevaluationFee': z.number().min(0).max(100_000).default(0),
  // The school's own steps for each kind of request (§3.6.1); a kind without any is decided in one step.
  'workflows.steps': WorkflowsSetting.default({}),
  // A school with one admin: nobody else could decide what they ask, so they may, confirming with their password.
  'approvals.alone': z.boolean().default(true),
  // The school's own reports and the registers its country's pack ships (report-defs.ts), read on Reports.
  'reports.registers': ReportDefs.default(BASE_REGISTERS),
  'approvals.inApp': z.boolean().default(true),
  'attendance.notifyParents': z.boolean().default(true),
  'attendance.lockAfterDays': z.number().int().min(0).max(30).default(2),
  // Cleared in the admin (null): off.
  'attendance.remindAt': z.preprocess((v) => v ?? '', z.union([z.literal(''), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)])),
  // The kinds of exam the school sets (a school list): what weighting and reports go by.
  'exams.types': schoolList([{ key: 'unit', name: 'Unit test' }, { key: 'term', name: 'Term exam' }, { key: 'final', name: 'Final exam' }], 1, 12),
  // How much each kind of exam counts towards the year's result (by its key, out of any total); none: every exam the same.
  'exams.weights': z.record(z.string().max(32), z.number().min(0).max(100)).default({}),
  // Per kind of exam: only the best so many count in the year's result (best 3 of 4 unit tests); none: all of them.
  // How the year's result is made, per year group (assessment.ts); none: every kind of exam weighed as above.
  'exams.structures': AssessmentStructures.default([]),
  // Areas a report rates beside the marks, and what the year's report card shows.
  'results.areas': ReportAreas.default([]),
  'results.card': z.array(z.enum(['parts', 'terms', 'areas', 'attendance', 'remark', 'outcome'])).max(6).default(['parts', 'terms', 'areas', 'attendance', 'remark', 'outcome']),
  'exams.bestOf': z.record(z.string().max(32), z.number().int().min(0).max(20)).default({}),
  // How percentages are rounded in results: to the nearest, up or down, and the year's result to so many decimals.
  'results.rounding': z.enum(['nearest', 'up', 'down']).default('nearest'),
  'results.decimals': z.number().int().min(0).max(2).default(0),
  // Remarks a teacher picks from for a student's report (a school list, each in the school's languages).
  'exams.remarks': schoolList([], 0, 60),
  // Where a student's rank is counted: in their class, or across every class of their year sitting the same exam.
  'results.rankWithin': z.enum(['class', 'year']).default('class'),
  // How the timetable repeats: every week, A and B weeks, or a cycle of school days (cycles.ts).
  'timetable.cycle': TimetableCycle.default({ kind: 'week', length: 6 }),
  // A teacher's limit of lessons a week: what a new member of staff starts with, and what placing one more does.
  'timetable.weeklyLimit': z.number().int().min(1).max(60).default(30),
  'timetable.overLimit': z.enum(['allow', 'confirm', 'publisher', 'refuse']).default('confirm'),
  // Making the timetable (Timetable → Make the timetable): a teacher's most periods running, the most lessons of one subject a
  // class has in a day (more when its week needs them), and days with fewer lessons (a half Saturday: its first lessons only).
  'timetable.maxInARow': z.number().int().min(1).max(12).default(4),
  'timetable.maxADay': z.number().int().min(1).max(6).default(1),
  'timetable.shortDays': z.array(z.object({ day: z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']), lessons: z.number().int().min(0).max(20) })).max(7).default([]),
  // One roll call a day, or a morning and an afternoon register (counted as sessions, as schools in England do).
  'attendance.rollBy': z.enum(['classTeacher', 'teachers']).default('classTeacher'),
  // A mark already saved: changed only by someone who approves requests, or again by whoever takes the roll.
  'attendance.changeSaved': z.enum(['approver', 'taker']).default('approver'),
  'attendance.registers': z.enum(['day', 'ampm']).default('day'),
  // With two registers: when the afternoon one starts (the app marks whichever it is now).
  'attendance.pmFrom': z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default('12:00'),
  'fees.lateFeePct': z.number().min(0).max(25).default(0),
  // Who a family, and a student, may start a conversation with: their class teacher, their subject teachers, or everyone who takes the class.
  'chat.familiesWriteTo': z.array(z.enum(['classTeacher', 'subjectTeachers', 'anyTeacher'])).max(3).default(['classTeacher', 'subjectTeachers']),
  'chat.studentsWriteTo': z.array(z.enum(['classTeacher', 'subjectTeachers', 'anyTeacher'])).max(3).default(['classTeacher', 'subjectTeachers']),
  // When teachers answer messages; outside these hours the app tells a family when to expect an answer (none: any time).
  'chat.officeHours': z.object({ from: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), to: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }).nullable().default(null),
  // Short replies staff can pick when answering (a school list, each in the school's languages).
  'chat.quickReplies': schoolList([], 0, 20),
  // The late-fee rule (one-shot plan 4.7); none: the late fee above, once a month.
  'fees.lateRule': LateRule.nullable().default(null),
  // When families are reminded, in days from the due date (-3 three days before, 7 a week after); none: remindDaysBefore.
  'fees.reminderDays': z.array(z.number().int().min(-60).max(120)).max(8).default([]),
  // The school's fee categories (staff child, scholarship, boarder…): a fee structure can be for one of them.
  'fees.categories': schoolList([], 0, 20),
  /** Money paid beyond the bills is kept as the student's credit (off: the desk takes only what is due). */
  'fees.advances': z.boolean().default(true),
  /** A family may type how much it pays in the app: part of a fee, or the next fees too (off: each fee is paid whole). */
  'fees.anyAmount': z.boolean().default(true),
  /** What a bounced cheque costs the family, billed as a fine (0: nothing). */
  'fees.bounceCharge': MoneyOrZero().default(0),
  /** The ways a fee is paid in parts over the year; a fee of the structure names one, or is due in one go. */
  'fees.plans': FeePlans.default([]),
  /** What is taken off a bill as it is made, and for whom. */
  'fees.concessions': Concessions.default([]),
  /** When several concessions fit a student: all of them (true), or only the largest. */
  'fees.concessionsAddUp': z.boolean().default(false),
  'fees.remindDaysBefore': z.number().int().min(0).max(30).default(3),
  // 0: no daily target (the dashboard shows the collection without a goal line).
  'fees.dailyTarget': z.number().int().min(0).max(100000000).default(0),
  'attendance.goalPct': z.number().min(50).max(100).default(95),
  // Below this share of the year's registers a student is persistently absent (England: missing 10% or more).
  'attendance.persistentPct': z.number().min(50).max(100).default(90),
  'homework.goalPct': z.number().min(50).max(100).default(85),
  'dashboard.rollClasses': z.array(z.string()).max(8).default([]),
  'security.twoFactor': z.boolean().default(true),
  /** Staff who can change settings, people or refunds confirm sign-in with an authenticator app, not a text to their phone. */
  'security.staffAuthenticator': z.boolean().default(true),
  /** The office makes everyone's password or PIN and hands it over: no code is ever sent, so no text messages are needed to sign in. */
  'security.schoolGivesSecrets': z.boolean().default(false),
  'security.passwordMinLength': z.number().int().min(8).max(64).default(8),
  'security.webSessionDays': z.number().int().min(1).max(30).default(7),
  'security.appSessionDays': z.number().int().min(1).max(90).default(30),
  // Whether the school may put its own staff into the roles Tangent made for it. Roles themselves are set from the console only.
  // Whether the school makes and changes its own roles (D4); Tangent can hold them for a school group.
  'roles.schoolEdits': z.boolean().default(true),
  // The school's own data (its timetable today; classes, terms, holidays and fee structures as their screens arrive) stays with the
  // school, inside limits set here: each area has a switch that can lock it so only Tangent changes it.
  'timetable.schoolEdits': z.boolean().default(true),
  'classes.schoolEdits': z.boolean().default(true),
  'calendar.schoolEdits': z.boolean().default(true),
  // The days the school is closed every week (holidays and second Saturdays are calendar entries). At least one day is a school day.
  'calendar.weeklyOff': z.array(z.enum(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'])).max(6).default(['sat', 'sun']),
  // A day off in some weeks of the month only (the 2nd and 4th Saturday): the day, then the weeks (cycles.ts closedByWeek).
  'calendar.weeksOffDay': z.enum(['', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']).default(''),
  'calendar.weeksOff': z.array(z.enum(MONTH_WEEKS)).max(6).default([]),
  // The kinds of day students stay home: no roll call and no lessons, while staff still come (a staff day, a parents' meeting day).
  'calendar.studentsAway': z.array(z.enum(['staff', 'ptm', 'exam'])).max(3).default(['staff']),
  'feeStructures.schoolEdits': z.boolean().default(true),
  // Receipt numbers: {year} becomes the year. The start lets a school arriving from another system keep its numbering.
  // Number series (packages/db numbers.ts): {yyyy} {yy} {mm} {ay} and {seq} or {seq:5}; without {seq} it goes at the end.
  'fees.receiptPrefix': z.string().trim().min(1).max(40).superRefine(seriesCheck).default('RCPT-{yyyy}-{seq:5}'),
  'fees.receiptStart': z.number().int().min(1).max(99_999_999).default(1),
  'people.admissionNumber': z.string().trim().min(1).max(40).superRefine(seriesCheck).default('{yyyy}/{seq:4}'),
  'people.admissionStart': z.number().int().min(1).max(99_999_999).default(1),
  // Printed under the school's name on every receipt: the trust, its registration or GST number.
  'fees.receiptNote': z.string().max(300).default(''),
  // How the office may record a payment (families pay in the app by UPI, card or net banking).
  // Tax on fees (§3.4.2, feature fees.taxReceipts): what the country calls it, the school's registration and service code
  // (with the names they go by there), the rate, whether fees include it, how a receipt splits it, and which fee heads carry it.
  'tax.name': z.string().trim().min(1).max(20).default('Tax'),
  'tax.number': z.string().trim().max(30).default(''),
  'tax.numberLabel': z.string().trim().min(1).max(30).default('Tax number'),
  'tax.code': z.string().trim().max(12).default(''),
  'tax.codeLabel': z.string().trim().max(30).default(''),
  'tax.ratePct': z.number().min(0).max(50).default(0),
  'tax.inclusive': z.boolean().default(true),
  'tax.split': z.array(z.object({ name: z.string().trim().min(1).max(20), sharePct: z.number().min(0).max(100) })).max(4)
    .refine((l) => !l.length || Math.abs(l.reduce((a, x) => a + x.sharePct, 0) - 100) < 0.01, 'The parts add up to 100%').default([]),
  'tax.heads': z.array(z.string()).default([]),
  // The fee certificate for tax (feature fees.taxStatement): the country's tax year, the heads it counts, its title and note.
  'tax.yearStarts': z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Write it as month-day, like 04-01').default('01-01'),
  'fees.taxStatementHeads': z.array(z.string()).default([]),
  'fees.taxStatementTitle': z.string().trim().min(3).max(120).default('Fees paid in the year'),
  'fees.taxStatementNote': z.string().trim().max(600).default(''),
  // A head taxed at another rate than tax.ratePct (a reduced or zero rate), whether or not it is in tax.heads.
  'tax.headRates': z.array(z.object({ key: z.string().trim().min(1).max(40), head: z.string().trim().min(1).max(40), ratePct: z.number().min(0).max(50) })).max(30)
    .refine((l) => new Set(l.map((r) => r.head)).size === l.length, 'A fee head is listed twice').default([]),
  // Refunds above this amount (in the school’s currency) need a second person in the school (fees.refund on both).
  // 0: every refund needs a second person until the school sets an amount in its own currency.
  'fees.refundApprovalAbove': z.number().int().min(0).max(10_000_000).default(0),
  // The school's logo image (a file kept in its storage); the letters stand in until there is one.
  'brand.logoFileId': z.string().default(''),
  // The head's signature (a file in the school's storage), printed where a document asks for the head's; none: a line to sign by hand.
  'documents.signatureFileId': z.string().default(''),
  // Library rules.
  'library.loanDays': z.number().int().min(1).max(60).default(14),
  'library.finePerDay': z.number().int().min(0).max(100).default(1),
  'library.maxRenewals': z.number().int().min(0).max(5).default(1),
  // Books a student, and a member of staff, may have out at once.
  'library.maxLoans': z.number().int().min(1).max(20).default(3),
  'library.staffMaxLoans': z.number().int().min(1).max(50).default(5),
  'library.itemTypes': schoolList([{ key: 'book', name: 'Book' }], 1, 20),
  'library.typeRules': z.record(z.string().max(32), LibraryTypeRule).default({}),
  'library.memberTypes': z.array(LibraryMember).max(12).refine((l) => new Set(l.map((m) => m.key)).size === l.length, 'Two kinds have the same key').default([]),
  // Late days not charged, the most one loan's late fine comes to (0: no cap), and where fines go by default.
  'library.fineGraceDays': z.number().int().min(0).max(30).default(0),
  'library.fineCap': z.number().min(0).max(100_000).default(0),
  'library.finesTo': z.enum(['fees', 'desk']).default('fees'),
  'library.accessionPrefix': z.string().trim().max(10).regex(/^[A-Za-z0-9/-]*$/, 'Letters, digits, / and - only').default(''),
  'library.classification': z.enum(['own', 'ddc']).default('own'),
  'library.lostTimes': z.number().min(0).max(5).default(1),
  // Families are told the bus is near when it is this many minutes from their stop.
  'transport.nearMinutes': z.number().int().min(2).max(30).default(10),
  'transport.sessions': z.array(TripSession).min(1).max(8).refine((l) => new Set(l.map((s) => s.key)).size === l.length, 'Two trips have the same key').default(DEFAULT_TRIP_SESSIONS),
  'fees.paymentMethods': PaymentMethods.default(DEFAULT_PAYMENT_METHODS),
  // The school's own words per language (student or pupil, class or form): `{ en: { student: { one: 'Pupil' } } }`.
  'vocab.words': z.record(z.string().refine(isLanguage), z.object(Object.fromEntries(VOCAB_CONCEPTS.map((c) => [c.key, z.object({ one: z.string().trim().max(30), many: z.string().trim().max(30).optional() }).optional()]))))
    .default({}) as unknown as z.ZodDefault<z.ZodType<Vocabulary>>,
  // Where enquiries come from, as the school counts them (Admissions and its reports).
  'admissions.followupKinds': schoolList([{ key: 'call', name: 'Call the family' }, { key: 'visit', name: 'Campus visit' }, { key: 'trial', name: 'Trial class' }], 1, 16),
  'admissions.declineReasons': z.array(z.string().trim().min(1).max(60)).max(20).default(['Fees', 'Too far', 'Chose another school', 'Timings', 'Not this year']),
  'admissions.sources': z.array(z.string().trim().min(1).max(40)).min(1).max(16).default(['Walk-in', 'Phone', 'Website', 'Referral', 'Event']),
  // The school's own stages between enquiry and enrolment, each with what it needs (a day, a score, documents, a message).
  'admissions.stages': AdmissionStages.default(DEFAULT_ADMISSION_STAGES),
  // Families can apply from a page on the school's address (off until the school turns it on).
  'admissions.onlineForm': z.boolean().default(false),
  'admissions.ageCutoff': z.union([z.literal(''), z.string().regex(MONTH_DAY, 'Month and day, like 03-31')]).default(''),
  'admissions.ageRules': z.array(AgeRule).max(30).default([]),
  'admissions.seats': z.array(SeatRule).max(30).default([]),
  'admissions.categories': z.array(AdmissionCategory).max(12).refine((l) => l.reduce((a, c) => a + c.share, 0) <= 100, 'The shares add up to more than 100%').default([]),
  'admissions.points': z.array(PointRule).max(24).default([]),
  'admissions.acceptDays': z.number().int().min(0).max(90).default(0),
  'admissions.applicationFee': MoneyOrZero().default(0),
  // The school's houses, if it has them: on student profiles, the roll-call grid and the app.
  /** The letters sent home to start families and students on the app (placeholders: {school} {student} {class} {guardian} {phoneEnd} {link}). */
  'letters.family': z.string().max(3000).default('Dear {guardian},\n\n{school} now has its own app. You can follow {student}’s school day on your phone: attendance, homework, results, fees and notices, as your school uses them.\n\n1. Scan the code, or open {link}, to get the {school} app.\n2. {signIn}\n\nIf your phone number has changed, tell the school office.'),
  'letters.student': z.string().max(3000).default('Dear {student},\n\n{school} now has its own app for you: your timetable, homework, results and notices.\n\n1. Scan the code, or open {link}, to get the {school} app.\n2. {signIn}\n\nAsk your class teacher if you need help.'),
  'students.required': z.array(z.enum(STUDENT_FORM_FIELDS)).default([]),
  'students.off': z.array(z.enum(STUDENT_FORM_FIELDS)).default([]),
  'students.documents': z.array(StudentPaper).max(30).refine((l) => new Set(l.map((d) => d.key)).size === l.length, 'Two documents have the same key').default([]),
  'students.correctable': z.array(z.enum(['name', 'nameLocal', 'dob', 'bloodGroup'])).default(['name', 'dob', 'bloodGroup']),
  // School lists (§3.6.5) the people records use.
  'lists.genders': schoolList(DEFAULT_GENDERS),
  'lists.relationships': schoolList(DEFAULT_RELATIONSHIPS),
  'lists.bloodGroups': schoolList(DEFAULT_BLOOD_GROUPS),
  'staff.qualifications': z.array(ListItem).max(60).default([]),
  'staff.documents': z.array(StaffDocType).max(30).refine((l) => new Set(l.map((d) => d.key)).size === l.length, 'Two documents have the same key').default([]),
  // Payroll (contracts payroll.ts): the heads, the deductions the law asks for (from the country's pack), the days a month's pay
  // is shared over when a day is unpaid, and whether someone other than the one who ran it approves it.
  'payroll.heads': PayHeads.default([{ key: 'basic', name: 'Basic pay', kind: 'earning' }]),
  'payroll.rules': PayRules.default([]),
  'payroll.dayBasis': z.enum(PAY_DAY_BASES).default('calendar'),
  'payroll.secondPerson': z.boolean().default(true),
  'payroll.bankCodeName': z.string().trim().min(1).max(30).default('Bank code'),
  'payroll.taxFormTitle': z.string().trim().min(1).max(80).default('Pay and tax for the year'),
  // The school's own staff field (fields.custom) that holds each person's tax number, printed on the year's form.
  'payroll.taxNumberField': z.string().max(32).default(''),
  // The languages the school teaches in, where it has more than one (English, Gujarati, Hindi…): each class is taught in one. None:
  // a school of one medium, which is never asked for one.
  'classes.mediums': schoolList([], 0, 12),
  // What kinds of subject the school has (a language, a co-scholastic area, an elective): said on a grade's subject, from the board's pack.
  'classes.subjectKinds': schoolList([], 0, 20),
  // Named groups of grades (Primary: 1 to 5): who looks after them, and what is set for them, follows the grades from year to year.
  // When students move up at year-end, their roll numbers in each class: kept, or given anew in order of name, girls first, or admission number.
  'year.rollOrder': z.enum(['keep', 'name', 'girlsFirst', 'boysFirst', 'admissionNo']).default('keep'),
  'classes.wings': z.array(z.object({ key: ListItem.shape.key, name: z.string().trim().min(1, 'Name the wing').max(40), grades: z.array(GradeNo).min(1, 'Choose its grades').max(25) })).max(12)
    .refine((l) => new Set(l.map((w) => w.key)).size === l.length, 'Two wings have the same key').default([]),
  // The school's own fields on its records (§3.6.3), per kind of record.
  'fields.custom': CustomFieldsSetting.default({}),
  // How addresses are written in the school's country (§3.3.5): its parts, names and postal code format.
  'people.addressFormat': AddressFormat.default(DEFAULT_ADDRESS_FORMAT),
  // Which name comes first when a student's given and family names make the full name.
  'people.nameOrder': z.enum(['given-family', 'family-given']).default('given-family'),
  'people.houses': z.array(z.object({ key: z.string().regex(/^[a-z0-9-]{1,24}$/), name: z.string().min(1).max(24), color: z.string().regex(/^#[0-9a-fA-F]{6}$/) })).max(12).default([]),
  // The first column of every week grid (attendance, leave, the app's calendars).
  'calendar.weekStarts': z.enum(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']).default('mon'),
  // The attendance marks the school uses (present and absent always).
  'attendance.statuses': AttendanceMarks.default(DEFAULT_ATTENDANCE_MARKS),
  // Reasons a family picks when asking for leave.
  // The reasons families give for leave, a school list (names in each language); a list of words saved before reads as items.
  'leave.reasons': schoolList(DEFAULT_LEAVE_REASONS, 1, 12),
  // Families see how many classmates have handed in; who may hand in from the app.
  'homework.showClassProgress': z.boolean().default(false),
  'homework.defaultDueDays': z.number().int().min(1).max(30).default(2),
  'homework.defaultMarks': z.number().int().min(1).max(100).default(20),
  // New homework starts marked out of a number (on) or only checked when handed in (off); the teacher can change each.
  'homework.marked': z.boolean().default(true),
  'homework.setBy': z.enum(['teachers', 'subject']).default('teachers'),
  'homework.busyDay': z.number().int().min(0).max(10).default(3),
  'homework.handedInBy': z.enum(['parent', 'student', 'either']).default('either'),
  // How work comes in from the app: photos of it, an answer written in the app, or either (at least one).
  'homework.handInWith': z.array(z.enum(HAND_IN_WITH)).min(1, 'Keep at least one way to hand in').default([...HAND_IN_WITH]),
  // Results: class rank shown to families; the grading scale (highest first) and the pass mark.
  'exams.defaultMaxMarks': z.number().int().min(1).max(200).default(100),
  'exams.marksBy': z.enum(['teachers', 'subject']).default('teachers'),
  'exams.leadDays': z.number().int().min(0).max(120).default(7),
  'results.showRank': z.boolean().default(false),
  'grading.scale': z.array(z.object({ grade: z.string().min(1).max(4), minPct: z.number().min(0).max(100) })).min(1).max(12).default([
    { grade: 'A', minPct: 90 }, { grade: 'B', minPct: 80 }, { grade: 'C', minPct: 70 }, { grade: 'D', minPct: 60 }, { grade: 'E', minPct: 50 }, { grade: 'F', minPct: 0 },
  ]),
  'grading.passPct': z.number().min(0).max(100).default(50),
  // More grading schemes for some year groups or subjects (§3.6.6); without them every mark uses the scale above.
  'grading.schemes': GradingSchemes.default([]),
  // The school's own layouts for its printed documents (§3.6.2); a kind without one prints the starter layout.
  'documents.templates': DocTemplates.default({}),
  // Categories of notices and events: one list each, used by the people who write them and the people who read them.
  'notices.categories': z.array(CATEGORY).min(1).max(16).default([
    { key: 'academic', name: 'Academic', tone: 'v' }, { key: 'exams', name: 'Exams', tone: 'c' }, { key: 'events', name: 'Events', tone: 'g' },
    // A holiday or a fee is the school's to announce, not every teacher's: the starting roles that do (the school changes them).
    { key: 'sports', name: 'Sports', tone: 'a' }, { key: 'holiday', name: 'Holiday', tone: 'g', roles: ['principal', 'vice_principal', 'office'] },
    { key: 'fees', name: 'Fees', tone: 'a', roles: ['principal', 'accountant'] },
  ]),
  'events.categories': z.array(CATEGORY).min(1).max(16).default([
    { key: 'academic', name: 'Academic', tone: 'v' }, { key: 'cultural', name: 'Cultural', tone: 'g' }, { key: 'sports', name: 'Sports', tone: 'a' },
    { key: 'meeting', name: 'Meeting', tone: 'v' }, { key: 'holiday', name: 'Holiday', tone: 'c' },
  ]),
  // Families see how many are going to an event.
  'events.showGoing': z.boolean().default(false),
  // Who a family may call about the bus from the app (never the driver while driving).
  // What a rider pays: the route's fee, or their stop's band (transport.slabs); and whether that is for a bill or for each month ridden.
  'transport.feeBy': z.enum(['route', 'stop']).default('route'),
  'transport.slabs': z.array(z.object({ key: z.string().trim().min(1).max(40), name: z.string().trim().min(1).max(40), amount: MoneyOrZero() })).max(20)
    .refine((l) => new Set(l.map((s) => s.key)).size === l.length, 'Two bands have the same key').default([]),
  'transport.feePer': z.enum(['bill', 'month']).default('bill'),
  'transport.families': z.enum(['live', 'route', 'none']).default('live'),
  'transport.officeLive': z.boolean().default(true),
  'transport.crewMarks': z.boolean().default(true),
  'transport.crewCalls': z.boolean().default(false),
  'transport.familyCalls': z.enum(['attendant', 'office', 'none']).default('office'),
  'transport.needsAttendant': z.boolean().default(false),
  'transport.attendantGender': z.enum(['', 'female', 'male']).default(''),
  'transport.documents': z.array(TransportDocType).max(30).refine((l) => new Set(l.map((d) => d.key)).size === l.length, 'Two documents have the same key').default([]),
  // Staff attendance and leave: when staff may check in from the app, how near the school, and the year's leave types.
  'staffAttendance.checkIn': z.enum(STAFF_CHECK_IN).default('app'),
  'staffAttendance.from': z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default('07:00'),
  'staffAttendance.lateAfter': z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default('08:15'),
  'staffAttendance.until': z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default('11:00'),
  'staffAttendance.earlyBefore': z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default('14:00'),
  'staffAttendance.checkOut': z.boolean().default(true),
  'staffAttendance.outUntil': z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default('20:00'),
  'staffAttendance.outAtSchool': z.boolean().default(true),
  'staffAttendance.place': z.string().trim().max(60).refine((v) => !v || !!readPlace(v), 'Write the latitude and longitude, like 51.5074, -0.1278').default(''),
  'staffAttendance.radius': z.number().int().min(0).max(5000).default(0),
  'staffAttendance.accuracy': z.number().int().min(0).max(500).default(100),
  'staffAttendance.marks': AttendanceMarks.default(DEFAULT_STAFF_MARKS),
  'staffLeave.types': LeaveTypes.default(DEFAULT_LEAVE_TYPES),
  'staffLeave.year': z.enum(['academic', 'calendar']).default('academic'),
  // The biggest video an album takes, in MB (gallery.videos turns videos off).
  'gallery.videoMb': z.number().int().min(10).max(300).default(100),
  // The class diary: its kinds of entry, who writes it, and whether families acknowledge each entry.
  'diary.kinds': schoolList(DEFAULT_DIARY_KINDS, 1, 20),
  'diary.writers': z.enum(DIARY_WRITERS).default('subjectTeachers'),
  'diary.ack': z.boolean().default(true),
  'diary.rules': z.string().max(4000).default(''),
  // The syllabus: the states a topic goes through, how it is planned, whether a plan is approved first, and what families see of it.
  'syllabus.states': SyllabusStates.default(DEFAULT_SYLLABUS_STATES),
  'syllabus.by': z.enum(['month', 'week']).default('month'),
  'syllabus.approval': z.boolean().default(false),
  'syllabus.families': z.boolean().default(false),
  'syllabus.goals': LearningGoals.default([]),
  // The daily report: what is asked, and when it goes to families.
  'daily.items': DailyItems.default(DEFAULT_DAILY_ITEMS),
  'daily.send': z.enum(['hand', 'time']).default('hand'),
  'daily.sendAt': z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 13:00').default('13:00'),
  'daily.photos': z.boolean().default(true),
  // The progress card: skills at levels, observed and never tested, and what the card shows.
  'progress.skills': ProgressSkills.default(DEFAULT_PROGRESS_SKILLS),
  'progress.levels': ProgressLevels.default(DEFAULT_PROGRESS_LEVELS),
  'progress.card': z.array(z.enum(PROGRESS_PARTS)).max(6).default([...PROGRESS_PARTS]),
  'progress.childAsks': ProgressAsks.default(DEFAULT_CHILD_ASKS),
  'progress.parentAsks': ProgressAsks.default(DEFAULT_PARENT_ASKS),
  /** When a family sees a note a teacher makes: on the card, the day it is written, or never. */
  'progress.notes': z.enum(['card', 'now', 'never']).default('card'),
  // Health: what is kept about a child, medicine at school, accidents and check-ups.
  'health.kinds': HealthKinds.default(DEFAULT_HEALTH_KINDS),
  'health.families': z.array(z.enum(HEALTH_PARTS)).max(4).default([...HEALTH_PARTS]),
  'health.familiesAsk': z.boolean().default(true),
  'health.medicineConsent': z.boolean().default(true),
  'health.checkupMonths': z.number().int().min(0).max(24).default(3),
  'health.checkupItems': CheckupItems.default(DEFAULT_CHECKUP_ITEMS),
  // Daycare: the plans a family may book, and what a late pick-up costs.
  'daycare.plans': DaycarePlans.default([]),
  'daycare.familiesAsk': z.boolean().default(true),
  'daycare.graceMinutes': z.number().int().min(0).max(180).default(10),
  'daycare.lateCharge': z.number().min(0).max(100_000).default(0),
  'daycare.lateEvery': z.number().int().min(5).max(240).default(30),
  // The menu: the meals the school serves.
  'menu.meals': schoolList([{ key: 'snack', name: 'Snack' }], 1, 8),
  'menu.families': z.boolean().default(true),
  // Stock: the kinds of thing the school gives out.
  'inventory.kinds': schoolList([{ key: 'uniform', name: 'Uniform' }, { key: 'books', name: 'Books' }, { key: 'kit', name: 'Kit' }], 1, 20),
  // The inspection folder: the school's own papers, and how many grown-ups a class needs.
  'inspection.papers': CentrePaperTypes.default(DEFAULT_CENTRE_PAPERS),
  'inspection.childrenPerTeacher': z.number().int().min(0).max(100).default(0),
  'inspection.childrenPerHelper': z.number().int().min(0).max(100).default(0),
  'inspection.helpers': z.array(z.string().trim().min(1).max(60)).max(12).default(['Helper', 'Caregiver', 'Aaya']),
  // Branches: what this school shows the others of its group.
  'campuses.share': z.array(z.enum(['students', 'attendance', 'fees', 'admissions', 'staff'])).max(5).default(['students', 'attendance', 'fees', 'admissions', 'staff']),
  // Parent-teacher meetings: a reminder the day before, and whether families may cancel their own booking.
  'ptm.remind': z.boolean().default(true),
  'ptm.familiesCancel': z.boolean().default(true),
  // The parent committee: its roles, how often it meets, and who must be on it (0: no rule).
  'ptm.committeeRoles': schoolList([{ key: 'chair', name: 'Chairperson' }, { key: 'secretary', name: 'Secretary' }, { key: 'member', name: 'Member' }], 1, 20),
  'ptm.committeeEvery': z.number().int().min(0).max(12).default(1),
  'ptm.committeeParents': z.number().int().min(0).max(100).default(0),
  'ptm.committeeWomen': z.number().int().min(0).max(100).default(0),
  // Visitors, gate passes and pick-up.
  'visitors.purposes': schoolList(DEFAULT_VISITOR_PURPOSES, 1, 30),
  'visitors.idTypes': schoolList(DEFAULT_ID_TYPES, 1, 20),
  'visitors.invitesNeedApproval': z.boolean().default(false),
  'notices.number': z.string().trim().min(1).max(40).superRefine(seriesCheck).default('Circular No. {seq}/{ay}'),
  'visitors.badgeNumber': z.string().trim().min(1).max(40).superRefine(seriesCheck).default('VIS-{yyyy}-{seq:4}'),
  'visitors.gatePassNumber': z.string().trim().min(1).max(40).superRefine(seriesCheck).default('GP-{yyyy}-{seq:4}'),
  'visitors.passConsent': z.boolean().default(true),
  'visitors.pickupCode': z.boolean().default(true),
  /** What the desk must take before a visitor goes in: their photo, their identity document. */
  'visitors.require': z.array(z.enum(['photo', 'id'])).default([]),
  /** Only the people a family named may collect a child; a family's code alone is not enough. */
  'visitors.pickupNamedOnly': z.boolean().default(false),
  /** Each person a family names to collect a child comes with a photo, for the gate to check. */
  'visitors.pickupPhoto': z.boolean().default(false),
  // Certificates: each kind's words, fee and checks, and the series they are numbered in.
  'certificates.types': CertificateTypes.default(DEFAULT_CERTIFICATE_TYPES),
  // What a certificate that needs no dues (its type's noDues) checks: fees already due, every bill still to come, library items out.
  'certificates.dues': z.array(z.enum(['fees', 'feesAhead', 'library'])).max(3).default(['fees', 'library']),
  'certificates.number': z.string().trim().min(1).max(40).superRefine(seriesCheck).default('CERT-{yyyy}-{seq:4}'),
  // Who signs in to the app, and what each role sees: its bottom tabs, Home cards and quick buttons.
  'app.roles': z.array(z.enum(APP_ROLE_KEYS)).default(['parent', 'teacher']),
  'app.layout': z.object({ parent: APP_LAYOUT, student: APP_LAYOUT, teacher: APP_LAYOUT, driver: APP_LAYOUT }).default(DEFAULT_APP_LAYOUT),
  // Which languages the app offers; the school's default language comes first.
  // How each role signs in to the app (Tangent chooses, per school): see AppSignInRule.
  'app.signIn': AppSignIn.default(DEFAULT_APP_SIGN_IN),
  'app.askRole': z.boolean().default(false),
  'app.languages': z.array(z.string().refine(isLanguage, 'Pick languages from the list')).min(1).max(12).default(['en']),
  // The app's splash screen: the school's logo, name and tagline on one of these grounds.
  'app.splashGround': z.enum(SPLASH_GROUNDS).default('school'),
  'app.splashTagline': z.boolean().default(true),
  'app.splashPoweredBy': z.boolean().default(true),
  // Notifications: which message goes out on which channel, and when families are left in peace.
  'notify.rules': z.record(z.string(), z.object({ push: z.boolean(), sms: z.boolean(), email: z.boolean(), whatsapp: z.boolean().default(false) })).default({}),
  'notify.quietFrom': z.string().regex(/^\d{2}:\d{2}$/, 'Use a time like 21:00').default('21:00'),
  'notify.quietTo': z.string().regex(/^\d{2}:\d{2}$/, 'Use a time like 07:00').default('07:00'),
  // Message templates by key, with {placeholders}. Empty means the built-in wording.
  // The school's own wording of a message: one text (in its default language) or one per language (`{ hi: '…', en: '…' }`).
  'templates.messages': z.record(z.string(), z.union([z.string().max(320), z.record(z.string().refine(isLanguage), z.string().max(320))])).default({}),
  // Privacy and consent.
  'privacy.notice': z.string().max(4000).default(''),
  // From this age a student agrees to the privacy notice for themself (§3.7); a younger one is covered by their family's consent.
  'privacy.consentAge': z.number().int().min(10).max(21).default(16),
  'privacy.officerName': z.string().max(80).default(''),
  'privacy.officerEmail': z.string().max(120).default(''),
  'privacy.officerPhone': z.string().max(24).default(''),
  'privacy.retentionMonths': z.number().int().min(12).max(120).default(36),
  'privacy.photoConsent': z.boolean().default(true),
  'privacy.consentRequired': z.boolean().default(true),
});
export type SchoolSettings = z.infer<typeof SchoolSettingsSchema>;
export type SettingKey = keyof SchoolSettings;

export const SettingsPatch = z.object({
  expectedVersion: z.number().int().optional(),
  changes: z.record(z.string(), z.unknown()),
});
export type SettingsPatch = z.infer<typeof SettingsPatch>;

export interface SettingsDoc {
  version: number;
  values: Record<string, unknown>;
  /** Keys the platform has locked: the school cannot change them. */
  locked: string[];
  updatedAt: string | null;
}

export interface SettingsResponse extends SettingsDoc {
  modules: { key: string; name: string; blurb: string; requires: string[]; core: boolean; backend: boolean; entitled: boolean }[];
  /** What the plan card shows: how much of the plan the school is using this month. */
  usage: { plan: string; students: number; staff: number; studentLimit: number; smsUsed: number; smsLimit: number };
}

/** A school's limits. Staff is optional because older entitlements did not have it (no limit then). */
export interface Limits { students: number; staff?: number; storageGb: number; smsPerMonth: number }

/** One module's dates for one school, ISO days on the school's own clock: a trial (until), a module that starts later (from), a contract end. */
export interface ModuleDates { from?: string; until?: string }

export interface EntitlementDoc {
  plan: string;
  modules: string[];
  /** Features switched away from the catalogue's default for this school (false takes a built feature away). */
  features?: Record<string, boolean>;
  /** Per-module dates; a module outside its dates counts as off everywhere. */
  dates?: Record<string, ModuleDates>;
  /** The school pays nothing until this day (inclusive). */
  trialUntil?: string;
  limits: Limits;
  /** Settings Tangent fixed for this school (their values are in `overrides`); a tightened one is a floor (TIGHTEN). */
  locks: string[];
  overrides: Record<string, unknown>;
  /** Why each lock is there, shown to the school next to the setting. */
  lockNotes?: Record<string, string>;
  version: number;
}

/** What a school's sign-in pages show before anyone signs in: who the school is, and its privacy notice. */
export interface SchoolBrand {
  name: string;
  shortName: string;
  color: string;
  logoText: string;
  /** A link to the school's logo image (valid an hour), or null while it has only letters. */
  logoUrl: string | null;
  /** The logo's file: stays the same while its link changes, so the app keeps one copy of it. Empty without a logo. */
  logoId: string;
  /** The app's splash screen (app.splashGround, app.splashTagline, app.splashPoweredBy). */
  splash: { ground: SplashGround; tagline: boolean; poweredBy: boolean };
  tagline: string;
  language: string;
  /** The office's phone and email, for pages a family sees before signing in. */
  phone?: string;
  email?: string;
  /** The seed hue (0–359) of the school's colours, from its brand colour, so the sign-in pages wear them before anyone signs in. */
  hue: number;
  /** The picture beside the admin's sign-in form: a day of lessons, or building blocks where small children's days are written home and there is no timetable. */
  scene: 'day' | 'blocks';
  /** The app's full palette for each of its themes (hue.ts `hueTokens`), so the app needs no colour arithmetic. */
  palette: Record<AppMode, Record<string, string>>;
  privacy: { notice: string; officerName: string; officerEmail: string; officerPhone: string };
  /** How each role signs in to the app (app.signIn), and the roles that use the app (app.roles), so the sign-in page asks right. */
  signIn: Record<AppRoleKey, SignInRuleNow>;
  roles: AppRoleKey[];
  /** The sign-in page always asks who is signing in (app.askRole), not only where the roles sign in differently. */
  askRole: boolean;
}

export interface MenuGroup {
  group: string;
  pages: { id: string; module: string; label: string; icon: string; keys: string; href: string; tabs: { key: string; label: string; href: string }[]; /** The school's settings on this page's Settings tab. */ settings: string[] }[];
}

/** What the apps fetch: layers 1 to 5 resolved for one audience, with the version it was built from. */
export interface EffectiveConfig {
  version: number;
  school: { name: string; shortName: string; color: string; logoText: string; language: string; tagline: string; place: string; address: string; phone: string; email: string };
  modules: string[];
  /** Features inside those modules the school has (catalogue keys like fees.onlinePayment). */
  features: string[];
  /** The admin menu for this audience, built from the module definitions: groups of pages, each with its tabs. */
  menu: MenuGroup[];
  settings: Record<string, unknown>;
  /** The school's words in its default language (`student`, `students`…). */
  vocabulary: Record<string, string>;
  /** Its words per language, for apps that show another language. */
  vocab: Vocabulary;
  /** The words the school changed, per language, as [pattern, its word] (`ownWords`): the app reads its texts in them. */
  words?: Record<string, [string, string][]>;
  limits: EntitlementDoc['limits'];
  /** The app: which roles may sign in, and each role's dock, Home cards and quick buttons, already limited to what the school has. */
  app: { roles: AppRoleKey[]; layout: Record<AppRoleKey, AppLayout> };
  /** How a family pays in the app: on the provider's page, or straight to the school's UPI ID, which the office then checks. */
  payBy?: 'page' | 'upi';
  /** The timetable's days (mon… / mon-a… / d1…), and for a cycle that is not weekly each nearby date's day (the apps' config only). */
  timetable?: { keys: string[]; dates: Record<string, string> | null };
  /** The dates from two weeks back to two months ahead the school is closed for students: its week's rules, holidays, staff days (the apps' config only). */
  closed?: string[];
  /** The school's current year as it writes it ("2026-27"), which may start in any month; empty before it has one (the apps' config only). */
  year?: string;
  /** The school's own subjects, by the key the app's routes use (the id without `sub_`): their names as the school writes them. */
  subjects?: Record<string, string>;
  privacy: { notice: string; officerName: string; officerEmail: string; officerPhone: string };
  /** Kill switches and rollouts the console set for this school. */
  flags: Record<string, boolean>;
}

/** What a person chooses for themselves (`/v1/me/prefs`): saved to their account, so it follows them from browser to phone. */
export const USER_PREFS = {
  /** The class the admin's Students page opens on. */
  'students.class': z.string().max(60).nullable(),
  /** The admin dashboard's widgets this person hid. */
  'dashboard.widgets': z.array(z.string().max(40)).max(12),
  /** The classes whose roll call this person sees on the dashboard (up to six; none: the school's choice, else the first six). */
  'dashboard.rollClasses': z.array(z.string().max(60)).max(6),
  /** Messages this person turned off in the app (message keys; urgent ones cannot be). */
  'notify.off': z.array(z.string().max(60)).max(60),
  /** The language this person reads (the app's picker): messages reach them in it. */
  language: z.string().refine(isLanguage, 'Pick a language from the list'),
  /** The app's welcome after the first sign-in has been seen. */
  'welcome.seen': z.boolean(),
  /** The welcomes and tips this person put away in the admin and the console (their keys), so they stay away. */
  'tips.hidden': z.array(z.string().max(40)).max(40),
} as const;
export type UserPrefKey = keyof typeof USER_PREFS;
export const UserPrefPut = z.object({ key: z.enum(Object.keys(USER_PREFS) as [UserPrefKey, ...UserPrefKey[]]), value: z.unknown() });

/** A grading scale (`grading.scale`): each grade from the lowest percentage that earns it. */
export type GradingScale = { grade: string; minPct: number }[];
