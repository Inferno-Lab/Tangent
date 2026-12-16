import { z } from 'zod';
import { isLanguage } from './i18n.js';

/**
 * Payroll (module plan §5.10, one-shot plan §6.12): the school's salary heads, the deductions the law asks for as data (rates,
 * ceilings and slabs come from the country's pack and the school can change them, never from code), a monthly run that takes
 * unpaid days off, and the payslip, the bank file and the year's tax form that come out of it.
 */
const key = z.string().regex(/^[A-Za-z0-9+\-_]{1,32}$/, 'Keys use letters, digits, + - and _');
const names = z.record(z.string().refine(isLanguage), z.string().trim().max(40)).optional();
// A head's amount a month, as the service book takes a month's pay.
const money = z.number().min(0).max(10_000_000);

/** A salary head: something paid each month (basic pay, an allowance) or taken off it (a loan being repaid). */
export const PAY_HEAD_KINDS = ['earning', 'deduction'] as const;
export const PayHead = z.object({ key, name: z.string().trim().min(1, 'Name the head').max(40), names, kind: z.enum(PAY_HEAD_KINDS).default('earning') });
export type PayHead = z.infer<typeof PayHead>;

/**
 * How a deduction the law asks for is worked out:
 * - `rate`: a share of the pay it is on, up to a ceiling, and only for pay up to a limit (provident fund, state insurance, social security);
 * - `slab`: a fixed amount by the band the month's pay is in (professional tax);
 * - `bands`: a share of each slice of the month's pay (national insurance, a pension on qualifying pay);
 * - `tax`: income tax on the year's pay after an allowance, in slices, with a cess, spread over twelve months.
 */
export const PAY_RULE_KINDS = ['rate', 'slab', 'bands', 'tax'] as const;
export type PayRuleKind = (typeof PAY_RULE_KINDS)[number];
const Band = z.object({ key: z.string().max(32).optional(), from: money.default(0), rate: z.number().min(0).max(100).default(0), amount: money.default(0) });
export type PayBand = z.infer<typeof Band>;
export const PayRule = z.object({
  key,
  name: z.string().trim().min(1, 'Name the deduction').max(40),
  names,
  kind: z.enum(PAY_RULE_KINDS).default('rate'),
  /** The heads it is worked on; none: every earning. */
  on: z.array(z.string()).max(30).default([]),
  rate: z.number().min(0).max(100).default(0),
  /** What the school pays on top, as a share (rate) or by slice (bands). */
  employerRate: z.number().min(0).max(100).default(0),
  /** The month's pay it stops at (0: none). */
  ceiling: money.default(0),
  /** Only for a month's earnings up to this (0: everyone). */
  onlyUpTo: money.default(0),
  bands: z.array(Band).max(20).default([]),
  employerBands: z.array(Band).max(20).default([]),
  /** Tax: taken off the year's pay before the slices. */
  allowance: money.default(0),
  /** Tax: added on the tax, as a share of it. */
  cess: z.number().min(0).max(100).default(0),
  /** Tax: none when the year's taxable pay is at most this. */
  noTaxUpTo: money.default(0),
  /** Slab: in this month (1 to 12) the top amount is another (a year's last instalment). */
  month: z.number().int().min(0).max(12).default(0),
  monthAmount: money.default(0),
});
export type PayRule = z.infer<typeof PayRule>;
export const PayHeads = z.array(PayHead).max(30).refine((l) => new Set(l.map((h) => h.key)).size === l.length, 'Two heads have the same key');
export const PayRules = z.array(PayRule).max(20).refine((l) => new Set(l.map((r) => r.key)).size === l.length, 'Two deductions have the same key');

/** The days a month's pay is shared over, when an unpaid day is taken off: the month's days, the school's working days, or a fixed 30 or 26. */
export const PAY_DAY_BASES = ['calendar', 'working', '30', '26'] as const;
export type PayDayBasis = (typeof PAY_DAY_BASES)[number];

/** A member of staff's pay: an amount a month for each head, the deductions that are not for them, and where it is paid. */
export const StaffPayPut = z.object({
  amounts: z.record(key, money).default({}),
  skip: z.array(key).max(20).default([]),
  account: z.string().trim().max(40).default(''),
  bankCode: z.string().trim().max(20).default(''),
  bank: z.string().trim().max(60).default(''),
});
export type StaffPayPut = z.infer<typeof StaffPayPut>;
export interface StaffPay extends StaffPayPut { userId: string; name: string; designation: string; gross: number; set: boolean }

/** A line of a payslip: a head or a deduction, and what the school pays on top of it. */
export interface PayLine { key: string; name: string; kind: 'earning' | 'deduction' | 'statutory'; amount: number; employer?: number }
export interface PayWorked { lines: PayLine[]; gross: number; deductions: number; net: number; employer: number }

const round = (n: number) => Math.round(n * 100) / 100;
/** What a slice-by-slice share comes to: each band's rate on the part of `base` from its `from` to the next band's. */
export function sliced(base: number, bands: PayBand[]): number {
  const b = [...bands].sort((x, y) => x.from - y.from);
  return b.reduce((sum, band, i) => {
    const top = b[i + 1]?.from ?? Infinity;
    return sum + (Math.max(0, Math.min(base, top) - band.from) * band.rate) / 100;
  }, 0);
}

/**
 * One person's pay for one month. Earnings are shared over `days.base` and the unpaid days come off them; a head taken off
 * (a loan) stays whole. Each deduction works on what was earned of its heads; income tax on the year's pay at the full
 * monthly rate (a month with unpaid days does not make the year look smaller).
 */
export function workPay(heads: PayHead[], rules: PayRule[], amounts: Record<string, number>, skip: string[], days: { base: number; unpaid: number }, month: number): PayWorked {
  const share = days.base > 0 ? Math.max(0, days.base - days.unpaid) / days.base : 1;
  const lines: PayLine[] = [];
  const earned = new Map<string, number>();
  const full = new Map<string, number>();
  for (const h of heads) {
    const a = amounts[h.key] ?? 0;
    if (!a) continue;
    const amount = round(h.kind === 'earning' ? a * share : a);
    if (h.kind === 'earning') { earned.set(h.key, amount); full.set(h.key, a); }
    lines.push({ key: h.key, name: h.name, kind: h.kind, amount });
  }
  const gross = round([...earned.values()].reduce((a, b) => a + b, 0));
  const on = (r: PayRule, of: Map<string, number>) => (r.on.length ? r.on : [...of.keys()]).reduce((a, k) => a + (of.get(k) ?? 0), 0);
  for (const r of rules) {
    if (skip.includes(r.key)) continue;
    const base = on(r, earned);
    let amount = 0;
    let employer = 0;
    if (r.kind === 'rate') {
      if (r.onlyUpTo && gross > r.onlyUpTo) continue;
      const capped = r.ceiling ? Math.min(base, r.ceiling) : base;
      amount = (capped * r.rate) / 100;
      employer = (capped * r.employerRate) / 100;
    } else if (r.kind === 'slab') {
      const sorted = [...r.bands].sort((x, y) => x.from - y.from);
      const band = sorted.filter((b) => base >= b.from).at(-1);
      amount = band?.amount ?? 0;
      // The year's last instalment is the top band's only (Maharashtra's 300 in February; its lower bands stay as they are).
      if (band && band === sorted.at(-1) && r.month === month && r.monthAmount) amount = r.monthAmount;
    } else if (r.kind === 'bands') {
      amount = sliced(base, r.bands);
      employer = sliced(base, r.employerBands);
    } else {
      // shortcut: the year is the month's full pay times twelve, with no true-up of months already paid; add a year-to-date true-up when pay changes mid-year matter.
      const taxable = Math.max(0, on(r, full) * 12 - r.allowance);
      if (!r.noTaxUpTo || taxable > r.noTaxUpTo) amount = (sliced(taxable, r.bands) * (1 + r.cess / 100)) / 12;
    }
    amount = round(amount);
    employer = round(employer);
    if (amount || employer) lines.push({ key: r.key, name: r.name, kind: 'statutory', amount, ...(employer ? { employer } : {}) });
  }
  const deductions = round(lines.filter((l) => l.kind !== 'earning').reduce((a, l) => a + l.amount, 0));
  const employerTotal = round(lines.reduce((a, l) => a + (l.employer ?? 0), 0));
  return { lines, gross, deductions, net: round(gross - deductions), employer: employerTotal };
}

/** A payroll run: one month's pay for every member of staff whose pay is set. */
export const PAY_RUN_STATUSES = ['draft', 'waiting', 'approved', 'paid'] as const;
export type PayRunStatus = (typeof PAY_RUN_STATUSES)[number];
export interface PayRun {
  id: string; month: string; status: PayRunStatus; people: number; gross: number; deductions: number; net: number; employer: number;
  madeBy: string; approvedBy: string | null; paidOn: string | null; createdAt: string;
}
export interface Payslip {
  id: string; runId: string; month: string; userId: string; name: string; designation: string;
  days: { base: number; unpaid: number; paid: number }; lines: PayLine[]; gross: number; deductions: number; net: number; employer: number;
}
export interface PayRunDetail extends PayRun { slips: Payslip[]; missing: { userId: string; name: string }[]; canDecide: boolean; secondPerson: boolean }
export const PayRunCreate = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Pick a month') });
export type PayRunCreate = z.infer<typeof PayRunCreate>;
