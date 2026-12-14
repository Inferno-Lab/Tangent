import { z } from 'zod';
import { isLanguage } from './i18n.js';
import { itemName, ListItem } from './lists.js';

/**
 * The school's own admission stages between an enquiry and enrolment (§4.2): any number, any names. Each says what it
 * needs: a day (a test, an interview, a visit), a score, documents to collect, and whether the family is told on reaching
 * it. "enquiry" is where every child starts, "enrolled" and "declined" where they end; those three are not the school's.
 */
export const FIXED_STAGES = ['enquiry', 'enrolled', 'declined'] as const;

export const AdmissionStage = z.object({
  key: z.string().regex(/^[a-z0-9_-]{1,24}$/, 'Use letters, numbers and dashes').refine((k) => !(FIXED_STAGES as readonly string[]).includes(k), 'That name is kept for the start and the end'),
  name: z.string().trim().min(1, 'Name the stage').max(40),
  names: z.record(z.string().refine(isLanguage), z.string().trim().max(40)).optional(),
  hint: z.string().trim().max(80).default(''),
  /** The stage happens on a day (a test, an interview, a visit): moving into it asks for the day. */
  needsDate: z.boolean().default(false),
  /** A score or result is written down at this stage (a test mark, an interview grade). */
  scored: z.boolean().default(false),
  /** Documents to collect at this stage; each is ticked when received. */
  documents: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  /** The family hears about it (an offer, an interview invitation). */
  tellFamily: z.boolean().default(false),
  /** Reaching it gives the child a seat (an offer): it counts against the grade's seats, and starts the time to accept. */
  takesSeat: z.boolean().default(false),
});
export type AdmissionStage = z.infer<typeof AdmissionStage>;

/** The stages every school used before stages were its own; a saved list of their keys reads as these. */
export const DEFAULT_ADMISSION_STAGES: AdmissionStage[] = [
  { key: 'applied', name: 'Applied', hint: 'Form received', needsDate: false, scored: false, documents: [], tellFamily: false, takesSeat: false },
  { key: 'test', name: 'Entrance test', hint: 'Entrance test booked', needsDate: true, scored: true, documents: [], tellFamily: false, takesSeat: false },
  { key: 'offer', name: 'Offer', hint: 'Seat offered; the family is told', needsDate: false, scored: false, documents: [], tellFamily: true, takesSeat: true },
];

export const AdmissionStages = z.preprocess(
  // A list saved before stages took seats reads its "offer" stage as the one that does.
  (v) => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? DEFAULT_ADMISSION_STAGES.find((d) => d.key === x) ?? { key: x, name: x }
    : x && typeof x === 'object' && (x as { key?: string }).key === 'offer' && (x as { takesSeat?: boolean }).takesSeat === undefined ? { ...x, takesSeat: true } : x)) : v),
  z.array(AdmissionStage).max(10, 'At most ten stages')
    .refine((l) => new Set(l.map((s) => s.key)).size === l.length, 'Each stage needs its own name'),
);

/**
 * The grades a school teaches, from its classes, each named the school's way: "8 A" and "8 B" make grade 8 named "8";
 * "Nursery Rose" makes grade -1 named "Nursery". A name that is only a number reads "Grade 8" where it is shown.
 */
export function gradeChoices(classes: { grade: number; name: string; section: string }[]): { value: number; name: string }[] {
  const seen = new Map<number, string>();
  for (const c of classes) if (!seen.has(c.grade)) seen.set(c.grade, c.section && c.name.endsWith(c.section) ? c.name.slice(0, -c.section.length).trim() : c.name);
  return [...seen].sort((a, b) => a[0] - b[0]).map(([value, name]) => ({ value, name }));
}

/** A stage's name in a language, else the school's own wording. */
export function stageName(stages: AdmissionStage[], key: string, lang?: string): string {
  const s = stages.find((x) => x.key === key);
  return (s && itemName(s, lang)) || key;
}

const Grades = z.array(z.number().int().min(-5).max(20)).min(1, 'Choose its grades').max(26);

/** The age a grade asks for on the cut-off day. Over a range of grades it steps up a year a grade (Class 1 at 6, Class 2 at 7). */
export const AgeRule = z.object({
  key: ListItem.shape.key,
  grades: Grades,
  minYears: z.number().min(0).max(25),
  /** 0: no upper age. */
  maxYears: z.number().min(0).max(30).default(0),
});
export type AgeRule = z.infer<typeof AgeRule>;

/** How many children a grade takes this admission year. */
export const SeatRule = z.object({ key: ListItem.shape.key, grades: Grades, seats: z.number().int().min(0).max(5000) });
export type SeatRule = z.infer<typeof SeatRule>;

/** A category with seats kept for it (a share of each grade's seats); `refLabel` asks for a reference, like a portal's allotment number. */
export const AdmissionCategory = ListItem.pick({ key: true, name: true, names: true }).extend({
  share: z.number().min(0).max(100),
  refLabel: z.string().trim().max(40).default(''),
});
export type AdmissionCategory = z.infer<typeof AdmissionCategory>;

/** A point an application earns (a sibling in the school, living near it); of one group, a child gets one (the nearest distance). */
export const PointRule = ListItem.pick({ key: true, name: true, names: true }).extend({
  points: z.number().int().min(0).max(1000),
  group: z.string().trim().max(30).default(''),
});
export type PointRule = z.infer<typeof PointRule>;

export const MONTH_DAY = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Whole months old on a day. */
export function monthsOld(dob: string, on: string): number {
  const [y1, m1, d1] = dob.split('-').map(Number) as [number, number, number];
  const [y2, m2, d2] = on.split('-').map(Number) as [number, number, number];
  return (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
}

/** The ages a grade asks for, in years, from the first rule that has it; null when no rule does. */
export function ageFor(rules: readonly AgeRule[], grade: number): { min: number; max: number } | null {
  const r = rules.find((x) => x.grades.includes(grade));
  if (!r) return null;
  const up = grade - Math.min(...r.grades);
  return { min: r.minYears + up, max: r.maxYears ? r.maxYears + up : 0 };
}

/**
 * Why a child's age does not fit the grade, or null when it does (or no rule or no birthday says). The age is counted on the
 * cut-off day (month and day) in the year the admission year starts; `max` is the age a child must still be under.
 */
export function ageIssue(rules: readonly AgeRule[], cutoff: string, yearStarts: string, grade: number, dob: string | null): { min: number; max: number; on: string; months: number } | null {
  const a = ageFor(rules, grade);
  if (!a || !dob || !MONTH_DAY.test(cutoff)) return null;
  const on = `${yearStarts.slice(0, 4)}-${cutoff}`;
  const months = monthsOld(dob, on);
  return months < Math.round(a.min * 12) || (a.max > 0 && months >= Math.round(a.max * 12)) ? { ...a, on, months } : null;
}

/**
 * A grade's seats split into the share each category keeps and the open seats (key ''). `taken` counts offers and enrolments by
 * category; a category's child past its kept seats takes an open one, and a category the school has since removed counts as open.
 */
export function seatPools(seats: number, categories: readonly AdmissionCategory[], taken: Readonly<Record<string, number>>) {
  const kept = categories.map((c) => ({ category: c.key, seats: Math.floor((seats * c.share) / 100), taken: taken[c.key] ?? 0 }));
  const openSeats = seats - kept.reduce((a, k) => a + k.seats, 0);
  const others = Object.entries(taken).filter(([k]) => !categories.some((c) => c.key === k)).reduce((a, [, n]) => a + n, 0);
  const openTaken = others + kept.reduce((a, k) => a + Math.max(0, k.taken - k.seats), 0);
  const pools = [{ category: '', seats: openSeats, taken: openTaken }, ...kept.map((k) => ({ ...k, taken: Math.min(k.taken, k.seats) }))];
  const left = (category: string): boolean => { const k = kept.find((x) => x.category === category); return (!!k && k.taken < k.seats) || openTaken < openSeats; };
  return { pools, left };
}

/**
 * Where each application in a ranked list stands: an offer already holds its seat; the rest, in order, take a seat kept for
 * their category, else an open one, while any is left; the others wait, numbered in the same order.
 */
export function seatPlaces(pools: readonly { category: string; seats: number | null; taken: number }[], rows: readonly { category: string; holds: boolean }[]):
  { place: 'held' | 'seat' | 'wait'; waitNo: number | null }[] {
  const left = new Map(pools.map((p) => [p.category, Math.max(0, (p.seats ?? 0) - p.taken)]));
  let waiting = 0;
  return rows.map((r) => {
    if (r.holds) return { place: 'held', waitNo: null };
    const pool = r.category && (left.get(r.category) ?? 0) > 0 ? r.category : (left.get('') ?? 0) > 0 ? '' : null;
    if (pool === null) return { place: 'wait', waitNo: ++waiting };
    left.set(pool, left.get(pool)! - 1);
    return { place: 'seat', waitNo: null };
  });
}
