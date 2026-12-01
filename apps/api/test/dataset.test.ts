import { pathToFileURL, fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The test school is built for the day the tests run, so whatever it shows on one day it must show on every day: CI went red
// on 1 December when the fee register had nothing in the week before (the Fees page's daily bars were empty).
const MON: Record<string, string> = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
const day = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

describe('the test school on any day of the year', () => {
  it('has fees collected in the week before', async () => {
    const { generateSchool } = await import(pathToFileURL(fileURLToPath(new URL('../../../tools/dataset/school.mjs', import.meta.url))).href);
    const empty: string[] = [];
    // Every ninth day lands on each weekday in turn; the year starts in April.
    for (let today = '2026-04-03'; today < '2027-04-01'; today = day(today, 9)) {
      const register = (generateSchool({ today }).files as { name: string; content: string }[]).find((f) => f.name === '16-fee-collection-register.csv')!;
      const week = register.content.split('\n').slice(1).some((l) => {
        const m = /,(\d+)-(\w{3})-(\d{4}),/.exec(l);
        const on = m ? `${m[3]}-${MON[m[2]!]}-${m[1]!.padStart(2, '0')}` : '';
        return on >= day(today, -7) && on < today;
      });
      if (!week) empty.push(today);
    }
    expect(empty).toEqual([]);
  }, 120_000);
});
