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
  books: {
    label: 'Library catalogue', needs: 'library', see: 'library.read', dated: true, classed: false,
    fields: { accession: f('Accession number'), title: f('Title'), author: f('Author'), isbn: f('ISBN'), category: f('Subject'), shelf: f('Shelf'), itemType: f('Kind of item'), copies: f('Copies', 'number'), addedOn: f('Added on', 'date') },
  },
  riders: {
    label: 'Bus riders', needs: 'transport', see: 'transport.read', dated: false, classed: true,
    fields: { ...STUDENT, route: f('Route'), stop: f('Stop'), since: f('Rides since', 'date') },
  },
  staffAttendance: {
    label: 'Staff attendance', needs: 'staffAttendance', see: 'staffAttendance.read', dated: true, classed: false,
    fields: { name: f('Name'), designation: f('Designation'), department: f('Department'), date: f('Date', 'date'), day: f('Day', 'number'), status: f('Status'), late: f('Late') },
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
