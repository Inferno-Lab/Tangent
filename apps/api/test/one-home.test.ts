import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// A rule written twice drifts (roll order and the exam result each did): each rule below has one home, and a second copy fails here.
const root = path.resolve(__dirname, '../../..');
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  return e.isDirectory() ? (['node_modules', 'dist', 'test', 'i18n'].includes(e.name) ? [] : walk(p)) : /\.(ts|tsx|mjs|dart)$/.test(e.name) && !/\.test\./.test(e.name) ? [p] : [];
});
const files = ['apps', 'packages', 'lib'].flatMap((d) => walk(path.join(root, d)));
const copies = (pattern: RegExp, home: string) => files.filter((f) => !f.endsWith(home) && pattern.test(readFileSync(f, 'utf8'))).map((f) => path.relative(root, f));

describe('one home for each rule', () => {
  it('the school’s day of a time in a query: daySql, or {tz} in a report', () => {
    // billing.ts: only for a school with no school year at all, where no fee is due anyway.
    const api = files.filter((f) => f.includes(path.join('apps', 'api', 'src')) && !f.endsWith('billing.ts'));
    expect(api.filter((f) => /_at\)?::date|\bcurrent_date\b|now\(\)::date/.test(readFileSync(f, 'utf8'))).map((f) => path.relative(root, f))).toEqual([]);
  });
  it('which marks count as a day at school: PRESENT_MARKS and presentSql', () => {
    expect(copies(/['"]present['"],\s*['"]late['"],\s*['"]half_day['"]/, path.join('contracts', 'src', 'config.ts'))).toEqual([]);
  });
  it('the attendance percentage: attendancePct', () => {
    // A share of present days made into a percentage by hand, beside the one helper.
    expect(copies(/\b(present|here)\w*\)?\s*\/\s*Number\((a|d)\.(days|n)\)\)\s*\*\s*100/, path.join('contracts', 'src', 'config.ts'))).toEqual([]);
  });
  it('what an invoice is paid and owes: invoice_paid and invoice_owed (migration 0101)', () => {
    // Receipts less refunds summed for one invoice, or billed less waived less paid, written out again.
    expect(copies(/sum\((p\.)?amount - (p\.)?refunded\)[^`]{0,60}invoice_id\s*=\s*(i\.id|\$1)|waived_amount\s*-\s*(coalesce\(|paid)|\bwith paid as\b/, '0101_invoice_dues.sql')).toEqual([]);
  });
  it('a place in a ranked list: rankAmong', () => {
    expect(copies(/filter\(\(\w+\) => \w+ > [\w.!]+\)\.length \+ 1|ranks\.set\(/, path.join('contracts', 'src', 'config.ts'))).toEqual([]);
  });
  it('who a student\'s brothers and sisters are: SIBLINGS_SQL', () => {
    // Children sharing a guardian found by hand, which leaves out those the school linked (sibling_links).
    expect(copies(/join student_guardians b on b\.guardian_id = a\.guardian_id/, path.join('school', 'billing.ts'))).toEqual([]);
  });
});
