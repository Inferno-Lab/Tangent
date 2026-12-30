import { z } from 'zod';
import { ListItem } from './lists.js';
import type { KeptFile } from './campus.js';

/**
 * Health and safety (docs/preschool-plan.md §7.1, one-shot plan §6.18): what every adult with a child must know, medicine given
 * at school with the family's consent, accidents, and the check-ups the school does through the year.
 */
export const HealthKind = z.object({ key: ListItem.shape.key, name: z.string().trim().min(1, 'Name it').max(60), alert: z.boolean().default(true) });
export type HealthKind = z.infer<typeof HealthKind>;
const keyed = (l: { key: string }[]) => new Set(l.map((x) => x.key)).size === l.length;
export const HealthKinds = z.array(HealthKind).min(1).max(12).refine(keyed, 'Two kinds have the same key');
export const DEFAULT_HEALTH_KINDS: HealthKind[] = [{ key: 'allergy', name: 'Allergy', alert: true }, { key: 'food', name: 'Food they do not eat', alert: true }, { key: 'condition', name: 'Medical condition', alert: true }, { key: 'emergency', name: 'In an emergency', alert: false }];
export const CheckupItem = z.object({ key: ListItem.shape.key, name: z.string().trim().min(1, 'Name the check').max(60), kind: z.enum(['number', 'choice', 'text']).default('number'), unit: z.string().trim().max(12).default(''),
  choices: z.array(z.string().trim().min(1).max(40)).max(8).default([]) }).refine((i) => i.kind !== 'choice' || i.choices.length > 1, { path: ['choices'], message: 'Give at least two choices' });
export type CheckupItem = z.infer<typeof CheckupItem>;
export const CheckupItems = z.array(CheckupItem).max(20).refine(keyed, 'Two checks have the same key');
export const DEFAULT_CHECKUP_ITEMS: CheckupItem[] = [
  { key: 'height', name: 'Height', kind: 'number', unit: 'cm', choices: [] }, { key: 'weight', name: 'Weight', kind: 'number', unit: 'kg', choices: [] },
  { key: 'eyes', name: 'Eyes', kind: 'choice', unit: '', choices: ['Fine', 'See a doctor'] }, { key: 'teeth', name: 'Teeth', kind: 'choice', unit: '', choices: ['Fine', 'See a doctor'] }, { key: 'ears', name: 'Ears', kind: 'choice', unit: '', choices: ['Fine', 'See a doctor'] }];
export const HEALTH_PARTS = ['notes', 'medicine', 'accidents', 'checkups'] as const;

const Id = z.string().min(1, 'Choose the child').max(60);
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a day');
export const HealthNoteInput = z.object({ studentId: Id, kind: z.string().min(1, 'Choose what it is').max(32), text: z.string().trim().min(2, 'Write what it is').max(200), action: z.string().trim().max(500).default('') });
export type HealthNoteInput = z.input<typeof HealthNoteInput>;
export const MedicineInput = z.object({ studentId: Id, name: z.string().trim().min(2, 'Name the medicine').max(120), dose: z.string().trim().min(1, 'How much is given').max(120),
  times: z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Pick a time')).min(1, 'When is it given').max(6), from: Day, to: Day, reason: z.string().trim().max(300).default(''),
  /** The family gave their consent on paper (the office); a family that asks in the app consents by asking. */
  consent: z.boolean().default(false) }).refine((m) => m.to >= m.from, { path: ['to'], message: 'It ends before it starts' });
export type MedicineInput = z.input<typeof MedicineInput>;
export const MedicineAnswer = z.object({ yes: z.boolean(), note: z.string().trim().max(300).default('') }).refine((m) => m.yes || m.note.length > 2, { path: ['note'], message: 'Say why, in a few words.' });
export type MedicineAnswer = z.input<typeof MedicineAnswer>;
export const MedicineGive = z.object({ time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().default(null), note: z.string().trim().max(300).default('') });
export type MedicineGive = z.input<typeof MedicineGive>;
export const AccidentInput = z.object({ studentId: Id, at: z.string().datetime({ offset: true, message: 'Pick the time' }), place: z.string().trim().max(120).default(''), what: z.string().trim().min(3, 'Write what happened').max(1000),
  done: z.string().trim().min(2, 'Write what was done').max(1000), fileIds: z.array(z.string().max(60)).max(5).default([]) });
export type AccidentInput = z.input<typeof AccidentInput>;
export const CheckupPut = z.object({ classId: z.string().min(1, 'Choose a class').max(60), on: Day,
  rows: z.array(z.object({ studentId: Id, values: z.record(z.string().max(32), z.string().trim().max(120)).default({}), note: z.string().trim().max(300).default('') })).min(1).max(200) });
export type CheckupPut = z.input<typeof CheckupPut>;

type Child = { studentId: string; studentName: string; className: string };
export interface HealthNoteRow extends Child { id: string; kind: string; kindName: string; alert: boolean; text: string; action: string; by: string; at: string }
export interface MedicineRow extends Child { id: string; name: string; dose: string; times: string[]; from: string; to: string; reason: string;
  /** asked: the school has not answered; waiting: the family has not consented. */
  status: 'asked' | 'waiting' | 'agreed' | 'declined' | 'stopped'; note: string; askedBy: string;
  today: { time: string; givenAt: string | null; by: string }[]; given: { at: string; time: string; by: string; note: string }[] }
export interface AccidentRow extends Child { id: string; at: string; place: string; what: string; done: string; by: string; files: KeptFile[]; readAt: string | null }
export interface CheckupPage { classId: string; className: string; on: string; items: { key: string; name: string; kind: CheckupItem['kind']; unit: string; choices: { value: string; label: string }[] }[]; days: string[];
  students: { studentId: string; name: string; rollNo: string; values: Record<string, string>; note: string; before: Record<string, string>; beforeOn: string | null }[] }
/** Which classes are due a check-up, by the school's own gap. */
export interface CheckupDue { classId: string; className: string; lastOn: string | null; dueOn: string | null; due: boolean }
export interface FamilyHealth { parts: (typeof HEALTH_PARTS)[number][]; canAsk: boolean; kinds: { key: string; name: string }[]; notes: HealthNoteRow[]; medicine: MedicineRow[]; accidents: AccidentRow[]; checkups: { on: string; items: { name: string; value: string }[]; note: string }[] }
