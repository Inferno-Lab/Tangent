import { z } from 'zod';
import { localizedLabels } from './i18n.js';

/**
 * The founders' cockpit (docs/console-vault-and-cockpit-plan.md, Part B): money coming in, money owed, what each school costs,
 * how each school uses Tangent, the weekly summary and the sales tracker. Every total is in Tangent's price-list currency
 * (`currency`), converted at each contract's own rate; a school billed in another currency without a rate is listed apart,
 * never guessed.
 */
export interface Split { key: string; label: string; amount: number; schools: number }

export interface RevenueView {
  currency: string;
  /** What live, paying schools pay a month today, and a year. */
  mrr: number;
  arr: number;
  paying: number;
  /** Paying schools whose money cannot be put in the price-list currency (no rate in their contract). */
  apart: { schoolId: string; name: string; currency: string; amount: number }[];
  /** The last invoiced month against the one before it, by cause. */
  change: { period: string; previous: string; added: number; modules: number; grew: number; shrank: number; left: number; net: number;
    /** The schools behind each cause, largest first. */
    who: { added: string[]; modules: string[]; grew: string[]; shrank: string[]; left: string[] } } | null;
  /** What was invoiced each month, the last twelve invoiced months, oldest first. */
  history: { period: string; amount: number }[];
  /** Schools that went live this calendar month. */
  liveThisMonth: number;
  /** Paying schools whose contract ends in the next three months, and the renewal deal if one is open. */
  ending: { schoolId: string; name: string; endsOn: string; amount: number; dealId: string | null; nextOn: string | null }[];
  /** What schools invoiced a year earlier pay now, against then (percent), or null without a year of invoices. */
  kept: number | null;
  byPlan: Split[];
  byModule: Split[];
  byCountry: Split[];
  byCurrency: { currency: string; amount: number; schools: number }[];
  top: { schoolId: string; name: string; amount: number; students: number }[];
  trials: { schoolId: string; name: string; until: string; wouldPay: number }[];
  /** Each month: as contracts stand (trials converting, contracts ending), and the schools going live or ending in it. */
  forecast: { month: string; steady: number; withTrials: number; live: string[]; ending: string[] }[];
}

export interface OwedRow {
  invoiceId: string;
  schoolId: string;
  schoolName: string;
  period: string;
  currency: string;
  amount: number;
  paid: number;
  left: number;
  dueOn: string;
  /** Days past the due date (0 or less: not due yet). */
  late: number;
  dispute: string | null;
  reminders: { stage: string; at: string }[];
  payments: { amount: number; paidOn: string; reference: string }[];
}
export interface OwedView {
  rows: OwedRow[];
  /** Payments received in the last seven days, the latest first. */
  paidWeek: { invoiceId: string; schoolId: string; name: string; currency: string; amount: number; paidOn: string; reference: string }[];
  buckets: { currency: string; notDue: number; upTo30: number; upTo60: number; over60: number; total: number }[];
  /** Paid more than they were invoiced: to refund or carry. */
  credits: { schoolId: string; name: string; currency: string; amount: number }[];
}

export const CostSettings = z.object({
  /** A month's budget for everything below, in the price-list currency; null: no budget. */
  budget: z.number().min(0).max(1_000_000_000).nullable().default(null),
  storagePerGb: z.number().min(0).max(1_000_000).default(0),
  databasePerGb: z.number().min(0).max(1_000_000).default(0),
  /** What Tangent pays for all schools together each month (hosting, monitoring…). */
  platform: z.array(z.object({ label: z.string().trim().min(1, 'Name the cost').max(60), amount: z.number().min(0).max(1_000_000_000) })).max(30).default([]),
});
export type CostSettings = z.infer<typeof CostSettings>;

export interface CostRow {
  schoolId: string;
  name: string;
  messages: number;
  messageCount: number;
  storageBytes: number;
  databaseBytes: number;
  storage: number;
  database: number;
  total: number;
  revenue: number;
  margin: number;
}
export interface CostsView {
  month: string;
  currency: string;
  rows: CostRow[];
  /** Schools whose sizes could not be read just now. */
  unread: string[];
  platform: { label: string; amount: number }[];
  total: number;
  revenue: number;
  settings: CostSettings;
}

export type SchoolHealthState = 'good' | 'watch' | 'risk' | 'settling' | 'paused' | 'unreadable';
export interface SchoolHealthRow {
  schoolId: string;
  name: string;
  slug: string;
  state: SchoolHealthState;
  score: number | null;
  /** Each part of the score in words, worst first. */
  reasons: string[];
  /** What to do about it. */
  todo: string[];
  signals: {
    staffActive: number; staffTotal: number; familiesActive: number; familiesTotal: number; familiesOnApp: boolean;
    markedDays: number; schoolDays: number; openRequests: number; overdueInvoices: number; health: string; incidents: number;
  };
}

export interface WeeklySummary {
  at: string;
  currency: string;
  mrr: number;
  /** Recurring revenue at the last summary, or null for the first. */
  mrrBefore: number | null;
  paidThisWeek: { currency: string; amount: number }[];
  owed: { currency: string; amount: number }[];
  schools: { added: string[]; wentLive: string[]; paused: string[]; left: string[] };
  lowest: { name: string; score: number | null; reason: string }[];
  incidents: number;
  errors: number;
  /** Live schools whose last backup is more than two days old. */
  missedBackups: number;
  failedDrills: number;
  approvals: number;
  requests: number;
  renewals: { name: string; endsOn: string }[];
  vaultDue: number;
}

export const DEAL_STAGES = ['contact', 'demo', 'proposal', 'agreed', 'lost'] as const;
export type DealStage = (typeof DEAL_STAGES)[number];
export const DEAL_STAGE_LABELS: Record<DealStage, string> = localizedLabels({ contact: 'First contact', demo: 'Demo', proposal: 'Proposal', agreed: 'Agreed', lost: 'Lost' });

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const DealInput = z.object({
  schoolName: z.string().trim().min(2, 'Enter the school’s name').max(120),
  contactName: z.string().trim().max(80).default(''),
  contactEmail: z.string().trim().max(160).refine((v) => !v || /^\S+@\S+\.\S+$/.test(v), 'Enter a valid email').default(''),
  contactPhone: z.string().trim().max(24).default(''),
  country: z.string().trim().max(2).default(''),
  source: z.string().trim().max(60).default(''),
  students: z.number().int().min(0).max(100_000).default(0),
  stage: z.enum(DEAL_STAGES).default('contact'),
  nextStep: z.string().trim().max(200).default(''),
  nextOn: z.string().regex(DAY, 'Pick a day').nullable().default(null),
  plan: z.string().trim().max(40).default(''),
  modules: z.array(z.string().max(40)).max(60).default([]),
  discountPct: z.number().min(0).max(100).default(0),
  notes: z.string().max(5000).default(''),
  lostReason: z.string().trim().max(300).default(''),
  /** A renewal: the school whose contract it renews (its own name is not taken for a second school). Set when the deal is added. */
  renews: z.string().max(40).nullable().default(null),
  /** Saved even when it looks like a school already on the list. */
  force: z.boolean().default(false),
}).refine((d) => d.stage !== 'lost' || d.lostReason.length >= 3, { path: ['lostReason'], message: 'Say why it was lost' });
export type DealInput = z.input<typeof DealInput>;

export interface DealRow extends Omit<z.output<typeof DealInput>, 'force'> {
  id: string;
  draftId: string | null;
  schoolId: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  /** The proposal from the price list: a year, and a month, in the price-list currency. */
  yearly: number;
  monthly: number;
}

export interface RenewalRow {
  schoolId: string;
  name: string;
  endsOn: string | null;
  noticeDays: number;
  /** The last day to give notice. */
  noticeBy: string | null;
  daysLeft: number | null;
  state: 'none' | 'ok' | 'soon' | 'notice' | 'ended';
  monthly: number;
  currency: string;
}

/** An invoice payment as it is recorded: the amount (all that is left when not given), the day and its reference. */
export const InvoicePayment = z.object({
  amount: z.number().positive('Enter the amount paid').max(1_000_000_000).nullable().default(null),
  paidOn: z.string().regex(DAY, 'Pick the day it was paid'),
  reference: z.string().trim().min(2, 'Enter the payment reference').max(80),
});
export type InvoicePayment = z.input<typeof InvoicePayment>;
export const InvoiceNote = z.object({ note: z.string().trim().min(5, 'Say why, in a few words').max(300) });
