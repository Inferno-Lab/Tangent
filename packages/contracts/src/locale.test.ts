import { describe, expect, it } from 'vitest';
import { COUNTRY_DEFAULTS, ZONES, readAmount, readReceiptTax, receiptTax, taxRateOn, fmtDate, fmtMoney, fmtMoneyShort, isCurrency, isLocale, isZone, schoolInstant, schoolMinutes, schoolToday, zoneOffsetMinutes } from './locale.js';

describe('a school’s own clock', () => {
  it('“today” is the school’s day, not the server’s', () => {
    const late = new Date('2026-11-15T20:30:00Z');
    expect(schoolToday(late, 'Asia/Kolkata')).toBe('2026-11-16');
    expect(schoolToday(late, 'America/Los_Angeles')).toBe('2026-11-15');
    expect(schoolMinutes(new Date('2026-11-15T03:30:00Z'), 'Asia/Kolkata')).toBe(9 * 60);
  });
  it('a wall-clock time becomes the right instant, across a daylight-saving change', () => {
    expect(schoolInstant('2026-03-07', '09:00', 'America/New_York').toISOString()).toBe('2026-03-07T14:00:00.000Z');
    expect(schoolInstant('2026-03-08', '09:00', 'America/New_York').toISOString()).toBe('2026-03-08T13:00:00.000Z');
    expect(schoolInstant('2026-11-15', '09:00', 'Asia/Kolkata').toISOString()).toBe('2026-11-15T03:30:00.000Z');
    expect(zoneOffsetMinutes(new Date('2026-07-01T00:00:00Z'), 'Europe/London')).toBe(60);
  });

  it('the offset is right on each side of a switch, asked once or many times (it is kept per quarter hour)', () => {
    for (let i = 0; i < 3; i++) {
      expect(zoneOffsetMinutes(new Date('2026-03-29T00:59:59Z'), 'Europe/London')).toBe(0);
      expect(zoneOffsetMinutes(new Date('2026-03-29T01:00:00Z'), 'Europe/London')).toBe(60);
      expect(schoolToday(new Date('2026-03-29T00:59:59Z'), 'Asia/Kathmandu')).toBe('2026-03-29');
      expect(schoolMinutes(new Date('2026-03-29T00:59:59Z'), 'Asia/Kathmandu')).toBe(6 * 60 + 44);
      expect(zoneOffsetMinutes(new Date('2026-04-04T14:59:59Z'), 'Australia/Lord_Howe')).toBe(660);
      expect(zoneOffsetMinutes(new Date('2026-04-04T15:00:00Z'), 'Australia/Lord_Howe')).toBe(630);
    }
  });
});

describe('a school’s way of writing numbers, money and dates', () => {
  it('money in its currency, grouped its way', () => {
    expect(fmtMoney(150000, 'INR', 'en-IN')).toBe('₹1,50,000');
    expect(fmtMoney(1250, 'USD', 'en-US')).toBe('$1,250');
    expect(fmtMoney(12.5, 'GBP', 'en-GB')).toBe('£12.50');
    expect(fmtMoneyShort(1800000, 'INR', 'en-IN')).toBe('₹18L');
    expect(fmtMoneyShort(1800000, 'USD', 'en-US')).toBe('$1.8M');
  });
  it('a day stays that day wherever it is read; an instant shows at the school’s clock', () => {
    expect(fmtDate('2026-10-14', 'day', 'en-GB')).toBe('14 Oct');
    expect(fmtDate('2026-11-15T03:00:00Z', 'time', 'en-GB', 'Asia/Kolkata')).toBe('8:30');
  });
  it('offers every country’s own time zone in the list, so none starts blank', () => {
    expect(Object.values(COUNTRY_DEFAULTS).map((d) => d.zone).filter((z) => !ZONES.includes(z))).toEqual([]);
  });
  it('checks zones, locales and currencies against the platform', () => {
    expect(isZone('Asia/Dubai')).toBe(true);
    expect(isZone('Mars/Olympus')).toBe(false);
    expect(isLocale('ar-AE')).toBe(true);
    expect(isCurrency('AED')).toBe(true);
    expect(isCurrency('XYZ1')).toBe(false);
  });
});

describe('starter packs', () => {
  it('a new school starts with its country’s and curriculum’s ways, and nothing Indian elsewhere', async () => {
    const { curriculaFor } = await import('./packs.js');
    const { packSettings } = await import('./school-types.js');
    const india = packSettings('IN', 'CBSE');
    expect((india['fees.paymentMethods'] as { key: string }[]).map((m) => m.key)).toContain('upi');
    expect(india['grading.passPct']).toBe(33);
    const uk = packSettings('GB', 'British');
    expect((uk['fees.paymentMethods'] as { key: string }[]).map((m) => m.key)).not.toContain('upi');
    expect((uk['grading.scale'] as { grade: string }[])[0]!.grade).toBe('9');
    expect(uk['calendar.weeklyOff']).toEqual(['sat', 'sun']);
    expect(curriculaFor('IN')[0]!.key).toBe('CBSE');
    expect(curriculaFor('US').some((c) => c.key === 'CBSE')).toBe(false);
    // A country without a pack yet still starts cleanly from the neutral defaults and its curriculum.
    expect(packSettings('KE', 'IB')['grading.passPct']).toBe(50);
  });

  it('keeps a country’s standard fields: one taken out comes back hidden, and its key and kind stay', async () => {
    const { keepStandardFields } = await import('./packs.js');
    const { shownFields } = await import('./fields.js');
    const kept = keepStandardFields({ student: [{ key: 'pen', label: 'Student number', kind: 'number', required: true }, { key: 'bus_pass', label: 'Bus pass', kind: 'text' }] }, 'IN');
    const pen = kept.student!.find((f) => f.key === 'pen')!;
    expect(pen).toMatchObject({ label: 'Student number', kind: 'text', required: true, standard: true, pattern: '^\\d{11}$' });
    expect(kept.student!.find((f) => f.key === 'aadhaar')).toMatchObject({ standard: true, hidden: true });
    expect(kept.student!.find((f) => f.key === 'bus_pass')!.standard).toBeUndefined();
    expect(shownFields(kept.student).map((f) => f.key)).toEqual(['pen', 'bus_pass']);
    // Every country's pack fits a school's 40 fields with room for its own, and no country gets another's.
    for (const c of ['IN', 'GB', 'US', 'AE']) expect(keepStandardFields({}, c).student!.length).toBeLessThanOrEqual(25);
    expect(keepStandardFields({}, 'GB').student!.some((f) => f.key === 'aadhaar')).toBe(false);
    expect(keepStandardFields({ student: [] }, 'KE')).toEqual({ student: [] });
  });
});

describe('tax on a receipt', () => {
  const round = (n: number) => Math.round(n * 100) / 100;
  it('finds GST inside a fee and splits it into its two halves, the last taking the rounding', () => {
    const t = receiptTax({ name: 'GST', number: '27AAAAA0000A1Z5', numberLabel: 'GSTIN', code: '999293', codeLabel: 'SAC', ratePct: 18, inclusive: true, split: [{ name: 'CGST', sharePct: 50 }, { name: 'SGST', sharePct: 50 }] }, 1180, round);
    expect(t.taxable).toBe(1000);
    expect(t.parts).toEqual([{ name: 'CGST', pct: 9, amount: 90 }, { name: 'SGST', pct: 9, amount: 90 }]);
    const odd = receiptTax({ name: 'GST', number: 'x', numberLabel: 'GSTIN', code: '', codeLabel: '', ratePct: 18, inclusive: true, split: [{ name: 'CGST', sharePct: 50 }, { name: 'SGST', sharePct: 50 }] }, 1000.01, round);
    expect(round(odd.taxable + odd.parts[0]!.amount + odd.parts[1]!.amount)).toBe(1000.01);
  });
  it('shows one line under the tax’s own name when the country does not split it, and reads old GST receipts', () => {
    expect(receiptTax({ name: 'VAT', number: 'GB123456789', numberLabel: 'VAT number', code: '', codeLabel: '', ratePct: 20, inclusive: true, split: [] }, 120, round).parts).toEqual([{ name: 'VAT', pct: 20, amount: 20 }]);
    expect(readReceiptTax({ gstin: 'G', sac: '999293', ratePct: 18, taxable: 1000, cgst: 90, sgst: 90 })!.parts.map((p) => p.amount)).toEqual([90, 90]);
  });
});

describe('an amount typed the school’s way', () => {
  it('reads each locale’s separators, keeps what the currency pays in, and refuses what is not an amount', () => {
    expect(readAmount('12,50', 'fr-FR', 'EUR')).toBe(12.5);
    expect(readAmount('1.250,75', 'de-DE', 'EUR')).toBe(1250.75);
    expect(readAmount('1,250.75', 'en-GB', 'GBP')).toBe(1250.75);
    expect(readAmount('£ 12.50', 'en-GB', 'GBP')).toBe(12.5);
    expect(readAmount('1,50,000', 'en-IN', 'INR')).toBe(150000);
    expect(readAmount('12.345', 'en-US', 'KWD')).toBe(12.345);
    expect(readAmount('12.5', 'ja-JP', 'JPY')).toBe(13);
    expect(readAmount('١٢٫٥', 'ar-AE', 'AED')).toBe(12.5);
    for (const bad of ['', 'abc', '-5', '1.2.3']) expect(readAmount(bad, 'en-GB', 'GBP')).toBeNaN();
  });
});

describe('the tax rate on a fee head', () => {
  it('takes a head’s own rate first, then the school’s rate on its taxed heads, else none', () => {
    const v = { 'tax.ratePct': 18, 'tax.heads': ['transport', 'lab'], 'tax.headRates': [{ key: 'a', head: 'lab', ratePct: 5 }, { key: 'b', head: 'canteen', ratePct: 12 }] };
    expect(taxRateOn(v, 'transport')).toBe(18);
    expect(taxRateOn(v, 'lab')).toBe(5);
    expect(taxRateOn(v, 'canteen')).toBe(12);
    expect(taxRateOn(v, 'tuition')).toBe(0);
    expect(taxRateOn({}, 'tuition')).toBe(0);
  });
});
