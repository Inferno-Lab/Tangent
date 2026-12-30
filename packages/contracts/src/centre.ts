import { z } from 'zod';
import { ListItem } from './lists.js';
import { MoneyOrZero } from './locale.js';
import type { KeptFile } from './campus.js';

/** The rest of a small centre's day (docs/preschool-plan.md §7.1): daycare hours, the menu, stock, the inspection folder, the committee, follow-ups and branches. */
const Id = z.string().min(1).max(60);
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a day');
const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Pick a time');
const keyed = (l: { key: string }[]) => new Set(l.map((x) => x.key)).size === l.length;

// ── Daycare and extra hours ──────────────────────────────────────────────────
export const DaycarePlan = z.object({ key: ListItem.shape.key, name: z.string().trim().min(1, 'Name the plan').max(60), from: Time, to: Time, by: z.enum(['hour', 'day', 'month']).default('month'), price: MoneyOrZero(), active: z.boolean().optional() })
  .refine((p) => p.to > p.from, { path: ['to'], message: 'It ends before it starts' });
export type DaycarePlan = z.infer<typeof DaycarePlan>;
export const DaycarePlans = z.array(DaycarePlan).max(12).refine(keyed, 'Two plans have the same key');
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export const DaycareBook = z.object({ studentId: Id, plan: z.string().min(1, 'Choose a plan').max(32), from: Day, to: Day.nullable().default(null), days: z.array(z.enum(DAYS)).min(1, 'Choose the days').max(7), note: z.string().trim().max(300).default('') })
  .refine((b) => !b.to || b.to >= b.from, { path: ['to'], message: 'It ends before it starts' });
export type DaycareBook = z.input<typeof DaycareBook>;
export const DaycareMark = z.object({ studentId: Id, date: Day, plan: z.string().max(32).optional(), in: Time.nullable().optional(), out: Time.nullable().optional() });
export type DaycareMark = z.input<typeof DaycareMark>;
export const DaycareBill = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/, 'Pick a month'), dueOn: Day });
export type DaycareBill = z.infer<typeof DaycareBill>;
type Child = { studentId: string; studentName: string; className: string };
export interface DaycareBooking extends Child { id: string; plan: string; planName: string; from: string; to: string | null; days: string[]; note: string; status: 'asked' | 'on' | 'declined' | 'ended' }
export interface DaycareDay extends Child { plan: string; planName: string; from: string; to: string; booked: boolean; in: string | null; out: string | null; lateMinutes: number; lateCharge: number }
export interface DaycareBillLine extends Child { days: number; hours: number; amount: number; late: number; total: number; billed: number }
export interface FamilyDaycare { plans: { key: string; name: string; from: string; to: string; by: DaycarePlan['by']; price: number }[]; canAsk: boolean; bookings: DaycareBooking[]; days: { date: string; in: string | null; out: string | null; lateCharge: number }[] }

// ── The menu ─────────────────────────────────────────────────────────────────
export const MenuPut = z.object({ days: z.array(z.object({ date: Day, meals: z.record(z.string().max(32), z.string().trim().max(200)) })).min(1).max(14) });
export type MenuPut = z.infer<typeof MenuPut>;
export interface MenuWeek { from: string; meals: { key: string; name: string }[]; days: { date: string; open: boolean; meals: Record<string, string> }[];
  /** What children here must not eat, for whoever writes the menu and may see it. */
  avoid: { text: string; children: number }[] }

// ── Stock, kits and uniforms ─────────────────────────────────────────────────
export const StockItemPut = z.object({ name: z.string().trim().min(1, 'Name the item').max(120), kind: z.string().max(32).default(''), unit: z.string().trim().max(20).default(''), price: MoneyOrZero().default(0), lowAt: z.number().int().min(0).max(100_000).default(0), active: z.boolean().default(true) });
export type StockItemPut = z.input<typeof StockItemPut>;
export const StockIn = z.object({ itemId: Id, qty: z.number().int().min(-100_000).max(100_000).refine((n) => n !== 0, 'Enter how many'), note: z.string().trim().max(200).default('') });
export type StockIn = z.input<typeof StockIn>;
export const StockGive = z.object({ itemId: Id, studentIds: z.array(Id).min(1, 'Choose who gets it').max(200), qty: z.number().int().min(1, 'Enter how many').max(100), charge: z.boolean().default(false), dueOn: Day.nullable().default(null), note: z.string().trim().max(200).default('') });
export type StockGive = z.input<typeof StockGive>;
export interface StockItem { id: string; name: string; kind: string; kindName: string; unit: string; price: number; lowAt: number; active: boolean; left: number; given: number; low: boolean }
export interface StockMove { id: string; itemId: string; itemName: string; qty: number; student: string; className: string; charged: number; paid: boolean; note: string; by: string; at: string; back: boolean }

// ── The inspection folder ────────────────────────────────────────────────────
export const CentrePaperType = z.object({ key: ListItem.shape.key, name: z.string().trim().min(1, 'Name the paper').max(80), needed: z.boolean().default(true), remindDays: z.number().int().min(0).max(365).default(60) });
export type CentrePaperType = z.infer<typeof CentrePaperType>;
export const CentrePaperTypes = z.array(CentrePaperType).max(40).refine(keyed, 'Two papers have the same key');
export const DEFAULT_CENTRE_PAPERS: CentrePaperType[] = [
  { key: 'registration', name: 'School registration', needed: true, remindDays: 90 }, { key: 'fire', name: 'Fire safety certificate', needed: true, remindDays: 60 },
  { key: 'building', name: 'Building safety certificate', needed: true, remindDays: 60 }, { key: 'water', name: 'Drinking water test', needed: false, remindDays: 30 }, { key: 'rent', name: 'Rent or ownership papers', needed: false, remindDays: 60 }];
export const CentrePaperPut = z.object({ type: z.string().min(1, 'Choose the paper').max(32), number: z.string().trim().max(80).default(''), issuedOn: Day.nullable().default(null), expiresOn: Day.nullable().default(null), note: z.string().trim().max(300).default(''), fileIds: z.array(z.string().max(60)).max(5).default([]) })
  .refine((p) => !p.issuedOn || !p.expiresOn || p.expiresOn >= p.issuedOn, { path: ['expiresOn'], message: 'It ends before it starts' });
export type CentrePaperPut = z.input<typeof CentrePaperPut>;
export interface CentrePaper { id: string; type: string; typeName: string; number: string; issuedOn: string | null; expiresOn: string | null; note: string; files: KeptFile[]; state: 'ok' | 'soon' | 'over' }
export interface InspectionPage { papers: CentrePaper[]; missing: { key: string; name: string }[];
  ratio: { classId: string; className: string; children: number; teachers: number; helpers: number; needTeachers: number; needHelpers: number }[];
  children: { studentId: string; name: string; className: string; missing: string[] }[]; staff: { id: string; name: string; missing: string[] }[]; checkupsDue: number | null }
export const ConcernInput = z.object({ studentId: Id.nullable().default(null), at: Day, what: z.string().trim().min(3, 'Write what was seen or said').max(4000), done: z.string().trim().max(2000).default('') });
export type ConcernInput = z.input<typeof ConcernInput>;
export const ConcernNote = z.object({ note: z.string().trim().min(2, 'Write what was done').max(2000), close: z.boolean().default(false) });
export type ConcernNote = z.input<typeof ConcernNote>;
export interface ConcernRow { id: string; student: string; className: string; at: string; status: 'open' | 'closed'; by: string; createdAt: string }
export interface ConcernFull extends ConcernRow { what: string; done: string; notes: { at: string; by: string; note: string }[]; seen: { at: string; by: string }[] }

// ── The parent committee ─────────────────────────────────────────────────────
export const COMMITTEE_SIDES = ['parent', 'staff', 'other'] as const;
export const CommitteeMemberPut = z.object({ name: z.string().trim().min(2, 'Write their name').max(120), role: z.string().max(32).default(''), side: z.enum(COMMITTEE_SIDES).default('parent'), woman: z.boolean().default(false), phone: z.string().trim().max(30).default(''), from: Day, to: Day.nullable().default(null) });
export type CommitteeMemberPut = z.input<typeof CommitteeMemberPut>;
export const CommitteeMeetingPut = z.object({ on: Day, at: Time.nullable().default(null), place: z.string().trim().max(120).default(''), agenda: z.string().trim().max(2000).default(''), minutes: z.string().trim().max(8000).default(''), came: z.array(Id).max(60).default([]), fileIds: z.array(z.string().max(60)).max(5).default([]), tell: z.boolean().default(false) });
export type CommitteeMeetingPut = z.input<typeof CommitteeMeetingPut>;
export interface CommitteeMember { id: string; name: string; role: string; roleName: string; side: (typeof COMMITTEE_SIDES)[number]; woman: boolean; phone: string; from: string; to: string | null }
export interface CommitteeMeeting { id: string; on: string; at: string | null; place: string; agenda: string; minutes: string; came: string[]; files: KeptFile[] }
export interface CommitteePage { members: CommitteeMember[]; meetings: CommitteeMeeting[]; dueOn: string | null;
  /** What the school's own rule asks and what the committee is now. */
  mix: { parents: number; staff: number; women: number; needParents: number; needWomen: number } }

// ── Enquiry follow-ups ───────────────────────────────────────────────────────
export const FollowupPut = z.object({ enquiryId: Id, kind: z.string().min(1, 'Choose what is next').max(32), on: Day, at: Time.nullable().default(null), note: z.string().trim().max(300).default(''), assignedTo: z.string().max(60).nullable().default(null) });
export type FollowupPut = z.input<typeof FollowupPut>;
export const FollowupDone = z.object({ outcome: z.string().trim().max(300).default('') });
export type FollowupDone = z.input<typeof FollowupDone>;
export interface FollowupRow { id: string; enquiryId: string; child: string; guardian: string; phone: string; grade: number; stage: string; kind: string; kindName: string; on: string; at: string | null; note: string; assignedTo: string | null; assignedName: string; doneAt: string | null; outcome: string; late: boolean }
export interface FollowupsPage { open: FollowupRow[]; done: FollowupRow[];
  /** Enquiries in progress with nothing planned. */
  waiting: { enquiryId: string; child: string; guardian: string; grade: number; since: string }[]; reasons: { name: string; n: number }[] }

// ── Handing a child over at the gate, in the teacher's app ───────────────────
export interface HandoverClass { classId: string; className: string; needCode: boolean; namedOnly: boolean;
  students: { studentId: string; name: string; rollNo: string; photoFileId: string | null; collected: { name: string; at: string } | null; people: { id: string; name: string; relation: string; photoFileId: string | null; guardian?: true }[] }[] }

// ── Branches ─────────────────────────────────────────────────────────────────
export interface BranchRow { slug: string; name: string; here: boolean;
  /** It has the module on; `shares` says which figures it gives (the others read 0). */
  reachable: boolean; shares: string[]; students: number; present: number | null; marked: number; due: number; overdue: number; collected: number; enquiries: number; staff: number; currency: string }
export interface BranchesPage { group: string; rows: BranchRow[] }
