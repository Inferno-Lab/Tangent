import { z } from 'zod';

/**
 * A class's place on the school's ladder is a number, kept inside: 1 is Class 1 and the early years count down from 0. People
 * only ever see names: the school's own (`gradeChoices`), or these where the school has no class there yet.
 */
export const GRADE_MIN = -5;
export const GRADE_MAX = 20;
export const GradeNo = z.number({ message: 'Choose a grade' }).int().min(GRADE_MIN, 'Choose a grade').max(GRADE_MAX, 'Choose a grade');

/** The early years by every name schools write them, the usual name of each first. */
const EARLY: [grade: number, names: string[]][] = [
  [-5, ['Infant', 'Infants']],
  [-4, ['Toddler', 'Toddlers', 'Mother Toddler']],
  [-3, ['Playgroup', 'Play School', 'Pre-Nursery', 'PG']],
  [-2, ['Nursery', 'Pre-KG', 'Balvatika 1']],
  [-1, ['LKG', 'Jr KG', 'Junior KG', 'Lower KG', 'KG 1', 'Balvatika 2', 'Pre-Primary 1']],
  [0, ['UKG', 'Sr KG', 'Senior KG', 'Upper KG', 'KG 2', 'Balvatika 3', 'Pre-Primary 2', 'KG', 'Kindergarten', 'Reception']],
];
const plain = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, '');
const BY_NAME = new Map(EARLY.flatMap(([grade, names]) => names.map((name) => [plain(name), { grade, name }] as const)));
const ROMAN: Record<string, string> = { i: '1', ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10', xi: '11', xii: '12' };
// The longest name first, so "KG 1 A" is KG 1 and not KG with a section "1a".
const PARTS = new RegExp(`^(\\d{1,2}|${[...BY_NAME.keys()].sort((a, b) => b.length - a.length).join('|')})([a-z]{0,3})$`);

/** "8 A", "8A", "VIII-A", "Class 8 - A" and "Std. 8 A" are one class; so are "Jr. KG A" and "Jr KG-A". */
export function classKey(v: string): string {
  const t = v.toLowerCase().replace(/\b(class|std|standard|grade|section|sec)\b\.?/g, ' ').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
  if (t[0] && ROMAN[t[0]]) t[0] = ROMAN[t[0]]!;
  return t.join('');
}
/** A class's name read as its grade, the grade's own name and its section: "VIII-A" is 8, "8" and "A"; "Jr KG" is -1, "Jr KG" and "". */
export function classParts(v: string): { grade: number; name: string; section: string } | null {
  const x = PARTS.exec(classKey(v));
  if (!x) return null;
  const early = BY_NAME.get(x[1]!);
  return { grade: early?.grade ?? Number(x[1]), name: early?.name ?? String(Number(x[1])), section: x[2]!.toUpperCase() };
}
/** A grade on its own ("9", "IX", "LKG", "Playgroup"), or null. */
export function gradeOfName(v: string): number | null {
  const x = classParts(v);
  return x && !x.section ? x.grade : null;
}
/** What a grade is called where the school has no class there: "Nursery", or the number. */
export const gradeName = (grade: number): string => EARLY.find(([g]) => g === grade)?.[1][0] ?? String(grade);

/** The grades a school teaches, from its classes, each named the school's way: "8 A" and "8 B" make grade 8 named "8";
 * "Nursery Rose" makes grade -2 named "Nursery". A name that is only a number reads "Grade 8" where it is shown. */
export function gradeChoices(classes: { grade: number; name: string; section: string }[]): { value: number; name: string }[] {
  const seen = new Map<number, string>();
  for (const c of classes) if (!seen.has(c.grade)) seen.set(c.grade, c.section && c.name.endsWith(c.section) ? c.name.slice(0, -c.section.length).replace(/[\s–-]+$/, '') || c.name : c.name);
  return [...seen].sort((a, b) => a[0] - b[0]).map(([value, name]) => ({ value, name }));
}
