import { z } from 'zod';
import { isLanguage, localizedLabels } from './i18n.js';

/**
 * The template designer (docs/one-shot-plan.md §3.6.2): every printed document is a page of blocks the school arranges,
 * with its own wording in each of its languages and placeholders the document fills. A school without its own template
 * prints the one every school starts with. `school` (its name, address and logo) and `items` (the document's own table:
 * a receipt's fee and tax lines, a report card's subjects) are drawn from the record; the rest is the school's text.
 */
export const DOC_KINDS = ['receipt', 'reportCard', 'certificate', 'idCard', 'visitorBadge', 'gatePass', 'feeStatement', 'admitCard', 'payslip', 'payTaxForm'] as const;
export type DocKind = (typeof DOC_KINDS)[number];
export const DOC_KIND_LABELS: Record<DocKind, string> = localizedLabels({ receipt: 'Fee receipt', reportCard: 'Report card', certificate: 'Certificate', idCard: 'Identity card', visitorBadge: 'Visitor badge', gatePass: 'Gate pass', feeStatement: 'Fee certificate for tax', admitCard: 'Admit card', payslip: 'Payslip', payTaxForm: 'The year’s pay and tax form' });

export const BLOCK_KINDS = ['school', 'heading', 'text', 'fact', 'items', 'signatures', 'rule', 'gap', 'pageBreak', 'photo', 'qr'] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];
export const BLOCK_KIND_LABELS: Record<BlockKind, string> = localizedLabels({
  school: 'School name and logo', heading: 'Heading', text: 'Text', fact: 'A line and its value', items: 'The document’s lines',
  signatures: 'Places to sign', rule: 'A line across', gap: 'Space', pageBreak: 'New page', photo: 'The person’s photo', qr: 'A QR code to check it',
});

/**
 * What every document about a student can print (module plan gap C): the record, what is worked out from it (attendance,
 * dues, subjects, the last exam and the year's result), values in words, and the school's own details. Beside these,
 * {custom.<key>} prints any of the school's own student fields (an ID document's issuer and expiry too: {custom.<key>__by},
 * {custom.<key>__until}) and {school.<key>} any of the school's own numbers (school.numbers).
 */
export const STUDENT_PLACEHOLDERS = ['student', 'givenName', 'familyName', 'nameLocal', 'admissionNo', 'rollNo', 'class', 'classInWords', 'dob', 'dobInWords',
  'gender', 'bloodGroup', 'house', 'address', 'admittedOn', 'leftOn', 'leavingReason', 'transferTo', 'guardian', 'father', 'mother', 'workingDays', 'daysPresent',
  'attendancePct', 'dues', 'feesPaidUpTo', 'concession', 'subjects', 'lastExam', 'lastResult', 'yearResult', 'promoted', 'results', 'school', 'schoolAddress', 'date', 'dateInWords'] as const;
export type StudentPlaceholder = (typeof STUDENT_PLACEHOLDERS)[number];

/** What each kind of document can fill in, as {placeholder}: the editor offers them, the server fills them. */
export const DOC_PLACEHOLDERS: Record<DocKind, string[]> = {
  receipt: [...new Set(['school', 'student', 'class', 'admissionNo', 'receiptNo', 'date', 'title', 'amount', 'method', 'reference', 'taxName', 'taxNumber', ...STUDENT_PLACEHOLDERS])],
  reportCard: [...new Set(['school', 'student', 'class', 'admissionNo', 'rollNo', 'exam', 'percent', 'grade', 'gpa', 'result', 'rank', 'classSize', 'remark', ...STUDENT_PLACEHOLDERS])],
  certificate: [...new Set(['school', 'title', 'number', 'date', 'body', 'student', 'class', 'admissionNo', ...STUDENT_PLACEHOLDERS])],
  idCard: [...new Set(['school', 'name', 'role', 'class', 'number', 'bloodGroup', 'phone', 'validUntil', ...STUDENT_PLACEHOLDERS])],
  visitorBadge: ['school', 'name', 'purpose', 'host', 'number', 'date', 'time'],
  gatePass: [...new Set(['school', 'student', 'class', 'number', 'time', 'reason', 'collector', 'approvedBy', ...STUDENT_PLACEHOLDERS])],
  feeStatement: [...new Set(['school', 'title', 'student', 'class', 'admissionNo', 'guardian', 'from', 'to', 'year', 'amount', 'note', ...STUDENT_PLACEHOLDERS])],
  admitCard: [...new Set(['school', 'student', 'class', 'admissionNo', 'rollNo', 'exam', 'from', 'to', ...STUDENT_PLACEHOLDERS])],
  payslip: ['school', 'schoolAddress', 'name', 'designation', 'month', 'days', 'paidDays', 'gross', 'deductions', 'net', 'netInWords', 'account', 'date'],
  payTaxForm: ['school', 'schoolAddress', 'title', 'name', 'designation', 'taxNumber', 'from', 'to', 'year', 'gross', 'tax', 'net', 'date'],
};

/** What prints where a document has no value for a placeholder: a line to fill by hand, never the placeholder itself. */
export const BLANK = '____________';
/** A document's values with every missing or empty one read as BLANK. */
export const withBlanks = (fill: Record<string, string>): Record<string, string> =>
  new Proxy(fill, { get: (o, k) => (typeof k === 'string' ? o[k] || BLANK : undefined) });
/** The placeholders a text uses ({name} and {name, select, …} alike), so a document works out only what it prints. */
export const placeholdersIn = (text: string): string[] => [...text.matchAll(/\{\s*([\w.]+)\s*[,}]/g)].map((m) => m[1]!);

export const Block = z.object({
  kind: z.enum(BLOCK_KINDS),
  /** The wording, with {placeholders}; for a fact, its label. */
  text: z.string().max(2000).optional(),
  /** A fact's value, with {placeholders}; for signatures, the labels, one per line. */
  value: z.string().max(400).optional(),
  /** The wording in the school's other languages. */
  names: z.record(z.string().refine(isLanguage), z.object({ text: z.string().max(2000).optional(), value: z.string().max(400).optional() })).optional(),
  size: z.number().int().min(7).max(28).optional(),
  bold: z.boolean().optional(),
  align: z.enum(['start', 'center', 'end']).optional(),
  /** Leave the block out when this placeholder is empty (a GPA where the year has none). */
  when: z.string().max(30).optional(),
  /** Printed only for students of these wings (classes.wings): one layout serves the primary and the senior report card. */
  wings: z.array(z.string().max(32)).max(12).optional(),
});
export type Block = z.infer<typeof Block>;

/** Card is the size of a bank card (ID cards and badges, one a page for card printers). */
export const PAGE_SIZES = ['A4', 'Letter', 'A5', 'Card'] as const;
export const DocTemplate = z.object({ size: z.enum(PAGE_SIZES).default('A4'), blocks: z.array(Block).min(1).max(60) });
export type DocTemplate = z.infer<typeof DocTemplate>;
export const DocTemplates = z.object(Object.fromEntries(DOC_KINDS.map((k) => [k, DocTemplate.optional()])) as Record<DocKind, z.ZodOptional<typeof DocTemplate>>);
export type DocTemplates = z.infer<typeof DocTemplates>;

/** The documents every school starts with (the layouts Tangent printed before templates). */
export const DEFAULT_TEMPLATES: Record<DocKind, DocTemplate> = {
  receipt: {
    size: 'A4',
    blocks: [
      { kind: 'school' },
      { kind: 'heading', text: '{taxName, select, none {Fee receipt} other {Tax receipt}}' },
      { kind: 'fact', text: 'Receipt number', value: '{receiptNo}' },
      { kind: 'fact', text: 'Date', value: '{date}' },
      { kind: 'fact', text: 'Student', value: '{student} ({admissionNo})' },
      { kind: 'fact', text: 'Class', value: '{class}' },
      { kind: 'rule' },
      { kind: 'items' },
      { kind: 'rule' },
      { kind: 'fact', text: 'Paid by', value: '{method}', size: 10 },
      { kind: 'text', text: 'This receipt was made by Tangent and needs no signature.', size: 9 },
    ],
  },
  reportCard: {
    size: 'A4',
    blocks: [
      { kind: 'school' },
      { kind: 'heading', text: 'Report card: {exam}' },
      { kind: 'fact', text: 'Student', value: '{student} ({admissionNo})' },
      { kind: 'fact', text: 'Class and roll number', value: '{class} · {rollNo}' },
      { kind: 'rule' },
      { kind: 'items' },
      { kind: 'rule' },
      { kind: 'fact', text: 'Overall', value: '{percent}% · grade {grade}', bold: true },
      { kind: 'fact', text: 'Grade point average', value: '{gpa}', when: 'gpa' },
      { kind: 'fact', text: 'Result', value: '{result}' },
      { kind: 'fact', text: 'Rank in class', value: '{rank} of {classSize}', when: 'rank' },
      { kind: 'text', text: '{remark}', when: 'remark' },
      { kind: 'signatures', value: 'Class teacher\n{@Principal}\n{@Guardian}' },
    ],
  },
  certificate: {
    size: 'A4',
    blocks: [
      { kind: 'school' },
      { kind: 'heading', text: '{title}', align: 'center', size: 18 },
      { kind: 'fact', text: 'Number', value: '{number}', size: 10 },
      { kind: 'fact', text: 'Date', value: '{date}', size: 10 },
      { kind: 'gap' },
      { kind: 'text', text: '{body}', size: 12 },
      { kind: 'gap' },
      { kind: 'signatures', value: 'Class teacher\n{@Principal}' },
      { kind: 'qr' },
      { kind: 'text', text: 'Scan the code to check this certificate is genuine.', size: 8 },
    ],
  },
  idCard: {
    size: 'Card',
    blocks: [
      { kind: 'heading', text: '{school}', size: 9, align: 'center' },
      { kind: 'photo' },
      { kind: 'text', text: '{name}', bold: true, size: 9 },
      { kind: 'text', text: '{role} {class}', size: 7 },
      { kind: 'fact', text: 'Number', value: '{number}', size: 7 },
      { kind: 'fact', text: 'Blood group', value: '{bloodGroup}', size: 7, when: 'bloodGroup' },
      { kind: 'fact', text: 'Valid until', value: '{validUntil}', size: 7, when: 'validUntil' },
      { kind: 'qr' },
    ],
  },
  visitorBadge: {
    size: 'Card',
    blocks: [
      { kind: 'heading', text: 'Visitor · {school}', size: 9, align: 'center' },
      { kind: 'photo' },
      { kind: 'text', text: '{name}', bold: true, size: 10 },
      { kind: 'text', text: '{purpose}', size: 7 },
      { kind: 'fact', text: 'To see', value: '{host}', size: 7, when: 'host' },
      { kind: 'fact', text: 'Badge', value: '{number}', size: 7 },
      { kind: 'fact', text: 'In at', value: '{date} {time}', size: 7 },
    ],
  },
  gatePass: {
    size: 'A5',
    blocks: [
      { kind: 'school' },
      { kind: 'heading', text: 'Gate pass {number}' },
      { kind: 'fact', text: 'Student', value: '{student} ({class})' },
      { kind: 'fact', text: 'Leaves at', value: '{time}' },
      { kind: 'fact', text: 'Collected by', value: '{collector}' },
      { kind: 'fact', text: 'Reason', value: '{reason}' },
      { kind: 'fact', text: 'Approved by', value: '{approvedBy}' },
      { kind: 'signatures', value: 'Gate\nCollected by' },
    ],
  },
  // Each paper's day, time and room in the items; the photo so the invigilator knows the face.
  admitCard: {
    size: 'A4',
    blocks: [
      { kind: 'school' },
      { kind: 'heading', text: 'Admit card: {exam}' },
      { kind: 'photo' },
      { kind: 'fact', text: 'Student', value: '{student} ({admissionNo})' },
      { kind: 'fact', text: 'Class and roll number', value: '{class} · {rollNo}' },
      { kind: 'fact', text: 'Dates', value: '{from} to {to}' },
      { kind: 'rule' },
      { kind: 'items' },
      { kind: 'rule' },
      { kind: 'text', text: 'Bring this card to every paper.', size: 9 },
      { kind: 'signatures', value: 'Class teacher\n{@Principal}' },
    ],
  },
  feeStatement: {
    size: 'A4',
    blocks: [
      { kind: 'school' },
      { kind: 'heading', text: '{title}' },
      { kind: 'fact', text: 'Student', value: '{student} ({admissionNo})' },
      { kind: 'fact', text: 'Class', value: '{class}' },
      { kind: 'fact', text: 'Parent or guardian', value: '{guardian}' },
      { kind: 'fact', text: 'Year', value: '{from} to {to}' },
      { kind: 'rule' },
      { kind: 'items' },
      { kind: 'rule' },
      { kind: 'fact', text: 'Paid in the year', value: '{amount}', bold: true },
      { kind: 'text', text: '{note}', size: 10, when: 'note' },
      { kind: 'signatures', value: '{@Principal}\nSchool seal' },
    ],
  },
  // The month's heads and deductions in the items, what is paid in words for the bank's and the person's records.
  payslip: {
    size: 'A4',
    blocks: [
      { kind: 'school' },
      { kind: 'heading', text: 'Payslip: {month}' },
      { kind: 'fact', text: 'Name', value: '{name}' },
      { kind: 'fact', text: 'Designation', value: '{designation}' },
      { kind: 'fact', text: 'Days paid', value: '{paidDays} of {days}' },
      { kind: 'fact', text: 'Paid into', value: '{account}' },
      { kind: 'rule' },
      { kind: 'items' },
      { kind: 'rule' },
      { kind: 'fact', text: 'Earned', value: '{gross}' },
      { kind: 'fact', text: 'Taken off', value: '{deductions}' },
      { kind: 'fact', text: 'Paid', value: '{net}', bold: true },
      { kind: 'text', text: '{netInWords}', size: 10 },
    ],
  },
  // A tax year's pay and tax, month by month in the items, under the country's own name for it (Form 16, P60, W-2).
  payTaxForm: {
    size: 'A4',
    blocks: [
      { kind: 'school' },
      { kind: 'heading', text: '{title}' },
      { kind: 'fact', text: 'Name', value: '{name}' },
      { kind: 'fact', text: 'Designation', value: '{designation}' },
      { kind: 'fact', text: 'Tax number', value: '{taxNumber}' },
      { kind: 'fact', text: 'Tax year', value: '{from} to {to}' },
      { kind: 'rule' },
      { kind: 'items' },
      { kind: 'rule' },
      { kind: 'fact', text: 'Paid in the year', value: '{gross}' },
      { kind: 'fact', text: 'Tax taken off', value: '{tax}', bold: true },
      { kind: 'signatures', value: '{@Principal}\nSchool seal' },
    ],
  },
};
