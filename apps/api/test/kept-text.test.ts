import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Text is worked out for who reads it. What goes into the database is kept in English (`keep`) and read back by `said`, `feeTitle`
// or `approvalText`; a message's value that depends on the language is a function, worked out for each person it goes to.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? walk(path.join(d, f.name)) : f.name.endsWith('.ts') && !f.name.endsWith('.test.ts') ? [path.join(d, f.name)] : []));
const files = ['apps/api/src', 'packages/db/src', 'packages/integrations/src', 'packages/nest-kit/src'].flatMap((d) => walk(path.join(root, d)));
const WORDS = /\b(tx|itemName|listLabel|ownText|statusWord|feeTitle|said)\(/;
const DATED = /\b(fmtDate|leaveWhen)\((?:[^()]|\([^()]*\))*\)/g;

/** Where the bracket opened just before `i` closes. */
function close(s: string, i: number): number {
  let depth = 1, quote = '';
  for (; i < s.length && depth; i++) {
    const c = s[i]!;
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; } else if (`'"\``.includes(c)) quote = c;
    else if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth--;
  }
  return i;
}
/** The parts of `a, b, c`, not cut inside a bracket or a text. */
function parts(s: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if ('([{'.includes(c)) i = close(s, i + 1) - 1;
    else if (`'"\``.includes(c)) { for (i++; i < s.length && s[i] !== c; i++) if (s[i] === '\\') i++; } else if (c === ',') { out.push(s.slice(from, i)); from = i + 1; }
  }
  return [...out, s.slice(from)].map((x) => x.replace(/\s+/g, ' ').trim());
}
const at = (f: string, s: string, i: number) => `${path.relative(root, f).replace(/\\/g, '/')}:${s.slice(0, i).split('\n').length}`;

function kept(f: string, s: string): string[] {
  return [...s.matchAll(/\.query(?:<[^(]*>)?\(/g)].flatMap((m) => {
    const from = m.index + m[0].length, call = s.slice(from, close(s, from));
    if (!/^\s*[`"']\s*(insert into|update) /.test(call)) return [];
    // A request's dates are read again from its payload (approvalText), so its line may hold them as written.
    const dated = /insert into approvals/.test(call) ? [] : [...call.matchAll(DATED)].filter((d) => !d[0].includes("'en'"));
    const named = [...call.matchAll(/[[,]\s*([a-z]\w*)\s*(?=[,\]])/g)].map((v) => v[1]!).filter((v) => {
      const d = s.lastIndexOf(`const ${v} = `, m.index);
      return d > 0 && m.index - d < 3000 && WORDS.test(s.slice(d, s.indexOf(';\n', d))) && !/throw |=>/.test(s.slice(d, s.indexOf(';\n', d)));
    });
    return WORDS.test(call) || dated.length || named.length ? [`${at(f, s, m.index)}  ${named.join() || (WORDS.exec(call) ?? dated[0])![0]}`] : [];
  });
}
function sent(f: string, s: string): string[] {
  return [...s.matchAll(/\bvars(?: = |: )\{/g)].flatMap((m) => {
    const from = m.index + m[0].length;
    return parts(s.slice(from, close(s, from) - 1)).map((p) => p.slice(p.indexOf(':') + 1).trim())
      .filter((v) => !/^\(\) =>|^async|^\(/.test(v) && (WORDS.test(v) || /\bfmtDate\(/.test(v) || /\.(type|kind|plan|purpose|stage|status)Name\b/.test(v))).map((v) => `${at(f, s, m.index)}  ${v.slice(0, 80)}`);
  });
}
const all = (find: (f: string, s: string) => string[]) => files.flatMap((f) => find(f, readFileSync(f, 'utf8')));

describe('text is worked out for who reads it', () => {
  it('finds the mistake it looks for', () => {
    expect(kept('x.ts', "t.pool.query('insert into a (t) values ($1)', [tx('Late fee: {title}', { title })]);")).toHaveLength(1);
    expect(kept('x.ts', "t.pool.query('update a set t = $1', [fmtDate(day, 'month')]);")).toHaveLength(1);
    expect(kept('x.ts', "t.pool.query('insert into a (t) values ($1)', [keep('lateFee', { month: fmtDate(day, 'month', 'en') })]);")).toEqual([]);
    expect(sent('x.ts', "notify([{ to, vars: { name, type: c.typeName, day: () => fmtDate(d) } }]);")).toHaveLength(1);
  });
  it('is never kept in the language of whoever wrote it', () => expect(all(kept)).toEqual([]));
  it('is never sent in the language of whoever sent it', () => expect(all(sent)).toEqual([]));
});
