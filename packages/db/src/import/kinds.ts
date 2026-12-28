import type pg from 'pg';
import { createHash } from 'node:crypto';
import { admissionStages, type AttendanceMark, type AttendanceMarkDef, PRESENT_MARKS, usesMark, itemName, classKey, classParts, gradeChoices, gradeName, gradeOfName, PAY_METHODS, ROLE_TEMPLATES, PERIOD_KINDS, PERMISSION_CATALOG, WEEKDAYS, fmtMoney, schoolInstant, schoolToday, schoolZone, phoneProblem, schoolCountry, toE164, listKey, keepStandardFields, tx, type ListItem, type SyllabusState, composeName, feeHeadStem } from '@tangent/contracts';
import { newId } from '../ids.js';
import { savedSetting, seriesFrom } from '../numbers.js';

const STARTING_NAME = new Map(ROLE_TEMPLATES.map((r) => [r.key, r.name]));

type Q = pg.Pool | pg.PoolClient;
export type Row = Record<string, string>;
type Rec = Record<string, unknown>;
/** One table's rows, keyed by `pk`. New rows are added whole; rows that exist change only in `cols` (an empty list leaves them be). */
export interface Write { table: string; pk: string[]; cols: string[]; rows: Rec[] }
type Total = { label: string; value: string };
/** An error in a row: its text, or the column it belongs to and its text. */
type ColErr = string | [string, string];
const at = (column: string, text: string): [string, string] => [column, text];
/** One kind of data: what it looks up first, how it checks a row, and what it writes. */
export interface Impl<L> {
  load(db: Q, rows: Row[], by: { grants?: readonly string[] }): Promise<L>;
  check(r: Row, l: L): { key: string; errors: ColErr[]; exists: boolean };
  writes(rows: Row[], l: L): Write[];
  totals(rows: Row[], l: L): Total[];
  export(db: Q): Promise<Row[]>;
  notes?(db: Q, rows: Row[], l: L): Promise<string[]>;
}

// ── reading what people type ───────────────────────────────────────────────
const lc = (s: string) => s.trim().toLowerCase();
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
// A phone in international form (E.164), a local number taking the school's country; empty when it cannot be one.
const digits = (s: string) => toE164(s ?? '', schoolCountry()) ?? '';
const badPhone = (s: string) => phoneProblem(s, schoolCountry()) ?? '';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** A day as 2026-04-18, from that or from the Indian 18/04/2026, 18-04-2026, 18.04.2026 or 18 Apr 2026. Null when it is not a real day. */
export function isoDay(v: string): string | null {
  const hit = days.get(v);
  if (hit !== undefined) return hit;
  if (days.size > 10_000) days.clear();
  const day = readDay(v);
  days.set(v, day);
  return day;
}
// A file says the same few hundred dates over and over (a year of attendance: 130,000 rows, 150 days), each read several times.
const days = new Map<string, string | null>();
function readDay(v: string): string | null {
  const s = v.trim();
  let y = 0, m = 0, d = 0;
  let x = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (x) [y, m, d] = [Number(x[1]), Number(x[2]), Number(x[3])];
  else if ((x = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s))) [d, m, y] = [Number(x[1]), Number(x[2]), Number(x[3])];
  else if ((x = /^(\d{1,2})[-\s]([A-Za-z]{3})[A-Za-z]*[-\s,]+(\d{4})$/.exec(s))) [d, m, y] = [Number(x[1]), MONTHS.indexOf(x[2]!.toLowerCase()) + 1, Number(x[3])];
  else return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
}
/**
 * A whole amount or count as any school writes it: "18,500", "₹18500", "$1,250", "AED 1.250", "1 250", "18500.00". A
 * separator followed by exactly three digits groups thousands; otherwise it is the decimal point.
 */
export function whole(v: string): number | null {
  const raw = v.replace(/[^\d.,\-]/g, '');
  if (!/\d/.test(raw)) return null;
  const last = Math.max(raw.lastIndexOf('.'), raw.lastIndexOf(','));
  const decimals = last >= 0 && raw.length - last - 1 !== 3 ? raw.slice(last + 1) : '';
  const int = (decimals || last >= 0 && raw.length - last - 1 !== 3 ? raw.slice(0, last) : raw).replace(/[.,]/g, '');
  const n = Number(`${int}${decimals ? `.${decimals}` : ''}`);
  return Number.isInteger(n) ? n : null;
}
/** An amount as any school writes it, with the currency's decimals: "18,500", "$1,250.50", "AED 1.250,75". */
export function money(v: string): number | null {
  const raw = v.replace(/[^\d.,\-]/g, '');
  if (!/\d/.test(raw)) return null;
  const last = Math.max(raw.lastIndexOf('.'), raw.lastIndexOf(','));
  // A last separator followed by three digits groups thousands ("1,250"); any other is the decimal point ("1,250.50", "12,5").
  const decimal = last >= 0 && raw.length - last - 1 !== 3;
  const n = Number(decimal ? `${raw.slice(0, last).replace(/[.,]/g, '')}.${raw.slice(last + 1)}` : raw.replace(/[.,]/g, ''));
  return Number.isFinite(n) && Math.abs(Math.round(n * 1000) - n * 1000) < 1e-6 ? n : null;
}
const yes = (v: string) => /^(y|yes|true|1|current|active)$/i.test(v.trim());
const hhmm = (v: string) => { const x = /^([01]?\d|2[0-3])[:.]([0-5]\d)$/.exec(v.trim()); return x ? `${x[1]!.padStart(2, '0')}:${x[2]}` : null; };
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const dayNum = (v: string) => { const s = lc(v); const n = Number(s); return Number.isInteger(n) && n >= 1 && n <= 7 ? n : DAYS.indexOf(s.slice(0, 3)) + 1 || null; };
// Imports run for one school: its currency, its clock (locale.ts reads the school the request is for).
const amountText = (n: number) => fmtMoney(n);
const ist = (day: string, time = '00:00') => schoolInstant(day, time).toISOString();
const today = () => schoolToday();
const ok = (key: string, errors: ColErr[], exists: boolean) => ({ key, errors, exists });
const kind = <L>(impl: Impl<L>) => impl;

// ── what most kinds look up ────────────────────────────────────────────────
type ClassRow = { id: string; name: string; grade: number; section: string; class_teacher_id: string | null; year_id: string; medium: string | null };
/** The school's own names for its grades, both ways: "Nursery" is -2 and -2 is "Nursery" (or whatever its classes are called). */
type Grades = { no: (v: string) => number | null; name: (g: number | string | null | undefined) => string };
async function gradeNames(db: Q): Promise<Grades> {
  const own = gradeChoices((await db.query<ClassRow>('select grade, name, section from classes order by grade, name')).rows);
  const by = new Map(own.map((g) => [classKey(g.name), g.value]));
  // -2 itself is taken too: files saved before grades were written by name have it.
  return { no: (v) => by.get(classKey(v)) ?? gradeOfName(v) ?? (/^\s*-[1-5]\s*$/.test(v) ? Number(v) : null), name: (g) => (g === null || g === undefined || g === '' ? '' : own.find((x) => x.value === Number(g))?.name ?? gradeName(Number(g))) };
}
async function classMap(db: Q) {
  const { rows } = await db.query<ClassRow>('select id, name, grade, section, class_teacher_id, year_id, medium from classes');
  const map = new Map(rows.map((r) => [classKey(r.name), r]));
  // A grade with one class is that class however its file writes it: “LKG” and “LKG A” are the same children.
  for (const r of rows) if (rows.filter((x) => x.grade === r.grade && x.year_id === r.year_id).length === 1) {
    const base = gradeChoices([r])[0]!.name;
    for (const k of [classKey(base), classKey(`${base} ${r.section}`)]) if (k && !map.has(k)) map.set(k, r);
  }
  return map;
}
/**
 * Students by admission number, and by any number of their own the school's fields mark (`finds`: an ID number, a board roll
 * number), so a file from elsewhere can name them its way. An admission number wins; a number two students share names neither.
 */
async function studentMap(db: Q) {
  const { rows } = await db.query<{ id: string; admission_no: string; class_id: string; custom: Record<string, unknown> | null }>('select id, admission_no, class_id, custom from students');
  const byId = new Map(rows.map((r) => [r.id, { id: r.id, admission_no: r.admission_no, class_id: r.class_id }]));
  const map = new Map(rows.map((r) => [lc(r.admission_no), byId.get(r.id)!]));
  // The country's pack says which of its numbers are a student's own, for a school whose fields were saved before it did.
  const fields = keepStandardFields(await savedSetting(db, 'fields.custom'), schoolCountry());
  const keys = (fields.student ?? []).filter((f) => f.finds).map((f) => f.key);
  const own = new Map<string, string | null>();
  for (const r of rows) for (const k of keys) {
    // A number is written with spaces or dashes in one file and without them in another (1234 5678 9012).
    const raw = lc(String(r.custom?.[k] ?? ''));
    for (const v of new Set([raw, raw.replace(/[\s-]/g, '')])) if (v && !map.has(v)) own.set(v, own.has(v) && own.get(v) !== r.id ? null : r.id);
  }
  for (const [v, id] of own) if (id) map.set(v, byId.get(id)!);
  return map;
}
async function subjectMap(db: Q) {
  const { rows } = await db.query<{ id: string; name: string; color: string; per_week: number }>('select id, name, color, per_week from subjects');
  return new Map(rows.map((r) => [norm(r.name), r]));
}
async function staffMap(db: Q) {
  const { rows } = await db.query<{ id: string; email: string }>("select id, email from users where kind = 'staff' and email is not null");
  return new Map(rows.map((r) => [lc(r.email), r.id]));
}
const needStudent = (m: Map<string, unknown>, adm: string) => (m.has(lc(adm)) ? [] : [tx('No student has admission number {adm}: import students first.', { adm })]);

// ── the kinds ──────────────────────────────────────────────────────────────
type YearRow = { id: string; label: string; starts_on: string; ends_on: string; current: boolean };
/**
 * The year a row is: the one with its label (a dash is a dash, however it was typed: 2026-27, 2026–27) or, failing that, the
 * one with its dates, so a file's year takes over the starter year a new school was given instead of adding a second one.
 */
const dashless = (x: string) => lc(x).replace(/[‐-―]/g, '-');
function sameYear(r: Row, l: Map<string, YearRow>): YearRow | undefined {
  const s = isoDay(r.starts_on!), e = isoDay(r.ends_on!);
  const all = [...l.values()];
  return all.find((y) => dashless(y.label) === dashless(r.label!)) ?? all.find((y) => y.starts_on === s && y.ends_on === e);
}

// Year-end reads `status`, not `current` (its column defaults to 'current'), so an imported past year must not stay 'current'.
const yearStatus = (current: boolean, endsOn: string) => current ? 'current' : endsOn < today() ? 'archived' : 'draft';
const years = kind({
  async load(db) { return new Map((await db.query<YearRow>('select id, label, starts_on::text, ends_on::text, current from academic_years')).rows.map((r) => [lc(r.label), r])); },
  check(r, l) {
    const [s, e] = [isoDay(r.starts_on!), isoDay(r.ends_on!)];
    const errors = !s || !e ? [tx('Write the dates as 2026-04-01 or 01/04/2026.')] : s >= e ? [at('ends_on', tx('The year ends before it starts.'))] : [];
    return ok(lc(r.label!), errors, !!sameYear(r, l));
  },
  writes(rows, l) {
    const anyCurrent = rows.some((r) => yes(r.current!));
    const out: Rec[] = rows.map((r) => {
      const was = sameYear(r, l);
      const current = yes(r.current!) || (!anyCurrent && !!was?.current);
      const ends = isoDay(r.ends_on!)!; // checked by check()
      return { id: was?.id ?? newId('yr'), label: r.label, starts_on: isoDay(r.starts_on!), ends_on: ends, current, status: yearStatus(current, ends) };
    });
    // One year is current: marking one in the file unmarks the rest.
    if (anyCurrent) for (const y of l.values()) if (y.current && !rows.some((r) => sameYear(r, l)?.id === y.id)) out.push({ ...y, current: false, status: yearStatus(false, y.ends_on) });
    return [{ table: 'academic_years', pk: ['id'], cols: ['label', 'starts_on', 'ends_on', 'current', 'status'], rows: out }];
  },
  totals: (rows) => [{ label: tx('Years'), value: String(rows.length) }, { label: tx('Current'), value: rows.find((r) => yes(r.current!))?.label ?? 'unchanged' }],
  async export(db) { return (await db.query<Row>("select id, label, starts_on::text, ends_on::text, case when current then 'yes' else '' end as current from academic_years order by starts_on")).rows; },
});

type TermLookups = { years: Map<string, string>; terms: Map<string, string> };
const terms = kind<TermLookups>({
  async load(db) {
    const y = (await db.query<{ id: string; label: string }>('select id, label from academic_years')).rows;
    const t = (await db.query<{ id: string; year_id: string; name: string }>('select id, year_id, name from terms')).rows;
    return { years: new Map(y.map((r) => [dashless(r.label), r.id])), terms: new Map(t.map((r) => [`${r.year_id}|${lc(r.name)}`, r.id])) };
  },
  check(r, l) {
    const year = l.years.get(dashless(r.year!));
    const [s, e] = [isoDay(r.starts_on!), isoDay(r.ends_on!)];
    const errors = [...(!year ? [at('year', tx('Year “{year}” is not set up: import academic years first.', { year: r.year }))] : []), ...(!s || !e ? [tx('Write the dates as 2026-04-01 or 01/04/2026.')] : s > e ? [at('ends_on', tx('The term ends before it starts.'))] : [])];
    return ok(`${year}|${lc(r.name!)}`, errors, l.terms.has(`${year}|${lc(r.name!)}`));
  },
  writes: (rows, l) => [{ table: 'terms', pk: ['id'], cols: ['starts_on', 'ends_on'], rows: rows.map((r) => {
    const year = l.years.get(dashless(r.year!))!;
    return { id: l.terms.get(`${year}|${lc(r.name!)}`) ?? newId('trm'), year_id: year, name: r.name, starts_on: isoDay(r.starts_on!), ends_on: isoDay(r.ends_on!) };
  }) }],
  totals: (rows) => [{ label: tx('Terms'), value: String(rows.length) }],
  async export(db) { return (await db.query<Row>('select t.id, y.label as year, t.name, t.starts_on::text, t.ends_on::text from terms t join academic_years y on y.id = t.year_id order by t.starts_on')).rows; },
});

// Reporting periods: the same shape as terms, in their own table; one may cross a term's end (a quarter over a break).
const reportingPeriods = kind<TermLookups>({
  async load(db) {
    const y = (await db.query<{ id: string; label: string }>('select id, label from academic_years')).rows;
    const t = (await db.query<{ id: string; year_id: string; name: string }>('select id, year_id, name from reporting_periods')).rows;
    return { years: new Map(y.map((r) => [dashless(r.label), r.id])), terms: new Map(t.map((r) => [`${r.year_id}|${lc(r.name)}`, r.id])) };
  },
  check(r, l) {
    const year = l.years.get(dashless(r.year!));
    const [s, e] = [isoDay(r.starts_on!), isoDay(r.ends_on!)];
    const errors = [...(!year ? [at('year', tx('Year “{year}” is not set up: import academic years first.', { year: r.year }))] : []), ...(!s || !e ? [tx('Write the dates as 2026-04-01 or 01/04/2026.')] : s > e ? [at('ends_on', tx('The period ends before it starts.'))] : [])];
    return ok(`${year}|${lc(r.name!)}`, errors, l.terms.has(`${year}|${lc(r.name!)}`));
  },
  writes: (rows, l) => [{ table: 'reporting_periods', pk: ['id'], cols: ['starts_on', 'ends_on'], rows: rows.map((r) => {
    const year = l.years.get(dashless(r.year!))!;
    return { id: l.terms.get(`${year}|${lc(r.name!)}`) ?? newId('rpd'), year_id: year, name: r.name, starts_on: isoDay(r.starts_on!), ends_on: isoDay(r.ends_on!) };
  }) }],
  totals: (rows) => [{ label: tx('Reporting periods'), value: String(rows.length) }],
  async export(db) { return (await db.query<Row>('select p.id, y.label as year, p.name, p.starts_on::text, p.ends_on::text from reporting_periods p join academic_years y on y.id = p.year_id order by p.starts_on')).rows; },
});

const holidays = kind<Map<string, string>>({
  async load(db) {
    const { rows } = await db.query<{ id: string; title: string; day: string }>("select id, title, (starts_at at time zone $1)::date::text as day from events where kind = 'holiday'", [schoolZone()]);
    return new Map(rows.map((r) => [`${lc(r.title)}|${r.day}`, r.id]));
  },
  check(r, l) {
    const s = isoDay(r.starts_on!);
    const e = r.ends_on ? isoDay(r.ends_on) : s;
    return ok(`${lc(r.name!)}|${s}`, !s || !e ? [tx('Write the dates as 2026-11-08 or 08/11/2026.')] : e < s ? [at('ends_on', tx('The holiday ends before it starts.'))] : [], l.has(`${lc(r.name!)}|${s}`));
  },
  writes: (rows, l) => [{ table: 'events', pk: ['id'], cols: ['ends_at'], rows: rows.map((r) => {
    const s = isoDay(r.starts_on!)!;
    return { id: l.get(`${lc(r.name!)}|${s}`) ?? newId('evt'), title: r.name, starts_at: ist(s), ends_at: ist(r.ends_on ? isoDay(r.ends_on)! : s, '23:59'), kind: 'holiday', note: '', audience: 'everyone', venue: '' };
  }) }],
  totals: (rows) => [{ label: tx('Holidays'), value: String(rows.length) }],
  async export(db) {
    return (await db.query<Row>("select id, title as name, (starts_at at time zone $1)::date::text as starts_on, (ends_at at time zone $1)::date::text as ends_on from events where kind = 'holiday' order by starts_at", [schoolZone()])).rows;
  },
});

type SubjectRow = { id: string; name: string; color: string; per_week: number };
const TONES = ['v', 'g', 'a', 'b', 'c', 'n'];
const subjects = kind<Map<string, SubjectRow>>({
  load: (db) => subjectMap(db),
  check: (r, l) => ok(norm(r.name!), r.per_week && whole(r.per_week) === null ? [at('per_week', tx('Periods a week is a whole number.'))] : [], l.has(norm(r.name!))),
  writes: (rows, l) => {
    let n = l.size;
    return [{ table: 'subjects', pk: ['id'], cols: ['per_week'], rows: rows.map((r) => {
      const was = l.get(norm(r.name!));
      return { id: was?.id ?? newId('sub'), name: was?.name ?? r.name, color: was?.color ?? TONES[n++ % TONES.length], per_week: r.per_week ? whole(r.per_week) : was?.per_week ?? 5 };
    }) }];
  },
  totals: (rows) => [{ label: tx('Subjects'), value: String(rows.length) }],
  async export(db) { return (await db.query<Row>('select id, name, per_week::text from subjects order by name')).rows; },
});

/** A cell that holds several, split by ; or |. */
const words = (v: string) => v.split(/[;|]/).map((x) => x.trim()).filter(Boolean);
const YES_NO = /^(yes|no|y|n|true|false|1|0)$/i;
type TaughtLookups = { named: Grades; grades: Set<number>; classes: Map<string, ClassRow>; subjects: Map<string, SubjectRow>; kinds: ListItem[]; here: Map<string, string> };
/** A grade ("8", "VIII") or one class ("8 A"), which wins over its grade. */
const taughtIn = (v: string, l: { named: Grades; grades: Set<number>; classes: Map<string, ClassRow> }): { grade: number; class_id: null } | { grade: null; class_id: string } | null => {
  const g = l.named.no(v), cls = l.classes.get(classKey(v));
  if (cls && (g === null || classKey(cls.name) === classKey(v))) return { grade: null, class_id: cls.id };
  return g !== null && l.grades.has(g) ? { grade: g, class_id: null } : null;
};
const classSubjects = kind<TaughtLookups>({
  async load(db) {
    const { rows } = await db.query<{ id: string; grade: number | null; class_id: string | null; subject_id: string }>('select id, grade, class_id, subject_id from class_subjects');
    const all = await classMap(db);
    return { named: await gradeNames(db), classes: all, grades: new Set([...all.values()].map((x) => x.grade)), subjects: await subjectMap(db), kinds: await savedSetting(db, 'classes.subjectKinds'), here: new Map(rows.map((r) => [`${r.class_id ?? r.grade}|${r.subject_id}`, r.id])) };
  },
  check(r, l) {
    const at = taughtIn(r.for!, l), sub = l.subjects.get(norm(r.subject!));
    const n = r.per_week ? whole(r.per_week) : null;
    const errors = [...(!at ? [tx('“{value}” is not a grade or class of the school: import classes first.', { value: r.for })] : []),
      ...(!sub ? [tx('Subject “{subject}” is not set up: import subjects first.', { subject: r.subject })] : []),
      ...(r.per_week && (n === null || n < 0 || n > 60) ? [tx('Periods a week is a whole number.')] : []),
      ...(r.kind?.trim() && !listKey(l.kinds, r.kind) ? [l.kinds.length ? tx('Kind is one of the school’s: {names}.', { names: l.kinds.map((k) => k.name).join(', ') }) : tx('Add the school’s kinds of subject first (Academic year → Settings), or leave this empty.')] : []),
      ...(r.credits && !(Number(r.credits) >= 0 && Number(r.credits) <= 100) ? [tx('Credits is a number from 0 to 100.')] : []),
      ...(r.examined && !YES_NO.test(r.examined.trim()) ? [tx('In exams is yes or no.')] : [])];
    const where = at ? at.class_id ?? at.grade : r.for;
    return ok(`${where}|${norm(r.subject!)}`, errors, !!at && !!sub && l.here.has(`${where}|${sub.id}`));
  },
  writes: (rows, l) => [{ table: 'class_subjects', pk: ['id'], cols: ['per_week', 'code', 'kind', 'credits', 'examined'], rows: rows.map((r) => {
    const at = taughtIn(r.for!, l)!, sub = l.subjects.get(norm(r.subject!))!;
    return { id: l.here.get(`${at.class_id ?? at.grade}|${sub.id}`) ?? newId('csb'), ...at, subject_id: sub.id, per_week: r.per_week ? whole(r.per_week) : sub.per_week, code: r.code?.trim() ?? '', kind: r.kind?.trim() ? listKey(l.kinds, r.kind) : '',
      credits: r.credits ? Number(r.credits) : null, examined: !/^(no|n|0|false)$/i.test(r.examined?.trim() ?? '') };
  }) }],
  totals: (rows) => [{ label: tx('Grades and classes'), value: String(new Set(rows.map((r) => norm(r.for!))).size) }, { label: tx('Subjects'), value: String(new Set(rows.map((r) => norm(r.subject!))).size) }],
  async export(db) {
    const named = await gradeNames(db);
    return (await db.query<Row>(`select cs.id, c.name as for, cs.grade::text as grade, s.name as subject, cs.per_week::text, cs.code, cs.kind, coalesce(trim_scale(cs.credits)::text, '') as credits, case when cs.examined then 'yes' else 'no' end as examined
      from class_subjects cs join subjects s on s.id = cs.subject_id left join classes c on c.id = cs.class_id order by coalesce(cs.grade, c.grade), c.section nulls first, s.name`)).rows.map(({ grade, ...r }) => ({ ...r, for: r.for ?? named.name(grade) }));
  },
});

type OptionLookups = { named: Grades; subjects: Map<string, SubjectRow>; taught: Map<number, Set<string>>; groups: Map<string, string>; choices: Map<string, string> };
const gradeList = (v: string, l: { named: Grades }) => words(v).map((x) => l.named.no(x));
const options = kind<OptionLookups>({
  async load(db) {
    const g = (await db.query<{ id: string; name: string }>('select id, name from option_groups')).rows;
    const c = (await db.query<{ id: string; group_id: string; name: string }>('select id, group_id, name from option_choices')).rows;
    const t = (await db.query<{ grade: number; subject_id: string }>('select distinct c.grade, x.subject_id from class_takes x join classes c on c.id = x.class_id')).rows;
    const taught = new Map<number, Set<string>>();
    for (const x of t) taught.set(x.grade, (taught.get(x.grade) ?? new Set()).add(x.subject_id));
    return { named: await gradeNames(db), subjects: await subjectMap(db), taught, groups: new Map(g.map((x) => [lc(x.name), x.id])), choices: new Map(c.map((x) => [`${x.group_id}|${lc(x.name)}`, x.id])) };
  },
  check(r, l) {
    const gs = gradeList(r.grades!, l), subs = words(r.subjects ?? ''); // no subjects: a group within one, like a lab batch
    const choose = r.choose ? whole(r.choose) : 1, places = r.places ? whole(r.places) : null;
    const unknown = subs.filter((s) => !l.subjects.has(norm(s)));
    const away = gs.find((g) => g !== null && l.taught.has(g) && subs.some((s) => l.subjects.has(norm(s)) && !l.taught.get(g)!.has(l.subjects.get(norm(s))!.id)));
    const opens = r.opens_on ? isoDay(r.opens_on) : null, closes = r.closes_on ? isoDay(r.closes_on) : null;
    const errors = [...(!gs.length || gs.some((g) => g === null || !l.taught.has(g)) ? [tx('Grades are the school’s own, like 9; 10.')] : []),
      ...(unknown.length ? [tx('Subject “{subject}” is not set up: import subjects first.', { subject: unknown.join(', ') })] : []),
      ...(away !== undefined && !unknown.length ? [tx('Grade {grade} is not taught one of these subjects: add it to the grade first (Subjects in each grade).', { grade: l.named.name(away) })] : []),
      ...(choose === null || choose < 1 || choose > 12 ? [tx('How many to choose is a whole number, like 1.')] : []), ...(r.places && (places === null || places < 1) ? [tx('Places is a whole number, or empty for no limit.')] : []),
      ...(r.chosen_by && !['office', 'families'].includes(lc(r.chosen_by)) ? [tx('Who chooses is office or families.')] : []),
      ...((r.opens_on && !opens) || (r.closes_on && !closes) ? [tx('Write the days as 2026-10-05 or 05/10/2026.')] : opens && closes && closes < opens ? [tx('Choosing closes before it opens.')] : [])];
    const group = l.groups.get(lc(r.option!));
    return ok(`${lc(r.option!)}|${lc(r.choice!)}`, errors, !!group && l.choices.has(`${group}|${lc(r.choice!)}`));
  },
  writes(rows, l) {
    const groups = new Map<string, Rec>(), choices: Rec[] = [];
    for (const r of rows) {
      const id = l.groups.get(lc(r.option!)) ?? (groups.get(lc(r.option!))?.id as string | undefined) ?? newId('opt');
      groups.set(lc(r.option!), { id, name: r.option!.trim(), grades: [...new Set(gradeList(r.grades!, l) as number[])], choose: r.choose ? whole(r.choose) : 1, chosen_by: r.chosen_by ? lc(r.chosen_by) : 'office', opens_on: r.opens_on ? isoDay(r.opens_on) : null, closes_on: r.closes_on ? isoDay(r.closes_on) : null });
      choices.push({ id: l.choices.get(`${id}|${lc(r.choice!)}`) ?? newId('chc'), group_id: id, name: r.choice!.trim(), subject_ids: [...new Set(words(r.subjects ?? '').map((s) => l.subjects.get(norm(s))!.id))], places: r.places ? whole(r.places) : null });
    }
    return [{ table: 'option_groups', pk: ['id'], cols: ['name', 'grades', 'choose', 'chosen_by', 'opens_on', 'closes_on'], rows: [...groups.values()] }, { table: 'option_choices', pk: ['id'], cols: ['name', 'subject_ids', 'places'], rows: choices }];
  },
  totals: (rows) => [{ label: tx('Options'), value: String(new Set(rows.map((r) => lc(r.option!))).size) }, { label: tx('Choices'), value: String(rows.length) }],
  async export(db) {
    const named = await gradeNames(db);
    return (await db.query<Row>(`select c.id, g.name as option, c.name as choice, array_to_string(g.grades, '; ') as grades, coalesce((select string_agg(s.name, '; ' order by s.name) from subjects s where s.id = any(c.subject_ids)), '') as subjects,
      coalesce(c.places::text, '') as places, g.choose::text, g.chosen_by, coalesce(g.opens_on::text, '') as opens_on, coalesce(g.closes_on::text, '') as closes_on from option_choices c join option_groups g on g.id = c.group_id order by g.name, c.name`)).rows.map((r) => ({ ...r, grades: words(r.grades!).map((g) => named.name(g)).join('; ') }));
  },
});

type ChoiceLookups = { students: Map<string, { id: string; class_id: string }>; grade: Map<string, number>; groups: Map<string, { id: string; grades: number[] }>; choices: Map<string, string>; here: Set<string> };
const studentOptions = kind<ChoiceLookups>({
  async load(db) {
    const g = (await db.query<{ id: string; name: string; grades: number[] }>('select id, name, grades from option_groups')).rows;
    const c = (await db.query<{ id: string; group_id: string; name: string }>('select id, group_id, name from option_choices')).rows;
    const h = (await db.query<{ student_id: string; choice_id: string }>('select student_id, choice_id from student_options')).rows;
    return { students: await studentMap(db), grade: new Map([...(await classMap(db)).values()].map((x) => [x.id, x.grade])), groups: new Map(g.map((x) => [lc(x.name), x])), choices: new Map(c.map((x) => [`${x.group_id}|${lc(x.name)}`, x.id])), here: new Set(h.map((x) => `${x.student_id}|${x.choice_id}`)) };
  },
  check(r, l) {
    const st = l.students.get(lc(r.admission_no!)), g = l.groups.get(lc(r.option!)), c = g ? l.choices.get(`${g.id}|${lc(r.choice!)}`) : undefined;
    const errors = [...needStudent(l.students, r.admission_no!), ...(!g ? [tx('The school has no option called “{name}”.', { name: r.option })] : !c ? [tx('“{name}” is not one of its choices.', { name: r.choice })] : []),
      ...(st && g && !g.grades.includes(l.grade.get(st.class_id)!) ? [tx('That option is not for this student’s grade.')] : [])];
    return ok(`${lc(r.admission_no!)}|${lc(r.option!)}|${lc(r.choice!)}`, errors, !!st && !!c && l.here.has(`${st.id}|${c}`));
  },
  writes: (rows, l) => [{ table: 'student_options', pk: ['student_id', 'choice_id'], cols: [], rows: rows.map((r) => ({ student_id: l.students.get(lc(r.admission_no!))!.id, choice_id: l.choices.get(`${l.groups.get(lc(r.option!))!.id}|${lc(r.choice!)}`)!, by_name: tx('The school') })) }],
  totals: (rows) => [{ label: tx('Students'), value: String(new Set(rows.map((r) => lc(r.admission_no!))).size) }],
  async export(db) {
    return (await db.query<Row>('select s.admission_no, g.name as option, c.name as choice from student_options so join students s on s.id = so.student_id join option_choices c on c.id = so.choice_id join option_groups g on g.id = c.group_id order by g.name, c.name, s.admission_no')).rows;
  },
});

/**
 * A class row as the school writes it: "8", "A" and "8 A" are "8 A"; "Playgroup" alone stays "Playgroup"; and a name of the
 * school's own ("Sunflower") is kept as typed, with its grade said beside it.
 */
function classRow(r: Row, l: { named: Grades }): { grade: number; section: string; name: string } | null {
  const typed = classParts(r.class!), grade = r.grade?.trim() ? l.named.no(r.grade) : typed?.grade ?? null;
  if (grade === null) return null;
  const given = r.section?.trim() || typed?.section || '';
  const section = !given ? 'A' : given.length <= 3 ? given.toUpperCase() : given;
  if (typed && typed.grade === grade) return { grade, section, name: given || grade > 0 ? `${typed.name} ${section}` : typed.name };
  const own = r.class!.trim();
  return { grade, section, name: !given || own.toLowerCase().endsWith(given.toLowerCase()) ? own : `${own} ${section}` };
}
type ClassLookups = { named: Grades; year: string | null; classes: Map<string, ClassRow>; staff: Map<string, string>; mediums: ListItem[] };
const classes = kind<ClassLookups>({
  async load(db) {
    const year = (await db.query<{ id: string }>('select id from academic_years order by current desc, starts_on desc limit 1')).rows[0]?.id ?? null;
    return { named: await gradeNames(db), year, classes: await classMap(db), staff: await staffMap(db), mediums: await savedSetting(db, 'classes.mediums') };
  },
  check(r, l) {
    const gs = classRow(r, l);
    const errors = [
      ...(!l.year ? [tx('Add the academic year first (Academic years, or School setup).')] : []),
      ...(!gs ? [r.grade?.trim() ? at('grade', tx('“{grade}” is not a grade: write it like 8, VIII or Nursery.', { grade: r.grade })) : at('grade', tx('“{class}” does not say its grade: write it like 8 A, VIII-A or LKG B, or give the grade beside it.', { class: r.class }))] : []),
      ...(r.class_teacher && !l.staff.has(lc(r.class_teacher)) ? [at('class_teacher', tx('No staff member has the email {class_teacher}: import staff first.', { class_teacher: r.class_teacher }))] : []),
      // A medium is one of the school's (Academic year → Settings → Mediums); a school of one medium has none to give.
      ...(r.medium?.trim() && !listKey(l.mediums, r.medium) ? [l.mediums.length ? tx('Medium is one of the school’s: {names}.', { names: l.mediums.map((m) => m.name).join(', ') }) : tx('Add the school’s mediums first (Academic year → Settings), or leave Medium empty.')] : []),
    ];
    const key = classKey(gs?.name ?? r.class!);
    return ok(key, errors, l.classes.has(key));
  },
  writes: (rows, l) => [{ table: 'classes', pk: ['id'], cols: ['grade', 'section', 'class_teacher_id', 'medium'], rows: rows.map((r) => {
    const gs = classRow(r, l)!;
    const was = l.classes.get(classKey(gs.name));
    return { id: was?.id ?? newId('cls'), year_id: was?.year_id ?? l.year, name: was?.name ?? gs.name, grade: gs.grade, section: gs.section, class_teacher_id: r.class_teacher ? l.staff.get(lc(r.class_teacher)) : was?.class_teacher_id ?? null,
      medium: r.medium === undefined ? was?.medium ?? null : (r.medium.trim() ? listKey(l.mediums, r.medium) : null) };
  }) }],
  totals: (rows) => [{ label: tx('Classes'), value: String(rows.length) }, { label: tx('With a class teacher'), value: String(rows.filter((r) => r.class_teacher).length) }],
  async export(db) {
    const named = await gradeNames(db);
    return (await db.query<Row>("select c.id, c.name as class, c.grade::text, c.section, coalesce(u.email, '') as class_teacher, coalesce(c.medium, '') as medium from classes c left join users u on u.id = c.class_teacher_id order by c.grade, c.section")).rows.map((r) => ({ ...r, grade: named.name(r.grade) }));
  },
});

const periods = kind<Set<number>>({
  async load(db) { return new Set((await db.query<{ idx: number }>('select idx from periods')).rows.map((r) => r.idx)); },
  check(r, l) {
    const n = whole(r.number!);
    const errors = [...(n === null || n < 0 ? [at('number', tx('Number is a whole number like 1.'))] : []), ...(!hhmm(r.starts_at!) || !hhmm(r.ends_at!) ? [tx('Write times as 08:00.')] : hhmm(r.starts_at!)! >= hhmm(r.ends_at!)! ? [at('ends_at', tx('The period ends before it starts.'))] : []),
      ...(r.kind && !(PERIOD_KINDS as readonly string[]).includes(lc(r.kind)) ? [tx('Kind is one of {p0}.', { p0: PERIOD_KINDS.join(', ') })] : [])];
    return ok(String(n), errors, n !== null && l.has(n));
  },
  writes: (rows) => [{ table: 'periods', pk: ['idx'], cols: ['label', 'starts_at', 'ends_at', 'kind'], rows: rows.map((r) => ({ idx: whole(r.number!), label: r.label, starts_at: hhmm(r.starts_at!), ends_at: hhmm(r.ends_at!), kind: r.kind ? lc(r.kind) : 'period' })) }],
  totals: (rows) => [{ label: tx('Periods'), value: String(rows.filter((r) => !r.kind || lc(r.kind) === 'period').length) }, { label: tx('Breaks'), value: String(rows.filter((r) => r.kind && lc(r.kind) !== 'period').length) }],
  async export(db) { return (await db.query<Row>('select idx::text as id, idx::text as number, label, starts_at, ends_at, kind from periods order by idx')).rows; },
});

type UserRow = { id: string; kind: string; name: string; phone: string | null; email: string | null };
const staffRoles = (v: string | undefined): string[] => [...new Set((v ?? '').split(/[;|]/).map((x) => x.trim()).filter(Boolean))];
const SENSITIVE = new Set<string>(PERMISSION_CATALOG.filter((p) => p.sensitive).map((p) => p.key));
type StaffLookups = { byEmail: Map<string, UserRow>; byPhone: Map<string, string>; roles: Map<string, string>; subjects: Map<string, SubjectRow>; staff: Map<string, Rec>; tooHigh: Set<string>; above: Set<string>; machine: Map<string, string> };
const staff = kind<StaffLookups>({
  async load(db, _rows, by) {
    const users = (await db.query<UserRow>('select id, kind, name, phone, email from users')).rows;
    const roles = (await db.query<{ id: string; key: string; name: string; permissions: string[] }>('select id, key, name, permissions from roles')).rows;
    const st = (await db.query<Rec & { user_id: string }>('select user_id, designation, department, joined_on::text, machine_id from staff')).rows;
    // A school's own staff import gives no role with more access than the person importing has, and changes no one who has more.
    // Only sensitive permissions count, as when a person is given a role by hand (people.service `above`).
    const beyond = (perms: string[]) => !!by.grants && perms.some((p) => SENSITIVE.has(p) && !by.grants!.includes(p));
    const held = by.grants ? (await db.query<{ user_id: string; perms: string[] }>(
      'select ur.user_id, jsonb_agg(distinct p) perms from user_roles ur join roles r on r.id = ur.role_id, jsonb_array_elements_text(r.permissions) p group by ur.user_id')).rows : [];
    return {
      tooHigh: new Set(roles.filter((r) => beyond(r.permissions)).map((r) => r.id)), above: new Set(held.filter((h) => beyond(h.perms)).map((h) => h.user_id)),
      byEmail: new Map(users.filter((u) => u.email).map((u) => [lc(u.email!), u])), byPhone: new Map(users.filter((u) => u.phone).map((u) => [digits(u.phone!), u.id])),
      // A role by its name, its key, or the starting name a country renamed (an old system's "Front desk" is India's Receptionist).
      roles: new Map(roles.flatMap((r) => [[lc(STARTING_NAME.get(r.key) ?? r.key), r.id], [lc(r.name), r.id], [lc(r.key), r.id]] as [string, string][])), subjects: await subjectMap(db), staff: new Map(st.map((s) => [s.user_id, s])),
      machine: new Map(st.filter((s) => s.machine_id).map((s) => [lc(String(s.machine_id)), s.user_id])),
    };
  },
  check(r, l) {
    const was = l.byEmail.get(lc(r.email!));
    const phoneOwner = r.phone ? l.byPhone.get(digits(r.phone)) : undefined;
    const unknown = (r.subjects ?? '').split(/[;|]/).map((s) => s.trim()).filter((s) => s && !l.subjects.has(norm(s)));
    // A person may hold several roles, written as the export writes them: "Teacher; Librarian".
    const roles = staffRoles(r.role);
    const noRole = roles.filter((x) => !l.roles.has(lc(x)));
    const high = roles.filter((x) => l.roles.has(lc(x)) && l.tooHigh.has(l.roles.get(lc(x))!));
    const errors = [
      ...(!/^\S+@\S+\.\S+$/.test(r.email!) ? [tx('The email does not look right.')] : []),
      ...(was && was.kind !== 'staff' ? [tx('This email belongs to a family’s account.')] : []),
      ...(r.phone && !digits(r.phone) ? [badPhone(r.phone)] : []),
      ...(phoneOwner && phoneOwner !== was?.id ? [tx('Someone else already has this phone number.')] : []),
      ...noRole.map((x) => tx('There is no role “{x}”: make it on School profile → Roles, or ask Tangent.', { x })),
      ...high.map((x) => tx('The role “{x}” has more access than yours: someone with at least as much gives it.', { x })),
      ...(was && l.above.has(was.id) ? [tx('This person has more access than you: someone with at least as much changes them.')] : []),
      ...(unknown.length ? [tx('Subjects not set up yet: {p0}. Import subjects first.', { p0: unknown.join(', ') })] : []),
      ...(r.joined_on && !isoDay(r.joined_on) ? [tx('Write the joining date as 2019-06-10 or 10/06/2019.')] : []),
      // The attendance machine's punches name a person by this number, so two people never share one.
      ...(r.machine_id?.trim() && !/^[\w.-]{1,24}$/.test(r.machine_id.trim()) ? [tx('Write the number on the attendance machine as the machine shows it: letters and digits.')] : []),
      ...(r.machine_id?.trim() && l.machine.has(lc(r.machine_id.trim())) && l.machine.get(lc(r.machine_id.trim())) !== was?.id ? [tx('Someone else has the number {p0} on the attendance machine.', { p0: r.machine_id.trim() })] : []),
    ];
    return ok(lc(r.email!), errors, !!was);
  },
  writes(rows, l) {
    const users: Rec[] = [], st: Rec[] = [], roles: Rec[] = [], subs: Rec[] = [];
    for (const r of rows) {
      const was = l.byEmail.get(lc(r.email!));
      const id = was?.id ?? newId('usr');
      const old = l.staff.get(id);
      users.push({ id, kind: 'staff', name: r.name, email: r.email!.trim().toLowerCase(), phone: (r.phone && digits(r.phone)) || was?.phone || null });
      st.push({ user_id: id, designation: r.designation || old?.designation || 'Teacher', department: r.department || old?.department || null, joined_on: r.joined_on ? isoDay(r.joined_on) : old?.joined_on ?? null,
        machine_id: r.machine_id === undefined ? old?.machine_id ?? null : r.machine_id.trim() || null });
      for (const x of staffRoles(r.role)) roles.push({ user_id: id, role_id: l.roles.get(lc(x)) });
      for (const s of (r.subjects ?? '').split(/[;|]/).map((x) => x.trim()).filter(Boolean)) subs.push({ user_id: id, subject_id: l.subjects.get(norm(s))!.id });
    }
    return [
      { table: 'users', pk: ['id'], cols: ['name', 'phone'], rows: users },
      { table: 'staff', pk: ['user_id'], cols: ['designation', 'department', 'joined_on', 'machine_id'], rows: st },
      { table: 'user_roles', pk: ['user_id', 'role_id'], cols: [], rows: roles },
      { table: 'staff_subjects', pk: ['user_id', 'subject_id'], cols: [], rows: subs },
    ];
  },
  totals: (rows) => [{ label: tx('Staff'), value: String(rows.length) }, { label: tx('With a role'), value: String(rows.filter((r) => r.role).length) }],
  async notes(db) {
    const n = Number((await db.query<{ n: string }>("select count(*) n from users where kind = 'staff' and password_hash is null and invited_at is null")).rows[0]!.n);
    return n ? [tx('{n} staff are not invited yet. Their invitations go out from Go live, when the school is ready.', { n })] : [];
  },
  async export(db) {
    return (await db.query<Row>(`select u.name, u.email, coalesce(u.phone, '') as phone, s.designation, coalesce(s.department, '') as department, coalesce(s.joined_on::text, '') as joined_on,
      coalesce(s.machine_id, '') as machine_id,
      coalesce((select string_agg(r.name, '; ') from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = u.id), '') as role,
      coalesce((select string_agg(sb.name, '; ' order by sb.name) from staff_subjects ss join subjects sb on sb.id = ss.subject_id where ss.user_id = u.id), '') as subjects
      from users u join staff s on s.user_id = u.id where u.kind = 'staff' order by u.name`)).rows;
  },
});

type GuardianRow = { id: string; user_id: string | null; name: string; phone: string | null; email: string | null; relation: string };
type StudentLookups = { classes: Map<string, ClassRow>; students: Map<string, Rec & { id: string }>; people: Map<string, Rec & { id: string }>; next: { take: () => string }; order: 'given-family' | 'family-given'; lists: { genders: ListItem[]; blood: ListItem[]; rels: ListItem[]; fees: ListItem[] }; guardians: Map<string, GuardianRow>; users: Map<string, string>; links: Set<string> };
const person = (name: string, dob: string) => `${norm(name)}|${dob}`;
// A student who left before the school moved here is on the "Left the school" list, with why (TC is a transfer certificate).
const STATUS: Record<string, { status: 'active' | 'left'; kind?: string }> = {
  active: { status: 'active' }, inactive: { status: 'left', kind: 'withdrawn' }, left: { status: 'left', kind: 'withdrawn' }, withdrawn: { status: 'left', kind: 'withdrawn' },
  tc: { status: 'left', kind: 'transferred' }, transferred: { status: 'left', kind: 'transferred' }, passedout: { status: 'left', kind: 'graduated' }, graduated: { status: 'left', kind: 'graduated' },
};
const students = kind<StudentLookups>({
  async load(db) {
    const st = (await db.query<Rec & { id: string; admission_no: string }>(
      'select id, admission_no, name, class_id, roll_no, dob::text, blood_group, house, address, status, admitted_on::text, left_on::text, leaving_kind, leaving_reason, given_name, family_name, name_local, fee_category from students')).rows;
    const order = (await savedSetting(db, 'people.nameOrder')) === 'family-given' ? 'family-given' : 'given-family';
    const gs = (await db.query<GuardianRow>('select id, user_id, name, phone, email, relation from guardians')).rows;
    const us = (await db.query<{ id: string; phone: string }>('select id, phone from users where phone is not null')).rows;
    const links = (await db.query<{ s: string; g: string }>('select student_id s, guardian_id g from student_guardians')).rows;
    // New children are numbered in the school's own admission series (People → Settings), as the office's form does.
    const ay = (await db.query<{ label: string }>('select label from academic_years where current limit 1')).rows[0]?.label ?? '';
    const next = await seriesFrom(db, { pattern: await savedSetting(db, 'people.admissionNumber'), start: await savedSetting(db, 'people.admissionStart'), day: today(), ay, table: 'students', column: 'admission_no' });
    return {
      classes: await classMap(db), students: new Map(st.map((s) => [lc(s.admission_no), s])), people: new Map(st.map((s) => [person(String(s.name), String(s.dob)), s])),
      next, order,
      lists: { genders: await savedSetting(db, 'lists.genders'), blood: await savedSetting(db, 'lists.bloodGroups'), rels: await savedSetting(db, 'lists.relationships'), fees: await savedSetting(db, 'fees.categories') },
      guardians: new Map(gs.filter((g) => g.phone).map((g) => [digits(g.phone!), g])), users: new Map(us.map((u) => [digits(u.phone), u.id])), links: new Set(links.map((x) => `${x.s}|${x.g}`)),
    };
  },
  check(r, l) {
    if (!r.name?.trim() && r.given_name?.trim() && r.family_name?.trim()) r.name = composeName(r.given_name, r.family_name, l.order);
    const errors = [
      ...(!r.name?.trim() ? [tx('Give the student’s name, or their given and family names.')] : []),
      ...(!!r.given_name?.trim() !== !!r.family_name?.trim() ? [tx('Give both the given and the family name, or neither.')] : []),
      ...(!l.classes.has(classKey(r.class!)) ? [tx('Class “{class}” is not set up: import classes first.', { class: r.class })] : []),
      ...(!isoDay(r.dob!) ? [tx('Write the date of birth as 2012-04-18 or 18/04/2012.')] : []),
      ...(r.admitted_on && !isoDay(r.admitted_on) ? [tx('Write the admission date as 2019-06-10 or 10/06/2019.')] : []),
      ...(r.guardian_phone && !digits(r.guardian_phone) ? [tx('The guardian’s phone: {p0} Families sign in with it.', { p0: badPhone(r.guardian_phone) })] : []),
      ...(r.guardian2_phone && !digits(r.guardian2_phone) ? [tx('The second guardian’s phone: {p0}', { p0: badPhone(r.guardian2_phone) })] : []),
      ...(r.status && !STATUS[norm(r.status)] ? [tx('Status is active, left, transferred (or TC) or graduated (or passed out).')] : []),
      ...(r.gender && !listKey(l.lists.genders, r.gender) ? [tx('Gender is one of the school’s: {names}.', { names: l.lists.genders.filter((g) => g.active !== false).map((g) => g.name).join(', ') })] : []),
      ...(r.fee_category && !listKey(l.lists.fees, r.fee_category) ? [tx('Fee category is one of the school’s: {names}.', { names: l.lists.fees.map((g) => g.name).join(', ') || '—' })] : []),
      ...(r.blood_group && !listKey(l.lists.blood, r.blood_group) ? [tx('Blood group is one of the school’s: {names}.', { names: l.lists.blood.filter((g) => g.active !== false).map((g) => g.name).join(', ') })] : []),
    ];
    // No admission number (a sheet of new children): the same child is the same name and date of birth, and Tangent numbers new ones.
    if (!r.admission_no) return ok(`new|${person(r.name!, isoDay(r.dob!) ?? '')}`, errors, l.people.has(person(r.name!, isoDay(r.dob!) ?? '')));
    return ok(lc(r.admission_no), errors, l.students.has(lc(r.admission_no)));
  },
  writes(rows, l) {
    const users: Rec[] = [], guardians = new Map<string, Rec>(), studs: Rec[] = [], links: Rec[] = [];
    // One family, one guardian: brothers and sisters join the guardian who already has the phone, here or earlier in the file.
    const guardian = (name: string, phone: string, email: string, relation: string, studentId: string) => {
      if (!digits(phone ?? '')) {
        // The family this child already has stays as it is (a contact list may have given it a phone and a login since).
        const known = [...l.links].find((k) => k.startsWith(`${studentId}|`));
        if (known) return known.split('|')[1]!;
        const id = newId('gdn');
        guardians.set(`none|${studentId}|${name}`, { id, user_id: null, name, phone: null, email: email || null, relation: (relation && (listKey(l.lists.rels, relation) ?? relation)) || 'parent' });
        return id;
      }
      const d = digits(phone);
      const planned = guardians.get(d);
      if (planned) return planned.id as string;
      const was = l.guardians.get(d);
      let userId = was?.user_id ?? l.users.get(d) ?? null;
      if (!userId) {
        userId = newId('usr');
        l.users.set(d, userId);
        users.push({ id: userId, kind: 'guardian', name, phone: d });
      }
      guardians.set(d, { id: was?.id ?? newId('gdn'), user_id: userId, name: was?.name ?? name, phone: was?.phone ?? d, email: was?.email || email || null, relation: was?.relation ?? ((relation && (listKey(l.lists.rels, relation) ?? relation)) || 'parent') });
      return guardians.get(d)!.id as string;
    };
    for (const r of rows) {
      if (!r.name?.trim() && r.given_name && r.family_name) r.name = composeName(r.given_name, r.family_name, l.order);
      const was = r.admission_no ? l.students.get(lc(r.admission_no)) : l.people.get(person(r.name!, isoDay(r.dob!)!));
      const id = was?.id ?? newId('stu');
      const st = r.status ? STATUS[norm(r.status)]! : { status: (was?.status as 'active' | 'left' | undefined) ?? 'active' };
      // Left before the move: kept with the day the sheet came in unless the school knew it already.
      const left = st.status === 'left' ? {
        left_on: (was?.status === 'left' && was.left_on) || today(), leaving_kind: st.kind ?? was?.leaving_kind ?? 'withdrawn', leaving_reason: (was?.status === 'left' && was.leaving_reason) || 'Left before the school moved to Tangent',
      } : { left_on: null, leaving_kind: null, leaving_reason: null };
      studs.push({
        id, admission_no: r.admission_no?.trim() || (was?.admission_no as string | undefined) || l.next.take(), name: r.name, class_id: l.classes.get(classKey(r.class!))!.id, roll_no: r.roll_no || (was?.roll_no as string) || '', dob: isoDay(r.dob!),
        blood_group: (r.blood_group && listKey(l.lists.blood, r.blood_group)) || was?.blood_group || null, house: r.house || was?.house || null, address: r.address || was?.address || null, gender: r.gender ? listKey(l.lists.genders, r.gender) : was?.gender ?? null,
        status: st.status, ...left, admitted_on: r.admitted_on ? isoDay(r.admitted_on) : was?.admitted_on ?? null,
        given_name: r.given_name?.trim() || (r.name && !r.given_name ? null : was?.given_name) || null, family_name: r.family_name?.trim() || (r.name && !r.family_name ? null : was?.family_name) || null,
        name_local: r.name_local?.trim() || was?.name_local || null,
        fee_category: r.fee_category?.trim() ? listKey(l.lists.fees, r.fee_category) : was?.fee_category ?? null,
      });
      const g1 = guardian(r.guardian_name!, r.guardian_phone ?? '', r.guardian_email!, r.relation!, id);
      if (!l.links.has(`${id}|${g1}`)) links.push({ student_id: id, guardian_id: g1, is_primary: true });
      if (r.guardian2_phone) {
        const g2 = guardian(r.guardian2_name || 'Second guardian', r.guardian2_phone, '', r.guardian2_relation!, id);
        if (g2 !== g1 && !l.links.has(`${id}|${g2}`)) links.push({ student_id: id, guardian_id: g2, is_primary: false });
      }
    }
    return [
      { table: 'users', pk: ['id'], cols: [], rows: users },
      { table: 'guardians', pk: ['id'], cols: ['user_id', 'email'], rows: [...guardians.values()] },
      { table: 'students', pk: ['id'], cols: ['name', 'class_id', 'roll_no', 'dob', 'gender', 'blood_group', 'house', 'address', 'status', 'admitted_on', 'left_on', 'leaving_kind', 'leaving_reason', 'given_name', 'family_name', 'name_local', 'fee_category'], rows: studs },
      { table: 'student_guardians', pk: ['student_id', 'guardian_id'], cols: [], rows: links },
    ];
  },
  totals(rows) {
    const byClass = new Map<string, number>();
    for (const r of rows) byClass.set(classKey(r.class!), (byClass.get(classKey(r.class!)) ?? 0) + 1);
    const phones = rows.map((r) => digits(r.guardian_phone ?? '')).filter(Boolean);
    return [{ label: tx('Students'), value: String(rows.length) }, { label: tx('Classes'), value: String(byClass.size) }, { label: tx('Families (by phone)'), value: String(new Set(phones).size) },
      ...(phones.length < rows.length ? [{ label: tx('Without a family phone'), value: String(rows.length - phones.length) }] : [])];
  },
  async notes(db) {
    const n = await withoutPhone(db);
    return n ? [tx('{n, plural, one {# student has} other {# students have}} no family phone yet, so their families cannot sign in. Import a class contact list as Family phone numbers, or add the phones.', { n })] : [];
  },
  async export(db) {
    return (await db.query<Row>(`select s.admission_no, s.name, c.name as class, s.roll_no, s.dob::text, coalesce(s.blood_group, '') as blood_group, coalesce(s.house, '') as house, coalesce(s.address, '') as address,
      coalesce(s.admitted_on::text, '') as admitted_on, s.status,
      coalesce(g1.name, '') as guardian_name, coalesce(g1.phone, '') as guardian_phone, coalesce(g1.email, '') as guardian_email, coalesce(g1.relation, '') as relation,
      coalesce(g2.name, '') as guardian2_name, coalesce(g2.phone, '') as guardian2_phone, coalesce(g2.relation, '') as guardian2_relation
      from students s join classes c on c.id = s.class_id
      left join lateral (select g.* from student_guardians sg join guardians g on g.id = sg.guardian_id where sg.student_id = s.id and sg.is_primary limit 1) g1 on true
      left join lateral (select g.* from student_guardians sg join guardians g on g.id = sg.guardian_id where sg.student_id = s.id and not sg.is_primary limit 1) g2 on true
      order by c.grade, c.section, s.roll_no, s.name`)).rows;
  },
});

// An application's stage is one of the school's own (by its key or its name), or where every child starts and ends.
/** What a child applies for: a grade, or a class of it ("LKG B"). */
const gradeSought = (r: Row, l: AdmissionLookups) => l.named.no(r.grade_sought!) ?? classParts(r.grade_sought!)?.grade ?? null;
type AdmissionLookups = { named: Grades; known: Map<string, string>; stages: Map<string, string>; names: string[] };
const admissions = kind<AdmissionLookups>({
  async load(db) {
    const { rows } = await db.query<{ id: string; child_name: string; phone: string }>('select id, child_name, phone from enquiries');
    const all = [...admissionStages(await savedSetting(db, 'admissions.stages')), { key: 'declined', name: 'Declined' }];
    return {
      named: await gradeNames(db),
      known: new Map(rows.map((r) => [`${norm(r.child_name)}|${digits(r.phone)}`, r.id])),
      stages: new Map(all.flatMap((x) => [[lc(x.key), x.key], [lc(x.name), x.key]] as [string, string][])),
      names: all.map((x) => x.name),
    };
  },
  check(r, l) {
    const errors = [...(gradeSought(r, l) === null ? [at('grade_sought', tx('“{grade}” is not a grade: write it like 8, VIII or Nursery.', { grade: r.grade_sought }))] : []), ...(r.stage && !l.stages.has(lc(r.stage)) ? [tx('Stage is one of {names}.', { names: l.names.join(', ') })] : []),
      ...(r.test_on && !isoDay(r.test_on) ? [tx('Write the date as 2026-12-02 or 02/12/2026.')] : [])];
    const key = `${norm(r.child_name!)}|${digits(r.phone ?? '')}`;
    return ok(key, errors, l.known.has(key));
  },
  writes: (rows, l) => [{ table: 'enquiries', pk: ['id'], cols: ['grade_sought', 'guardian_name', 'email', 'source', 'stage', 'test_on', 'note'], rows: rows.map((r) => ({
    id: l.known.get(`${norm(r.child_name!)}|${digits(r.phone ?? '')}`) ?? newId('enq'), child_name: r.child_name, grade_sought: gradeSought(r, l), guardian_name: r.guardian_name,
    phone: digits(r.phone ?? '') || (r.phone ?? ''), email: r.email || null, source: r.source ? lc(r.source) : 'walk-in', stage: r.stage ? l.stages.get(lc(r.stage))! : 'enquiry', test_on: r.test_on ? isoDay(r.test_on) : null, note: r.note ?? '',
  })) }],
  totals: (rows) => {
    const by = new Map<string, number>();
    for (const r of rows) { const k = r.stage ? r.stage.trim() : 'Enquiry'; by.set(k, (by.get(k) ?? 0) + 1); }
    return [...by].map(([label, n]) => ({ label, value: String(n) }));
  },
  async export(db) {
    const named = await gradeNames(db);
    return (await db.query<Row>("select child_name, grade_sought::text, guardian_name, phone, coalesce(email, '') as email, source, stage, coalesce(test_on::text, '') as test_on, note from enquiries order by created_at")).rows.map((r) => ({ ...r, grade_sought: named.name(r.grade_sought) }));
  },
});

/** A fee head as the school writes it ("Tuition", "tuition") to its key. */
const headKey = (v: string) => lc(v).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
/** The school's fee heads by key and by name, so a file may use either. */
async function headMap(db: Q): Promise<Map<string, string>> {
  const { rows } = await db.query<{ key: string; name: string }>('select key, name from fee_heads');
  return new Map(rows.flatMap((h) => [[h.key, h.key], [headKey(h.name), h.key]] as [string, string][]));
}
const needHead = (heads: Map<string, string>, v: string) => (heads.has(headKey(v)) ? [] : [tx('“{v}” is not one of the school’s fee heads. Bring in Fee heads first, or use one of: {p1}.', { v, p1: [...new Set(heads.values())].join(', ') })]);

const feeHeads = kind<{ keys: Map<string, string>; names: { key: string; name: string }[] }>({
  async load(db) { return { keys: await headMap(db), names: (await db.query<{ key: string; name: string }>('select key, name from fee_heads')).rows }; },
  check: (r, l) => {
    const key = headKey(r.name!);
    // A new head that is another spelling of one the school has ("Activities" beside "Activity") is the same kind of fee.
    const twin = !l.keys.has(key) && l.names.find((h) => feeHeadStem(h.name) === feeHeadStem(r.name!));
    return ok(key, !key ? [tx('A fee head needs a name, like Tuition.')] : twin ? [tx('“{p0}” is the same kind of fee as the school’s “{p1}”. Use that name.', { p0: r.name!.trim(), p1: twin.name })] : [], l.keys.has(key));
  },
  writes: (rows, l) => [{ table: 'fee_heads', pk: ['key'], cols: ['name', 'sort', 'concession', 'refundable'], rows: rows.map((r, i) => ({
    key: l.keys.get(headKey(r.name!)) ?? headKey(r.name!), name: r.name!.trim(), sort: r.order ? whole(r.order) ?? i + 1 : i + 1, concession: r.concession ? yes(r.concession) : false, refundable: r.refundable ? yes(r.refundable) : false,
  })) }],
  totals: (rows) => [{ label: tx('Fee heads'), value: String(rows.length) }],
  async export(db) { return (await db.query<Row>("select key, name, sort::text as order, case when concession then 'yes' else 'no' end as concession, case when refundable then 'yes' else 'no' end as refundable from fee_heads order by sort, name")).rows; },
});

// 'all' and not 0: UKG is grade 0, and its fee is not every grade's.
const feeKey = (grade: number | null, title: string) => `${grade ?? 'all'}|${lc(title)}`;
// A fee for one category (fees.categories, by key or name) is its own row beside the everyone fee of the same title.
type FeeLookups = { named: Grades; ids: Map<string, string>; heads: Map<string, string>; cats: ListItem[]; plans: ListItem[]; choices: Map<string, string>; years: Map<string, { id: string; status: string }>; year: string };
// Each year keeps its own fees: the same fee next year is another row.
const feeId = (l: FeeLookups, r: Row) => `${(r.year?.trim() ? l.years.get(lc(r.year))?.id : l.year) ?? ''}|${feeKey(r.grade?.trim() ? l.named.no(r.grade) : null, r.title!)}|${catOf(l, r.fee_category) ?? ''}|${(r.option_choice?.trim() && l.choices.get(lc(r.option_choice))) || ''}`;
const catOf = (l: FeeLookups, typed: string | undefined) => (typed?.trim() ? listKey(l.cats, typed) : '');
const feeStructures = kind<FeeLookups>({
  async load(db) {
    const { rows } = await db.query<{ id: string; grade: number | null; title: string; category: string | null; choice_id: string | null; year_id: string | null }>('select id, grade, title, category, choice_id, year_id from fee_structures');
    const years = (await db.query<{ id: string; label: string; status: string; current: boolean }>('select id, label, status, current from academic_years')).rows;
    const choices = (await db.query<{ id: string; name: string }>("select c.id, g.name || ': ' || c.name as name from option_choices c join option_groups g on g.id = c.group_id")).rows;
    return { named: await gradeNames(db), ids: new Map(rows.map((r) => [`${r.year_id ?? ''}|${feeKey(r.grade, r.title)}|${r.category ?? ''}|${r.choice_id ?? ''}`, r.id])), heads: await headMap(db), cats: await savedSetting(db, 'fees.categories'),
      plans: await savedSetting(db, 'fees.plans') as ListItem[], choices: new Map(choices.map((c) => [lc(c.name), c.id])), years: new Map(years.map((y) => [lc(y.label), y])), year: years.find((y) => y.current)?.id ?? '' };
  },
  check(r, l) {
    const cat = catOf(l, r.fee_category);
    const errors = [...(r.grade?.trim() && l.named.no(r.grade) === null ? [at('grade', tx('“{grade}” is not a grade: write it like 8, VIII or Nursery.', { grade: r.grade }))] : []), ...(money(r.amount!) === null || money(r.amount!)! < 0 ? [at('amount', tx('Amount is a number, like 18500 or 18,500.50.'))] : []),
      ...(!isoDay(r.due_on!) ? [tx('Write the due date as 2026-11-10 or 10/11/2026.')] : []), ...needHead(l.heads, r.head!),
      ...(cat === null ? [tx('Fee category is one of the school’s: {names}.', { names: l.cats.map((c) => c.name).join(', ') || '—' })] : []),
      ...(r.plan?.trim() && !listKey(l.plans, r.plan) ? [at('plan', tx('Paid in parts is one of the school’s plans: {names}.', { names: l.plans.map((p) => p.name).join(', ') || '—' }))] : []),
      ...(r.option_choice?.trim() && !l.choices.has(lc(r.option_choice)) ? [at('option_choice', tx('“{choice}” is not a choice here. Write it as Option: Choice.', { choice: r.option_choice }))] : []),
      ...(!r.year?.trim() ? [] : !l.years.has(lc(r.year)) ? [at('year', tx('The school year “{year}” is not set up.', { year: r.year }))] : l.years.get(lc(r.year))!.status === 'archived' ? [at('year', tx('{year} is over: its fees are kept as they were.', { year: r.year }))] : [])];
    const key = feeId(l, r);
    return ok(key, errors, l.ids.has(key));
  },
  writes: (rows, l) => [{ table: 'fee_structures', pk: ['id'], cols: ['head', 'amount', 'due_on', 'category', 'plan', 'at_joining'], rows: rows.map((r) => {
    const cat = catOf(l, r.fee_category) || null;
    return { id: l.ids.get(feeId(l, r)) ?? newId('fst'), year_id: (r.year?.trim() ? l.years.get(lc(r.year))!.id : l.year) || null, choice_id: (r.option_choice?.trim() && l.choices.get(lc(r.option_choice))) || null, plan: (r.plan?.trim() && listKey(l.plans, r.plan)) || null, grade: r.grade?.trim() ? l.named.no(r.grade) : null, head: l.heads.get(headKey(r.head!)), title: r.title, amount: money(r.amount!), due_on: isoDay(r.due_on!), category: cat, at_joining: r.at_admission ? yes(r.at_admission) : false };
  }) }],
  totals: (rows) => [{ label: tx('Fees'), value: String(rows.length) }, { label: tx('Grades'), value: String(new Set(rows.map((r) => r.grade || 'all')).size) }],
  async export(db) { const named = await gradeNames(db); return (await db.query<Row>(`select f.id, coalesce(f.grade::text, '') as grade, f.head, f.title, trim_scale(f.amount)::text as amount, f.due_on::text, coalesce(f.category, '') as fee_category, coalesce(f.plan, '') as plan,
      coalesce(g.name || ': ' || c.name, '') as option_choice, coalesce(y.label, '') as year, case when f.at_joining then 'yes' else 'no' end as at_admission from fee_structures f left join academic_years y on y.id = f.year_id left join option_choices c on c.id = f.choice_id left join option_groups g on g.id = c.group_id
      order by y.starts_on desc nulls last, f.grade nulls first, f.due_on, f.title`)).rows.map((r) => ({ ...r, grade: named.name(r.grade) })); },
});

type InvoiceRow = { id: string; student_id: string; title: string; amount: number; waived_amount: number };
type DueLookups = { students: Map<string, { id: string }>; invoices: Map<string, InvoiceRow>; heads: Map<string, string> };
async function invoiceMap(db: Q) {
  const { rows } = await db.query<InvoiceRow>('select id, student_id, title, amount, waived_amount from fee_invoices');
  return new Map(rows.map((r) => [`${r.student_id}|${lc(r.title)}`, r]));
}
const sumBy = (rows: Row[], key: (r: Row) => string, amount: (r: Row) => number) => {
  const m = new Map<string, number>();
  for (const r of rows) m.set(key(r), (m.get(key(r)) ?? 0) + amount(r));
  return m;
};
const feeDues = kind<DueLookups>({
  async load(db) { return { students: await studentMap(db), invoices: await invoiceMap(db), heads: await headMap(db) }; },
  check(r, l) {
    const s = l.students.get(lc(r.admission_no!));
    const [amount, waived] = [money(r.amount!), r.waived ? money(r.waived) : 0];
    const errors = [...needStudent(l.students, r.admission_no!), ...(amount === null || amount < 0 ? [tx('Amount is a number, like 18500 or 18,500.50.')] : []),
      ...(waived === null || waived < 0 || (amount !== null && waived > amount) ? [tx('Waived is a number, no more than the amount.')] : []), ...(!isoDay(r.due_on!) ? [tx('Write the due date as 2026-11-10 or 10/11/2026.')] : []), ...needHead(l.heads, r.head!)];
    return ok(`${s?.id}|${lc(r.title!)}`, errors, !!s && l.invoices.has(`${s.id}|${lc(r.title!)}`));
  },
  writes: (rows, l) => [{ table: 'fee_invoices', pk: ['id'], cols: ['head', 'amount', 'due_on', 'waived_amount'], rows: rows.map((r) => {
    const sid = l.students.get(lc(r.admission_no!))!.id;
    return { id: l.invoices.get(`${sid}|${lc(r.title!)}`)?.id ?? newId('inv'), student_id: sid, head: l.heads.get(headKey(r.head!)), title: r.title, amount: money(r.amount!), due_on: isoDay(r.due_on!), waived_amount: r.waived ? money(r.waived) : 0 };
  }) }],
  totals(rows) {
    const net = (r: Row) => money(r.amount!)! - (r.waived ? money(r.waived)! : 0);
    const heads = sumBy(rows, (r) => lc(r.head!), net);
    return [{ label: tx('Dues'), value: String(rows.length) }, { label: tx('Total due'), value: amountText([...heads.values()].reduce((a, b) => a + b, 0)) }, ...[...heads].map(([h, v]) => ({ label: tx('Due: {h}', { h }), value: amountText(v) }))];
  },
  async export(db) {
    return (await db.query<Row>('select s.admission_no, i.head, i.title, trim_scale(i.amount)::text as amount, i.due_on::text, trim_scale(i.waived_amount)::text as waived from fee_invoices i join students s on s.id = i.student_id order by s.admission_no, i.due_on')).rows;
  },
});

type PayLookups = Omit<DueLookups, 'heads'> & { payments: Map<string, string> };
/** How the office was paid, in the words schools write it; anything else is asked about rather than stored as typed. */
const METHOD: Record<string, string> = {
  cash: 'cash', upi: 'upi', gpay: 'upi', googlepay: 'upi', phonepe: 'upi', paytm: 'upi', bhim: 'upi', card: 'card', debitcard: 'card', creditcard: 'card', pos: 'card',
  netbanking: 'netbanking', online: 'netbanking', neft: 'netbanking', rtgs: 'netbanking', imps: 'netbanking', banktransfer: 'netbanking', cheque: 'cheque', check: 'cheque', dd: 'cheque', demanddraft: 'cheque',
};
const method = (v: string | undefined) => (v?.trim() ? METHOD[norm(v)] : 'cash');
const payments = kind<PayLookups>({
  async load(db) {
    // A receipt can pay several fees: each line is its number and its fee.
    const { rows } = await db.query<{ id: string; receipt_no: string; invoice_id: string }>('select id, receipt_no, invoice_id from payments');
    return { students: await studentMap(db), invoices: await invoiceMap(db), payments: new Map(rows.map((r) => [`${r.receipt_no}|${r.invoice_id}`, r.id])) };
  },
  check(r, l) {
    const s = l.students.get(lc(r.admission_no!));
    const amount = money(r.amount!);
    const errors = [...needStudent(l.students, r.admission_no!), ...(s && !l.invoices.has(`${s.id}|${lc(r.fee_title!)}`) ? [tx('This student has no fee “{fee_title}”: import opening dues first.', { fee_title: r.fee_title })] : []),
      ...(amount === null || amount <= 0 ? [tx('Amount is a number more than 0, like 18500 or 18,500.50.')] : []), ...(!isoDay(r.paid_on!) ? [tx('Write the payment date as 2026-06-10 or 10/06/2026.')] : []),
      ...(!method(r.method) ? [tx('Method is one of {p0} (UPI apps, NEFT and DD are read too).', { p0: PAY_METHODS.join(', ') })] : [])];
    const inv = s && l.invoices.get(`${s.id}|${lc(r.fee_title!)}`);
    return ok(`${r.receipt_no!.trim()}|${inv?.id ?? lc(r.fee_title!)}`, errors, !!inv && l.payments.has(`${r.receipt_no!.trim()}|${inv.id}`));
  },
  writes: (rows, l) => [{ table: 'payments', pk: ['id'], cols: ['invoice_id', 'amount', 'method', 'reference', 'paid_on'], rows: rows.map((r) => {
    const sid = l.students.get(lc(r.admission_no!))!.id;
    const inv = l.invoices.get(`${sid}|${lc(r.fee_title!)}`)!.id;
    return { id: l.payments.get(`${r.receipt_no!.trim()}|${inv}`) ?? newId('pay'), invoice_id: inv, amount: money(r.amount!), method: method(r.method),
      reference: r.reference || null, receipt_no: r.receipt_no!.trim(), paid_on: isoDay(r.paid_on!) };
  }) }],
  totals(rows) {
    const methods = sumBy(rows, (r) => method(r.method)!, (r) => money(r.amount!)!);
    return [{ label: tx('Payments'), value: String(rows.length) }, { label: tx('Total paid'), value: amountText([...methods.values()].reduce((a, b) => a + b, 0)) }, ...[...methods].map(([m, v]) => ({ label: tx('Paid by {m}', { m }), value: amountText(v) }))];
  },
  async notes(db) {
    const { rows } = await db.query<{ n: string }>(`select count(*) n from fee_invoices i where invoice_paid(i) > i.amount - i.waived_amount`);
    const over = Number(rows[0]!.n);
    return over ? [tx('{over} fees now show more paid than due: check them against the old system before go-live.', { over })] : [];
  },
  async export(db) {
    return (await db.query<Row>(`select p.receipt_no, s.admission_no, i.title as fee_title, trim_scale(p.amount)::text as amount, p.paid_on::text, p.method, coalesce(p.reference, '') as reference
      from payments p join fee_invoices i on i.id = p.invoice_id join students s on s.id = i.student_id order by p.paid_on, p.receipt_no`)).rows;
  },
});

/** What old systems call a mark; a school's own names, letters and keys are read first (attendance.statuses). */
const MARK: Record<string, AttendanceMark> = { present: 'present', p: 'present', '1': 'present', absent: 'absent', a: 'absent', '0': 'absent', late: 'late', l: 'late', leave: 'leave', lv: 'leave', onleave: 'leave' };
type AttLookups = { used: AttendanceMarkDef[]; students: Map<string, { id: string; class_id: string }>; sessions: Map<string, string>; marks: Map<string, string>; today: string };
const markOf = (used: AttendanceMarkDef[], typed: string): { status: AttendanceMark; code: string | null } | null => {
  const v = norm(typed);
  const own = used.find((m) => [m.key, m.name, m.code].some((x) => x && norm(x) === v)) ?? used.find((m) => m.meaning === MARK[v]);
  return own ? { status: own.meaning, code: own.key === own.meaning ? null : own.key } : null;
};
const attendance = kind<AttLookups>({
  async load(db, rows) {
    const dates = [...new Set(rows.map((r) => isoDay(r.date!)).filter(Boolean))];
    const ss = (await db.query<{ id: string; class_id: string; date: string }>("select id, class_id, date::text from attendance_sessions where date = any($1::date[]) and part = 'day'", [dates])).rows;
    const ms = (await db.query<{ session_id: string; student_id: string; status: string }>('select session_id, student_id, status from attendance_marks where session_id = any($1)', [ss.map((s) => s.id)])).rows;
    return { used: (await savedSetting(db, 'attendance.statuses')) as AttendanceMarkDef[], students: await studentMap(db), sessions: new Map(ss.map((s) => [`${s.class_id}|${s.date}`, s.id])), marks: new Map(ms.map((m) => [`${m.session_id}|${m.student_id}`, m.status])), today: today() };
  },
  check(r, l) {
    const s = l.students.get(lc(r.admission_no!));
    const day = isoDay(r.date!);
    const errors = [...needStudent(l.students, r.admission_no!), ...(!day ? [tx('Write the date as 2026-10-14 or 14/10/2026.')] : day > l.today ? [tx('That date has not happened yet.')] : []), ...(!markOf(l.used, r.status!) ? [tx('Status is one of the school’s marks: {marks} (their letters also work).', { marks: l.used.map((m) => itemName(m)).join(', ') })] : [])];
    const sess = s && day ? l.sessions.get(`${s.class_id}|${day}`) : undefined;
    return ok(`${day}|${lc(r.admission_no!)}`, errors, !!sess && l.marks.has(`${sess}|${s!.id}`));
  },
  writes(rows, l) {
    const sessions = new Map<string, Rec>();
    const marks: Rec[] = [];
    for (const r of rows) {
      const s = l.students.get(lc(r.admission_no!))!;
      const day = isoDay(r.date!)!;
      const k = `${s.class_id}|${day}`;
      const id = l.sessions.get(k) ?? (sessions.get(k)?.id as string | undefined) ?? newId('ses');
      // Once a class and day, not once a row: a year's file has 130k rows but a few thousand sessions.
      if (!l.sessions.has(k) && !sessions.has(k)) sessions.set(k, { id, class_id: s.class_id, date: day, submitted_at: ist(day, '09:00') });
      marks.push({ session_id: id, student_id: s.id, ...markOf(l.used, r.status!)! });
    }
    return [{ table: 'attendance_sessions', pk: ['id'], cols: [], rows: [...sessions.values()] }, { table: 'attendance_marks', pk: ['session_id', 'student_id'], cols: ['status', 'code'], rows: marks }];
  },
  totals(rows, l) {
    const present = rows.filter((r) => PRESENT_MARKS.includes(markOf(l.used, r.status!)?.status ?? 'absent')).length;
    return [{ label: tx('School days'), value: String(new Set(rows.map((r) => isoDay(r.date!))).size) }, { label: tx('Marks'), value: String(rows.length) }, { label: usesMark(l.used, 'late') ? tx('Present or late') : tx('Present'), value: rows.length ? `${Math.round((present / rows.length) * 1000) / 10}%` : '–' }];
  },
  async export(db) {
    return (await db.query<Row>('select s.date::text, st.admission_no, coalesce(m.code, m.status) as status from attendance_marks m join attendance_sessions s on s.id = m.session_id join students st on st.id = m.student_id order by s.date, st.admission_no')).rows;
  },
});

type MarkLookups = { classes: Map<string, ClassRow>; subjects: Map<string, SubjectRow>; students: Map<string, { id: string }>; exams: Map<string, string>; examSubjects: Set<string>; marks: Set<string>; kinds: ListItem[]; had: Map<string, Rec> };
const ABSENT = ['ab', 'absent', 'a', '-'];
const marks = kind<MarkLookups>({
  async load(db) {
    const ex = (await db.query<Rec & { id: string; name: string; class_id: string }>('select id, name, class_id, starts_on::text, ends_on::text, status, published_at from exams')).rows, kinds = await savedSetting(db, 'exams.types') as ListItem[];
    const es = (await db.query<{ exam_id: string; subject_id: string }>('select exam_id, subject_id from exam_subjects')).rows;
    const em = (await db.query<{ exam_id: string; student_id: string; subject_id: string }>('select exam_id, student_id, subject_id from exam_marks')).rows;
    return { classes: await classMap(db), subjects: await subjectMap(db), students: await studentMap(db), exams: new Map(ex.map((e) => [`${lc(e.name)}|${e.class_id}`, e.id])), had: new Map(ex.map((e) => [e.id, e])),
      examSubjects: new Set(es.map((e) => `${e.exam_id}|${e.subject_id}`)), marks: new Set(em.map((m) => `${m.exam_id}|${m.student_id}|${m.subject_id}`)), kinds };
  },
  check(r, l) {
    const cls = l.classes.get(classKey(r.class!));
    const sub = l.subjects.get(norm(r.subject!));
    const st = l.students.get(lc(r.admission_no!));
    const max = r.max_marks ? whole(r.max_marks) : 100;
    const absent = ABSENT.includes(lc(r.score!));
    const score = absent ? 0 : Number(r.score);
    const errors = [...(!cls ? [tx('Class “{class}” is not set up: import classes first.', { class: r.class })] : []), ...(!sub ? [tx('Subject “{subject}” is not set up: import subjects first.', { subject: r.subject })] : []), ...needStudent(l.students, r.admission_no!),
      ...(max === null || max <= 0 ? [tx('Out of is a whole number, like 100.')] : []), ...(!absent && (!Number.isFinite(score) || score < 0 || (max !== null && score > max)) ? [tx('Score is a number from 0 to {p0}, or AB for absent.', { p0: max ?? 100 })] : []),
      ...[r.starts_on, r.ends_on].filter((d) => d && !isoDay(d)).map(() => tx('Write exam dates as 2026-07-20 or 20/07/2026.')),
      ...(r.kind?.trim() && !listKey(l.kinds, r.kind) ? [tx('Kind of exam is one of the school’s: {names}.', { names: l.kinds.map((x) => x.name).join(', ') })] : [])];
    const exam = cls ? l.exams.get(`${lc(r.exam!)}|${cls.id}`) : undefined;
    return ok(`${lc(r.exam!)}|${classKey(r.class!)}|${norm(r.subject!)}|${lc(r.admission_no!)}`, errors, !!exam && !!st && !!sub && l.marks.has(`${exam}|${st.id}|${sub.id}`));
  },
  writes(rows, l) {
    const exams = new Map<string, Rec>(), subs = new Map<string, Rec>(), mk: Rec[] = [];
    for (const r of rows) {
      const cls = l.classes.get(classKey(r.class!))!;
      const k = `${lc(r.exam!)}|${cls.id}`;
      const examId = l.exams.get(k) ?? (exams.get(k)?.id as string | undefined) ?? newId('exm');
      if (!l.exams.has(k) && !exams.has(k)) {
        const from = r.starts_on ? isoDay(r.starts_on)! : today();
        exams.set(k, { id: examId, name: r.exam, kind: (r.kind?.trim() && listKey(l.kinds, r.kind)) || '', class_id: cls.id, starts_on: from, ends_on: r.ends_on ? isoDay(r.ends_on) : from, status: 'published', published_at: new Date().toISOString() });
      }
      // An exam already here takes the kind the file gives it, so it can count towards the year.
      if (l.exams.has(k) && !exams.has(k) && r.kind?.trim()) exams.set(k, { ...l.had.get(examId), kind: listKey(l.kinds, r.kind) });
      const subjectId = l.subjects.get(norm(r.subject!))!.id;
      if (!subs.has(`${examId}|${subjectId}`)) subs.set(`${examId}|${subjectId}`, { exam_id: examId, subject_id: subjectId, max_marks: r.max_marks ? whole(r.max_marks) : 100 });
      const absent = ABSENT.includes(lc(r.score!));
      mk.push({ exam_id: examId, student_id: l.students.get(lc(r.admission_no!))!.id, subject_id: subjectId, score: absent ? null : r.score!.trim(), absent });
    }
    return [
      { table: 'exams', pk: ['id'], cols: ['kind'], rows: [...exams.values()] },
      { table: 'exam_subjects', pk: ['exam_id', 'subject_id'], cols: ['max_marks'], rows: [...subs.values()] },
      { table: 'exam_marks', pk: ['exam_id', 'student_id', 'subject_id'], cols: ['score', 'absent'], rows: mk },
    ];
  },
  totals: (rows) => [{ label: tx('Exams'), value: String(new Set(rows.map((r) => `${lc(r.exam!)}|${classKey(r.class!)}`)).size) }, { label: tx('Marks'), value: String(rows.length) }, { label: tx('Absent'), value: String(rows.filter((r) => ABSENT.includes(lc(r.score!))).length) }],
  async export(db) {
    return (await db.query<Row>(`select e.name as exam, c.name as class, sb.name as subject, s.admission_no, case when m.absent then 'AB' else coalesce(m.score::text, '') end as score, es.max_marks::text, e.starts_on::text, e.ends_on::text, e.kind
      from exam_marks m join exams e on e.id = m.exam_id join classes c on c.id = e.class_id join subjects sb on sb.id = m.subject_id join students s on s.id = m.student_id
      left join exam_subjects es on es.exam_id = m.exam_id and es.subject_id = m.subject_id order by e.starts_on, c.grade, c.section, sb.name, s.admission_no`)).rows;
  },
});

type SlotLookups = { classes: Map<string, ClassRow>; subjects: Map<string, SubjectRow>; staff: Map<string, string>; periods: Set<number>; starts: Map<string, number>; slots: Map<string, string> };
/** A lesson's period: its number, or its start time (a timetable program numbers lessons only, without the breaks). */
const periodOf = (v: string, l: SlotLookups) => { const at = /[:.]/.test(v) ? hhmm(v) : null; return at ? l.starts.get(at) ?? null : whole(v); };
const DAY_NAMES: readonly string[] = WEEKDAYS;
const timetable = kind<SlotLookups>({
  async load(db) {
    const ps = (await db.query<{ idx: number; starts_at: string }>('select idx, starts_at from periods')).rows;
    const sl = (await db.query<{ id: string; class_id: string; day: number; period: number }>('select id, class_id, day, period from timetable_slots')).rows;
    return { classes: await classMap(db), subjects: await subjectMap(db), staff: await staffMap(db), periods: new Set(ps.map((p) => p.idx)), starts: new Map(ps.map((p) => [p.starts_at, p.idx])), slots: new Map(sl.map((s) => [`${s.class_id}|${s.day}|${s.period}`, s.id])) };
  },
  check(r, l) {
    const cls = l.classes.get(classKey(r.class!));
    const [day, period] = [dayNum(r.day!), periodOf(r.period!, l)];
    const errors = [...(!cls ? [tx('Class “{class}” is not set up: import classes first.', { class: r.class })] : []), ...(!day ? [tx('Day is a weekday name or 1 (Monday) to 7 (Sunday).')] : []),
      ...(period === null || !l.periods.has(period) ? [tx('Period {period} is not set up: import periods and bells first.', { period: r.period })] : []), ...(!l.subjects.has(norm(r.subject!)) ? [tx('Subject “{subject}” is not set up: import subjects first.', { subject: r.subject })] : []),
      ...(!l.staff.has(lc(r.teacher!)) ? [tx('No staff member has the email {teacher}: import staff first.', { teacher: r.teacher })] : [])];
    return ok(`${cls?.id}|${day}|${period}`, errors, !!cls && l.slots.has(`${cls.id}|${day}|${period}`));
  },
  writes: (rows, l) => [{ table: 'timetable_slots', pk: ['id'], cols: ['subject_id', 'teacher_id', 'room', 'published_teacher_id', 'published_subject_id', 'published_room', 'removed'], rows: rows.map((r) => {
    const cls = l.classes.get(classKey(r.class!))!;
    const [day, period] = [dayNum(r.day!)!, periodOf(r.period!, l)!];
    const [subjectId, teacherId] = [l.subjects.get(norm(r.subject!))!.id, l.staff.get(lc(r.teacher!))!];
    return { id: l.slots.get(`${cls.id}|${day}|${period}`) ?? newId('slt'), class_id: cls.id, day, period, subject_id: subjectId, teacher_id: teacherId, room: r.room || null, published_teacher_id: teacherId, published_subject_id: subjectId, published_room: r.room || null, removed: false };
  }) }],
  totals: (rows) => [{ label: tx('Lessons'), value: String(rows.length) }, { label: tx('Classes'), value: String(new Set(rows.map((r) => classKey(r.class!))).size) }, { label: tx('Teachers'), value: String(new Set(rows.map((r) => lc(r.teacher!))).size) }],
  async export(db) {
    return (await db.query<Row & { d: number }>(`select c.name as class, t.day as d, t.period::text, sb.name as subject, u.email as teacher, coalesce(t.room, '') as room
      from draft_slots t join classes c on c.id = t.class_id join subjects sb on sb.id = t.subject_id join users u on u.id = t.teacher_id order by c.grade, c.section, t.day, t.period`)).rows.map(({ d, ...r }) => ({ ...r, day: DAY_NAMES[d - 1] ?? String(d) }));
  },
});

type HomeworkLookups = {
  classes: Map<string, ClassRow>; subjects: Map<string, SubjectRow>; staff: Map<string, string>; students: Map<string, { id: string; class_id: string }>;
  homework: Map<string, string>; handed: Set<string>; roll: Map<string, string[]>;
};
const workKey = (r: Row, classId: string, subjectId: string) => `${classId}|${subjectId}|${lc(r.title!)}|${isoDay(r.set_on!)}`;
const homework = kind<HomeworkLookups>({
  async load(db) {
    const hw = (await db.query<{ id: string; class_id: string; subject_id: string; title: string; on: string }>('select id, class_id, subject_id, title, assigned_on::text as on from homework')).rows;
    const given = (await db.query<{ homework_id: string; student_id: string }>('select homework_id, student_id from homework_submissions where handed_at is not null')).rows;
    const roll = new Map<string, string[]>();
    for (const s of (await db.query<{ id: string; class_id: string }>("select id, class_id from students where status = 'active'")).rows) roll.set(s.class_id, [...(roll.get(s.class_id) ?? []), s.id]);
    return { classes: await classMap(db), subjects: await subjectMap(db), staff: await staffMap(db), students: await studentMap(db), roll,
      homework: new Map(hw.map((h) => [`${h.class_id}|${h.subject_id}|${lc(h.title)}|${h.on}`, h.id])), handed: new Set(given.map((g) => `${g.homework_id}|${g.student_id}`)) };
  },
  check(r, l) {
    const cls = l.classes.get(classKey(r.class!)), sub = l.subjects.get(norm(r.subject!));
    const on = isoDay(r.set_on!), due = isoDay(r.due_on!);
    const max = r.out_of ? whole(r.out_of) : null;
    const st = r.admission_no ? l.students.get(lc(r.admission_no)) : undefined;
    const errors = [...(!cls ? [tx('Class “{class}” is not set up: import classes first.', { class: r.class })] : []), ...(!sub ? [tx('Subject “{subject}” is not set up: import subjects first.', { subject: r.subject })] : []),
      ...(!on || !due ? [tx('Write the days as 2026-10-05 or 05/10/2026.')] : due < on ? [tx('It is due before it was given.')] : []),
      ...(r.out_of && (max === null || max < 1 || max > 200) ? [tx('Out of is a whole number, like 100.')] : []),
      ...(r.teacher_email && !l.staff.has(lc(r.teacher_email)) ? [tx('No member of staff has the email {email}.', { email: r.teacher_email })] : []),
      ...(r.admission_no ? needStudent(l.students, r.admission_no) : []),
      ...(r.handed_on && !isoDay(r.handed_on) ? [tx('Write the days as 2026-10-05 or 05/10/2026.')] : []),
      ...(!r.admission_no && (r.handed_on || r.score) ? [tx('Say whose work it is: add their admission number.')] : []),
      ...(!r.score ? [] : !max ? [tx('Add what the marks are out of.')] : whole(r.score) === null || whole(r.score)! < 0 || whole(r.score)! > max ? [tx('Score is a whole number from 0 to {p0}.', { p0: max })] : [])];
    const id = cls && sub && on ? l.homework.get(workKey(r, cls.id, sub.id)) : undefined;
    return ok(`${classKey(r.class!)}|${norm(r.subject!)}|${lc(r.title!)}|${on}|${lc(r.admission_no ?? '')}`, errors, !!id && (!st || l.handed.has(`${id}|${st.id}`)));
  },
  writes(rows, l) {
    const work = new Map<string, Rec>(), subs = new Map<string, Rec>();
    for (const r of rows) {
      const cls = l.classes.get(classKey(r.class!))!, sub = l.subjects.get(norm(r.subject!))!;
      const k = workKey(r, cls.id, sub.id);
      const id = l.homework.get(k) ?? (work.get(k)?.id as string | undefined) ?? newId('hw');
      const max = r.out_of ? whole(r.out_of)! : null;
      if (!work.has(k)) {
        work.set(k, { id, class_id: cls.id, subject_id: sub.id, title: r.title!.trim(), description: r.instructions?.trim() ?? '', assigned_on: isoDay(r.set_on!), due_on: isoDay(r.due_on!), max_marks: max ?? 20, graded: max !== null,
          status: 'set', created_by: r.teacher_email ? l.staff.get(lc(r.teacher_email)) : null });
        // Everyone in the class was given it, handed in or not (homework here already keeps what it has).
        if (!l.homework.has(k)) for (const s of l.roll.get(cls.id) ?? []) subs.set(`${id}|${s}`, { homework_id: id, student_id: s, handed_at: null, on_time: false, score: null, feedback: '', graded_at: null });
      }
      const st = r.admission_no ? l.students.get(lc(r.admission_no)) : undefined;
      if (!st) continue;
      const handed = r.handed_on ? isoDay(r.handed_on) : r.score ? isoDay(r.due_on!) : null;
      subs.set(`${id}|${st.id}`, { homework_id: id, student_id: st.id, handed_at: handed ? ist(handed, '18:00') : null, on_time: !!handed && handed <= isoDay(r.due_on!)!, score: r.score ? whole(r.score) : null,
        feedback: r.feedback?.trim() ?? '', graded_at: r.score || r.feedback ? ist(isoDay(r.due_on!)!, '18:00') : null });
    }
    return [
      { table: 'homework', pk: ['id'], cols: ['description', 'due_on', 'max_marks', 'graded'], rows: [...work.values()] },
      { table: 'homework_submissions', pk: ['homework_id', 'student_id'], cols: ['handed_at', 'on_time', 'score', 'feedback', 'graded_at'], rows: [...subs.values()] },
    ];
  },
  totals: (rows) => [{ label: tx('Homework'), value: String(new Set(rows.map((r) => `${classKey(r.class!)}|${norm(r.subject!)}|${lc(r.title!)}|${r.set_on}`)).size) }, { label: tx('Handed in'), value: String(rows.filter((r) => r.handed_on || r.score).length) }],
  async export(db) {
    return (await db.query<Row>(`select c.name as class, sb.name as subject, h.title, h.assigned_on::text as set_on, h.due_on::text, h.description as instructions, case when h.graded then h.max_marks::text else '' end as out_of, coalesce(u.email, '') as teacher_email,
      coalesce(s.admission_no, '') as admission_no, coalesce((x.handed_at at time zone $1)::date::text, '') as handed_on, coalesce(x.score::text, '') as score, coalesce(x.feedback, '') as feedback
      from homework h join classes c on c.id = h.class_id join subjects sb on sb.id = h.subject_id left join users u on u.id = h.created_by left join homework_submissions x on x.homework_id = h.id and x.handed_at is not null left join students s on s.id = x.student_id
      where h.status = 'set' order by h.assigned_on, c.grade, c.section, sb.name, h.title, s.admission_no`, [schoolZone()])).rows;
  },
});

type DiaryLookups = { classes: Map<string, ClassRow>; subjects: Map<string, SubjectRow>; staff: Map<string, { id: string; name: string }>; kinds: ListItem[]; here: Set<string> };
const diaryKey = (day: string, classId: string, kindKey: string, subjectId: string, text: string) => `${day}|${classId}|${kindKey}|${subjectId}|${norm(text)}`;
const diaryKind = (l: DiaryLookups, v: string | undefined) => (v?.trim() ? listKey(l.kinds, v) : 'note');
const diary = kind<DiaryLookups>({
  async load(db) {
    const st = (await db.query<{ id: string; name: string; email: string }>("select id, name, email from users where kind = 'staff' and email is not null")).rows;
    const e = (await db.query<{ date: string; class_id: string; kind: string; subject_id: string | null; text: string }>('select date::text, class_id, kind, subject_id, text from diary_entries')).rows;
    return { classes: await classMap(db), subjects: await subjectMap(db), staff: new Map(st.map((u) => [lc(u.email), u])), kinds: await savedSetting(db, 'diary.kinds'),
      here: new Set(e.map((x) => diaryKey(x.date, x.class_id, x.kind, x.subject_id ?? '', x.text))) };
  },
  check(r, l) {
    const cls = l.classes.get(classKey(r.class!)), sub = r.subject ? l.subjects.get(norm(r.subject)) : undefined;
    const day = isoDay(r.date!), k = diaryKind(l, r.kind);
    const errors = [...(!day ? [tx('Write the days as 2026-10-05 or 05/10/2026.')] : []), ...(!cls ? [tx('Class “{class}” is not set up: import classes first.', { class: r.class })] : []),
      ...(r.subject && !sub ? [tx('Subject “{subject}” is not set up: import subjects first.', { subject: r.subject })] : []),
      ...(!k ? [tx('Kind is one of the school’s: {names}.', { names: l.kinds.map((x) => x.name).join(', ') })] : []),
      ...(r.text!.trim().length > 2000 ? [tx('Keep an entry under 2,000 characters.')] : []),
      ...(r.teacher_email && !l.staff.has(lc(r.teacher_email)) ? [tx('No member of staff has the email {email}.', { email: r.teacher_email })] : [])];
    const key = day && cls && k ? diaryKey(day, cls.id, k, sub?.id ?? '', r.text!) : `${r.date}|${r.class}|${r.text}`;
    return ok(key, errors, l.here.has(key));
  },
  // An entry already here is left as it is: its remarks and who read it belong to it.
  writes: (rows, l) => [{ table: 'diary_entries', pk: ['id'], cols: [], rows: rows.flatMap((r) => {
    const cls = l.classes.get(classKey(r.class!))!, sub = r.subject ? l.subjects.get(norm(r.subject)) : undefined, day = isoDay(r.date!)!, k = diaryKind(l, r.kind)!;
    if (l.here.has(diaryKey(day, cls.id, k, sub?.id ?? '', r.text!))) return [];
    const by = r.teacher_email ? l.staff.get(lc(r.teacher_email)) : undefined;
    return [{ id: newId('dia'), class_id: cls.id, date: day, kind: k, subject_id: sub?.id ?? null, text: r.text!.trim(), created_by: by?.id ?? null, by_name: by?.name ?? tx('The school'), created_at: ist(day, '15:00'), updated_at: ist(day, '15:00') }];
  }) }],
  totals: (rows) => [{ label: tx('Entries'), value: String(rows.length) }, { label: tx('Classes'), value: String(new Set(rows.map((r) => classKey(r.class!))).size) }],
  async export(db) {
    return (await db.query<Row>(`select e.date::text, c.name as class, e.text, e.kind, coalesce(sb.name, '') as subject, coalesce(u.email, '') as teacher_email from diary_entries e join classes c on c.id = e.class_id
      left join subjects sb on sb.id = e.subject_id left join users u on u.id = e.created_by order by e.date, c.grade, c.section, e.created_at`)).rows;
  },
});

const noteId = (studentId: string, kind: string, text: string) => `hln_imp_${createHash('md5').update(`${studentId}|${kind}|${lc(text)}`).digest('hex').slice(0, 20)}`;
const healthNotes = kind<{ students: Map<string, { id: string }>; kinds: { key: string; name: string }[]; had: Set<string> }>({
  async load(db) {
    const saved = await savedSetting(db, 'health.kinds');
    return { students: await studentMap(db), kinds: saved, had: new Set((await db.query<{ id: string }>('select id from health_notes')).rows.map((r) => r.id)) };
  },
  check(r, l) {
    const s = l.students.get(lc(r.admission_no!)), k = r.kind?.trim() ? listKey(l.kinds, r.kind) : l.kinds[0]!.key;
    const errors = [...needStudent(l.students, r.admission_no!), ...(!k ? [tx('Kind is one of the school’s: {names}.', { names: l.kinds.map((x) => x.name).join(', ') })] : []), ...(r.text!.trim().length > 200 ? [tx('Keep it under 200 characters.')] : [])];
    return ok(`${lc(r.admission_no!)}|${k}|${lc(r.text!)}`, errors, !!s && !!k && l.had.has(noteId(s.id, k, r.text!)));
  },
  writes: (rows, l) => [{ table: 'health_notes', pk: ['id'], cols: ['action'], rows: rows.map((r) => {
    const sid = l.students.get(lc(r.admission_no!))!.id, k = r.kind?.trim() ? listKey(l.kinds, r.kind)! : l.kinds[0]!.key;
    return { id: noteId(sid, k, r.text!), student_id: sid, kind: k, text: r.text!.trim(), action: (r.action ?? '').trim().slice(0, 500) };
  }) }],
  totals: (rows) => [{ label: tx('Children'), value: String(new Set(rows.map((r) => lc(r.admission_no!))).size) }],
  async export(db) {
    return (await db.query<Row>('select s.admission_no, n.kind, n.text, n.action from health_notes n join students s on s.id = n.student_id order by s.admission_no, n.created_at')).rows;
  },
});

const stockItems = kind<{ ids: Map<string, string>; kinds: ListItem[] }>({
  async load(db) {
    const saved = await savedSetting(db, 'inventory.kinds');
    return { ids: new Map((await db.query<{ id: string; name: string }>('select id, name from stock_items')).rows.map((r) => [lc(r.name), r.id])), kinds: saved };
  },
  check(r, l) {
    const errors = [...([r.qty, r.low_at].some((x) => x?.trim() && (whole(x) === null || whole(x)! < 0)) ? [tx('In stock and Low at are whole numbers, like 40.')] : []), ...(r.price?.trim() && money(r.price) === null ? [tx('Price is an amount, like 250.')] : []),
      ...(r.kind?.trim() && !listKey(l.kinds, r.kind) ? [tx('Kind is one of the school’s: {names}.', { names: l.kinds.map((x) => x.name).join(', ') })] : [])];
    return ok(lc(r.name!), errors, l.ids.has(lc(r.name!)));
  },
  // The count is one opening line, so importing the file again corrects it instead of adding to it.
  writes: (rows, l) => {
    const id = (r: Row) => l.ids.get(lc(r.name!)) ?? `stk_imp_${createHash('md5').update(lc(r.name!)).digest('hex').slice(0, 20)}`;
    return [{ table: 'stock_items', pk: ['id'], cols: ['kind', 'unit', 'price', 'low_at'], rows: rows.map((r) => ({ id: id(r), name: r.name!.trim(), kind: (r.kind?.trim() && listKey(l.kinds, r.kind)) || '', unit: (r.unit ?? '').trim(), price: r.price?.trim() ? money(r.price) ?? 0 : 0, low_at: r.low_at?.trim() ? whole(r.low_at) ?? 0 : 0 })) },
      { table: 'stock_moves', pk: ['id'], cols: ['qty'], rows: rows.filter((r) => r.qty?.trim()).map((r) => ({ id: `${id(r)}_open`, item_id: id(r), qty: whole(r.qty!) ?? 0, note: '' })) }];
  },
  totals: (rows) => [{ label: tx('Items'), value: String(rows.length) }, { label: tx('Pieces'), value: String(rows.reduce((n, r) => n + (r.qty?.trim() ? whole(r.qty) ?? 0 : 0), 0)) }],
  async export(db) {
    return (await db.query<Row>(`select i.name, i.kind, i.unit, case when i.price = 0 then '' else i.price::float8::text end as price, coalesce((select sum(m.qty) from stock_moves m where m.item_id = i.id), 0)::text as qty, i.low_at::text from stock_items i where i.active order by i.name`)).rows;
  },
});

type SyllabusLookups = { classes: Map<string, ClassRow>; subjects: Map<string, SubjectRow>; states: SyllabusState[]; year: string | null; here: Map<string, string>; last: number };
const topicKey = (classId: string, subjectId: string, unit: string | undefined, title: string) => `${classId}|${subjectId}|${norm(unit ?? '')}|${norm(title)}`;
const syllabus = kind<SyllabusLookups>({
  async load(db) {
    const x = (await db.query<{ id: string; class_id: string; subject_id: string; unit: string; title: string; position: number }>('select x.id, class_id, subject_id, unit, title, position from syllabus_topics x join academic_years y on y.id = x.year_id where y.current')).rows;
    return { classes: await classMap(db), subjects: await subjectMap(db), states: await savedSetting(db, 'syllabus.states'), year: (await db.query<{ id: string }>('select id from academic_years where current')).rows[0]?.id ?? null,
      here: new Map(x.map((r) => [topicKey(r.class_id, r.subject_id, r.unit, r.title), r.id])), last: Math.max(0, ...x.map((r) => r.position)) };
  },
  check(r, l) {
    const cls = l.classes.get(classKey(r.class!)), sub = l.subjects.get(norm(r.subject!)), state = r.state?.trim() ? listKey(l.states, r.state) : '';
    const bad = [r.from, r.to, r.done_on].some((d) => d?.trim() && !isoDay(d));
    const from = r.from ? isoDay(r.from) : null, to = r.to ? isoDay(r.to) : null;
    const errors = [...(bad ? [tx('Write the days as 2026-10-05 or 05/10/2026.')] : []), ...(!l.year ? [tx('Add the school year first, in Academic year.')] : []),
      ...(!cls ? [tx('Class “{class}” is not set up: import classes first.', { class: r.class })] : []), ...(!sub ? [tx('Subject “{subject}” is not set up: import subjects first.', { subject: r.subject })] : []),
      ...(from && to && to < from ? [tx('It ends before it starts')] : []), ...(state === undefined || state === null ? [tx('State is one of the school’s: {names}.', { names: l.states.map((x) => x.name).join(', ') })] : []),
      ...(r.topic!.trim().length > 160 ? [tx('Keep a topic under 160 characters.')] : []), ...((r.unit ?? '').trim().length > 80 ? [tx('Keep a unit’s name under 80 characters.')] : []), ...((r.detail ?? '').trim().length > 1000 ? [tx('Keep the details under 1,000 characters.')] : [])];
    const key = cls && sub ? topicKey(cls.id, sub.id, r.unit, r.topic!) : `${r.class}|${r.subject}|${r.unit}|${r.topic}`;
    return ok(key, errors, l.here.has(key));
  },
  // A topic already here gets the file's plan; how far it was taught stays as the teacher marked it.
  writes: (rows, l) => [{ table: 'syllabus_topics', pk: ['id'], cols: ['detail', 'planned_from', 'planned_to', 'updated_at'], rows: rows.map((r, i) => {
    const cls = l.classes.get(classKey(r.class!))!, sub = l.subjects.get(norm(r.subject!))!, s = l.states.find((x) => x.key === (r.state?.trim() ? listKey(l.states, r.state) : ''));
    const id = l.here.get(topicKey(cls.id, sub.id, r.unit, r.topic!));
    return { id: id ?? newId('syl'), year_id: l.year, class_id: cls.id, subject_id: sub.id, unit: (r.unit ?? '').trim(), title: r.topic!.trim(), detail: (r.detail ?? '').trim(), planned_from: r.from ? isoDay(r.from) : null, planned_to: r.to ? isoDay(r.to) : null,
      position: l.last + i + 1, state: s && s.means !== 'none' ? s.key : null, done_on: s?.means === 'done' ? (r.done_on && isoDay(r.done_on)) || schoolToday() : null, updated_at: new Date().toISOString() };
  }) }],
  totals: (rows) => [{ label: tx('Topics'), value: String(rows.length) }, { label: tx('Classes'), value: String(new Set(rows.map((r) => classKey(r.class!))).size) }],
  async export(db) {
    return (await db.query<Row>(`select c.name as class, sb.name as subject, x.unit, x.title as topic, x.detail, coalesce(x.planned_from::text, '') as "from", coalesce(x.planned_to::text, '') as "to", coalesce(x.state, '') as state, coalesce(x.done_on::text, '') as done_on
      from syllabus_topics x join academic_years y on y.id = x.year_id and y.current join classes c on c.id = x.class_id join subjects sb on sb.id = x.subject_id order by c.grade, c.section, sb.name, x.planned_from nulls last, x.position`)).rows;
  },
});

type LoanLookups = { students: Map<string, { id: string }>; loans: Map<string, string>; books: Map<string, string | null>; copies: Map<string, number>; open: { key: string; book: string }[] };
const libraryLoans = kind<LoanLookups>({
  async load(db) {
    const { rows } = await db.query<{ id: string; student_id: string; title: string; due_on: string }>('select id, student_id, title, due_on::text from library_loans');
    // A loan names its title: it holds a copy of that title when the catalogue has exactly one by that name (two: neither).
    const books = new Map<string, string | null>();
    const copies = new Map<string, number>();
    for (const b of (await db.query<{ id: string; title: string; copies: number }>('select id, title, copies from library_books')).rows) { books.set(lc(b.title.trim()), books.has(lc(b.title.trim())) ? null : b.id); copies.set(b.id, b.copies); }
    const open = (await db.query<{ student_id: string; title: string; due_on: string; book_id: string }>('select student_id, title, due_on::text, book_id from library_loans where returned_on is null and book_id is not null')).rows
      .map((r) => ({ key: `${r.student_id}|${lc(r.title)}|${r.due_on}`, book: r.book_id }));
    return { students: await studentMap(db), loans: new Map(rows.map((r) => [`${r.student_id}|${lc(r.title)}|${r.due_on}`, r.id])), books, copies, open };
  },
  check(r, l) {
    const s = l.students.get(lc(r.admission_no!));
    const due = isoDay(r.due_on!);
    const errors = [...needStudent(l.students, r.admission_no!), ...(!due ? [tx('Write the due date as 2026-11-20 or 20/11/2026.')] : []), ...(r.returned_on && !isoDay(r.returned_on) ? [tx('Write the return date as 2026-11-18 or 18/11/2026.')] : [])];
    return ok(`${s?.id}|${lc(r.title!)}|${due}`, errors, !!s && l.loans.has(`${s.id}|${lc(r.title!)}|${due}`));
  },
  writes: (rows, l) => {
    const loans = rows.map((r) => {
      const sid = l.students.get(lc(r.admission_no!))!.id;
      const due = isoDay(r.due_on!)!;
      return { id: l.loans.get(`${sid}|${lc(r.title!)}|${due}`) ?? newId('lon'), student_id: sid, title: r.title, due_on: due, returned_on: r.returned_on ? isoDay(r.returned_on) : null,
        book_id: l.books.get(lc(r.title!.trim())) ?? null };
    });
    // A copy out on loan is a copy the library has: a title with more loans out than the catalogue counts has at least that many.
    const keys = new Set(loans.map((x) => `${x.student_id}|${lc(x.title!)}|${x.due_on}`));
    const out = new Map<string, number>();
    for (const o of l.open) if (!keys.has(o.key)) out.set(o.book, (out.get(o.book) ?? 0) + 1);
    for (const x of loans) if (x.book_id && !x.returned_on) out.set(x.book_id, (out.get(x.book_id) ?? 0) + 1);
    const more = [...out].filter(([id, n]) => n > (l.copies.get(id) ?? n)).map(([id, copies]) => ({ id, copies }));
    return [{ table: 'library_loans', pk: ['id'], cols: ['returned_on', 'book_id'], rows: loans }, { table: 'library_books', pk: ['id'], cols: ['copies'], rows: more }];
  },
  totals: (rows) => [{ label: tx('Loans'), value: String(rows.length) }, { label: tx('Still out'), value: String(rows.filter((r) => !r.returned_on).length) }],
  async export(db) {
    return (await db.query<Row>("select s.admission_no, l.title, l.due_on::text, coalesce(l.returned_on::text, '') as returned_on from library_loans l join students s on s.id = l.student_id order by l.due_on")).rows;
  },
});

// An item type is one of the school's (library.itemTypes, by key or name; a school that set none lends books).
const libraryBooks = kind<{ ids: Map<string, string>; types: ListItem[] }>({
  async load(db) {
    const { rows } = await db.query<{ id: string; title: string; author: string }>('select id, title, author from library_books');
    const saved = await savedSetting(db, 'library.itemTypes');
    return { ids: new Map(rows.map((r) => [`${lc(r.title)}|${lc(r.author)}`, r.id])), types: saved.length ? saved : [{ key: 'book', name: 'Book' }] };
  },
  check(r, l) {
    const copies = r.copies ? whole(r.copies) : 1;
    const problems = [
      ...(copies === null || copies < 0 ? [tx('Copies is a whole number, like 3.')] : []),
      ...(r.item_type?.trim() && !listKey(l.types, r.item_type) ? [tx('Item type is one of the library’s: {names}.', { names: l.types.map((x) => x.name).join(', ') })] : []),
      ...(r.year?.trim() && !/^\d{4}$/.test(r.year.trim()) ? [tx('Year is four digits, like 1999.')] : []),
      ...(r.price?.trim() && money(r.price) === null ? [tx('Price is an amount, like 250.')] : []),
    ];
    return ok(`${lc(r.title!)}|${lc(r.author ?? '')}`, problems, l.ids.has(`${lc(r.title!)}|${lc(r.author ?? '')}`));
  },
  // Each copy's code goes on its copy (library_keep_copies), the first also on the title so a search by it finds the title.
  writes: (rows, l) => [{ table: 'library_books', pk: ['id'], cols: ['isbn', 'category', 'shelf', 'copies', 'item_type', 'barcode', 'copy_codes', 'publisher', 'edition', 'year', 'class_no', 'price'], rows: rows.map((r) => {
    const codes = (r.barcode ?? '').split(/[,;]/).map((x) => x.trim().slice(0, 40)).filter(Boolean);
    return {
      id: l.ids.get(`${lc(r.title!)}|${lc(r.author ?? '')}`) ?? newId('bok'), title: r.title!.trim(), author: (r.author ?? '').trim(), isbn: (r.isbn ?? '').trim(),
      category: (r.category ?? '').trim() || 'General', shelf: (r.shelf ?? '').trim(), copies: r.copies ? whole(r.copies) : Math.max(1, codes.length),
      item_type: (r.item_type?.trim() && listKey(l.types, r.item_type)) || 'book', barcode: codes[0] ?? '', copy_codes: codes,
      publisher: (r.publisher ?? '').trim().slice(0, 120), edition: (r.edition ?? '').trim().slice(0, 40), year: r.year?.trim() ? Number(r.year.trim()) : null,
      class_no: (r.class_no ?? '').trim().slice(0, 40), price: r.price?.trim() ? money(r.price) ?? 0 : 0,
    };
  }) }],
  totals: (rows) => [{ label: tx('Titles'), value: String(rows.length) }, { label: tx('Copies'), value: String(rows.reduce((n, r) => n + (r.copies ? whole(r.copies) ?? 0 : Math.max(1, (r.barcode ?? '').split(/[,;]/).filter((x) => x.trim()).length)), 0)) }],
  async export(db) {
    return (await db.query<Row>(`select b.title, b.author, b.isbn, b.category, b.shelf, b.copies::text, b.item_type,
      coalesce((select string_agg(coalesce(nullif(c.barcode, ''), c.accession), ', ' order by c.added_on, c.accession) from library_copies c where c.book_id = b.id and c.status = 'shelf'), b.barcode) barcode,
      b.publisher, b.edition, coalesce(b.year::text, '') as year, b.class_no, case when b.price = 0 then '' else b.price::text end as price from library_books b order by b.title`)).rows;
  },
});

// A route's ID comes from its name, so the same route named on many rows (and in the admin) is one route; a stop's from its
// route and its name, so a rider's stop is found the same way the stops file made it.
const routeId = (name: string) => `rte_${createHash('md5').update(name.trim()).digest('hex')}`;
const stopId = (route: string, stop: string) => `stp_${createHash('md5').update(`${lc(route)}|${lc(stop)}`).digest('hex')}`;
type StopLookups = { staff: Map<string, string>; named: Map<string, string>; stops: Set<string>; slabs: ListItem[] };
const loadStops = async (db: Q) => {
  const named = (await db.query<{ id: string; name: string }>('select id, name from transport_routes')).rows;
  const stops = (await db.query<{ route: string; stop: string }>('select r.name route, s.name stop from transport_stops s join transport_routes r on r.id = s.route_id')).rows;
  return { named: new Map(named.map((r) => [lc(r.name), r.id])), stops: new Set(stops.map((s) => stopId(s.route, s.stop))), slabs: (await savedSetting(db, 'transport.slabs')) as ListItem[] };
};
const transportRoutes = kind<StopLookups>({
  async load(db) { return { staff: await staffMap(db), ...(await loadStops(db)) }; },
  check(r, l) {
    const errors = [
      ...(r.order && whole(r.order) === null ? [tx('Write the stop’s order as a number, 1 for the first stop.')] : []),
      ...[r.pickup, r.drop].filter((x) => x && !hhmm(x)).map((x) => tx('Write the time {x} as 07:10.', { x })),
      ...(r.driver_email && !l.staff.has(lc(r.driver_email)) ? [tx('No member of staff has the email {driver_email}: import staff first.', { driver_email: r.driver_email })] : []),
      ...(r.band?.trim() && !listKey(l.slabs, r.band) ? [at('band', tx('Band is one of the school’s: {names}.', { names: l.slabs.map((s) => s.name).join(', ') || '—' }))] : []),
    ];
    return ok(stopId(r.route!, r.stop!), errors, l.stops.has(stopId(r.route!, r.stop!)));
  },
  writes: (rows, l) => {
    const id = (name: string) => l.named.get(lc(name)) ?? routeId(name);
    // A route's bus and driver are on any of its rows (the first that gives one counts).
    const routes = new Map<string, Rec>();
    for (const r of rows) {
      const k = lc(r.route!);
      const was = routes.get(k) ?? { id: id(r.route!), name: r.route!.trim(), vehicle: '', driver_user_id: null };
      routes.set(k, { ...was, vehicle: was.vehicle || (r.vehicle ?? '').trim(), driver_user_id: was.driver_user_id ?? (r.driver_email ? l.staff.get(lc(r.driver_email)) ?? null : null) });
    }
    return [
      { table: 'transport_routes', pk: ['id'], cols: ['vehicle', 'driver_user_id'], rows: [...routes.values()] },
      { table: 'transport_stops', pk: ['id'], cols: ['name', 'position', 'pickup', 'drop_time', 'slab'], rows: rows.map((r, i) => ({
        id: stopId(r.route!, r.stop!), route_id: id(r.route!), name: r.stop!.trim(), position: r.order ? whole(r.order) ?? i + 1 : i + 1, pickup: r.pickup ? hhmm(r.pickup) ?? '' : '', drop_time: r.drop ? hhmm(r.drop) ?? '' : '',
        slab: (r.band?.trim() && listKey(l.slabs, r.band)) || '',
      })) },
    ];
  },
  totals: (rows) => [{ label: tx('Routes'), value: String(new Set(rows.map((r) => lc(r.route!))).size) }, { label: tx('Stops'), value: String(rows.length) }],
  async export(db) {
    const slabs = (await savedSetting(db, 'transport.slabs')) as ListItem[];
    return (await db.query<Row>(`select r.name route, s.name stop, s.position::text "order", s.pickup, s.drop_time "drop", r.vehicle, coalesce(u.email, '') driver_email, s.slab band
      from transport_stops s join transport_routes r on r.id = s.route_id left join users u on u.id = r.driver_user_id order by r.name, s.position`)).rows
      .map((r) => ({ ...r, band: slabs.find((x) => x.key === r.band)?.name ?? r.band ?? '' }));
  },
});

type RouteLookups = { students: Map<string, { id: string }>; routes: Set<string>; named: Map<string, string>; stops: Set<string> };
const transport = kind<RouteLookups>({
  async load(db) {
    const { rows } = await db.query<{ student_id: string }>('select student_id from transport_assignments');
    return { students: await studentMap(db), routes: new Set(rows.map((r) => r.student_id)), ...(await loadStops(db)) };
  },
  check(r, l) {
    const s = l.students.get(lc(r.admission_no!));
    const stop = r.stop && !l.stops.has(stopId(r.route!, r.stop)) ? [tx('{route} has no stop called {stop}: import the routes and stops first.', { route: r.route, stop: r.stop })] : [];
    return ok(lc(r.admission_no!), [...needStudent(l.students, r.admission_no!), ...stop], !!s && l.routes.has(s.id));
  },
  writes: (rows, l) => {
    const id = (name: string) => l.named.get(lc(name)) ?? routeId(name);
    const names = [...new Map(rows.map((r) => [lc(r.route!), r.route!.trim()])).values()];
    return [
      { table: 'transport_routes', pk: ['id'], cols: [], rows: names.map((name) => ({ id: id(name), name })) },
      { table: 'transport_assignments', pk: ['student_id'], cols: ['route', 'route_id', 'stop_id'], rows: rows.map((r) => ({
        student_id: l.students.get(lc(r.admission_no!))!.id, route: r.route!.trim(), route_id: id(r.route!), stop_id: r.stop ? stopId(r.route!, r.stop) : null,
      })) },
    ];
  },
  totals: (rows) => [{ label: tx('Students on a bus'), value: String(rows.length) }, { label: tx('Routes'), value: String(new Set(rows.map((r) => lc(r.route!))).size) }],
  async export(db) {
    return (await db.query<Row>(`select s.admission_no, t.route, coalesce(st.name, '') stop from transport_assignments t join students s on s.id = t.student_id
      left join transport_stops st on st.id = t.stop_id order by t.route, s.admission_no`)).rows;
  },
});

// ── staff leave balances and pick-up people ────────────────────────────────
const halfDays = (v: string) => { const n = Number(v.trim().replace(',', '.')); return Number.isFinite(n) && Number.isInteger(n * 2) && Math.abs(n) <= 366 ? n : null; };
type BalanceLookups = { staff: Map<string, string>; types: ListItem[]; year: string; had: Set<string> };
// A row adds to the leave year's balance once: importing the same sheet again changes the days, never adds them twice.
const balanceId = (uid: string, type: string, year: string) => `sla_imp_${createHash('md5').update(`${uid}|${type}|${year}`).digest('hex').slice(0, 20)}`;
const leaveBalances = kind<BalanceLookups>({
  async load(db) {
    const which = await savedSetting(db, 'staffLeave.year');
    const ay = which === 'academic' ? (await db.query<{ label: string }>('select label from academic_years where current limit 1')).rows[0]?.label : undefined;
    const had = (await db.query<{ id: string }>("select id from staff_leave_adjustments where id like 'sla_imp_%'")).rows;
    return { staff: await staffMap(db), types: await savedSetting(db, 'staffLeave.types') as ListItem[], year: ay ?? schoolToday().slice(0, 4), had: new Set(had.map((r) => r.id)) };
  },
  check(r, l) {
    const uid = l.staff.get(lc(r.email!));
    const type = listKey(l.types, r.type!);
    const errors = [
      ...(!uid ? [tx('No member of staff has the email {email}: import staff first.', { email: r.email })] : []),
      ...(!type ? [tx('Leave type is one of the school’s: {names}.', { names: l.types.map((x) => x.name).join(', ') })] : []),
      ...(halfDays(r.days!) === null ? [tx('Days is a number of whole or half days, like 4 or 4.5.')] : []),
    ];
    const year = r.year?.trim() || l.year;
    return ok(`${lc(r.email!)}|${type}|${year}`, errors, !!uid && !!type && l.had.has(balanceId(uid, type, year)));
  },
  writes: (rows, l) => [{ table: 'staff_leave_adjustments', pk: ['id'], cols: ['days', 'note'], rows: rows.map((r) => {
    const uid = l.staff.get(lc(r.email!))!;
    const type = listKey(l.types, r.type!)!;
    const year = r.year?.trim() || l.year;
    return { id: balanceId(uid, type, year), user_id: uid, type, year_label: year, days: halfDays(r.days!), note: (r.note ?? '').trim() || 'Brought from the old system' };
  }) }],
  totals: (rows) => [{ label: tx('Balances'), value: String(rows.length) }, { label: tx('Staff'), value: String(new Set(rows.map((r) => lc(r.email!))).size) }],
  async export(db) {
    return (await db.query<Row>("select u.email, a.type, a.days::text days, a.year_label as year, a.note from staff_leave_adjustments a join users u on u.id = a.user_id where a.id like 'sla_imp_%' order by u.email, a.type")).rows;
  },
});

const pickupId = (studentId: string, name: string) => `pkp_imp_${createHash('md5').update(`${studentId}|${lc(name)}`).digest('hex').slice(0, 20)}`;
const pickupPeople = kind<{ students: Map<string, { id: string }>; had: Set<string> }>({
  async load(db) {
    const had = (await db.query<{ id: string }>('select id from pickup_people')).rows;
    return { students: await studentMap(db), had: new Set(had.map((r) => r.id)) };
  },
  check(r, l) {
    const s = l.students.get(lc(r.admission_no!));
    const errors = [...needStudent(l.students, r.admission_no!), ...(r.phone?.trim() && !digits(r.phone) ? [badPhone(r.phone)] : [])];
    return ok(`${lc(r.admission_no!)}|${lc(r.name!)}`, errors, !!s && l.had.has(pickupId(s.id, r.name!)));
  },
  writes: (rows, l) => [{ table: 'pickup_people', pk: ['id'], cols: ['relation', 'phone', 'active'], rows: rows.map((r) => {
    const sid = l.students.get(lc(r.admission_no!))!.id;
    return { id: pickupId(sid, r.name!), student_id: sid, name: r.name!.trim(), relation: r.relation!.trim(), phone: r.phone?.trim() ? digits(r.phone) : '', active: true };
  }) }],
  totals: (rows) => [{ label: tx('People'), value: String(rows.length) }, { label: tx('Children'), value: String(new Set(rows.map((r) => lc(r.admission_no!))).size) }],
  async export(db) {
    return (await db.query<Row>('select s.admission_no, p.name, p.relation, p.phone from pickup_people p join students s on s.id = p.student_id where p.active order by s.admission_no, p.name')).rows;
  },
});

// ── family phone numbers from a contact list ───────────────────────────────
type Waiting = { id: string; name: string; student: string; class: string };
type ContactLookups = { waiting: Waiting[]; known: Set<string> };
const contacts = kind<ContactLookups>({
  async load(db) {
    const waiting = (await db.query<Waiting>(`select g.id, g.name, s.name as student, c.name as class from guardians g join student_guardians sg on sg.guardian_id = g.id
      join students s on s.id = sg.student_id join classes c on c.id = s.class_id where g.phone is null and s.status = 'active'`)).rows;
    const known = (await db.query<{ phone: string }>("select phone from guardians where phone is not null union select phone from users where phone is not null")).rows;
    return { waiting, known: new Set(known.map((r) => digits(r.phone))) };
  },
  check(r, l) {
    const d = digits(r.phone!);
    if (!d) return ok(lc(r.name!), [badPhone(r.phone!)], false);
    // A number the school already has is skipped, not an error: a group's list has every parent in it.
    if (l.known.has(d)) return ok(d, [], true);
    const found = matchFamily(r, l.waiting);
    const errors = found.length === 1 ? [] : found.length === 0
      ? [r.student ? tx('No family without a phone is called “{name}” for {student}.', { name: r.name!.trim(), student: r.student.trim() }) : tx('No family without a phone is called “{name}”.', { name: r.name!.trim() })]
      : [tx('{length} families without a phone are called “{p1}”: add the child’s name or class to tell them apart.', { length: found.length, p1: r.name!.trim() })];
    return ok(d, errors, false);
  },
  writes(rows, l) {
    const out: Rec[] = [];
    for (const r of rows) {
      const d = digits(r.phone!);
      const found = l.known.has(d) ? [] : matchFamily(r, l.waiting);
      if (found.length === 1) out.push({ id: found[0]!.id, phone: d });
    }
    return [{ table: 'guardians', pk: ['id'], cols: ['phone'], rows: out }];
  },
  totals(rows, l) {
    const matched = rows.filter((r) => !l.known.has(digits(r.phone!)) && matchFamily(r, l.waiting).length === 1).length;
    return [{ label: tx('Families given a phone'), value: String(matched) }, { label: tx('Already known'), value: String(rows.filter((r) => l.known.has(digits(r.phone!))).length) }];
  },
  async notes(db) {
    const n = await withoutPhone(db);
    return n ? [tx('{n, plural, one {# student still has} other {# students still have}} no family phone. Their families cannot sign in until one is added.', { n })] : [];
  },
  async export(db) {
    return (await db.query<Row>(`select distinct on (g.id) g.name, g.phone, s.name as student, c.name as class from guardians g join student_guardians sg on sg.guardian_id = g.id
      join students s on s.id = sg.student_id join classes c on c.id = s.class_id where g.phone is not null order by g.id, s.name`)).rows;
  },
});

/** Active students whose main guardian has no phone: their families cannot sign in yet. */
async function withoutPhone(db: Q): Promise<number> {
  return Number((await db.query<{ n: string }>("select count(distinct s.id) n from students s join student_guardians sg on sg.student_id = s.id and sg.is_primary join guardians g on g.id = sg.guardian_id where s.status = 'active' and g.phone is null")).rows[0]!.n);
}

/** The families without a phone this contact could be: by the guardian's name, narrowed by the child and class when given. */
function matchFamily(r: Row, waiting: Waiting[]): Waiting[] {
  const named = waiting.filter((w) => norm(w.name) === norm(r.name!));
  const byChild = r.student ? named.filter((w) => norm(w.student) === norm(r.student!)) : named;
  const byClass = r.class ? byChild.filter((w) => classKey(w.class) === classKey(r.class!)) : byChild;
  // One guardian with two children appears twice: it is still one family.
  return [...new Map(byClass.map((w) => [w.id, w])).values()];
}

export const KINDS: Record<string, Impl<never>> = {
  years, terms, reporting_periods: reportingPeriods, holidays, subjects, classes, class_subjects: classSubjects, options, student_options: studentOptions, periods, staff, students, admissions, fee_heads: feeHeads, fee_structures: feeStructures, fee_dues: feeDues, payments, attendance, marks, homework, health_notes: healthNotes, stock_items: stockItems, syllabus, diary, timetable, library_loans: libraryLoans, library_books: libraryBooks, transport_routes: transportRoutes, transport, contacts, leave_balances: leaveBalances, pickup_people: pickupPeople,
} as unknown as Record<string, Impl<never>>;
