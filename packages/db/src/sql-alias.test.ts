import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// PostgreSQL reads `…::text day` and `price year` as a syntax error: these words name a column only after `as`. Twice a query
// shipped that way (the library export's `year`, an admission slot's `day`) and failed only when it ran.
const KEYWORDS = 'year|month|day|hour|minute|second|interval|varying|filter|over|within|without';
const BARE = new RegExp(`(\\)|::[a-z]+(\\[\\])?|\\b[a-z_]+\\.[a-z_]+)\\s+(${KEYWORDS})\\b(?!\\s*(\\(|to\\b|from\\b|=))`, 'i');

const root = path.resolve(import.meta.dirname, '../../..');
const DIRS = ['apps/api/src', 'apps/console-api/src', 'packages/db/src', 'packages/integrations/src'];
const files = (d: string): string[] => readdirSync(d).flatMap((f) => {
  const p = path.join(d, f);
  return statSync(p).isDirectory() ? files(p) : /\.ts$/.test(f) && !/\.(test|d)\.ts$/.test(f) ? [p] : [];
});

describe('SQL in the server', () => {
  it('names a column with `as` where its name is a keyword', () => {
    const found: string[] = [];
    for (const f of DIRS.flatMap((d) => files(path.join(root, d)))) {
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        // Only text inside a string reaches the database: SQL here is written in backticks or quotes.
        const sql = line.match(/`[^`]*`?|'[^']*'/g)?.join(' ') ?? '';
        const m = sql.match(BARE);
        // `interval '1 day'` and `extract(day from …)` are SQL, not a column's name.
        if (m && !/interval\s*'[^']*$/i.test(sql.slice(0, m.index! + m[0].length))) found.push(`${path.relative(root, f)}:${i + 1}  ${m[0]}`);
      });
    }
    expect(found, 'write `… as day`: PostgreSQL takes these words as a name only after `as`').toEqual([]);
  });
});
