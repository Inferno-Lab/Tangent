import { z } from 'zod';
import type { AttendanceMarkDef } from './config.js';
import type { CertificateType } from './certificates.js';
import { GradeNo } from './grades.js';
import type { CustomFieldsSetting } from './fields.js';
import { DEFAULT_DIARY_KINDS } from './diary.js';
import { COUNTRY_PACKS, CURRICULA } from './packs.js';
import { PERMISSIONS, ROLE_TEMPLATES, type RoleTemplate } from './permissions.js';

/**
 * The kind of school (docs/preschool-plan.md §2): what a new one starts with beyond its country and curriculum. A type is data,
 * edited in the console (Blueprints → School types), and is read only when a school is set up or its starter pack is applied
 * again. Nothing else may ask which type a school is: what a school does follows its modules, features and settings
 * (rules.test.ts, "the school type").
 */
const Clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 08:30');
export const TypeClass = z.object({
  grade: GradeNo,
  name: z.string().trim().min(1, 'Name the class').max(20),
  /** Sections the wizard starts with; 0: offered, not ticked. */
  sections: z.number().int().min(0).max(26).default(0),
});
export type TypeClass = z.infer<typeof TypeClass>;
export const SchoolType = z.object({
  key: z.string().trim().regex(/^[a-z][a-z0-9-]{1,23}$/, 'Use 2 to 24 lowercase letters, numbers or dashes'),
  name: z.string().trim().min(2, 'Name the type').max(40),
  blurb: z.string().trim().max(200).default(''),
  /** The plan the wizard offers first; empty: the biggest. */
  plan: z.string().max(40).default(''),
  /** The modules it starts with; empty: all of the plan's. */
  modules: z.array(z.string()).max(60).default([]),
  /** Features that start on or off, over each feature's own default. */
  features: z.record(z.string(), z.boolean()).default({}),
  /** A country's own names for the starting roles, and the ones it adds (packs.ts ROLE_PACKS), are for this type too. */
  countryRoles: z.boolean().default(false),
  /** How the first admin is written in the staff list. */
  admin: z.object({ designation: z.string().trim().min(2, 'Write their post').max(40), department: z.string().trim().min(2, 'Write their department').max(40) }),
  classes: z.array(TypeClass).max(30).refine((l) => new Set(l.map((c) => c.grade)).size === l.length, 'Two classes are the same grade'),
  subjects: z.array(z.object({ name: z.string().trim().min(1, 'Name it').max(40), color: z.enum(['v', 'c', 'g', 'a', 'b', 'n']), perWeek: z.number().int().min(0).max(40) })).max(40),
  day: z.array(z.object({ label: z.string().trim().min(1, 'Name it').max(24), from: Clock, to: Clock, kind: z.enum(['period', 'break', 'lunch']) })).max(20)
    .refine((l) => l.every((p) => p.from < p.to), 'A part of the day ends before it starts'),
  /** Settings of the country's or curriculum's pack this type does not start with (they stay at Tangent's default). */
  without: z.array(z.string()).max(200).default([]),
  /** The settings it starts with everywhere, then in one country. */
  settings: z.record(z.string(), z.unknown()).default({}),
  countries: z.record(z.string(), z.record(z.string(), z.unknown())).default({}),
});
export type SchoolType = z.infer<typeof SchoolType>;
export const SchoolTypesPut = z.array(SchoolType).min(1).max(20)
  .refine((l) => new Set(l.map((t) => t.key)).size === l.length, 'Two types have the same key')
  .refine((l) => l.some((t) => t.key === DEFAULT_SCHOOL_TYPE), 'The School type cannot be removed');

/** What every school was before types, and what one is when nothing says otherwise. */
export const DEFAULT_SCHOOL_TYPE = 'school';

const period = (label: string, from: string, to: string, kind: 'period' | 'break' | 'lunch' = 'period') => ({ label, from, to, kind });
const EARLY = [-3, -2, -1, 0];
const earlyFields = (f: CustomFieldsSetting, keep: string[]): CustomFieldsSetting => ({ ...f, student: (f.student ?? []).map((x) => (keep.includes(x.key) ? x : { ...x, hidden: true })) });
const certificate = (key: string, name: string, text: string, x: Partial<CertificateType> = {}): CertificateType =>
  ({ key, name, text, series: '', fee: 0, noDues: false, families: true, leavers: false, once: false, duplicates: true, duplicateFee: 0, ...x });

export const SCHOOL_TYPES: SchoolType[] = [
  {
    key: DEFAULT_SCHOOL_TYPE, name: 'School', blurb: 'Classes with subjects, a timetable and exams. A school with its own pre-primary is this one too.',
    plan: '', modules: [], features: {}, countryRoles: true, admin: { designation: 'Principal', department: 'Administration' },
    classes: [[-3, 'Playgroup'], [-2, 'Nursery'], [-1, 'LKG'], [0, 'UKG'], ...Array.from({ length: 12 }, (_, i) => [i + 1, String(i + 1)] as [number, string])]
      .map(([grade, name]) => ({ grade: grade as number, name: name as string, sections: 0 })),
    subjects: [{ name: 'Maths', color: 'v', perWeek: 7 }, { name: 'English', color: 'c', perWeek: 7 }, { name: 'Science', color: 'g', perWeek: 6 }, { name: 'Hindi', color: 'a', perWeek: 5 },
      { name: 'Social', color: 'b', perWeek: 5 }, { name: 'Computer', color: 'n', perWeek: 5 }, { name: 'PE', color: 'n', perWeek: 5 }],
    day: [period('P1', '08:10', '08:50'), period('P2', '08:50', '09:30'), period('P3', '09:30', '10:10'), period('Break', '10:10', '10:30', 'break'), period('P4', '10:30', '11:10'),
      period('P5', '11:10', '11:50'), period('Lunch', '11:50', '12:30', 'lunch'), period('P6', '12:30', '13:10'), period('P7', '13:10', '13:50'), period('P8', '13:50', '14:30')],
    without: [], settings: {}, countries: {},
  },
  {
    key: 'preschool', name: 'Preschool', blurb: 'Playgroup to UKG: learning areas instead of subjects, no timetable, no exams, one office running it all.',
    plan: 'preschool',
    modules: ['people', 'attendance', 'fees', 'notices', 'events', 'gallery', 'diary', 'syllabus', 'daily', 'progress', 'health', 'transport', 'visitors', 'ptm', 'certificates', 'inspection'],
    features: { 'people.followups': true, 'visitors.handover': true, 'ptm.committee': true, 'attendance.periodWise': false, 'attendance.condonation': false, 'school.options': false },
    countryRoles: false, admin: { designation: 'Centre head', department: 'Administration' },
    classes: [{ grade: -3, name: 'Playgroup', sections: 1 }, { grade: -2, name: 'Nursery', sections: 1 }, { grade: -1, name: 'LKG', sections: 1 }, { grade: 0, name: 'UKG', sections: 1 }],
    subjects: [{ name: 'Language', color: 'c', perWeek: 5 }, { name: 'Numbers', color: 'v', perWeek: 5 }, { name: 'Motor skills', color: 'g', perWeek: 5 },
      { name: 'Art and music', color: 'a', perWeek: 5 }, { name: 'Social and emotional', color: 'b', perWeek: 5 }],
    day: [period('Circle time', '09:00', '09:30'), period('Activity', '09:30', '10:30'), period('Snack', '10:30', '11:00', 'break'), period('Play', '11:00', '11:45'), period('Story time', '11:45', '12:15')],
    // Ways of admitting, testing and reporting that belong to bigger children.
    without: ['admissions.points', 'admissions.categories', 'fees.categories', 'fees.concessions', 'exams.types', 'exams.weights', 'exams.structures', 'documents.templates', 'classes.subjectKinds', 'timetable.shortDays', 'reports.registers'],
    settings: {
      'app.roles': ['parent', 'teacher', 'driver'],
      // Present or absent, nothing else; a child on approved leave is absent with the leave shown beside it.
      'attendance.statuses': [{ key: 'present', name: 'Present', meaning: 'present', code: 'P' }, { key: 'absent', name: 'Absent', meaning: 'absent', code: 'A' }] satisfies AttendanceMarkDef[],
      'attendance.registers': 'day',
      // An enquiry becomes an enrolled child: nothing between, no test and no ranking.
      'admissions.stages': [],
      'students.documents': [{ key: 'birth_certificate', name: 'Birth certificate', needed: false }, { key: 'vaccination', name: 'Vaccination card', needed: false }, { key: 'parent_id', name: 'A parent’s ID', needed: false }],
      'students.off': ['house', 'feeCategory'],
      'classes.wings': [{ key: 'preschool', name: 'Preschool', grades: EARLY }],
      // The office follows the van; families see nothing of it until the school chooses.
      'transport.families': 'none',
      // What a family can try at home is one more kind of diary entry; homework is off.
      'diary.kinds': [...DEFAULT_DIARY_KINDS.filter((k) => !['holiday', 'worksheet'].includes(k.key)), { key: 'try_at_home', name: 'Try at home' }],
      'visitors.pickupNamedOnly': true, 'visitors.pickupPhoto': true,
      'certificates.types': [
        certificate('bonafide', 'Bonafide certificate', 'This is to certify that {student}, admission number {admissionNo}, born on {dob}, is a student of {class} at {school} this year. This certificate is issued for {purpose}.'),
        certificate('transfer', 'Leaving certificate', 'This is to certify that {student}, child of {guardian}, born on {dob}, admitted on {admittedOn} with admission number {admissionNo}, was at {school} and left on {leftOn} from {class}. Nothing is owed to the school.',
          { series: 'LC-{yyyy}-{seq:4}', noDues: true, families: false, leavers: true, once: true, duplicates: false }),
        certificate('participation', 'Certificate of participation', 'Awarded to {student} of {class} for taking part in {purpose}.', { families: false })],
      'app.layout': {
        parent: { dock: ['home', 'diary', 'fees', 'gallery'], home: ['attendance', 'dailyReport', 'diary', 'learning', 'dueStack', 'notices', 'events'], quick: ['applyLeave', 'payFees', 'gatePass', 'health'] },
        student: { dock: ['home'], home: ['notices', 'events'], quick: ['events'] },
        teacher: { dock: ['home', 'classes', 'notices', 'events'], home: ['checkIn', 'notices', 'events'], quick: ['markAttendance', 'fillDaily', 'handover', 'syllabusWeek', 'medicineToday', 'writeDiary'] },
        driver: { dock: ['home', 'trips'], home: ['checkIn'], quick: [] },
      },
      'vocab.words': { en: { subject: { one: 'learning area' }, exam: { one: 'assessment' }, bus: { one: 'van' }, principal: { one: 'centre head' }, reportCard: { one: 'progress card' }, unit: { one: 'theme' } }, hi: { subject: { one: 'लर्निंग एरिया', many: 'लर्निंग एरिया' }, exam: { one: 'असेसमेंट', many: 'असेसमेंट' }, bus: { one: 'वैन', many: 'वैन' }, principal: { one: 'सेंटर हेड', many: 'सेंटर हेड' }, unit: { one: 'थीम', many: 'थीम' }, reportCard: { one: 'प्रोग्रेस कार्ड', many: 'प्रोग्रेस कार्ड' } },
        gu: { subject: { one: 'લર્નિંગ એરિયા', many: 'લર્નિંગ એરિયા' }, exam: { one: 'મૂલ્યાંકન', many: 'મૂલ્યાંકન' }, bus: { one: 'વાન', many: 'વાન' }, principal: { one: 'સેન્ટર હેડ', many: 'સેન્ટર હેડ' }, unit: { one: 'થીમ', many: 'થીમ' }, reportCard: { one: 'પ્રોગ્રેસ કાર્ડ', many: 'પ્રોગ્રેસ કાર્ડ' } }, mr: { subject: { one: 'लर्निंग एरिया', many: 'लर्निंग एरिया' }, exam: { one: 'मूल्यमापन', many: 'मूल्यमापन' }, bus: { one: 'व्हॅन', many: 'व्हॅन' }, principal: { one: 'सेंटर हेड', many: 'सेंटर हेड' }, unit: { one: 'थीम', many: 'थीम' }, reportCard: { one: 'प्रोग्रेस कार्ड', many: 'प्रोग्रेस कार्ड' } } },
    },
    countries: {
      IN: {
        // The same guidelines: one teacher and one helper for twenty children, and a committee that is mostly parents, half of them mothers.
        'inspection.childrenPerTeacher': 20, 'inspection.childrenPerHelper': 20, 'ptm.committeeParents': 75, 'ptm.committeeWomen': 50,
        // The national play-school guidelines start at 3 and a playgroup takes children of 2: the age warns, it never blocks.
        'admissions.ageRules': [{ key: 'preschool', grades: EARLY, minYears: 2, maxYears: 0 }],
        'app.languages': ['en', 'hi', 'gu'],
        // india-pack: the country's fields a preschool has no use for (boards, exams, certificates of bigger schools) start hidden; the school shows any.
        'fields.custom': earlyFields(COUNTRY_PACKS.IN!['fields.custom'] as CustomFieldsSetting, ['birth_cert_no', 'aadhaar', 'mother_tongue', 'nationality', 'religion', 'cwsn', 'cwsn_type', 'previous_school']),
      },
    },
  },
];

/** The starting roles of each type: a school's are the console's own list (ROLE_TEMPLATES), a preschool has one office that does everything. */
export const TYPE_ROLES: Record<string, RoleTemplate[]> = {
  [DEFAULT_SCHOOL_TYPE]: ROLE_TEMPLATES,
  preschool: [
    { key: 'principal', name: 'Admin', description: 'Runs the preschool: children, families, fees, staff, the van and every setting.', permissions: [...PERMISSIONS] },
    {
      key: 'teacher', name: 'Teacher', description: 'Every class: the roll call, the diary, notices, photos and progress, all in the app. Fees are not theirs to see.',
      permissions: ['classes.all', 'students.read', 'students.contacts', 'attendance.read', 'attendance.mark', 'notices.read', 'notices.write', 'diary.read', 'diary.write', 'syllabus.read', 'syllabus.mark', 'daily.read', 'daily.write', 'progress.read', 'progress.write', 'health.read', 'health.write', 'daycare.read', 'daycare.mark', 'visitors.handover', 'events.read', 'gallery.read', 'gallery.write', 'gallery.publish',
        'messages.read', 'messages.write', 'meetings.read', 'approvals.read'],
    },
    { key: 'driver', name: 'Driver', description: 'Drives the van and runs its trips in the app.', permissions: [] },
  ],
};

/** One section of a class as the wizard makes it: "8 A", "Nursery A"; a class named in words with one section needs no letter. */
export const classSections = (classes: readonly TypeClass[]): { grade: number; name: string; section: string }[] =>
  [...classes].sort((a, b) => a.grade - b.grade).flatMap((c) => Array.from({ length: c.sections }, (_, i) => {
    const section = c.sections === 1 && !/^\d+$/.test(c.name) ? '' : String.fromCharCode(65 + i);
    return { grade: c.grade, name: section ? `${c.name} ${section}` : c.name, section };
  }));

export const schoolTypeOf = (types: readonly SchoolType[], key: string | null | undefined): SchoolType =>
  types.find((t) => t.key === (key || DEFAULT_SCHOOL_TYPE)) ?? types.find((t) => t.key === DEFAULT_SCHOOL_TYPE) ?? SCHOOL_TYPES[0]!;

/** What the type itself sets in a country, over the country's and the curriculum's packs. */
export const typeSettings = (type: SchoolType, country: string): Record<string, unknown> => ({ ...type.settings, ...(type.countries[country] ?? {}) });

/** What a new school starts with: its country's pack, then its curriculum's, then its type's (the later wins). */
export function packSettings(country: string, curriculum: string, type: SchoolType = SCHOOL_TYPES[0]!): Record<string, unknown> {
  const base = { ...(COUNTRY_PACKS[country] ?? {}), ...(CURRICULA.find((c) => c.key === curriculum)?.settings ?? {}) };
  return { ...Object.fromEntries(Object.entries(base).filter(([k]) => !type.without.includes(k))), ...typeSettings(type, country) };
}

/** A pack's version: a fingerprint of what it gives, so any change to a pack is a new version without anyone numbering it. */
export function packVersion(country: string, curriculum: string, type: SchoolType = SCHOOL_TYPES[0]!): string {
  let h = 0x811c9dc5;
  for (const ch of JSON.stringify(packSettings(country, curriculum, type))) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** What a school was last given from the packs (kept in its meta `packs.given`); `type` is missing on a school set up before types. */
export interface PackGiven { country: string; curriculum: string; type?: string; version: string; at: string }
