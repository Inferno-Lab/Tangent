import { z } from 'zod';
import { Money, MoneyOrZero } from './locale.js';
import { IsoDate, LEAVING_KINDS, type LeavingKind } from './common.js';

// Phase 4: files, online payments and refunds, library, transport, gallery and year-end, as the admin and the app see them.

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-04-01');

// ── Files ─────────────────────────────────────────────────────────────────────

export const FILE_KINDS = ['photo_zip', 'homework_submission', 'homework_attachment', 'notice_attachment', 'chat', 'student_photo', 'student_document', 'logo', 'gallery', 'receipt', 'report_card', 'staff_photo', 'visitor_photo', 'pickup_photo', 'diary_attachment', 'leave_attachment', 'syllabus_attachment', 'daily_photo', 'observation_photo', 'health_photo', 'centre_paper', 'committee_paper', 'guardian_photo'] as const;
export type FileKind = (typeof FILE_KINDS)[number];

export const FileStart = z.object({
  kind: z.enum(FILE_KINDS),
  ownerId: z.string().min(1).max(120),
  name: z.string().trim().min(1).max(200),
  mime: z.string().min(3).max(100),
  bytes: z.number().int().min(1),
  /** Which of the papers the school asks for this is (a student's document). */
  doc: z.string().trim().max(40).optional(),
});
export type FileStart = z.infer<typeof FileStart>;

/** A file kept with something (a topic, a diary entry, a paper): `mime` says whether it is a picture to show or a file to open. */
export interface KeptFile { id: string; name: string; mime: string }
export interface FileRow { id: string; kind: FileKind; ownerId: string | null; name: string; mime: string; bytes: number;
  /** Its small copy (a photo's), once one was made. */
  thumbId?: string | null;
  /** Which paper it is (students.documents, or a stage's document), '' when nothing says. */
  doc: string;
  status: 'uploading' | 'pending' | 'clean' | 'infected'; width: number | null; height: number | null; createdAt: string }
export interface FileUpload { fileId: string; upload: { url: string; method: 'PUT'; headers: Record<string, string> } }

// ── Refunds and reconciliation ────────────────────────────────────────────────

export const RefundRequest = z.object({ paymentId: z.string().min(1), amount: Money(), reason: z.string().trim().min(3, 'Say why, in a few words.').max(200) });
export type RefundRequest = z.infer<typeof RefundRequest>;
export interface RefundRow { id: string; paymentId: string; receiptNo: string; student: string; amount: number; reason: string; status: 'requested' | 'sent' | 'done' | 'failed' | 'rejected'; requestedBy: string | null; approvedBy: string | null; error: string | null; createdAt: string; decisionNote: string;
  /** This person asked for it; `alone`: nobody else could decide it, so they do, with their password. */
  mine: boolean; alone?: boolean }
export interface ReconRow { id: string; day: string; providerPaymentId: string; providerAmount: number | null; receiptAmount: number | null; problem: string; resolved: boolean; note: string }
export interface OnlinePaymentRow { id: string; receiptNo: string; student: string; title: string; amount: number; refunded: number; paidOn: string; method: string; providerPaymentId: string }

// ── Fees paid straight to the school's UPI ID ─────────────────────────────────

/** What the family's phone says after the UPI app: it failed, or it was paid and this is its 12-digit UPI number (UTR). */
export const UpiTold = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('failed') }),
  z.object({ outcome: z.literal('paid'), utr: z.string().trim().regex(/^\d{12}$/, 'Type the 12-digit payment number.') }),
]);
export type UpiTold = z.infer<typeof UpiTold>;
/** The office after looking in the bank: the money is there, or it is not (and why, for the family). */
export const UpiDecide = z.object({ received: z.boolean(), note: z.string().trim().max(200).default('') })
  .refine((b) => b.received || b.note.length >= 3, { message: 'Say why, in a few words.', path: ['note'] });
export type UpiDecide = z.input<typeof UpiDecide>;
export interface UpiCheckRow { id: string; student: string; className: string; titles: string[]; amount: number; utr: string; claimedAt: string;
  status: 'checking' | 'received' | 'not_received' | 'review'; decidedBy: string | null; decidedAt: string | null; note: string; receiptNo: string | null }

// ── Library ───────────────────────────────────────────────────────────────────

export const BookInput = z.object({
  title: z.string().trim().min(1, 'The title is needed.').max(200),
  author: z.string().trim().max(120).default(''),
  isbn: z.string().trim().max(20).default(''),
  category: z.string().trim().max(40).default('General'),
  shelf: z.string().trim().max(20).default(''),
  copies: z.number().int().min(0).max(500).default(1),
  /** One of the school's item types (library.itemTypes), and the code on its label. */
  itemType: z.string().trim().min(1).max(32).default('book'),
  barcode: z.string().trim().max(40).default(''),
  /** The book's bibliographic details, and its class number (the school's own, or Dewey's where library.classification says). */
  publisher: z.string().trim().max(120).default(''),
  edition: z.string().trim().max(40).default(''),
  year: z.number().int().min(1450).max(2100).nullable().default(null),
  pages: z.number().int().min(1).max(20_000).nullable().default(null),
  language: z.string().trim().max(40).default(''),
  classNo: z.string().trim().max(40).default(''),
  /** What a new copy cost and where it came from (a bill's number when bought): each copy added keeps its own. */
  price: MoneyOrZero().default(0),
  source: z.enum(['bought', 'donated']).default('bought'),
  billNo: z.string().trim().max(40).default(''),
});
export type BookInput = z.infer<typeof BookInput>;
/** Dewey's class number: three digits, then decimals, then the book's own mark (920 KAL, 823.914 ROW). */
export const DDC_NUMBER = /^\d{3}(\.\d+)?(\s+\S.*)?$/;
export const COPY_CONDITIONS = ['new', 'good', 'worn', 'damaged'] as const;
/** One copy: its accession number, label, condition, where it came from, and whether it is in the library or withdrawn or lost. */
export interface CopyRow {
  id: string; accession: string; barcode: string; condition: (typeof COPY_CONDITIONS)[number]; status: 'shelf' | 'lost' | 'withdrawn';
  addedOn: string; price: number; source: 'bought' | 'donated'; billNo: string; withdrawnOn: string | null; withdrawnWhy: string;
  /** Who has it now, when it is out. */
  loan: { student: string; dueOn: string } | null;
}
/** Changing a copy: its label and condition, or withdrawing it (saying why) or putting it back. */
export const CopyPut = z.object({
  barcode: z.string().trim().max(40).default(''),
  condition: z.enum(COPY_CONDITIONS),
  /** 'lost' only keeps a copy a loan lost as it is: found again, it is put back on the shelf. */
  status: z.enum(['shelf', 'withdrawn', 'lost']),
  why: z.string().trim().max(200).default(''),
}).refine((b) => b.status !== 'withdrawn' || b.why.length >= 3, { message: 'Say why it is withdrawn', path: ['why'] });
export type CopyPut = z.infer<typeof CopyPut>;
/**
 * The forms a scanned or typed code may be stored in: as typed (no spaces or dashes), and an ISBN in both its 13- and
 * 10-digit forms (a scanner reads the 978 barcode; a catalogue may hold the old 10-digit number).
 */
export function codeForms(code: string): string[] {
  const c = code.replace(/[\s-]/g, '').toUpperCase();
  const out = new Set([c]);
  if (/^978\d{10}$/.test(c)) {
    const nine = c.slice(3, 12);
    const sum = [...nine].reduce((a, d, i) => a + Number(d) * (10 - i), 0);
    const check = (11 - (sum % 11)) % 11;
    out.add(nine + (check === 10 ? 'X' : String(check)));
  } else if (/^\d{9}[\dX]$/.test(c)) {
    const twelve = `978${c.slice(0, 9)}`;
    const sum = [...twelve].reduce((a, d, i) => a + Number(d) * (i % 2 ? 3 : 1), 0);
    out.add(twelve + String((10 - (sum % 10)) % 10));
  }
  return [...out];
}
export interface BookRow extends BookInput { id: string; out: number; waiting: number }
/** A title found by a scanned code, and the copy whose label it was. */
export interface ScannedBook extends BookRow { copyId: string | null; accession: string }
/** A loan to a student, or to a member of staff. */
export const IssueInput = z.object({ bookId: z.string().min(1), studentId: z.string().min(1).nullable().default(null), staffUserId: z.string().min(1).nullable().default(null), dueOn: day.optional(),
  /** The copy lent (its label scanned); none: the next one in the library. */
  copyId: z.string().min(1).nullable().default(null) })
  .refine((b) => !!b.studentId !== !!b.staffUserId, { message: 'Choose who is borrowing it.', path: ['studentId'] });
export type IssueInput = z.infer<typeof IssueInput>;
export interface LoanRow {
  id: string; bookId: string | null; title: string; studentId: string | null; staffUserId: string | null;
  /** The borrower's name, and their class (or "Staff"). */
  student: string; className: string; issuedOn: string | null; dueOn: string; returnedOn: string | null; fine: number; overdueDays: number; renewals: number;
  /** How many renewals this loan allows (its item type's and the library's rules). */
  maxRenewals: number;
  /** How it ended, and what happened to the fine. */
  outcome: 'returned' | 'lost' | 'damaged'; fineNote: string; billed: boolean;
  /** The copy lent ('' for a loan moved in without one), and what it cost (the title's price where the copy has none). */
  copyId: string | null; accession: string; price: number;
}
/** Taking a book back: how it came back, a charge for a lost or damaged book, and the fine put on the family's fees or waived (with why). */
export const GiveBack = z.object({
  outcome: z.enum(['returned', 'lost', 'damaged']).default('returned'),
  charge: MoneyOrZero().default(0),
  fine: z.enum(['bill', 'waive', 'paid']).default('bill'),
  reason: z.string().trim().max(200).default(''),
}).refine((b) => b.fine !== 'waive' || b.reason.length >= 3, { message: 'Say why the fine is waived', path: ['reason'] });
export type GiveBack = z.infer<typeof GiveBack>;
export const CancelReservation = z.object({ reason: z.string().trim().min(3, 'Say why, so the family knows').max(200) });
export interface ReservationRow { id: string; bookId: string; title: string; studentId: string; student: string; status: 'waiting' | 'ready' | 'done' | 'cancelled'; createdAt: string }
export interface LibraryView { books: BookRow[]; loans: LoanRow[]; reservations: ReservationRow[]; rules: { loanDays: number; finePerDay: number; maxRenewals: number; maxLoans: number; staffMaxLoans: number; finesTo: 'fees' | 'desk' } }

// ── Transport ─────────────────────────────────────────────────────────────────

export const StopInput = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, 'Name the stop.').max(80),
  pickup: z.string().regex(/^$|^\d{2}:\d{2}$/, 'Use a time like 07:20').default(''),
  dropTime: z.string().regex(/^$|^\d{2}:\d{2}$/, 'Use a time like 14:10').default(''),
  /** Its band (transport.slabs), where riders pay by their stop; empty: the route's fee. */
  slab: z.string().max(40).default(''),
  lat: z.number().min(-90).max(90).nullable().default(null),
  lng: z.number().min(-180).max(180).nullable().default(null),
});
export type StopInput = z.infer<typeof StopInput>;
export const BusRouteInput = z.object({
  name: z.string().trim().min(1, 'Name the route.').max(60),
  vehicle: z.string().trim().max(30).default(''),
  /** The member of staff who drives it: they run its trips from the app (the bus driver role). */
  driverUserId: z.string().nullable().default(null),
  /** Whom families call about the bus (console: Transport → families call): never the driver while driving. */
  attendantName: z.string().trim().max(80).default(''),
  attendantPhone: z.string().trim().max(20).default(''),
  /** A member of staff riding as the attendant: they run the trips from the app like the driver. */
  attendantUserId: z.string().nullable().default(null),
  /** The attendant's gender, a key of lists.genders ('': not said), for a school that asks for a woman on every bus (transport.attendantGender). */
  attendantGender: z.string().trim().max(40).default(''),
  /** The school's trips (transport.sessions) this route runs; none: all of them. */
  sessions: z.array(z.string().min(1).max(32)).max(8).default([]),
  /** The bus's number at the GPS tracker company, when the school uses trackers (Integrations → Bus trackers). */
  trackerId: z.string().trim().max(40).default(''),
  fee: MoneyOrZero().default(0),
  stops: z.array(StopInput).max(60).default([]),
});
export type BusRouteInput = z.infer<typeof BusRouteInput>;
/** How a child rides: both ways, only to school, or only home. */
export const RIDER_WAYS = ['both', 'to', 'from'] as const;
export const RiderInput = z.object({
  studentId: z.string().min(1), routeId: z.string().nullable(), stopId: z.string().nullable().default(null),
  ways: z.enum(RIDER_WAYS).default('both'),
  /** Dropped home by another route or at another stop; null: the same route and stop. */
  dropRouteId: z.string().nullable().default(null), dropStopId: z.string().nullable().default(null),
});
export type RiderInput = z.infer<typeof RiderInput>;
/** Bills a route's riders: for a fee by the month, the months it covers (a rider who joined later pays from their month). */
export const RouteBill = z.object({
  title: z.string().trim().min(3, 'Name the fee').max(80),
  dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date'),
  from: z.string().regex(/^\d{4}-\d{2}$/, 'Choose a month').optional(),
  to: z.string().regex(/^\d{4}-\d{2}$/, 'Choose a month').optional(),
}).refine((b) => !b.from || !b.to || b.from <= b.to, { message: 'The last month comes after the first', path: ['to'] });
export type RouteBill = z.infer<typeof RouteBill>;
export const BusPosition = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
export type BusPosition = z.infer<typeof BusPosition>;
export interface StopRow { id: string; name: string; position: number; pickup: string; dropTime: string; lat: number | null; lng: number | null; riders: number; slab: string }
/** Whose paper a document of a route is: its vehicle's, its driver's or its attendant's. */
export const TRANSPORT_DOC_HOLDERS = ['vehicle', 'driver', 'attendant'] as const;
/** A kind of document the school keeps for each route (transport.documents), and how many days before it runs out to be reminded. */
export const TransportDocType = z.object({
  key: z.string().trim().regex(/^[a-z0-9_]{1,32}$/, 'Use small letters, digits and _'),
  name: z.string().trim().min(1, 'Name the document').max(60),
  of: z.enum(TRANSPORT_DOC_HOLDERS).default('vehicle'),
  remindDays: z.number().int().min(0).max(180).default(30),
});
export type TransportDocType = z.infer<typeof TransportDocType>;
/** A route's document as the school last wrote it: its number and when it runs out (null: it does not). */
export interface TransportDocRow { type: string; number: string; expiresOn: string | null }
export const TransportDocsPut = z.object({
  docs: z.array(z.object({ type: z.string().max(32), number: z.string().trim().max(60).default(''), expiresOn: IsoDate.nullable().default(null) })).max(30),
});
export type TransportDocsPut = z.infer<typeof TransportDocsPut>;

export interface BusRouteRow {
  id: string; name: string; vehicle: string; driverUserId: string | null; driverName: string; driverPhone: string; attendantName: string; attendantPhone: string; attendantUserId: string | null; attendantGender: string; trackerId: string;
  sessions: string[];
  fee: number; stops: StopRow[]; riders: number; bus: { lat: number; lng: number; at: string } | null;
  documents: TransportDocRow[];
  /** Today's trips: which ran, when, and whether one is running now. */
  trips: { id: string; kind: string; name: string; startedAt: string; endedAt: string | null; lateMinutes: number; lateReason: string; boarded: number; dropped: number; absent: number }[];
}
export const TripStart = z.object({ routeId: z.string().min(1), kind: z.string().min(1).max(32) });
export const TripMark = z.object({ studentId: z.string().min(1), event: z.enum(['boarded', 'dropped', 'absent']), stopId: z.string().nullable().default(null) });
export const TripDelay = z.object({ minutes: z.number().int().min(1).max(240), reason: z.string().trim().min(3, 'Say what happened').max(160) });
export interface RiderRow { studentId: string; student: string; className: string; routeId: string | null; stopId: string | null; ways: (typeof RIDER_WAYS)[number]; dropRouteId: string | null; dropStopId: string | null }
export interface TransportView { routes: BusRouteRow[]; riders: RiderRow[]; /** A maps connection finds a stop's place by its name. */ maps: boolean }

// ── Gallery ───────────────────────────────────────────────────────────────────

export const AlbumInput = z.object({ title: z.string().trim().min(2, 'Give the album a title.').max(80), classId: z.string().nullable().default(null), eventId: z.string().nullable().default(null) });
export type AlbumInput = z.infer<typeof AlbumInput>;
export interface AlbumRow { id: string; title: string; classId: string | null; className: string | null; eventId: string | null; published: boolean; photos: number; /** How many of them are videos. */ videos: number; coverFileId: string | null; createdAt: string }
export interface PhotoRow extends FileRow { students: { id: string; name: string; consent: boolean | null }[] }
export const PhotoTags = z.object({ studentIds: z.array(z.string()).max(60) });
/** A photo a family reported from the app, waiting for someone to keep it or take it down. */
export interface GalleryReportRow { id: string; fileId: string; albumId: string | null; album: string | null; by: string; reason: string; createdAt: string }

// ── Year-end ──────────────────────────────────────────────────────────────────

export interface YearRow { id: string; label: string; startsOn: string; endsOn: string; status: 'draft' | 'current' | 'archived'; classes: number; students: number }
export const NewYearInput = z.object({ label: z.string().trim().min(4).max(20), startsOn: day, endsOn: day,
  /** Next year's fees start from this year's, raised by so many percent. */
  raisePct: z.number().min(-50).max(100).default(0) });
export type NewYearInput = z.infer<typeof NewYearInput>;
/** One class's move: where its students go, and who stays back or leaves. */
export const PromotionInput = z.object({
  toYear: z.string().min(1),
  moves: z.array(z.object({ fromClassId: z.string(), toClassId: z.string().nullable() })).min(1),
  detained: z.array(z.string()).default([]),
  leaving: z.array(z.string()).default([]),
});
export type PromotionInput = z.infer<typeof PromotionInput>;
export interface PromotionPreview { classes: { fromClassId: string; fromName: string; grade: number; toClassId: string | null; toName: string | null; students: number }[]; /** Students whose year's result, as it went out, says to repeat the year: they start on the list of those who stay. */ repeating: { id: string; name: string; className: string }[];
  /** Students waiting on a re-exam (a compartment): they move up with their class and are held back on their record if they fail it. */ retaking: { id: string; name: string; className: string }[]; dues: number; duesStudents: number }
export interface PromotionRunRow { id: string; fromYear: string; toYear: string; students: number; createdAt: string; undoneAt: string | null }
const leaving = {
  leftOn: day, reason: z.string().trim().min(2, 'Say why').max(200),
  kind: z.enum(LEAVING_KINDS).default('withdrawn'),
  // The school they moved to, for a transfer.
  transferTo: z.string().trim().max(120).optional(),
};
const namesSchool = (b: { kind: LeavingKind; transferTo?: string }) => b.kind !== 'transferred' || !!b.transferTo;
const schoolNeeded = { message: 'Enter the school they moved to', path: ['transferTo'] };
/** When and why a student leaves: recorded on their record, or with the request for their leaving certificate. */
export const LeavingDetails = z.object(leaving).refine(namesSchool, schoolNeeded);
export type LeavingDetails = z.infer<typeof LeavingDetails>;
export const LeaverInput = z.object({ studentId: z.string().min(1), ...leaving }).refine(namesSchool, schoolNeeded);
export type LeaverInput = z.infer<typeof LeaverInput>;
export interface LeaverRow { id: string; name: string; admissionNo: string; leftOn: string; reason: string; kind: LeavingKind; transferTo: string | null; eraseAfter: string; due: boolean }
export interface YearView { years: YearRow[]; runs: PromotionRunRow[]; leavers: LeaverRow[]; retentionMonths: number }

// ── Background jobs (the console's Health page) ───────────────────────────────

export interface JobRow { id: string; schoolId: string | null; schoolName: string | null; kind: string; status: 'queued' | 'running' | 'done' | 'failed'; attempts: number; runAt: string; lastError: string | null; result: string | null; finishedAt: string | null }
