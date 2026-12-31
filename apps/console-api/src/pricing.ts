import { PRICE_CURRENCY } from '@tangent/config-engine';
export { priceMonth, type PricedSchool } from '@tangent/config-engine';
import { roundToCurrency, type EntitlementDoc, type SchoolContract } from '@tangent/contracts';

export const PRICED_SCHOOLS = `select s.id, s.name, s.country, s.plan, s.students_count, s.entitlement, s.contract, p.per_student_year per, p.name plan_name, p.modules plan_modules
  from schools s join plans p on p.key = s.plan where s.deleted_at is null`;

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
