import { z } from 'zod';
import { GradeNo } from './grades.js';
import { IsoDate } from './common.js';
import { Permission } from './permissions.js';
import { SecondParent, type FeeStatus } from './school.js';
import { localized } from './i18n.js';
import { CustomValues, type FieldDef } from './fields.js';
import type { FormCondition } from './forms.js';

// Homework

export const HomeworkCreate = z.object({
  classId: z.string().min(1, 'Choose a class'),
  subjectId: z.string().min(1, 'Choose a subject'),
  title: z.string().trim().min(3, 'Give the homework a title').max(120),
  description: z.string().trim().max(1000).default(''),
  dueOn: IsoDate,
  maxMarks: z.number().int().min(1).max(100).default(20),
  /** false: checked when handed in, but not marked. */
  graded: z.boolean().default(true),
  /** Kept as the teacher's draft (only they see it) until set. */
  draft: z.boolean().default(false),
  /** The holiday on the calendar this is set for (homework.holiday): due once the school is open again. */
  breakId: z.string().min(1).nullish(),
  /** Files already uploaded (kind homework_attachment). */
  fileIds: z.array(z.string()).max(5).default([]),
});
export type HomeworkCreate = z.infer<typeof HomeworkCreate>;

export const HomeworkMarks = z.object({
  marks: z.array(z.object({
    studentId: z.string().min(1),
    handed: z.boolean(),
    score: z.number().int().min(0).max(100).nullable().optional(),
    feedback: z.string().trim().max(300).optional(),
  })).min(1).max(200),
});
export type HomeworkMarks = z.infer<typeof HomeworkMarks>;

export interface HomeworkRow {
  id: string;
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  title: string;
  description: string;
  assignedOn: string;
  dueOn: string;
  maxMarks: number;
  /** false: checked, not marked. */
  graded: boolean;
  handedIn: number;
  onTime: number;
  total: number;
  /** Who set it. */
  teacherId: string | null;
  teacherName: string;
  /** The holiday it was set for, if it is holiday homework. */
  breakId: string | null;
  breakName: string | null;
}

/** What a class has on a day: homework due and exam papers sat; busy once it has a paper or as much homework as the school's homework.busyDay. */
export interface HomeworkDayLoad { homework: { subjectId: string; subjectName: string; title: string }[]; papers: { examName: string; subjectId: string; subjectName: string }[]; busy: boolean }

/** A holiday on the calendar that holiday homework can be set for. */
export interface HomeworkBreak { id: string; name: string; startsOn: string; endsOn: string }

export interface HomeworkFile { id: string; name: string; mime: string }
export interface HomeworkDetail extends HomeworkRow {
  /** What the teacher attached. */
  files: HomeworkFile[];
  students: { studentId: string; name: string; rollNo: string; handedAt: string | null; onTime: boolean; score: number | null; feedback: string; files: HomeworkFile[]; /** What the student wrote in the app, when they handed in a written answer. */ answer: string }[];
}

// Exams

export const ExamCreate = z.object({
  name: z.string().trim().min(3, 'Name the exam').max(80),
  /** The kind of exam, a key of the school's list (exams.types): a unit test, a term exam… Weighting and reports go by it. */
  kind: z.string().trim().max(32).default(''),
  classId: z.string().min(1, 'Choose a class'),
  /** More classes sitting the same papers (a school-wide mid-term): one exam is made for each, together. */
  alsoClassIds: z.array(z.string().min(1)).max(60).default([]),
  startsOn: IsoDate,
  endsOn: IsoDate,
  subjects: z.array(z.object({
    subjectId: z.string().min(1), onDate: IsoDate.nullable().optional(), maxMarks: z.number().int().min(1).max(200).default(100),
    startsAt: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(), endsAt: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(), room: z.string().trim().max(40).default(''),
    /** Who watches the room while the paper is sat. */
    invigilatorId: z.string().min(1).nullable().optional(),
  })).min(1, 'Pick at least one subject').max(12),
});
export type ExamCreate = z.infer<typeof ExamCreate>;

export const ExamMarksPut = z.object({
  // A subject graded without marks (its scheme's entry is "grade") takes `grade`, one of the scheme's grades, and no score.
  marks: z.array(z.object({ studentId: z.string().min(1), subjectId: z.string().min(1), score: z.number().min(0).max(200).nullable(), absent: z.boolean().default(false), grade: z.string().trim().max(12).optional(),
    criteria: z.record(z.string(), z.number().int().min(0).max(100)).optional() })).min(1).max(2000),
});
export type ExamMarksPut = z.infer<typeof ExamMarksPut>;

/** Every chosen class's year report cards, made in the background into one PDF. */
export const CardBatchStart = z.object({ classIds: z.array(z.string().min(1)).min(1, 'Pick at least one class').max(200) });
export type CardBatchStart = z.infer<typeof CardBatchStart>;
export interface CardBatchRow { id: string; status: 'waiting' | 'running' | 'done' | 'failed'; total: number; done: number; classNames: string[]; fileId: string | null; error: string | null; by: string; createdAt: string; doneAt: string | null }

/** A seating plan for one sitting (a day and a start time, every class's papers then): the rooms filled in the order given. */
export const SeatingInput = z.object({
  date: IsoDate,
  startsAt: z.string().regex(/^\d{2}:\d{2}$/),
  roomIds: z.array(z.string().min(1)).min(1, 'Pick at least one room').max(60),
  /** Classes side by side seat by seat, so neighbours sit different papers; or each class together. */
  mix: z.boolean().default(true),
});
export type SeatingInput = z.infer<typeof SeatingInput>;
/** The sittings still to come, and the rooms with the seats each has. */
export interface SeatingOptions {
  sittings: { date: string; startsAt: string; endsAt: string | null; classes: string[]; students: number; rooms: string[] }[];
  rooms: { id: string; name: string; capacity: number | null }[];
}

export interface ExamRow {
  id: string;
  name: string;
  classId: string;
  className: string;
  startsOn: string;
  endsOn: string;
  status: 'upcoming' | 'marking' | 'published';
  /** The kind of exam (a key of exams.types), '' when none was given. */
  kind: string;
  subjects: {
    subjectId: string; name: string; onDate: string | null; maxMarks: number; startsAt: string | null; endsAt: string | null; room: string; invigilatorId: string | null; invigilatorName: string | null;
    /** The grades a teacher picks from when this subject is graded without marks; none when it takes marks. */
    grades: string[];
    /** A rubric subject's criteria (a level for each, the score their total on the paper's maximum); none otherwise. */
    criteria: { key: string; name: string; max: number }[];
  }[];
  /** Why published results were reopened (empty unless they were). */
  reopenedNote: string;
  /** Sent to be checked before they go out (approvals.results), and not decided yet. */
  checking: boolean;
  /** Marks entered out of marks expected (students × subjects). */
  entered: number;
  expected: number;
}

export interface ExamMarksView {
  exam: ExamRow;
  students: { studentId: string; name: string; rollNo: string; marks: Record<string, { score: number | null; absent: boolean; grade: string | null; criteria?: Record<string, number> | null }>; remark: string;
    /** The papers this student does not sit: options they did not choose. */
    skips: string[] }[];
  /** The subjects the reader may enter marks for (exams.marksBy); null: every one. */
  markable: string[] | null;
  /** Rechecks accepted and not done yet: on published results, these marks alone may change. */
  rechecks: { studentId: string; subjectId: string }[];
}

/** Each student's remark on an exam, written or picked from the school's remarks (exams.remarks); empty removes it. */
export const ExamRemarksPut = z.object({ remarks: z.array(z.object({ studentId: z.string().min(1), remark: z.string().trim().max(400) })).min(1).max(200) });
export type ExamRemarksPut = z.infer<typeof ExamRemarksPut>;

export interface ExamResults {
  exam: ExamRow;
  average: number;
  passPct: number;
  rows: { studentId: string; name: string; rollNo: string; total: number; max: number; pct: number; grade: string; rank: number; gpa: number | null }[];
}

// People: staff, admissions, roles

/** A colleague to choose (a lesson's teacher, a meeting's, a report's reader): their name and what they teach, never their contacts. */
export interface StaffName {
  id: string;
  name: string;
  designation: string | null;
  subjects: { id: string; name: string }[];
  /** Whether they have an email to send to; the email itself stays on their staff record. */
  hasEmail: boolean;
  /** Whether they teach, by the school's own records: a subject, a lesson in the timetable or a class of their own. */
  teaches: boolean;
}

export interface StaffRow {
  id: string;
  name: string;
  initials: string;
  email: string | null;
  phone: string | null;
  designation: string;
  department: string | null;
  subjects: { id: string; name: string }[];
  roles: { id: string; name: string }[];
  periodsPerWeek: number;
  maxPeriods: number;
  status: 'active' | 'inactive';
  joinedOn: string | null;
  /** Their line manager (workflow steps can go to them). */
  managerId: string | null;
  managerName: string | null;
  /** Classes, and wings as `wing:` and the key (classes.wings), they look after without teaching every lesson: their work reaches them too. */
  looksAfter: string[];
  /** Their number on the school's attendance machine: the machine's punches name them by it. */
  machineId: string | null;
  /** invited: sent a first password, not signed in yet; none: never invited (brought in by an import). */
  access: 'none' | 'invited' | 'signed_in';
  /** They have more access than the person reading, who may not change them. */
  above?: boolean;
  /** The school's own fields (fields.custom.staff), by key. */
  custom: CustomValues;
}

export const StaffCreate = z.object({
  name: z.string().trim().min(2, 'Enter the name').max(80),
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  phone: z.string().trim().min(1, 'Enter a phone number').max(24),
  designation: z.string().trim().min(2).max(60).default('Teacher'),
  department: z.string().trim().max(60).optional(),
  subjectIds: z.array(z.string()).max(8).default([]),
  /** One or more roles: a teacher who also runs the library holds both. */
  roleIds: z.array(z.string().min(1)).min(1, 'Choose a role').max(5),
  managerId: z.string().min(1).nullable().optional(),
  looksAfter: z.array(z.string().min(1)).max(60).default([]),
  joinedOn: IsoDate.nullable().optional(),
  /** Lessons a week they may be given; none: the school's usual (timetable.weeklyLimit). */
  maxPeriods: z.number().int().min(0).max(60).optional(),
  machineId: z.string().trim().max(24).regex(/^[\w.-]*$/, 'Letters and digits, as the machine shows it').nullable().optional(),
  custom: CustomValues.optional(),
});
export type StaffCreate = z.infer<typeof StaffCreate>;

export const StaffPatch = z.object({
  name: z.string().trim().min(2, 'Enter the name').max(80).optional(),
  email: z.string().trim().toLowerCase().email('Enter a valid email').optional(),
  phone: z.string().trim().min(1, 'Enter a phone number').max(24).optional(),
  designation: z.string().trim().min(2).max(60).optional(),
  department: z.string().trim().max(60).nullable().optional(),
  subjectIds: z.array(z.string()).max(8).optional(),
  roleIds: z.array(z.string().min(1)).min(1, 'Choose a role').max(5).optional(),
  status: z.enum(['active', 'inactive']).optional(),
  managerId: z.string().min(1).nullable().optional(),
  looksAfter: z.array(z.string().min(1)).max(60).optional(),
  joinedOn: IsoDate.nullable().optional(),
  maxPeriods: z.number().int().min(0).max(60).optional(),
  machineId: z.string().trim().max(24).regex(/^[\w.-]*$/, 'Letters and digits, as the machine shows it').nullable().optional(),
  custom: CustomValues.optional(),
  /** Their phone was lost: the authenticator is dropped and they add a new one at their next sign-in. */
  resetAuthenticator: z.literal(true).optional(),
});
export type StaffPatch = z.infer<typeof StaffPatch>;

/**
 * A line in a member of staff's service book (docs/module-plan.md §5.10): a qualification (its type from staff.qualifications),
 * confirmation, an increment or promotion (with the pay it brings), a transfer, a document they hold (its type from
 * staff.documents, with when it runs out), or a note.
 */
export const SERVICE_KINDS = ['qualification', 'confirmation', 'increment', 'promotion', 'transfer', 'document', 'note'] as const;
export type ServiceKind = (typeof SERVICE_KINDS)[number];
export const ServiceEntryPut = z.object({
  kind: z.enum(SERVICE_KINDS),
  /** The qualification's or document's type key; empty for the other kinds. */
  type: z.string().trim().max(40).default(''),
  on: IsoDate.nullable().default(null),
  /** When a document runs out (null: it does not). */
  until: IsoDate.nullable().default(null),
  /** The qualification's institution, the new designation, the place transferred to, the document's number. */
  title: z.string().trim().max(120).default(''),
  detail: z.string().trim().max(1000).default(''),
  /** The monthly pay an increment or promotion brings. */
  amount: z.number().min(0).max(10_000_000).nullable().default(null),
});
export type ServiceEntryPut = z.infer<typeof ServiceEntryPut>;
export interface ServiceEntry { id: string; kind: ServiceKind; type: string; /** The type's name in the reader's language; the key for a type the school removed. */ typeName: string; on: string | null; until: string | null; title: string; detail: string; amount: number | null; byName: string }

/** An enquiry's stage: 'enquiry', one of the school's own stages (admissions.stages), 'enrolled' or 'declined'. */
export type EnquiryStage = string;

export interface EnquiryRow {
  id: string;
  childName: string;
  initials: string;
  gradeSought: number;
  guardianName: string;
  phone: string;
  email: string | null;
  source: string;
  stage: EnquiryStage;
  /** The day of the stage it is in, when that stage happens on a day (a test, an interview). */
  stageOn: string | null;
  /** The slot booked at a stage held in slots (an entrance test at 10:00 in the hall). */
  slot: { id: string; startsAt: string; place: string } | null;
  /** The application fee once paid: online (its payment's reference) or at the office. */
  feePaid: { amount: number; on: string; online: boolean } | null;
  /** Scores written down at scored stages, by stage key. */
  scores: Record<string, string>;
  /** Documents received, by name, with the day each came in. */
  docs: Record<string, string>;
  /** Why the family said no, once declined. */
  declineReason: string;
  /** The child's date of birth, when the family gave it (an online application). */
  dob: string | null;
  note: string;
  studentId: string | null;
  createdAt: string;
  /** When it entered the stage it is in. */
  stageAt: string;
  /** The student's admission number, once enrolled. */
  admissionNo: string | null;
  /** The other parent, where the family gave both. */
  second: SecondParent | null;
  /** The category it applies under (admissions.categories), '' for none, and the reference the category asks for. */
  category: string;
  categoryRef: string;
  /** The points it earns (admissions.points keys), and their total. */
  points: string[];
  pointTotal: number;
  /** Its place in the grade's draw of lots, once drawn. */
  drawNo: number | null;
  /** When a seat was offered, the day to accept by, and when the family accepted. */
  offeredOn: string | null;
  acceptBy: string | null;
  acceptedOn: string | null;
  /** The child's age does not fit the grade (admissions.ageRules): the ages asked, the day counted on, and the child's months. */
  ageIssue: { min: number; max: number; on: string; months: number } | null;
  /** The admission form it was asked (Forms, “With every application”) and its answers; null when it has none. */
  form: { id: string; title: string; fields: FieldDef[]; conditions: Record<string, FormCondition>; answers: CustomValues } | null;
}

/** What the office records about an application beyond the family's details. */
const EnquiryRules = {
  dob: IsoDate.nullable().optional(),
  category: z.string().max(32).optional(),
  categoryRef: z.string().trim().max(40).optional(),
  points: z.array(z.string().max(32)).max(24).optional(),
};

export const EnquiryCreate = z.object({
  childName: z.string().trim().min(2, 'Enter the child’s name').max(80),
  // Early years are 0 and below (Nursery, LKG, UKG), as the school's classes number them.
  gradeSought: GradeNo,
  guardianName: z.string().trim().min(2, 'Enter the guardian’s name').max(80),
  phone: z.string().trim().min(1, 'Enter a phone number').max(24),
  email: z.string().trim().email('Enter a valid email').optional().or(z.literal('')),
  /** One of the school's own enquiry sources (`admissions.sources`). */
  source: z.string().trim().min(1).max(40).default('Walk-in'),
  note: z.string().trim().max(400).default(''),
  second: SecondParent.optional(),
  ...EnquiryRules,
});
export type EnquiryCreate = z.infer<typeof EnquiryCreate>;

export const EnquiryPatch = z.object({
  childName: z.string().trim().min(2, 'Enter the child’s name').max(80).optional(),
  gradeSought: GradeNo.optional(),
  guardianName: z.string().trim().min(2, 'Enter the guardian’s name').max(80).optional(),
  phone: z.string().trim().min(1, 'Enter a phone number').max(24).optional(),
  email: z.string().trim().email('Enter a valid email').or(z.literal('')).optional(),
  source: z.string().trim().min(1).max(40).optional(),
  stage: z.string().trim().min(1).max(24).optional(),
  stageOn: IsoDate.nullable().optional(),
  /** A slot of the stage it is in; its day becomes the stage's day. Null takes the child out of it. */
  slotId: z.string().nullable().optional(),
  /** Why the family said no, from the school's list (admissions.declineReasons), with `stage: 'declined'`. */
  declineReason: z.string().trim().max(60).optional(),
  /** The office took the application fee (true) or did not (false); a fee paid online stays. */
  feePaid: z.boolean().optional(),
  /** The score at the stage it is in (a mark, a grade, "passed"); empty clears it. */
  score: z.string().trim().max(20).optional(),
  /** Documents ticked (true) or unticked (false) as received. */
  docs: z.record(z.string().trim().min(1).max(40), z.boolean()).optional(),
  note: z.string().trim().max(400).optional(),
  /** The other parent; null takes them off. */
  second: SecondParent.nullable().optional(),
  ...EnquiryRules,
  /** The family accepted the seat offered (true), or that is taken back (false). */
  accepted: z.boolean().optional(),
  /** Answers to the admission form (the application's own, else the school's open one). */
  answers: z.record(z.string().max(32), z.unknown()).optional(),
});
export type EnquiryPatch = z.infer<typeof EnquiryPatch>;

/** A family's own application from the school's page (admissions.onlineForm). `website` is a field people never see. */
export const EnquiryApply = z.object({
  childName: z.string().trim().min(2, 'Enter the child’s name').max(80),
  gradeSought: GradeNo,
  dob: IsoDate.optional(),
  guardianName: z.string().trim().min(2, 'Enter your name').max(80),
  phone: z.string().trim().min(1, 'Enter a phone number').max(24),
  email: z.string().trim().email('Enter a valid email').optional().or(z.literal('')),
  note: z.string().trim().max(400).default(''),
  second: SecondParent.optional(),
  consent: z.literal(true, { message: 'Agree to the privacy notice to apply' }),
  website: z.string().max(200).optional(),
  /** Answers to the school's admission form. */
  answers: z.record(z.string().max(32), z.unknown()).default({}),
  /** Papers uploaded first (apply.file), each for one of the documents the school asks for. */
  files: z.array(z.object({ doc: z.string().trim().min(1).max(40), fileId: z.string().min(1).max(40) })).max(12).default([]),
});
export type EnquiryApply = z.infer<typeof EnquiryApply>;
/** What the application page shows before anyone signs in. */
/** `country` lets the form check a phone number as the school will. */
/**
 * `ageGrades`: the grades whose age the school checks, where the child's date of birth is asked for; `form`: the school's
 * admission form; `documents`: the papers the first stage asks for, which the family may upload now.
 */
export interface ApplyInfo {
  open: boolean; school: string; country: string; grades: { value: number; label: string }[]; ageGrades: number[];
  form: { title: string; intro: string; fields: FieldDef[]; conditions: Record<string, FormCondition> } | null;
  documents: string[];
  /** The application fee (0: none), paid online after sending when the school takes payments online. */
  fee: number;
}
/** What sending an application gives back: where to pay its fee, when there is one to pay online. */
export interface ApplyResult { ok: true; payUrl: string | null; fee: number }
/** A paper the family uploads with its application, before it is sent. */
export const ApplyFileStart = z.object({ name: z.string().trim().min(1).max(200), mime: z.string().min(3).max(100), bytes: z.number().int().positive().max(15 * 1024 * 1024) });
export type ApplyFileStart = z.infer<typeof ApplyFileStart>;

/** A time a stage is held (an entrance test, an interaction), for a grade or any, with how many children it takes. */
export const AdmissionSlotPut = z.object({
  stage: z.string().min(1, 'Choose a stage'),
  grade: GradeNo.nullable().default(null),
  startsAt: z.string().datetime({ offset: true, message: 'Pick the day and time' }),
  place: z.string().trim().max(80, 'At most 80 characters').default(''),
  seats: z.number({ message: 'How many children' }).int().min(1, 'At least 1').max(500, 'At most 500'),
});
export type AdmissionSlotPut = z.infer<typeof AdmissionSlotPut>;
export interface AdmissionSlotRow extends AdmissionSlotPut { id: string; booked: number }

export const AdmissionGrade = z.object({ grade: GradeNo });
export type AdmissionGrade = z.infer<typeof AdmissionGrade>;

/** A grade's applications in order, and its seats: all of them, and each category's (key '' for the open seats). */
export interface AdmissionRanking {
  grade: number;
  seats: number | null;
  pools: { category: string; seats: number | null; taken: number }[];
  /** `place`: where each stands against the seats (null when the grade has no limit); `waitNo` its place on the waitlist. */
  rows: (EnquiryRow & { rank: number; score: string; place: 'held' | 'seat' | 'wait' | null; waitNo: number | null })[];
  drawnOn: string | null;
}

export interface RoleRow {
  id: string;
  key: string;
  name: string;
  description: string;
  permissions: Permission[];
  locked: boolean;
  people: number;
  /** It holds more access than the person reading has, so they cannot give it. */
  above?: boolean;
}

export const RoleSave = z.object({
  name: z.string().trim().min(3, 'Name the role').max(40),
  description: z.string().trim().max(160).default(''),
  permissions: z.array(Permission).max(60),
});
export type RoleSave = z.infer<typeof RoleSave>;

// Money: invoice list, payments

export const InvoiceListQuery = z.object({
  status: z.enum(['paid', 'partial', 'due', 'overdue']).optional(),
  head: z.string().regex(/^[a-z0-9_]{1,40}$/).optional(),
  query: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type InvoiceListQuery = z.infer<typeof InvoiceListQuery>;

export interface InvoiceListRow {
  id: string;
  studentId: string;
  studentName: string;
  className: string;
  head: string;
  title: string;
  amount: number;
  waived: number;
  paid: number;
  outstanding: number;
  dueOn: string;
  status: FeeStatus;
}

export interface InvoiceListSummary {
  count: number;
  billed: number;
  collected: number;
  outstanding: number;
}

export interface ReceiptRow {
  id: string;
  receiptNo: string;
  /** Null for a receipt that paid for more than one child. */
  studentId: string | null;
  studentName: string;
  className: string;
  title: string;
  amount: number;
  method: string;
  reference: string | null;
  paidOn: string;
  recordedBy: string;
  invoiceId: string;
  cancelled: boolean;
  cancelReason: string;
  /** cleared, or a cheque waiting to clear, or one that bounced. */
  status: 'cleared' | 'pending' | 'bounced';
  bank: string;
}

// Reports

export interface ReportInfo {
  id: string;
  title: string;
  blurb: string;
  area: 'Attendance' | 'Fees' | 'People' | 'Learning' | 'Registers' | 'Government';
  /** What the report can be narrowed by. */
  filters: ('dates' | 'class')[];
  /** The module it reads from; a school without it does not see the report. */
  needs: string | null;
  /** What a person needs to read it, besides reports.read: money is for those who see fees, a class's marks for those who see exams. */
  see: string;
  /** What a dated report covers when no dates are chosen ("Last six weeks"). */
  period?: string;
}
/** A report's filters; a period left out is the report's own default (said in its summary). */
export const ReportQuery = z.object({ from: IsoDate.optional(), to: IsoDate.optional(), classId: z.string().optional() });
export type ReportQuery = z.infer<typeof ReportQuery>;

export interface ReportData {
  id: string;
  title: string;
  /** What the rows are, for the download's name and the printed heading ("Class 8 A, 1 Oct to 31 Oct"). */
  scope: string;
  /** The figures above the table; the first is the report's headline, shown in the list of reports too. `bad` needs a look. */
  summary: { label: string; value: string; note?: string; tone?: 'bad' }[];
  /** `screen: false` is in the download and the email only (the page shows it under the first cell); `strong` is the row's main
   *  figure; `w` a fixed width in px. */
  columns: { key: string; label: string; align?: 'right'; screen?: false; strong?: true; w?: number }[];
  /** A bar after the first column: each key's value is a segment, a share of 100 when it ends in %, else of the largest row. */
  bar?: { label: string; keys: { key: string; tone?: 'ok' | 'warn' | 'bad' | 'info' }[] };
  /** Each row by column key; `_student` (not a column) is the student a row is about, to open their record, `_sub` the
   *  small line under its first cell, and `#key` a column's amount or day itself, for the spreadsheet. */
  rows: Record<string, string | number>[];
  /** What each row is, for "19 more classes". */
  rowsAre: 'class' | 'student' | 'exam' | 'fee' | 'row';
}

// Messages

export interface ThreadRow {
  id: string;
  subject: string;
  /** The guardian (or, in a student's own conversation, the student's account), for their photo. */
  personId: string | null;
  guardianName: string;
  studentName: string | null;
  className: string | null;
  status: 'open' | 'closed';
  lastAt: string;
  lastBody: string;
  lastFrom: 'staff' | 'guardian';
  unread: number;
  assignedToId: string | null;
  assignedToName: string | null;
}

export interface ThreadDetail extends ThreadRow {
  messages: { id: string; from: 'staff' | 'guardian'; sender: string; body: string; at: string; deleted: boolean; files: { id: string; name: string; mime: string }[] }[];
}

export const ThreadCreate = z.object({
  studentId: z.string().min(1, 'Choose a student'),
  subject: z.string().trim().min(3, 'Write a subject').max(100),
  body: z.string().trim().min(2, 'Write a message').max(1000),
});
export type ThreadCreate = z.infer<typeof ThreadCreate>;

export const ThreadReply = z.object({ body: z.string().trim().max(1000).default(''), fileIds: z.array(z.string()).max(5).default([]) }).refine((b) => b.body.length > 0 || b.fileIds.length > 0, { message: 'Write a reply', path: ['body'] });
export type ThreadReply = z.infer<typeof ThreadReply>;

/** Close or reopen; take it, or hand it to a colleague who may write to families. */
export const ThreadPatch = z.object({ status: z.enum(['open', 'closed']).optional(), assignToMe: z.boolean().optional(), assignTo: z.string().min(1).optional() });
export type ThreadPatch = z.infer<typeof ThreadPatch>;

// Events

export const EVENT_KINDS = ['event', 'holiday', 'exam', 'ptm', 'routine', 'staff'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const EventSave = z.object({
  title: z.string().trim().min(3, 'Name the event').max(100),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }).nullable().optional(),
  kind: z.enum(EVENT_KINDS).default('event'),
  venue: z.string().trim().max(80).default(''),
  note: z.string().trim().max(300).default(''),
  audience: z.enum(['everyone', 'parents', 'staff', 'class']).default('everyone'),
  /** The class, for audience 'class'. */
  classId: z.string().nullable().default(null),
  /** One of the school's event categories. */
  category: z.string().trim().max(24).default(''),
  /** Ask families whether they are coming. */
  needsRsvp: z.boolean().default(false),
  /** Replies close at the end of this day (none: until it starts); at most this many grown-ups per family; this many children going. */
  rsvpBy: IsoDate.nullable().default(null),
  maxAdults: z.number().int().min(0).max(20).nullable().default(null),
  capacity: z.number().int().min(1).max(100_000).nullable().default(null),
  lat: z.number().min(-90).max(90).nullable().default(null),
  lng: z.number().min(-180).max(180).nullable().default(null),
});
export type EventSave = z.infer<typeof EventSave>;

export interface EventReply { studentName: string; className: string; guardianName: string; status: 'going' | 'maybe' | 'cant'; adults: number }
/** Who took part in an event and who won (feature events.results): a child, the item they were in, and a place 1 to 3. */
export const EventEntriesPut = z.object({
  rows: z.array(z.object({
    studentId: z.string().min(1).max(60),
    /** The item within the event ("100 m race"); empty for the event as a whole. */
    item: z.string().trim().max(80).default(''),
    place: z.number().int().min(1).max(3).nullable().default(null),
  })).max(500),
}).refine((b) => new Set(b.rows.map((r) => `${r.studentId}\u0000${r.item.toLowerCase()}`)).size === b.rows.length, { message: 'A child is in each item once', path: ['rows'] });
export type EventEntriesPut = z.infer<typeof EventEntriesPut>;
export interface EventEntryRow {
  id: string;
  studentId: string;
  name: string;
  className: string;
  /** The child's house, as the school names it ('' with none). */
  house: string;
  item: string;
  place: number | null;
  /** The certificate asked for them, and where it stands. */
  certificateId: string | null;
  certificateState: string | null;
}
/** The entries, and each house's places (first, second, third), most firsts first. */
export interface EventResults { entries: EventEntryRow[]; houses: { house: string; places: [number, number, number] }[] }
/** Certificates for some entries, each with the purpose the certificate's words print ("First in the 100 m race, Sports Day"). */
export const EventCertificatesInput = z.object({
  type: z.string().min(1, 'Choose the certificate').max(32),
  rows: z.array(z.object({ entryId: z.string().min(1).max(60), purpose: z.string().trim().max(200) })).min(1).max(500),
});
export type EventCertificatesInput = z.infer<typeof EventCertificatesInput>;

export interface EventRow {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  kind: EventKind;
  venue: string;
  note: string;
  audience: string;
  category: string;
  needsRsvp: boolean;
  lat: number | null;
  lng: number | null;
  going: number;
  maybe: number;
  cant: number;
  /** Grown-ups coming with the children who are going. */
  adults: number;
  rsvpBy: string | null;
  maxAdults: number | null;
  capacity: number | null;
  classId: string | null;
  className: string | null;
}

// Privacy

export const DATA_REQUEST_KINDS = ['access', 'correction', 'erasure'] as const;

export const DataRequestCreate = z.object({
  kind: z.enum(DATA_REQUEST_KINDS),
  subjectName: z.string().trim().min(2, 'Whose data is this about?').max(80),
  requestedBy: z.string().trim().max(80).default(''),
  note: z.string().trim().max(400).default(''),
});
export type DataRequestCreate = z.infer<typeof DataRequestCreate>;

export const DataRequestDecision = z.object({ status: z.enum(['done', 'declined']), note: z.string().trim().max(400).default('') });
export type DataRequestDecision = z.infer<typeof DataRequestDecision>;

export interface DataRequestRow {
  id: string;
  kind: (typeof DATA_REQUEST_KINDS)[number];
  subjectName: string;
  requestedBy: string;
  status: 'open' | 'done' | 'declined';
  note: string;
  /** What the school answered; a request made in the app is answered there too. */
  answer: string;
  fromApp: boolean;
  createdAt: string;
  resolvedAt: string | null;
}

// Messages the school sends on its own. One list drives the Notifications tab (who gets what, where), the Message templates tab
// (the wording) and the code that sends them.
export interface MessageEvent {
  key: string;
  /** What the school calls it (Notifications, Message templates). */
  label: string;
  /** The heading the reader sees (email subject, the app's list), when the label is the school's own words for it. */
  title?: string;
  /** Who receives it. */
  to: 'families' | 'staff';
  /** The {placeholders} the wording may use. */
  vars: string[];
  text: string;
  /** Channels on until the school changes them. */
  defaults: { push: boolean; sms: boolean; email: boolean };
  /** Sent even in quiet hours. */
  urgent?: boolean;
  /** Not sent at all while the school does not have this module or feature (a catalogue key). */
  needs: string;
  /** The app screen a notification opens (`/chat/{thread}` fills from the message's values). */
  opens?: string;
}

export const MESSAGE_EVENTS: MessageEvent[] = localized([
  { key: 'attendance.absent', label: 'Child marked absent, or late where the school marks it', to: 'families', vars: ['student', 'status', 'school'], text: '{student} was marked {status} today at {school}.', defaults: { push: true, sms: true, email: false }, urgent: true, opens: '/attendance', needs: 'attendance.parentAlerts' },
  { key: 'attendance.corrected', label: 'An attendance mark corrected', to: 'families', vars: ['student', 'status', 'was', 'school'], text: 'Correction: {student} is marked {status} today at {school}, not {was}.', defaults: { push: true, sms: true, email: false }, urgent: true, opens: '/attendance', needs: 'attendance.parentAlerts' },
  { key: 'attendance.reminder', label: 'Teacher has not marked attendance', to: 'staff', vars: ['teacher'], text: 'Hi {teacher}, please mark attendance for your class today.', defaults: { push: true, sms: true, email: false }, opens: '/shell', needs: 'attendance' },
  { key: 'fees.reminder', label: 'Fee reminder', to: 'families', vars: ['student', 'school', 'app'], text: 'Reminder: fees for {student} are due. Pay in the {app} app to get an instant receipt.', defaults: { push: true, sms: true, email: false }, opens: '/fees', needs: 'fees.reminders' },
  { key: 'fees.overdue', label: 'Fee overdue', to: 'families', vars: ['student', 'school', 'app'], text: 'A fee for {student} at {school} is overdue. Please pay it in the {app} app, or at the office.', defaults: { push: true, sms: true, email: false }, opens: '/fees', needs: 'fees.reminders' },
  { key: 'fees.receipt', label: 'Payment received', to: 'families', vars: ['receipt', 'amount', 'title'], text: 'Receipt {receipt}: {amount} received for {title}. Thank you.', defaults: { push: true, sms: true, email: true }, opens: '/fees', needs: 'fees' },
  { key: 'timetable.cover', label: 'A lesson to cover', to: 'staff', vars: ['name', 'class', 'subject', 'date', 'period', 'app'], text: '{name}, you cover {class} ({subject}) on {date}, {period}. It is in your timetable in the {app} app.', defaults: { push: true, sms: false, email: true }, opens: '/shell', needs: 'timetable.cover' },
  { key: 'timetable.published', label: 'Timetable changed', to: 'staff', vars: ['school', 'app'], text: 'The timetable was updated. Open the {app} app to see your new periods.', defaults: { push: true, sms: true, email: false }, opens: '/timetable', needs: 'timetable' },
  { key: 'homework.new', label: 'New homework', to: 'families', vars: ['student', 'subject', 'title', 'due'], text: 'New {subject} homework for {student}: {title}, due {due}.', defaults: { push: true, sms: false, email: false }, opens: '/homework', needs: 'homework' },
  { key: 'exam.timetable', label: 'Exam dates set or changed', to: 'families', vars: ['student', 'exam', 'date', 'app'], text: '{exam} for {student} starts {date}. The papers and times are in the {app} app.', defaults: { push: true, sms: false, email: false }, opens: '/exams/timetable', needs: 'exams' },
  { key: 'exam.results', label: 'Results published', to: 'families', vars: ['student', 'exam', 'app'], text: 'Results for {exam} are out. See how {student} did in the {app} app.', defaults: { push: true, sms: true, email: false }, opens: '/results', needs: 'exams' },
  { key: 'notice.published', label: 'New notice', to: 'families', vars: ['title', 'school', 'app'], text: 'New notice from {school}: {title}. Read it in the {app} app.', defaults: { push: true, sms: false, email: false }, opens: '/notices', needs: 'notices' },
  { key: 'notice.reminder', label: 'A notice still to acknowledge', to: 'families', vars: ['title', 'school', 'app'], text: 'Please read and acknowledge the notice “{title}” from {school} in the {app} app.', defaults: { push: true, sms: false, email: true }, opens: '/notices', needs: 'notices' },
  { key: 'event.created', label: 'New event', to: 'families', vars: ['title', 'date', 'ask'], text: '{title} on {date}. {ask}', defaults: { push: true, sms: false, email: false }, opens: '/events', needs: 'events' },
  { key: 'event.changed', label: 'An event moved', to: 'families', vars: ['title', 'date', 'venue', 'app'], text: '{title} has moved: it is now on {date}{venue}. Details are in the {app} app.', defaults: { push: true, sms: false, email: false }, opens: '/events', needs: 'events' },
  { key: 'event.cancelled', label: 'An event cancelled', to: 'families', vars: ['title', 'date'], text: '{title} on {date} is cancelled.', defaults: { push: true, sms: true, email: false }, opens: '/events', needs: 'events' },
  { key: 'admissions.stage', label: 'Admission moved to a stage the family hears about', title: 'Your application has moved on', to: 'families', vars: ['child', 'stage', 'date', 'school'], text: '{child}’s application at {school} has moved to: {stage}. {date}', defaults: { push: false, sms: true, email: true }, needs: 'people.admissions' },
  { key: 'admissions.received', label: 'Online application received', to: 'families', vars: ['child', 'school'], text: 'Thank you. {school} has received the application for {child} and will be in touch.', defaults: { push: false, sms: true, email: true }, needs: 'people.admissions' },
  { key: 'admissions.offer', label: 'Admission offer', to: 'families', vars: ['child', 'school', 'acceptBy'], text: 'Good news: {child} has been offered a place at {school}. Please visit the office to complete admission. {acceptBy}', defaults: { push: false, sms: true, email: true }, needs: 'people.admissions' },
  { key: 'staffLeave.decided', label: 'Staff leave answered', to: 'staff', vars: ['type', 'from', 'to', 'status'], text: 'Your {type} from {from} to {to} was {status}.', defaults: { push: true, sms: false, email: true }, opens: '/staff/me', needs: 'staffAttendance.leave' },
  { key: 'diary.entry', label: 'New diary entry', to: 'families', vars: ['class', 'kind', 'text'], text: '{class} diary, {kind}: {text}', defaults: { push: true, sms: false, email: false }, opens: '/diary', needs: 'diary' },
  { key: 'daily.report', label: 'A child’s daily report', to: 'families', vars: ['student', 'app'], text: '{student}’s day at school is ready to read in the {app} app.', defaults: { push: true, sms: false, email: false }, opens: '/daily', needs: 'daily' },
  { key: 'progress.sent', label: 'Progress card ready', to: 'families', vars: ['student', 'term', 'app'], text: '{student}’s progress card for {term} is ready in the {app} app.', defaults: { push: true, sms: true, email: false }, opens: '/progress', needs: 'progress' },
  { key: 'health.accident', label: 'A child was hurt at school', to: 'families', vars: ['student', 'time', 'what', 'done'], text: '{student} was hurt at school at {time}: {what} What was done: {done}', defaults: { push: true, sms: true, email: false }, urgent: true, opens: '/health', needs: 'health.accidents' },
  { key: 'health.medicineGiven', label: 'Medicine given at school', to: 'families', vars: ['student', 'medicine', 'time'], text: '{student} was given {medicine} at {time}.', defaults: { push: true, sms: false, email: false }, opens: '/health', needs: 'health.medicine' },
  { key: 'health.medicineConsent', label: 'The school asks to give a medicine', to: 'families', vars: ['student', 'medicine', 'app'], text: 'The school asks for your consent to give {student} {medicine}. Answer in the {app} app.', defaults: { push: true, sms: true, email: false }, opens: '/health', needs: 'health.medicine' },
  { key: 'health.medicineAnswered', label: 'A request to give a medicine answered', to: 'families', vars: ['student', 'medicine', 'answer'], text: '{medicine} for {student}: {answer}', defaults: { push: true, sms: false, email: false }, opens: '/health', needs: 'health.medicine' },
  { key: 'daycare.answered', label: 'A daycare request answered', to: 'families', vars: ['student', 'plan', 'answer'], text: 'Daycare for {student} ({plan}): {answer}', defaults: { push: true, sms: false, email: false }, opens: '/daycare', needs: 'daycare' },
  { key: 'daycare.late', label: 'A late pick-up from daycare', to: 'families', vars: ['student', 'time', 'amount'], text: '{student} was collected from daycare at {time}. The late charge is {amount}.', defaults: { push: true, sms: false, email: false }, opens: '/daycare', needs: 'daycare' },
  { key: 'committee.meeting', label: 'A parent committee meeting', to: 'families', vars: ['date', 'time', 'place', 'school'], text: 'The parent committee of {school} meets on {date} {time}. {place}', defaults: { push: true, sms: true, email: false }, needs: 'ptm.committee' },
  { key: 'admissions.followup', label: 'Follow-ups to do today', to: 'staff', vars: ['name', 'n', 'child'], text: '{name}, you have {n} to follow up today, first {child}. See Admissions, Follow-ups.', defaults: { push: true, sms: false, email: true }, needs: 'people.followups' },
  { key: 'inspection.due', label: 'One of the school’s papers runs out soon', to: 'staff', vars: ['paper', 'date', 'days'], text: '{paper} runs out on {date} ({days}). Renew it and write the new date in the Inspection folder.', defaults: { push: true, sms: false, email: true }, needs: 'inspection' },
  { key: 'meeting.open', label: 'Parent-teacher meeting open to book', to: 'families', vars: ['title', 'date', 'student', 'app'], text: '{title} on {date}: book a time with {student}’s teachers in the {app} app.', defaults: { push: true, sms: true, email: false }, opens: '/meetings', needs: 'ptm' },
  { key: 'meeting.reminder', label: 'Parent-teacher meeting tomorrow', to: 'families', vars: ['teacher', 'time', 'date', 'place'], text: 'Reminder: your meeting with {teacher} is at {time} on {date}. {place}', defaults: { push: true, sms: true, email: false }, opens: '/meetings', needs: 'ptm' },
  { key: 'meeting.cancelled', label: 'Parent-teacher meeting cancelled', to: 'families', vars: ['teacher', 'time', 'date', 'app'], text: 'Your meeting with {teacher} at {time} on {date} was cancelled. Book another time in the {app} app.', defaults: { push: true, sms: true, email: false }, opens: '/meetings', needs: 'ptm' },
  { key: 'visitor.arrived', label: 'Your visitor has arrived', to: 'staff', vars: ['visitor', 'purpose'], text: '{visitor} is at reception to see you ({purpose}).', defaults: { push: true, sms: false, email: false }, urgent: true, needs: 'visitors' },
  { key: 'visitor.pass', label: 'Pass for an invited visitor', title: 'Your visitor pass', to: 'families', vars: ['visitor', 'date', 'code', 'school'], text: 'Hello {visitor}, you are expected at {school} on {date}. Show this code at reception: {code}.', defaults: { push: false, sms: true, email: true }, urgent: true, needs: 'visitors.invites' },
  { key: 'gatepass.consent', label: 'The school asks to send a child home early', to: 'families', vars: ['student', 'time', 'reason', 'app'], text: 'The school asks to send {student} home early at {time}: {reason}. Answer in the {app} app.', defaults: { push: true, sms: true, email: false }, urgent: true, opens: '/gate-pass', needs: 'visitors.gatePass' },
  { key: 'gatepass.decided', label: 'Early leave answered', to: 'families', vars: ['student', 'time', 'status'], text: 'Early leave for {student} at {time} was {status}.', defaults: { push: true, sms: true, email: false }, urgent: true, opens: '/gate-pass', needs: 'visitors.gatePass' },
  { key: 'pickup.done', label: 'Child collected', to: 'families', vars: ['student', 'name', 'time'], text: '{student} was collected by {name} at {time}.', defaults: { push: true, sms: false, email: false }, urgent: true, opens: '/gate-pass', needs: 'visitors.pickup' },
  { key: 'certificate.declined', label: 'Certificate request declined', to: 'families', vars: ['type', 'student', 'note'], text: 'The request for {type} for {student} was not granted: {note}', defaults: { push: true, sms: false, email: true }, opens: '/certificates', needs: 'certificates' },
  { key: 'certificate.revoked', label: 'Certificate withdrawn', to: 'families', vars: ['type', 'student', 'number', 'note'], text: '{type} {number} for {student} was withdrawn by the school: {note}', defaults: { push: true, sms: true, email: true }, opens: '/certificates', needs: 'certificates' },
  { key: 'certificate.ready', label: 'Certificate ready', to: 'families', vars: ['type', 'student', 'app'], text: '{type} for {student} is ready. Download it in the {app} app.', defaults: { push: true, sms: true, email: false }, opens: '/certificates', needs: 'certificates' },
  { key: 'leave.decided', label: 'Leave request answered', to: 'families', vars: ['who', 'from', 'to', 'status'], text: 'Leave for {who} from {from} to {to} was {status}.', defaults: { push: true, sms: true, email: false }, opens: '/leave', needs: 'attendance.leave' },
  { key: 'student.birthday', label: 'Birthday wishes from the school', to: 'families', vars: ['student', 'school'], text: 'Happy birthday, {student}! Everyone at {school} wishes you a wonderful day.', defaults: { push: true, sms: false, email: false }, needs: 'people' },
  { key: 'family.invite', label: 'Invite a family to the app', title: 'The school’s app is ready for you', to: 'families', vars: ['student', 'school', 'signIn', 'app'], text: '{school} has its own app now. Install {app} to follow {student}’s day. {signIn}', defaults: { push: false, sms: true, email: false }, urgent: true, needs: 'people' },
  { key: 'bus.near', label: 'Bus near the stop', to: 'families', vars: ['student', 'stop', 'minutes'], text: 'The bus is about {minutes} minutes from {stop}. Please get {student} ready.', defaults: { push: true, sms: false, email: false }, urgent: true, opens: '/transport', needs: 'transport.liveBus' },
  { key: 'library.ready', label: 'Reserved book ready', to: 'families', vars: ['student', 'title'], text: '{title}, reserved for {student}, is ready at the library desk.', defaults: { push: true, sms: false, email: false }, opens: '/library', needs: 'library.reservations' },
  { key: 'fees.receiptCancelled', label: 'A receipt cancelled', to: 'families', vars: ['receipt', 'amount', 'reason', 'app'], text: 'Receipt {receipt} for {amount} was cancelled by the office: {reason}. The fee shows as owed again in the {app} app.', defaults: { push: true, sms: true, email: true }, opens: '/fees', needs: 'fees' },
  { key: 'fees.refunded', label: 'Refund sent', to: 'families', vars: ['receipt', 'amount'], text: 'A refund of {amount} on receipt {receipt} is on its way to the account you paid from.', defaults: { push: true, sms: true, email: true }, opens: '/fees', needs: 'fees.refunds' },
  { key: 'fees.notReceived', label: 'A payment the school did not find', to: 'families', vars: ['amount', 'number', 'reason', 'app'], text: 'The school did not find your payment of {amount} (number {number}): {reason}. Check the number in the app you paid with and send it again in the {app} app.', defaults: { push: true, sms: true, email: true }, opens: '/fees', needs: 'fees.onlinePayment' },
  { key: 'staff.inviteApp', label: 'Staff invite, for a role that works in the app only', title: 'The school’s app is ready for you', to: 'staff', vars: ['name', 'school', 'signIn', 'app'], text: 'Welcome to {school}, {name}. Your work is in the school’s app: install {app}. {signIn}', defaults: { push: false, sms: true, email: true }, urgent: true, needs: 'people' },
  { key: 'staff.invite', label: 'Staff invite', to: 'staff', vars: ['name', 'school', 'password'], text: 'Welcome to {school}, {name}. Sign in with your email and the temporary password {password}, then choose your own.', defaults: { push: false, sms: false, email: true }, urgent: true, needs: 'people' },
  { key: 'approval.new', label: 'A new request for you', to: 'staff', vars: ['name', 'title', 'app'], text: '{name}, a request waits for you: “{title}”. Answer it in Approvals or the {app} app.', defaults: { push: true, sms: false, email: true }, opens: '/shell', needs: 'school' },
  { key: 'approval.waiting', label: 'A request waits for you', to: 'staff', vars: ['name', 'title', 'days'], text: '{name}, “{title}” has waited {days} days for you in Approvals.', defaults: { push: true, sms: false, email: true }, needs: 'school' },
  { key: 'student.invite', label: 'Invite a student to the app', title: 'The school’s app is ready for you', to: 'families', vars: ['student', 'school', 'signIn', 'app'], text: '{school} has its own app now. {student}, install {app} to see your homework and timetable. {signIn}', defaults: { push: false, sms: true, email: true }, urgent: true, needs: 'people' },
  { key: 'office.message', label: 'A message from the office', to: 'families', vars: ['text', 'school'], text: '{text} ({school})', defaults: { push: true, sms: true, email: false }, needs: 'people' },
  { key: 'privacy.answered', label: 'Data request answered', to: 'families', vars: ['request', 'status', 'note'], text: 'Your request ({request}) was {status}. {note}', defaults: { push: true, sms: false, email: true }, needs: 'school', opens: '/settings' },
  { key: 'homework.returned', label: 'Homework sent back to redo', to: 'families', vars: ['student', 'subject', 'title', 'note', 'app'], text: '{student}’s {subject} homework “{title}” was sent back to redo: {note}. Hand it in again in the {app} app.', defaults: { push: true, sms: false, email: false }, opens: '/homework', needs: 'homework.grading' },
  { key: 'homework.graded', label: 'Homework graded', to: 'families', vars: ['student', 'subject', 'title', 'grade'], text: '{student}’s {subject} homework “{title}” was graded: {grade}.', defaults: { push: true, sms: false, email: false }, opens: '/homework', needs: 'homework.grading' },
  { key: 'exam.recheck', label: 'Recheck accepted', to: 'families', vars: ['student', 'subject'], text: 'The school accepted the recheck of {subject} for {student}. You will hear once it is done.', defaults: { push: true, sms: false, email: true }, opens: '/results', needs: 'exams' },
  { key: 'exam.recheckDeclined', label: 'Recheck not accepted', to: 'families', vars: ['student', 'subject', 'note'], text: 'The recheck of {subject} for {student} was not accepted: {note}', defaults: { push: true, sms: false, email: true }, opens: '/results', needs: 'exams' },
  { key: 'exam.rechecked', label: 'Recheck done', to: 'families', vars: ['student', 'subject', 'marks', 'app'], text: '{subject} for {student} was rechecked: {marks}. See the result in the {app} app.', defaults: { push: true, sms: true, email: true }, opens: '/results', needs: 'exams' },
  { key: 'student.corrected', label: 'A correction made', to: 'families', vars: ['student'], text: 'The school corrected {student}’s record as you asked.', defaults: { push: true, sms: false, email: true }, opens: '/profile', needs: 'people.corrections' },
  { key: 'student.notCorrected', label: 'A correction not made', to: 'families', vars: ['student', 'note'], text: 'The school did not correct {student}’s record: {note}', defaults: { push: true, sms: false, email: true }, opens: '/profile', needs: 'people.corrections' },
  { key: 'attendance.condoned', label: 'Low attendance excused', to: 'families', vars: ['student'], text: 'The school excused {student}’s low attendance: {student} may sit the final exams.', defaults: { push: true, sms: false, email: true }, opens: '/attendance', needs: 'attendance.condonation' },
  { key: 'attendance.notCondoned', label: 'Low attendance not excused', to: 'families', vars: ['student', 'note'], text: 'The school did not excuse {student}’s low attendance: {note}', defaults: { push: true, sms: false, email: true }, opens: '/attendance', needs: 'attendance.condonation' },
  { key: 'staff.documentDue', label: 'A staff document runs out soon', to: 'staff', vars: ['name', 'document', 'date', 'days'], text: '{name}’s {document} runs out on {date} ({days}). Renew it and write the new date in their service book.', defaults: { push: true, sms: false, email: true }, needs: 'people.serviceBook' },
  { key: 'payroll.paid', label: 'Pay sent', to: 'staff', vars: ['month', 'net'], text: 'Your pay for {month} is on its way: {net}. Your payslip is in the app.', defaults: { push: true, sms: false, email: true }, opens: '/staff/payslips', needs: 'payroll' },
  { key: 'transport.documentDue', label: 'A bus document runs out soon', to: 'staff', vars: ['document', 'route', 'date', 'days'], text: '{document} of {route} runs out on {date} ({days}). Renew it and write the new date in Transport.', defaults: { push: true, sms: false, email: true }, needs: 'transport.routes' },
  { key: 'exam.reopened', label: 'Results corrected', to: 'families', vars: ['student', 'exam', 'note', 'app'], text: 'Results for {exam} were corrected: {note}. See {student}’s marks in the {app} app.', defaults: { push: true, sms: true, email: false }, opens: '/results', needs: 'exams' },
  { key: 'chat.message', label: 'New message in a conversation', to: 'families', vars: ['from', 'text'], text: '{from}: {text}', defaults: { push: true, sms: false, email: false }, opens: '/chat', needs: 'chat' },
  { key: 'form.open', label: 'A form to fill in', to: 'families', vars: ['title', 'closes', 'school', 'app'], text: 'A form from {school} to fill in: {title}{closes}. Answer it in the {app} app.', defaults: { push: true, sms: false, email: true }, opens: '/forms', needs: 'school.forms' },
  { key: 'gallery.album', label: 'New photo album', to: 'families', vars: ['album', 'school', 'app'], text: 'New photos from {school}: {album}. See them in the {app} app.', defaults: { push: true, sms: false, email: false }, opens: '/gallery', needs: 'gallery' },
  { key: 'library.cancelled', label: 'Book reservation cancelled', to: 'families', vars: ['student', 'title', 'reason'], text: 'The reservation of {title} for {student} was cancelled: {reason}', defaults: { push: true, sms: false, email: false }, opens: '/library', needs: 'library.reservations' },
  { key: 'library.overdue', label: 'Library book overdue', to: 'families', vars: ['student', 'title', 'days', 'fine'], text: '{title}, borrowed by {student}, is {days} late. {fine}', defaults: { push: true, sms: false, email: false }, opens: '/library', needs: 'library' },
  { key: 'bus.late', label: 'Bus running late or stopped', to: 'families', vars: ['route', 'minutes', 'reason'], text: 'The {route} bus is running about {minutes} minutes late: {reason}.', defaults: { push: true, sms: true, email: false }, urgent: true, opens: '/transport', needs: 'transport.liveBus' },
  { key: 'bus.dropped', label: 'Child got on or off the bus', to: 'families', vars: ['student', 'stop', 'event', 'time'], text: '{student} {event} the bus at {stop}, {time}.', defaults: { push: true, sms: false, email: false }, urgent: true, opens: '/transport', needs: 'transport.liveBus' },
]);
