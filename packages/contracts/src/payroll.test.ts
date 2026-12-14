import { describe, expect, it } from 'vitest';
import { COUNTRY_PACKS, PACK_ROWS, packRows } from './packs.js';
import { PayHeads, PayRules, sliced, workPay, type PayHead, type PayRule } from './payroll.js';

const pack = (c: string) => ({ heads: PayHeads.parse(COUNTRY_PACKS[c]!['payroll.heads']), rules: PayRules.parse(COUNTRY_PACKS[c]!['payroll.rules']) });
const line = (w: ReturnType<typeof workPay>, key: string) => w.lines.find((l) => l.key === key);
const full = { base: 30, unpaid: 0 };

describe('payroll', () => {
  it('works out India’s EPF on capped basic and DA, ESI only on low pay, and TDS under the new regime', () => {
    const { heads, rules } = pack('IN');
    const w = workPay(heads, rules, { basic: 30000, da: 5000, hra: 12000 }, [], full, 6);
    expect(w.gross).toBe(47000);
    expect(line(w, 'epf')).toMatchObject({ amount: 1800, employer: 1800 });
    expect(line(w, 'esi')).toBeUndefined();
    expect(line(w, 'tds')).toBeUndefined(); // ₹4.89 lakh taxable: under ₹12 lakh, no tax
    expect(w.net).toBe(45200);
    // ₹1.5 lakh a month: ₹17.25 lakh taxable after ₹75,000; 20k + 40k + 60k + 25k = 1.45 lakh, plus 4% cess, a twelfth a month.
    expect(line(workPay(heads, rules, { basic: 120000, hra: 30000 }, [], full, 6), 'tds')!.amount).toBe(12566.67);
    const low = workPay(heads, rules, { basic: 15000, hra: 3000 }, [], full, 6);
    expect(line(low, 'esi')).toMatchObject({ amount: 135, employer: 585 });
  });

  it('takes unpaid days off what is earned, never off a deduction head, and lets a person be left out of a deduction', () => {
    const { heads, rules } = pack('IN');
    const w = workPay(heads, rules, { basic: 20000, advance: 1000 }, ['epf'], { base: 30, unpaid: 3 }, 6);
    expect(w.gross).toBe(18000);
    expect(line(w, 'advance')!.amount).toBe(1000);
    expect(line(w, 'epf')).toBeUndefined();
    expect(line(w, 'esi')).toMatchObject({ amount: 135 });
    expect(w.net).toBe(18000 - 1000 - 135);
  });

  it('takes a state’s professional tax by slab, with its last instalment in February', () => {
    const { heads } = pack('IN');
    const mh = PayRules.parse(PACK_ROWS.IN!['payroll.rules']!.filter((r) => r.key === 'pt_mh'));
    expect(line(workPay(heads, mh, { basic: 9000 }, [], full, 6), 'pt_mh')!.amount).toBe(175);
    expect(line(workPay(heads, mh, { basic: 9000 }, [], full, 2), 'pt_mh')!.amount).toBe(175);
    expect(line(workPay(heads, mh, { basic: 40000 }, [], full, 6), 'pt_mh')!.amount).toBe(200);
    expect(line(workPay(heads, mh, { basic: 40000 }, [], full, 2), 'pt_mh')!.amount).toBe(300);
    expect(line(workPay(heads, mh, { basic: 7000 }, [], full, 2), 'pt_mh')).toBeUndefined();
  });

  it('works out the UK’s PAYE, National Insurance and a workplace pension', () => {
    const { heads, rules } = pack('GB');
    const w = workPay(heads, rules, { salary: 3000 }, [], full, 6);
    expect(line(w, 'paye')!.amount).toBe(390.5);
    expect(line(w, 'ni')).toMatchObject({ amount: 156.16, employer: 387.45 });
    expect(line(w, 'pension')).toMatchObject({ amount: 124, employer: 74.4 });
  });

  it('works out US federal withholding, Social Security to its wage base and Medicare', () => {
    const { heads, rules } = pack('US');
    const w = workPay(heads, rules, { base: 5000 }, [], full, 6);
    expect(line(w, 'federal')!.amount).toBe(418.33);
    expect(line(w, 'ss')).toMatchObject({ amount: 310, employer: 310 });
    expect(line(w, 'medicare')).toMatchObject({ amount: 72.5, employer: 72.5 });
    expect(line(workPay(heads, rules, { base: 20000 }, [], full, 6), 'ss')!.amount).toBe(953.25);
  });

  it('slices pay between bands, in any order they are written', () => {
    expect(sliced(5000, [{ from: 4000, rate: 2, amount: 0 }, { from: 0, rate: 0, amount: 0 }, { from: 1000, rate: 10, amount: 0 }])).toBe(320);
    const heads: PayHead[] = [{ key: 'pay', name: 'Pay', kind: 'earning' }];
    const nothing: PayRule[] = [];
    expect(workPay(heads, nothing, {}, [], full, 1)).toEqual({ lines: [], gross: 0, deductions: 0, net: 0, employer: 0 });
  });

  it('fills every pack’s rules and presets so they parse, with unique keys', () => {
    for (const c of Object.keys(COUNTRY_PACKS)) {
      if (COUNTRY_PACKS[c]!['payroll.rules'] === undefined) continue;
      expect(() => pack(c), c).not.toThrow();
      const presets = PACK_ROWS[c]?.['payroll.rules'] ?? [];
      expect(() => PayRules.parse([...pack(c).rules, ...presets]), c).not.toThrow();
    }
  });

  it('offers a school its country’s own rows and the extras, for a school that had the setting before the pack', () => {
    const keys = packRows('IN', 'payroll.rules').map((r) => r.key);
    expect(keys).toEqual(expect.arrayContaining(['epf', 'esi', 'tds', 'pt_ka', 'pt_mh']));
    expect(packRows('IN', 'payroll.heads').map((r) => r.key)).toContain('hra');
    expect(packRows('GB', 'payroll.rules').map((r) => r.key)).toEqual(['paye', 'ni', 'pension']);
    // A setting that is not a list of keyed rows offers nothing.
    expect(packRows('IN', 'payroll.bankCodeName')).toEqual([]);
    expect(packRows('XX', 'payroll.rules')).toEqual([]);
  });
});
