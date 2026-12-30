import { z } from 'zod';
import { GradeNo } from './grades.js';
import { ListItem } from './lists.js';
import type { KeptFile } from './campus.js';

/**
 * The syllabus (docs/preschool-plan.md §4.3): what each class learns this year, planned by month or week and marked as it is
 * taught. It hangs on the class and the subject (or learning area) only, so it works with no timetable and no exams.
 */
export const SYLLABUS_MEANS = ['none', 'started', 'done'] as const;
export const SyllabusState = ListItem.extend({ means: z.enum(SYLLABUS_MEANS) });
export type SyllabusState = z.infer<typeof SyllabusState>;
export const DEFAULT_SYLLABUS_STATES: SyllabusState[] = [
  { key: 'planned', name: 'Not started', means: 'none' }, { key: 'started', name: 'Started', means: 'started' }, { key: 'done', name: 'Done', means: 'done' },
];
/** The school's states: exactly one a topic starts in, and at least one that means it was taught. */
export const SyllabusStates = z.array(SyllabusState).min(2).max(8)
  .refine((l) => new Set(l.map((s) => s.key)).size === l.length, 'Two states have the same key')
  .refine((l) => l.filter((s) => s.means === 'none').length === 1, 'One state, and only one, means not started')
  .refine((l) => l.some((s) => s.means === 'done'), 'One state must mean done');
/** A learning goal a topic can be tied to, for the grades it is meant for (none: every grade). */
export const LearningGoal = z.object({ key: ListItem.shape.key, name: z.string().trim().min(1, 'Write the goal').max(200), group: z.string().trim().max(80).default(''), grades: z.array(GradeNo).max(25).default([]) });
export type LearningGoal = z.infer<typeof LearningGoal>;
export const LearningGoals = z.array(LearningGoal).max(120).refine((l) => new Set(l.map((g) => g.key)).size === l.length, 'Two goals have the same key');
export const goalsFor = (goals: readonly LearningGoal[], grade: number | null): LearningGoal[] => goals.filter((g) => !g.grades.length || (grade !== null && g.grades.includes(grade)));

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a day').nullable().default(null);
const inOrder = (b: { from: string | null; to: string | null }, ctx: z.RefinementCtx) => {
  if (b.from && b.to && b.to < b.from) ctx.addIssue({ code: 'custom', path: ['to'], message: 'It ends before it starts' });
};
const Topic = { unit: z.string().trim().max(80).default(''), detail: z.string().trim().max(1000).default(''), goals: z.array(z.string().max(32)).max(20).default([]), from: Day, to: Day };
/** New topics: one or many at once, for one class or several sections of it. */
export const SyllabusAdd = z.object({ classIds: z.array(z.string().min(1).max(60)).min(1, 'Choose a class').max(20), subjectId: z.string().min(1, 'Choose the subject').max(60),
  titles: z.array(z.string().trim().min(1).max(160)).min(1, 'Write at least one topic').max(60), ...Topic }).superRefine(inOrder);
export type SyllabusAdd = z.infer<typeof SyllabusAdd>;
export const SyllabusEdit = z.object({ title: z.string().trim().min(1, 'Write the topic').max(160), ...Topic }).superRefine(inOrder);
export type SyllabusEdit = z.infer<typeof SyllabusEdit>;
export const SyllabusCopy = z.object({ fromClassId: z.string().min(1, 'Choose a class').max(60), toClassId: z.string().min(1, 'Choose a class').max(60),
  subjectId: z.string().max(60).nullable().default(null) });
export type SyllabusCopy = z.infer<typeof SyllabusCopy>;
export const SyllabusMark = z.object({ state: z.string().min(1).max(32), note: z.string().trim().max(500).default(''), fileIds: z.array(z.string().max(60)).max(5).default([]) });
export type SyllabusMark = z.infer<typeof SyllabusMark>;
/** A class's plan for one subject: sent for approval, approved or declined, where the school asks for that. */
export const SyllabusPlanRef = z.object({ classId: z.string().min(1).max(60), subjectId: z.string().min(1).max(60) });
export type SyllabusPlanRef = z.infer<typeof SyllabusPlanRef>;
export const SYLLABUS_PLAN_STATES = ['draft', 'pending', 'approved'] as const;
export type SyllabusPlanState = (typeof SYLLABUS_PLAN_STATES)[number];

export interface SyllabusTopicRow {
  id: string; classId: string; className: string; subjectId: string; subjectName: string;
  unit: string; title: string; detail: string; goals: string[]; from: string | null; to: string | null;
  state: string; stateName: string; means: (typeof SYLLABUS_MEANS)[number];
  /** Its planned time is over and it is not done. */
  late: boolean;
  doneOn: string | null; note: string; files: KeptFile[]; markedBy: string;
}
export interface SyllabusPage {
  topics: SyllabusTopicRow[];
  /** Per subject, while plans are approved first. */
  plans: { subjectId: string; state: SyllabusPlanState; note: string }[];
}
/** How far one class is in one subject: `due` is what should be done by today. */
export interface SyllabusCoverage { classId: string; className: string; grade: number; subjectId: string; subjectName: string; topics: number; done: number; started: number; due: number; late: number; plan: SyllabusPlanState }
/** The teacher's week in the app: what is planned now, what is late and what is started, class by class. */
export interface SyllabusWeek { from: string; to: string; states: { key: string; name: string; means: SyllabusState['means'] }[]; topics: SyllabusTopicRow[] }
/** What a family reads: what the class is learning now and what it finished lately. */
export interface FamilyLearning { from: string; to: string; topics: { id: string; subject: string; unit: string; title: string; detail: string; note: string; done: boolean; files: KeptFile[] }[] }
