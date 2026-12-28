import { gradeName } from '@tangent/contracts';
import { t } from './i18n';

/** The grades of the school on screen, by its own names; the console, with no school's classes at hand, has none. */
let own: { value: number; name: string }[] = [];
export const setSchoolGrades = (list: { value: number; name: string }[]): void => { own = list; };

/** A grade as people read it: "Grade 8", or the class's own name ("Nursery"). Never the number of an early year. */
export function gradeLabel(grade: number): string {
  const name = own.find((g) => g.value === grade)?.name ?? gradeName(grade);
  return /^\d+$/.test(name) ? t('ui.settings.grade_n', { n: name }) : name;
}
/** The grades to choose from: the school's own, with any already chosen; the whole ladder where there is no school. */
export function gradeOptions(chosen: number[] = []): { value: string; label: string }[] {
  const all = own.length ? own.map((g) => g.value) : Array.from({ length: 18 }, (_, i) => i - 5);
  return [...new Set([...all, ...chosen])].sort((a, b) => a - b).map((g) => ({ value: String(g), label: gradeLabel(g) }));
}
