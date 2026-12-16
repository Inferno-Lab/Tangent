import { describe, expect, it } from 'vitest';
import { Concessions, FeePlans, billParts, concessionOn, dayInYear } from './fee-plans.js';

const part = (key: string, month: number, share: number, day = 10) => ({ key, name: key.toUpperCase(), month, day, share });

describe('fee plans', () => {
  it('bills in parts that always add up to the fee', () => {
    const plan = FeePlans.parse([{ key: 'three', name: 'Three terms', parts: [part('t1', 9, 33.33), part('t2', 1, 33.33), part('t3', 4, 33.34)] }])[0]!;
    const parts = billParts({ title: 'Tuition', amount: 100.01, dueOn: '2026-09-01' }, plan, '2026-09-01');
    expect(parts.map((p) => p.dueOn)).toEqual(['2026-09-10', '2027-01-10', '2027-04-10']);
    expect(Math.round(parts.reduce((a, p) => a + p.amount, 0) * 100)).toBe(10001);
    expect(FeePlans.safeParse([{ key: 'x', name: 'X', parts: [part('a', 4, 60)] }]).success).toBe(false);
  });
  it('places a day in the school’s own year, at the end of a short month', () => {
    expect(dayInYear('2026-04-01', 2, 31)).toBe('2027-02-28');
    expect(dayInYear('2026-01-15', 1, 10)).toBe('2027-01-10');
  });
  it('takes the largest concession, or all of them, never more than the bill', () => {
    const rules = Concessions.parse([
      { key: 'sib', name: 'Second child', who: 'sibling', amount: 10 }, { key: 'staff', name: 'Staff', who: 'staff', amount: 50 },
      { key: 'free', name: 'Free place', who: 'category', categories: ['free'], amount: 100, heads: ['tuition', 'annual'] }, { key: 'gift', name: 'Award', who: 'chosen', kind: 'fixed', amount: 300 }]);
    const payer = { grade: 5, category: null as string | null, child: 2, staff: true, given: ['gift'] };
    const head = { key: 'tuition', concession: true };
    expect(concessionOn(rules, payer, head, 1000, false)).toEqual({ off: 500, names: ['Staff'] });
    expect(concessionOn(rules, payer, head, 1000, true).off).toBe(900);
    expect(concessionOn(rules, { ...payer, category: 'free' }, head, 1000, true).off).toBe(1000);
    // A head that takes no concessions gives one only to a rule that names it.
    expect(concessionOn(rules, { ...payer, category: 'free' }, { key: 'annual', concession: false }, 1000, true)).toEqual({ off: 1000, names: ['Free place'] });
    expect(concessionOn(rules, { ...payer, child: 1, staff: false, given: [] }, head, 1000, true).off).toBe(0);
  });
});
