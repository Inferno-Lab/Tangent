import { PRICE_CURRENCY, activeModules, closeModules, moduleByKey } from '@tangent/config-engine';
import { roundToCurrency, type EntitlementDoc, type SchoolContract } from '@tangent/contracts';

/** A school as its price is worked out: its students, plan, modules on top of it, and contract. */
export interface PricedSchool { id: string; name: string; country: string; plan: string; students_count: number; per: number; plan_name: string; plan_modules: string[]; entitlement: EntitlementDoc; contract: Partial<SchoolContract> }
export const PRICED_SCHOOLS = `select s.id, s.name, s.country, s.plan, s.students_count, s.entitlement, s.contract, p.per_student_year per, p.name plan_name, p.modules plan_modules
  from schools s join plans p on p.key = s.plan where s.deleted_at is null`;

/** One month of a school, as an invoice would say it, and the same in the price-list currency (null: its contract has no rate). */
export interface PricedMonth { currency: string; lines: { label: string; key: string; amount: number }[]; total: number; base: number | null }

/**
 * What a school pays for a month, from what it has on the month's last day: students times the plan's yearly price, plus each
 * module added on top at its add-on price, divided by twelve, in its contract currency (the price list at the contract's rate,
 * or its agreed price per student). Null when it cannot be priced in its currency (another currency with neither a rate nor an
 * agreed price, or add-ons without a rate). Billing and the cockpit both read it, so they never disagree.
 */
export function priceMonth(s: PricedSchool, lastDay: string): PricedMonth | null {
  const currency = s.contract?.currency || PRICE_CURRENCY;
  const rate = currency === PRICE_CURRENCY ? 1 : s.contract?.rate ?? null;
  const inPlan = closeModules(s.plan_modules);
  const added = activeModules(s.entitlement, lastDay).filter((k) => !inPlan.includes(k)).map((k) => moduleByKey(k)!).filter((m) => m.addOnPerStudentYear > 0);
  if (rate === null && (s.contract?.perStudentYear == null || added.length)) return null;
  const month = (perYear: number) => roundToCurrency((s.students_count * perYear) / 12, currency);
  const lines = [
    { label: `${s.plan_name} plan, ${s.students_count} students`, key: `plan:${s.plan}`, amount: month(s.contract?.perStudentYear ?? s.per * rate!) },
    ...added.map((m) => ({ label: `${m.name} (added)`, key: `module:${m.key}`, amount: month(m.addOnPerStudentYear * rate!) })),
  ];
  const total = roundToCurrency(lines.reduce((a, l) => a + l.amount, 0), currency);
  return { currency, lines, total, base: rate ? roundToCurrency(total / rate, PRICE_CURRENCY) : null };
}

/** An amount in a contract's currency, in the price-list currency (null: no rate to do it with). */
export function toBase(amount: number, currency: string, contract: Partial<SchoolContract> | undefined): number | null {
  if (currency === PRICE_CURRENCY) return amount;
  return contract?.currency === currency && contract.rate ? roundToCurrency(amount / contract.rate, PRICE_CURRENCY) : null;
}

/** Whether the school is in its trial on that day (it pays nothing). */
export const inTrial = (s: { entitlement: EntitlementDoc }, day: string) => !!s.entitlement.trialUntil && s.entitlement.trialUntil >= day;

/** The last day of a month like 2026-10. */
export const lastDayOf = (period: string) => { const [y, m] = period.split('-').map(Number) as [number, number]; return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };

/** An invoice is due fifteen days after its month ends. */
export const dueFor = (period: string) => { const [y, m] = period.split('-').map(Number) as [number, number]; return new Date(Date.UTC(y, m, 15)).toISOString().slice(0, 10); };
