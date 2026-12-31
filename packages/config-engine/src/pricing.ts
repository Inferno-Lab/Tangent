import { roundToCurrency, type EntitlementDoc, type SchoolContract } from '@tangent/contracts';
import { PRICE_CURRENCY, activeModules, closeModules, moduleByKey } from './modules.js';

/** A school as its price is worked out: its students, plan, modules on top of it, and contract. */
export interface PricedSchool { id: string; name: string; country: string; plan: string; students_count: number; per: number; plan_name: string; plan_modules: string[]; entitlement: EntitlementDoc; contract: Partial<SchoolContract> }

/** One month of a school, as an invoice would say it, and the same in the price-list currency (null: its contract has no rate). */
export interface PricedMonth { currency: string; lines: { label: string; key: string; amount: number }[]; total: number; base: number | null }

/** What of it a price needs. */
type Priced = Omit<PricedSchool, 'entitlement'> & { entitlement: Pick<EntitlementDoc, 'modules' | 'dates'> };
/** The modules a school pays for on top of its plan on that day: those with a price in the list, or one of its own. */
export function addedModules(s: Pick<Priced, 'plan_modules' | 'entitlement' | 'contract'>, day: string) {
  const inPlan = closeModules(s.plan_modules);
  return activeModules(s.entitlement, day).filter((k) => !inPlan.includes(k)).map((k) => moduleByKey(k)!).filter((m) => m.addOnPerStudentYear > 0 || s.contract?.modules?.[m.key]);
}

/**
 * What a school pays for a month, from what it has on the month's last day: students times the plan's yearly price, plus each
 * module added on top at its add-on price, divided by twelve, in its contract currency. Each price is the school's own where one
 * was agreed (its contract), else the price list's at the contract's rate. Null when it cannot be priced in its currency (another
 * currency with no rate, and a price that was not agreed). Billing, the cockpit and the console's Price card all read it, so they
 * never disagree.
 */
export function priceMonth(s: Priced, lastDay: string): PricedMonth | null {
  const currency = s.contract?.currency || PRICE_CURRENCY;
  const rate = currency === PRICE_CURRENCY ? 1 : s.contract?.rate ?? null;
  const own = s.contract?.modules ?? {};
  const added = addedModules(s, lastDay);
  if (rate === null && (s.contract?.perStudentYear == null || added.some((m) => own[m.key] === undefined))) return null;
  const month = (perYear: number) => roundToCurrency((s.students_count * perYear) / 12, currency);
  const lines = [
    { label: `${s.plan_name} plan, ${s.students_count} students`, key: `plan:${s.plan}`, amount: month(s.contract?.perStudentYear ?? s.per * rate!) },
    ...added.map((m) => ({ label: `${m.name} (added)`, key: `module:${m.key}`, amount: month(own[m.key] ?? m.addOnPerStudentYear * rate!) })),
  ];
  const total = roundToCurrency(lines.reduce((a, l) => a + l.amount, 0), currency);
  return { currency, lines, total, base: rate ? roundToCurrency(total / rate, PRICE_CURRENCY) : null };
}
