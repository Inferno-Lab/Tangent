import { fmtDate, tx } from '@tangent/contracts';
import { catalogue, cataloguedLanguages } from './index.js';

/**
 * Lines Tangent itself writes into a school's database (a fine's title, a note beside a loan): kept in English and read in each
 * reader's language. One an older version kept in the writer's language is known by its translated wording, so it reads right too.
 */
type Wording = { english: string; re: RegExp };
const seen = new Map<string, { version: number; wordings: Wording[] }>();
const languages = () => ['en', ...cataloguedLanguages('text').filter((l) => l !== 'en')];
const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A wording as a pattern: `{name}` is any text, a plural any of its branches with their number. */
function pattern(wording: string): RegExp {
  const plural = /\{(\w+), plural, ((?:[^{}]|\{[^{}]*\})*)\}|\{(\w+)\}/g;
  let out = '', at = 0;
  for (const m of wording.matchAll(plural)) {
    out += literal(wording.slice(at, m.index));
    out += m[3] ? `(?<${m[3]}>.+)` : `(?:${[...new Set([...m[2]!.matchAll(/\{([^{}]*)\}/g)].map((b) => b[1]!))].map((b) => b.split('#').map(literal).join(`(?<${m[1]}>\\d+)`)).join('|')})`;
    at = m.index + m[0].length;
  }
  return new RegExp(`^${out}${literal(wording.slice(at))}$`, 's');
}

function wordingsOf(english: string): Wording[] {
  const { version } = catalogue('text', 'en');
  const had = seen.get(english);
  if (had?.version === version) return had.wordings;
  const wordings = [...new Set(languages().map((l) => (l === 'en' ? english : catalogue('text', l).messages[english])).filter((w) => w !== undefined))].map((w) => ({ english, re: pattern(w) }));
  seen.set(english, { version, wordings });
  return wordings;
}

/** Which of `texts` a kept line is, and the values in it; null for anything else (what a person typed). */
export function findSaid(line: string, texts: readonly string[]): { english: string; params: Record<string, string> } | null {
  for (const t of texts) for (const w of wordingsOf(t)) {
    const m = w.re.exec(line);
    if (m) return { english: t, params: { ...m.groups } };
  }
  return null;
}

/** "નવેમ્બર 2026" or "November 2026" as its first day (2026-11-01), whichever language it was written in; null for another text. */
export function monthSaid(text: string): string | null {
  const year = /\d{4}/.exec(text)?.[0];
  if (!year) return null;
  for (const lang of languages()) for (let m = 1; m <= 12; m++) {
    const day = `${year}-${String(m).padStart(2, '0')}-01`;
    if (fmtDate(day, 'month', lang) === text) return day;
  }
  return null;
}

let plain: { version: number; of: Map<string, string> } | undefined;
/** The English of a whole text of Tangent's in any language. Only for what Tangent alone writes: a school's own word can equal one of ours. */
function englishOf(line: string): string {
  const { version } = catalogue('text', 'en');
  if (plain?.version !== version) {
    const of = new Map<string, string>();
    for (const l of languages()) if (l !== 'en') for (const [en, said] of Object.entries(catalogue('text', l).messages)) if (!en.includes('{') && !of.has(said)) of.set(said, en);
    plain = { version, of };
  }
  return plain.of.get(line) ?? line;
}

/** What an import wrote beside its counts (packages/db/src/import/kinds.ts). */
const IMPORT_LINES = [
  'Due: {h}', 'Paid by {m}', '{n} staff are not invited yet. The school invites them from its Staff page, when it is ready.',
  '{n, plural, one {# student has} other {# students have}} no family phone yet, so their families cannot sign in. Import a class contact list as Family phone numbers, or add the phones.',
  '{over} fees now show more paid than due: check them against the old system before go-live.',
  '{n, plural, one {# student still has} other {# students still have}} no family phone. Their families cannot sign in until one is added.',
] as const;
const importLine = (line: string): string => {
  const f = findSaid(line, IMPORT_LINES);
  return f ? tx(f.english, f.params) : tx(englishOf(line));
};
/** The history of imports, its counts and notes in the reader's language (they are kept as the person who imported read them). */
export const importsSaid = <B extends { totals: { label: string; value: string }[]; notes: string[] }>(batches: B[]): B[] =>
  batches.map((b) => ({ ...b, totals: b.totals.map((x) => ({ ...x, label: importLine(x.label) })), notes: b.notes.map(importLine) }));
