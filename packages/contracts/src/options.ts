import { z } from 'zod';

/** What one class is taught: its own rows over its grade's. `set` is false where nobody has said, so every subject is offered. */
export interface TaughtRow { classId: string; subjectId: string; perWeek: number; code: string; kind: string; credits: number | null; examined: boolean; optional: boolean; set: boolean }

/** A choice students make between subjects (one-shot plan §6: a stream, a second language, an elective). */
export interface OptionGroup {
  id: string; name: string; grades: number[]; choose: number; chosenBy: 'office' | 'families'; opensOn: string | null; closesOn: string | null;
  choices: { id: string; name: string; subjects: string[]; places: number | null; taken: number }[];
  /** Students of its grades, and how many of them have not chosen yet. */
  students: number; waiting: number;
}
export interface OptionStudent { studentId: string; name: string; rollNo: string; classId: string; className: string; choiceIds: string[] }

/** The choices of some students in one group; an empty list takes a student's choice away. */
export const OptionsPut = z.object({
  students: z.array(z.object({ studentId: z.string().min(1), choiceIds: z.array(z.string().min(1)).max(12) })).min(1, 'Choose for at least one student').max(400),
});
export type OptionsPut = z.infer<typeof OptionsPut>;
