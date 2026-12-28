import { z } from 'zod';
import { GradeNo } from './grades.js';
import { addDays } from './dates.js';
import { roundToCurrency } from './locale.js';

// How a fee is billed: in one go or in parts over the year (fees.plans), and what is taken off it (fees.concessions). The
// rules are the school's lists; nothing here knows a country.

const Key = z.string().trim().regex(/^[a-z0-9][a-z0-9_-]{0,31}$/);
const Names = z.record(z.string(), z.string().max(80)).optional();

export const FeePlan = z.object({
  key: Key, name: z.string().trim().min(1, 'Name it').max(60), names: Names,
  parts: z.array(z.object({
    key: Key, name: z.string().trim().min(1, 'Name the part').max(40), names: Names,
    month: z.number().int().min(1).max(12), day: z.number().int().min(1).max(31),
    /** The share of the whole fee, in percent. */
    share: z.number().min(0.01).max(100),
  })).min(1, 'Add a part').max(24),
}).refine((p) => Math.abs(p.parts.reduce((a, x) => a + x.share, 0) - 100) < 0.05, { message: 'The parts must add up to 100%', path: ['parts'] });
export type FeePlan = z.infer<typeof FeePlan>;
const once = (l: readonly { key: string }[]) => new Set(l.map((x) => x.key)).size === l.length;
export const FeePlans = z.array(FeePlan).max(20).refine(once, 'Two have the same key');

export const Concession = z.object({
  key: Key, name: z.string().trim().min(1, 'Name it').max(60), names: Names,
  /** Who gets it: a family's later children, a fee category, staff's children, or only those the school picks. */
  who: z.enum(['sibling', 'category', 'staff', 'chosen']),
  fromChild: z.number().int().min(2).max(9).default(2),
  categories: z.array(z.string().max(40)).max(20).default([]),
  grades: z.array(GradeNo).max(20).default([]),
  /** The fee heads it is taken off; none: every head that takes concessions. */
  heads: z.array(z.string().max(40)).max(30).default([]),
  kind: z.enum(['percent', 'fixed']).default('percent'),
  amount: z.number().min(0).max(100_000_000),
}).refine((c) => c.kind === 'fixed' || c.amount <= 100, { message: 'At most 100%', path: ['amount'] });
export type Concession = z.infer<typeof Concession>;
export const Concessions = z.array(Concession).max(40).refine(once, 'Two have the same key');

/** A day of the school year: the first such month and day from the year's start on (a month too short for it: its last day). */
export function dayInYear(startsOn: string, month: number, day: number): string {
  const at = (year: number) => {
    const first = `${year}-${String(month).padStart(2, '0')}-01`;
    const last = addDays(`${addDays(first, 32).slice(0, 7)}-01`, -1);
    return `${first.slice(0, 8)}${String(Math.min(day, Number(last.slice(8)))).padStart(2, '0')}`;
  };
  const year = Number(startsOn.slice(0, 4)), here = at(year);
  return here >= startsOn ? here : at(year + 1);
}

/** The parts a fee is billed in. Each is rounded to the currency and the last takes what rounding left, so they always add up to the fee. */
export function billParts(fee: { title: string; amount: number; dueOn: string }, plan: FeePlan | null | undefined, startsOn: string): { title: string; amount: number; dueOn: string }[] {
  if (!plan) return [fee];
  let left = fee.amount;
  return plan.parts.map((p, i) => {
    const amount = i === plan.parts.length - 1 ? roundToCurrency(left) : roundToCurrency((fee.amount * p.share) / 100);
    left -= amount;
    return { title: `${fee.title} · ${p.name}`, amount, dueOn: dayInYear(startsOn, p.month, p.day) };
  });
}

export interface Payer { grade: number; category: string | null; /** 1 for a family's eldest here, 2 for the next… */ child: number; staff: boolean; given: readonly string[] }

/** What is taken off one bill: the largest concession that fits, or all of them together, never more than the bill. */
export function concessionOn(rules: readonly Concession[], payer: Payer, head: { key: string; concession: boolean }, amount: number, together: boolean): { off: number; names: string[] } {
  const fits = rules.filter((r) => (r.heads.length ? r.heads.includes(head.key) : head.concession) && (!r.grades.length || r.grades.includes(payer.grade))
    && (r.who === 'sibling' ? payer.child >= r.fromChild : r.who === 'category' ? !!payer.category && r.categories.includes(payer.category) : r.who === 'staff' ? payer.staff : payer.given.includes(r.key)))
    .map((r) => ({ name: r.name, off: Math.min(amount, roundToCurrency(r.kind === 'fixed' ? r.amount : (amount * r.amount) / 100)) })).filter((r) => r.off > 0)
    .sort((a, b) => b.off - a.off);
  const used = together ? fits : fits.slice(0, 1);
  return { off: Math.min(amount, roundToCurrency(used.reduce((a, r) => a + r.off, 0))), names: used.map((r) => r.name) };
}

export interface ConcessionRow { key: string; name: string; given: boolean; reason: string }
export const ConcessionPut = z.object({ studentId: z.string().min(1), concession: z.string().min(1).max(32), given: z.boolean(), reason: z.string().trim().max(300).default('') });
export type ConcessionPut = z.infer<typeof ConcessionPut>;
