/** Days as YYYY-MM-DD and the school's "today" (locale.ts: the school's own time zone). All "today" logic goes through these. */
import { readingLocale, textLang } from './i18n.js';
import { schoolLocale } from './locale.js';

export function parseDay(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}

export function addDays(day: string, n: number): string {
  const d = parseDay(day);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 0 Sunday .. 6 Saturday. */
export function weekday(day: string): number {
  return parseDay(day).getUTCDay();
}

export const DEFAULT_OFF_DAYS: readonly number[] = [0];

export function isSchoolDay(day: string, offDays: readonly number[] = DEFAULT_OFF_DAYS): boolean {
  return !offDays.includes(weekday(day));
}

/** The latest school day on or before `day`. */
export function latestSchoolDay(day: string, offDays: readonly number[] = DEFAULT_OFF_DAYS): string {
  let d = day;
  for (let i = 0; i < 8 && !isSchoolDay(d, offDays); i++) d = addDays(d, -1);
  return d;
}

/** The `n` school days ending at `end` (inclusive if it is one), oldest first. */
export function schoolDaysEnding(end: string, n: number, offDays: readonly number[] = DEFAULT_OFF_DAYS): string[] {
  const out: string[] = [];
  let d = latestSchoolDay(end, offDays);
  while (out.length < n) {
    out.push(d);
    d = latestSchoolDay(addDays(d, -1), offDays);
  }
  return out.reverse();
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The day's name or date in the reader's language; English keeps its own short form ("Wed 14 Oct"). */
const inWords = (day: string, english: string, opts: Intl.DateTimeFormatOptions): string => {
  const lang = textLang();
  return lang === 'en' ? english : new Intl.DateTimeFormat(readingLocale(lang, schoolLocale(), schoolLocale().split('-')[1] ?? ''), { ...opts, timeZone: 'UTC' }).format(parseDay(day));
};

export function dayName(day: string, short = false): string {
  const n = DAY_NAMES[weekday(day)]!;
  return inWords(day, short ? n.slice(0, 3) : n, { weekday: short ? 'short' : 'long' });
}

/** "14 Oct" */
export function dayMonth(day: string): string {
  const d = parseDay(day);
  return inWords(day, `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`, { day: 'numeric', month: 'short' });
}

/** "Wed 14 Oct" */
export function dayLabel(day: string): string {
  return `${dayName(day, true)} ${dayMonth(day)}`;
}

/** "Pupil" → "Pupils", "Class" → "Classes", "Batch" → "Batches", "Nursery" → "Nurseries". ponytail: regular English plurals only. */
export const plural = (word: string): string =>
  /(s|x|z|ch|sh)$/i.test(word) ? `${word}es` : /[^aeiou]y$/i.test(word) ? `${word.slice(0, -1)}ies` : `${word}s`;

// ponytail: the titles schools write in English and in India; another country's go here when its schools use them.
const TITLE = /^(dr|mr|mrs|ms|mx|miss|prof|sir|smt|shri|sri|kum)\.?$/i;
/** A person's own names, without the title written before them ("Dr. Meenakshi Raghavan" → ["Meenakshi", "Raghavan"]). */
const ownNames = (name: string): string[] => { const words = name.split(/\s+/).filter(Boolean); const at = words.findIndex((w) => !TITLE.test(w)); return at < 0 ? words : words.slice(at); };
/** The name to greet someone by: their first own name, not their title. */
export const firstName = (name: string): string => ownNames(name)[0] ?? '';

export function initials(name: string): string {
  return ownNames(name)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
}

/** Whether someone born on `dob` has reached `age` years by `today` (ISO days; born on 29 February, they turn a year older on 1 March). */
export function hasReachedAge(dob: string, today: string, age: number): boolean {
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  const then = `${String(y - age).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return dob <= then;
}

/**
 * A tax year from its first day (`starts`, month-day: 04-01 in India, 01-01 in most countries): the year that holds `day`, as the
 * calendar year it starts in. Its span runs to the day before the next one starts; its label is 2026 or 2026-27.
 */
export const taxYearOf = (day: string, starts: string): number => Number(day.slice(0, 4)) - (day.slice(5) < starts ? 1 : 0);
export function taxYearSpan(year: number, starts: string): { from: string; to: string; label: string } {
  const from = `${year}-${starts}`;
  return { from, to: addDays(`${year + 1}-${starts}`, -1), label: starts === '01-01' ? String(year) : `${year}-${String((year + 1) % 100).padStart(2, '0')}` };
}
