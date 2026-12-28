import { z } from 'zod';
import { ListItem, listKey } from './lists.js';

/** The parts of the student form a school may need, leave optional or leave out (students.required, students.off). */
export const STUDENT_FORM_FIELDS = ['nameLocal', 'gender', 'house', 'admissionNo', 'rollNo', 'bloodGroup', 'address', 'feeCategory', 'photo', 'guardianRelation', 'guardianEmail', 'second'] as const;
export type StudentFormField = (typeof STUDENT_FORM_FIELDS)[number];
/** A paper the school keeps for each child: a birth certificate, a vaccination card. */
export const StudentPaper = ListItem.pick({ key: true, name: true, names: true }).extend({ needed: z.boolean().default(false) });
export type StudentPaper = z.infer<typeof StudentPaper>;
/** What came with a new student: papers seen but not kept (by key), files uploaded ahead (`new:<who>`), and the photo. */
export const PapersGiven = {
  papers: z.record(z.string().trim().min(1).max(40), z.boolean()).optional(),
  files: z.array(z.object({ doc: z.string().trim().max(40).default(''), fileId: z.string().min(1).max(40) })).max(40).optional(),
  photoId: z.string().max(40).optional(),
};

/**
 * What the school has of its papers: those ticked as seen, those with a file, and those an application brought, each under the
 * school's key for it (an application's stages name a document in words; the same words are the same paper).
 */
export function papersHeld(list: readonly StudentPaper[], ...given: Readonly<Record<string, string | null | undefined>>[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const g of given) for (const [k, day] of Object.entries(g)) { const key = listKey(list, k) ?? k; if (day && !out[key]) out[key] = day; }
  return out;
}
