import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCHOOL_AUDIT_WORDS } from './audit-words.js';
import { rawOf } from './i18n.js';
import { auditDetail } from './settings-meta.js';

const root = join(import.meta.dirname, '../../..');
const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(d, f.name)) : /(?<!\.test)\.ts$/.test(f.name) ? [join(d, f.name)] : []));

describe('the school activity log', () => {
  it('has words for every action the server writes', () => {
    const written = files(join(root, 'apps/api/src')).flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/audit\.record\([^\n]*?action: ([^\n]*?), entity:/g)]
      .flatMap((m) => [...m[1]!.matchAll(/'([a-zA-Z]+(?:\.[a-zA-Z_]+)+)'/g)].map((x) => x[1]!)));
    expect(written.length).toBeGreaterThan(100);
    expect([...new Set(written)].filter((a) => !(a in rawOf(SCHOOL_AUDIT_WORDS)))).toEqual([]);
  });

  it('names each detail, reads dates and settings in words, and leaves out record ids', () => {
    expect(auditDetail({ student: 'stu_01hx5z7k9m', date: '2026-12-08', type: 'casual', keys: 'attendance.rollBy' }))
      .toMatch(/^Date: Dec 8, 2026 · Type: Casual leave · Settings: [A-Z][^.]+$/);
  });
});
