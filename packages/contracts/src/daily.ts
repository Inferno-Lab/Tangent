import { z } from 'zod';
import { GradeNo } from './grades.js';
import { ListItem } from './lists.js';
import type { KeptFile } from './campus.js';

/**
 * The daily report (docs/preschool-plan.md §7.1): what a young child ate, how they slept, how they felt. What is asked is the
 * school's own list; a teacher fills it for the whole class in a few taps and it goes to families at home time.
 */
export const DAILY_KINDS = ['choice', 'number', 'time', 'tick', 'text'] as const;
export const DailyItem = z.object({ key: ListItem.shape.key, name: z.string().trim().min(1, 'Name the item').max(60), kind: z.enum(DAILY_KINDS).default('choice'),
  choices: z.array(z.string().trim().min(1).max(40)).max(8).default([]), grades: z.array(GradeNo).max(25).default([]) })
  .refine((i) => i.kind !== 'choice' || i.choices.length > 1, { path: ['choices'], message: 'Give at least two choices' });
export type DailyItem = z.infer<typeof DailyItem>;
export const DailyItems = z.array(DailyItem).max(20).refine((l) => new Set(l.map((i) => i.key)).size === l.length, 'Two items have the same key');
export const DEFAULT_DAILY_ITEMS: DailyItem[] = [
  { key: 'meals', name: 'Food', kind: 'choice', choices: ['Ate everything', 'Ate some', 'Did not eat'], grades: [] },
  { key: 'nap', name: 'Nap', kind: 'choice', choices: ['Slept well', 'Slept a little', 'Did not sleep'], grades: [] },
  { key: 'toilet', name: 'Times at the toilet', kind: 'number', choices: [], grades: [] },
  { key: 'mood', name: 'Mood', kind: 'choice', choices: ['Happy', 'Calm', 'Tired', 'Upset'], grades: [] },
  { key: 'activity', name: 'What we did', kind: 'text', choices: [], grades: [] },
];
export const dailyItemsFor = (items: readonly DailyItem[], grade: number): DailyItem[] => items.filter((i) => !i.grades.length || i.grades.includes(grade));

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a day');
export const DailyPut = z.object({ classId: z.string().min(1).max(60), date: Day,
  rows: z.array(z.object({ studentId: z.string().min(1).max(60), values: z.record(z.string().max(32), z.string().trim().max(300)).default({}), note: z.string().trim().max(500).optional(), fileIds: z.array(z.string().max(60)).max(5).optional() })).min(1).max(200) });
export type DailyPut = z.input<typeof DailyPut>;
export const DailyRef = z.object({ classId: z.string().min(1).max(60), date: Day });
export type DailyRef = z.infer<typeof DailyRef>;

export interface DailyChild { studentId: string; name: string; rollNo: string; present: boolean | null; values: Record<string, string>; note: string; files: KeptFile[];
  /** Allergies and the like, where the school keeps them and this person may see them. */
  alerts: string[]; sentAt: string | null }
export interface DailyPage { classId: string; className: string; date: string; items: { key: string; name: string; kind: DailyItem['kind']; choices: { value: string; label: string }[] }[]; students: DailyChild[];
  /** Goes out by itself at this time, or when somebody sends it (null). */
  sendAt: string | null }
export interface FamilyDaily { days: { date: string; sentAt: string; by: string; items: { name: string; value: string }[]; note: string; files: KeptFile[] }[] }
