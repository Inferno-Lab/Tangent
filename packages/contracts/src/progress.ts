import { z } from 'zod';
import { GradeNo } from './grades.js';
import { ListItem } from './lists.js';
import type { KeptFile } from './campus.js';

/**
 * The progress card (docs/preschool-plan.md §7.2): observed, never tested. Skills in the school's own groups, each at one of its
 * levels, with notes a teacher makes through the term, the child's own page and the parents' view. It needs no exam and no marks.
 */
export const PROGRESS_PICTURES = ['seed', 'sprout', 'bud', 'flower', 'star'] as const;
export type ProgressPicture = (typeof PROGRESS_PICTURES)[number];
export const ProgressSkill = z.object({ key: ListItem.shape.key, name: z.string().trim().min(1, 'Name the skill').max(120), group: z.string().trim().max(80).default(''), grades: z.array(GradeNo).max(25).default([]) });
export type ProgressSkill = z.infer<typeof ProgressSkill>;
export const ProgressLevel = z.object({ key: ListItem.shape.key, name: z.string().trim().min(1, 'Name the level').max(40), picture: z.enum(PROGRESS_PICTURES).default('flower') });
export type ProgressLevel = z.infer<typeof ProgressLevel>;
export const ProgressAsk = z.object({ key: ListItem.shape.key, name: z.string().trim().min(1, 'Write the question').max(120) });
export type ProgressAsk = z.infer<typeof ProgressAsk>;
const keyed = <T extends { key: string }>(l: T[]) => new Set(l.map((x) => x.key)).size === l.length;
export const ProgressSkills = z.array(ProgressSkill).max(80).refine(keyed, 'Two skills have the same key');
export const ProgressLevels = z.array(ProgressLevel).min(2).max(6).refine(keyed, 'Two levels have the same key');
export const ProgressAsks = z.array(ProgressAsk).max(12).refine(keyed, 'Two questions have the same key');
export const DEFAULT_PROGRESS_LEVELS: ProgressLevel[] = [
  { key: 'beginner', name: 'Beginner', picture: 'sprout' }, { key: 'progressing', name: 'Progressing', picture: 'bud' }, { key: 'proficient', name: 'Proficient', picture: 'flower' }];
const skill = (g: number, group: string, names: string[]): ProgressSkill[] => names.map((name, i) => ({ key: `d${g}_${i + 1}`, name, group, grades: [] }));
/** Ready skills in the five areas early-years cards share; every one can be changed, and a school's own replace them. */
export const DEFAULT_PROGRESS_SKILLS: ProgressSkill[] = [
  ...skill(1, 'Physical development', ['Runs, jumps and balances', 'Holds a crayon and uses small tools', 'Keeps clean and eats on their own']),
  ...skill(2, 'Social, emotional and ethical development', ['Shares and takes turns', 'Says how they feel', 'Helps others and follows the class’s rules']),
  ...skill(3, 'Cognitive development', ['Sorts, matches and sees patterns', 'Counts and compares', 'Asks questions and tries things out']),
  ...skill(4, 'Language and literacy', ['Listens and follows a story', 'Speaks in full sentences', 'Knows letters and their sounds']),
  ...skill(5, 'Aesthetic and cultural development', ['Draws, paints and makes things', 'Sings, dances and moves to a beat', 'Joins in festivals and stories']),
];
export const DEFAULT_CHILD_ASKS: ProgressAsk[] = [{ key: 'like', name: 'I like to' }, { key: 'friends', name: 'My friends are' }, { key: 'story', name: 'My favourite story is' }];
export const DEFAULT_PARENT_ASKS: ProgressAsk[] = [{ key: 'enjoys', name: 'What does your child enjoy at home?' }, { key: 'help', name: 'Where would you like our help?' }];
export const PROGRESS_PARTS = ['attendance', 'observations', 'child', 'parent', 'remark', 'measures'] as const;
export const skillsFor = (l: readonly ProgressSkill[], grade: number): ProgressSkill[] => l.filter((s) => !s.grades.length || s.grades.includes(grade));

const Id = z.string().min(1).max(60);
const Answers = z.record(z.string().max(32), z.string().trim().max(300));
/** What changed for some children of a class; a part left out stays as it was, and an empty level takes one back. */
export const ProgressPut = z.object({ classId: Id, termId: z.string().max(60).default(''),
  rows: z.array(z.object({ studentId: Id, ratings: z.record(z.string().max(32), z.string().max(32)).default({}), remark: z.string().trim().max(1000).optional(), child: Answers.optional() })).min(1).max(200) });
export type ProgressPut = z.input<typeof ProgressPut>;
export const ProgressSend = z.object({ classId: Id, termId: z.string().max(60).default('') });
export type ProgressSend = z.input<typeof ProgressSend>;
export const ObservationInput = z.object({ studentId: Id, on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a day'), skill: z.string().max(32).default(''),
  text: z.string().trim().min(3, 'Write what you saw').max(600), fileIds: z.array(z.string().max(60)).max(5).default([]), onCard: z.boolean().default(true) });
export type ObservationInput = z.input<typeof ObservationInput>;
export const ParentView = z.object({ termId: z.string().max(60).default(''), answers: Answers });
export type ParentView = z.input<typeof ParentView>;

export interface ObservationRow { id: string; studentId: string; studentName: string; className: string; on: string; skill: string; skillName: string; text: string; files: KeptFile[]; onCard: boolean; by: string }
export interface ProgressChild { studentId: string; name: string; rollNo: string; ratings: Record<string, string>; remark: string; child: Record<string, string>; observations: number; sentAt: string | null }
export interface ProgressPage { classId: string; className: string; terms: { id: string; name: string }[]; termId: string; skills: { key: string; name: string; group: string }[];
  levels: { key: string; name: string; picture: ProgressPicture }[]; childAsks: { key: string; name: string }[]; students: ProgressChild[] }
export interface ProgressCard { studentId: string; name: string; className: string; year: string; term: string; termId: string; sentAt: string | null; levels: ProgressPage['levels'];
  groups: { name: string; skills: { name: string; level: string; picture: ProgressPicture }[] }[]; remark: string; child: { ask: string; answer: string }[];
  /** The parents' view: what the school asks and what they wrote. */
  parent: { key: string; ask: string; answer: string }[]; observations: { on: string; skill: string; text: string; files: KeptFile[] }[];
  attendance: { present: number; days: number } | null; measures: { name: string; value: string }[] }
