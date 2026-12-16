import { z } from 'zod';
import { bestOf, roundPct } from './grading.js';
import { isLanguage } from './i18n.js';

/**
 * How a year's result is made (docs/module-plan.md §4 F): the parts a subject is marked in, which kinds of exam feed each, what
 * a student must reach, the marks the school may add, and what follows. All of it is the school's data, one structure per year
 * group; a country's or a board's own numbers come from its pack. A year group with none keeps the plain weighted average
 * (exams.weights).
 */
const Names = z.record(z.string().refine(isLanguage), z.string().trim().max(60)).optional();
const Key = z.string().regex(/^[a-z0-9_-]{1,32}$/i);

/** What a part names, beside the kinds of exam, to count the subject's marked homework (a notebook or portfolio mark). */
export const HOMEWORK_MARKS = 'homework';

export const AssessmentPart = z.object({
  key: Key,
  name: z.string().trim().min(1, 'Name the part').max(60),
  names: Names,
  /** What the part counts in the subject's total: 80 and 20, or 70 and 30. */
  max: z.number().min(1).max(1000),
  /** The kinds of exam (exams.types) whose marks feed it, and HOMEWORK_MARKS for the subject's marked homework. */
  kinds: z.array(z.string().max(32)).min(1, 'Choose the exams that count').max(12),
  how: z.enum(['average', 'best', 'latest']).default('average'),
  /** With `best`: how many of them count. */
  best: z.number().int().min(1).max(12).default(1),
  /** What a student must reach in this part alone, whatever the total; 0: nothing. */
  passPct: z.number().min(0).max(100).default(0),
});
export type AssessmentPart = z.infer<typeof AssessmentPart>;

export const AssessmentStructure = z.object({
  key: Key,
  name: z.string().trim().min(1, 'Name it').max(60),
  names: Names,
  /** The year groups it is for; none: every year group no other one names. */
  grades: z.array(z.number().int().min(-3).max(20)).max(20).default([]),
  /** Only for subjects of these kinds (classes.subjectKinds): one with a practical has other parts; none: every subject. */
  subjectKinds: z.array(z.string().max(32)).max(10).default([]),
  parts: z.array(AssessmentPart).min(1, 'Add a part').max(10),
  passPct: z.number().min(0).max(100).default(0),
  /** The whole result must reach this too; 0: the subjects alone decide. */
  overallPct: z.number().min(0).max(100).default(0),
  /** Marks (out of 100) that may be added to bring a subject up to its pass, in at most so many subjects. */
  graceMarks: z.number().min(0).max(20).default(0),
  graceSubjects: z.number().int().min(0).max(10).default(0),
  /** A student who fails up to so many subjects sits them again; more, and they repeat the year. */
  retakeUpTo: z.number().int().min(0).max(15).default(0),
  /** The share of days a student must attend to sit the final exams; 0: none. */
  minAttendancePct: z.number().min(0).max(100).default(0),
  /**
   * Whether a student who does not pass may be held back: yes; only after a re-exam they also fail (India's rule for V and
   * VIII); or never (no detention: they move up, their subjects say what they did not pass).
   */
  detention: z.enum(['yes', 'afterRetake', 'never']).default('yes'),
  /** The kind of exam (exams.types) that is the re-exam: passing it passes the subject; ''  none. */
  retakeKind: z.string().max(32).default(''),
  /** The school's own words for each outcome ("Promoted", "Compartment", "Detained"); none: the usual ones. */
  words: z.object(Object.fromEntries(['passed', 'grace', 'retake', 'repeat'].map((k) => [k, z.string().trim().max(60).optional()])) as Record<'passed' | 'grace' | 'retake' | 'repeat', z.ZodOptional<z.ZodString>>).default({}),
}).refine((s) => new Set(s.parts.map((p) => p.key)).size === s.parts.length, { message: 'Two parts have the same key', path: ['parts'] });
export type AssessmentStructure = z.infer<typeof AssessmentStructure>;
export const AssessmentStructures = z.array(AssessmentStructure).max(30).refine((l) => new Set(l.map((s) => s.key)).size === l.length, 'Two have the same key');

/** An area reported beside the marks (art, discipline, a skill, a reflection): rated on the school's own scale, or written. */
export const ReportArea = z.object({
  key: Key,
  name: z.string().trim().min(1, 'Name the area').max(80),
  names: Names,
  /** What it is listed under on the report ("Personal qualities"). */
  group: z.string().trim().max(60).default(''),
  grades: z.array(z.number().int().min(-3).max(20)).max(20).default([]),
  /** The ratings to choose from, best first; none: the teacher writes a sentence. */
  scale: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
});
export type ReportArea = z.infer<typeof ReportArea>;
export const ReportAreas = z.array(ReportArea).max(80).refine((l) => new Set(l.map((s) => s.key)).size === l.length, 'Two have the same key');

const forGrade = (grades: readonly number[], grade: number | null) => !grades.length || (grade !== null && grades.includes(grade));

export const areasFor = (areas: readonly ReportArea[], grade: number | null): ReportArea[] => areas.filter((a) => forGrade(a.grades, grade));

/** The structure for a subject of a year group: the most particular first (its year group and kind, its year group, its kind, any). */
export function structureFor(list: readonly AssessmentStructure[], grade: number | null, subjectKind = ''): AssessmentStructure | null {
  const score = (s: AssessmentStructure) => (s.grades.length ? 2 : 0) + (s.subjectKinds.length ? 1 : 0);
  return list.filter((s) => forGrade(s.grades, grade) && (!s.subjectKinds.length || s.subjectKinds.includes(subjectKind))).sort((a, b) => score(b) - score(a))[0] ?? null;
}

export interface SubjectMarks { subjectId: string; name: string; kind: string; credits: number | null; marks: { kind: string; pct: number; absent: boolean; on: string }[] }
export interface PartResult { key: string; name: string; max: number; got: number | null; pass: boolean }
export interface SubjectResult {
  subjectId: string; name: string; credits: number | null; parts: PartResult[]; total: number | null; max: number; pct: number | null; grace: number; pass: boolean;
  /** Sat the re-exam (the structure's retakeKind): its result is what decides the subject now. */
  retaken?: boolean;
}
/** passed with grace marks is `grace`; a school's own words for each come from its structure (`words`). */
export type YearOutcome = 'passed' | 'grace' | 'retake' | 'repeat' | 'incomplete';
export const YEAR_OUTCOMES = ['passed', 'grace', 'retake', 'repeat', 'incomplete'] as const satisfies readonly YearOutcome[];

/** A student's year, subject by subject, by the school's own structure. Marks come in as percentages, so a paper out of 50 feeds a part of 20. */
export function yearResult(list: readonly AssessmentStructure[], grade: number | null, subjects: readonly SubjectMarks[], round: 'nearest' | 'up' | 'down' = 'nearest', decimals = 0): {
  subjects: SubjectResult[]; pct: number | null; outcome: YearOutcome;
} {
  const rules = structureFor(list, grade);
  // A subject no structure is for (none named for its kind) stays out of the result.
  const out = subjects.filter((s) => structureFor(list, grade, s.kind)).map((s): SubjectResult & { needs: number; partsPass: boolean } => {
    const st = structureFor(list, grade, s.kind)!;
    const parts = st.parts.map((p): PartResult => {
      const fed = s.marks.filter((m) => p.kinds.includes(m.kind)).sort((a, b) => a.on.localeCompare(b.on));
      if (!fed.length) return { key: p.key, name: p.name, max: p.max, got: null, pass: false };
      // An exam missed counts as nothing: whether it is forgiven is a retake, never a silent better average.
      const value = (m: (typeof fed)[number]) => (m.absent ? 0 : m.pct);
      const used = p.how === 'latest' ? fed.slice(-1) : p.how === 'best' ? bestOf(fed, p.best, value) : fed;
      const pct = used.reduce((a, m) => a + value(m), 0) / used.length;
      return { key: p.key, name: p.name, max: p.max, got: Math.round(pct * p.max) / 100, pass: pct >= p.passPct - 1e-9 };
    });
    const marked = parts.filter((p) => p.got !== null);
    const max = parts.reduce((a, p) => a + p.max, 0);
    const total = marked.length === parts.length ? Math.round(marked.reduce((a, p) => a + p.got!, 0) * 100) / 100 : null;
    const raw = total === null ? null : (total / max) * 100;
    const pass = raw !== null && raw >= st.passPct - 1e-9 && parts.every((p) => p.pass);
    // Not passed, then sat the re-exam: the re-exam decides the subject (missing it is failing it).
    const re = pass || !st.retakeKind ? undefined : s.marks.filter((m) => m.kind === st.retakeKind).sort((a, b) => a.on.localeCompare(b.on)).at(-1);
    return { subjectId: s.subjectId, name: s.name, credits: s.credits, parts, total, max, pct: raw === null ? null : roundPct(raw, round, decimals), grace: 0,
      pass: pass || (!!re && !re.absent && re.pct >= st.passPct - 1e-9), ...(re ? { retaken: true } : {}),
      needs: raw === null || re ? Infinity : st.passPct - raw, partsPass: parts.every((p) => p.pass) };
  });
  // Marks added to bring a subject to its pass go where the fewest are needed; a part failed on its own is never graced.
  let left = rules?.graceSubjects ?? 0;
  for (const s of [...out].filter((x) => !x.pass && x.partsPass && x.needs <= (rules?.graceMarks ?? 0) + 1e-9).sort((a, b) => a.needs - b.needs)) {
    if (left-- <= 0) break;
    s.grace = Math.round((s.needs * s.max)) / 100;
    s.pass = true;
  }
  const whole = out.length > 0 && out.every((s) => s.total !== null);
  const pct = whole ? roundPct((out.reduce((a, s) => a + s.total! + s.grace, 0) / out.reduce((a, s) => a + s.max, 0)) * 100, round, decimals) : null;
  const failed = out.filter((s) => !s.pass);
  const graced = out.some((s) => s.grace > 0);
  const met = failed.length === 0 && pct! >= (rules?.overallPct ?? 0);
  // Held back as the school's rule allows: never (they move up), only once a re-exam is failed too, or as the retake limit says.
  const held: YearOutcome = rules?.detention === 'never' ? 'passed'
    : rules?.detention === 'afterRetake' ? (failed.some((s) => s.retaken) ? 'repeat' : 'retake')
    : failed.length > 0 && failed.length <= (rules?.retakeUpTo ?? 0) ? 'retake' : 'repeat';
  const outcome: YearOutcome = !whole ? 'incomplete' : met ? (graced ? 'grace' : 'passed') : held;
  return { subjects: out.map(({ needs: _n, partsPass: _p, ...s }) => s), pct, outcome };
}

/**
 * Where a student stands over part of the year (a term): each subject from its parts that have marks then, each scaled to
 * its own maximum, and the whole from those. Nothing marked yet: null.
 */
export function standing(list: readonly AssessmentStructure[], grade: number | null, subjects: readonly SubjectMarks[], round: 'nearest' | 'up' | 'down' = 'nearest', decimals = 0): {
  subjects: Record<string, number | null>; pct: number | null;
} {
  const r = yearResult(list, grade, subjects, round, decimals);
  const sum = (ps: PartResult[]) => ps.filter((p) => p.got !== null).reduce((a, p) => [a[0]! + p.got!, a[1]! + p.max], [0, 0]);
  const pct = ([got, max]: number[]) => (max ? roundPct((got! / max) * 100, round, decimals) : null);
  const all = r.subjects.map((s) => sum(s.parts));
  return { subjects: Object.fromEntries(r.subjects.map((s, i) => [s.subjectId, pct(all[i]!)])), pct: pct(all.reduce((a, x) => [a[0]! + x[0]!, a[1]! + x[1]!], [0, 0])) };
}

/** What an outcome is called: the school's own word for it, or the usual one (English: the server reads it out in each language). */
export function outcomeWord(st: Pick<AssessmentStructure, 'words'> | null | undefined, o: YearOutcome): string {
  return (o !== 'incomplete' && st?.words?.[o]) || OUTCOME_WORDS[o];
}
export const OUTCOME_WORDS: Record<YearOutcome, string> = {
  passed: 'Passed', grace: 'Passed with grace marks', retake: 'To retake the subjects not passed', repeat: 'To repeat the year', incomplete: 'Not complete yet',
};

/** A grade point average weighed by each subject's credits (alike where none are set). */
export function creditGpa(rows: readonly { points: number | null; credits: number | null }[]): number | null {
  const got = rows.filter((r): r is { points: number; credits: number | null } => r.points !== null);
  const w = got.reduce((a, r) => a + (r.credits ?? 1), 0);
  return w ? Math.round((got.reduce((a, r) => a + r.points * (r.credits ?? 1), 0) / w) * 100) / 100 : null;
}

// The year's result of a class, as the admin and the app read it.

export interface YearStudent {
  studentId: string; name: string; rollNo: string;
  subjects: (SubjectResult & { grade: string; points: number | null })[];
  pct: number | null; grade: string; gpa: number | null; rank: number | null; outcome: YearOutcome;
  /** The school's own word for the outcome as it set it (kept with the result), and the outcome as the reader reads it. */
  outcomeWord: string; outcomeName: string;
  /** Each term's standing (standing()), the whole and by subject id; a result kept before terms were worked out has none. */
  termPcts?: Record<string, { pct: number | null; subjects: Record<string, number | null> }>;
  /** Days attended, as a share of the days a roll was taken (null: none was). */
  attendancePct: number | null;
  /** Below what the school asks before the finals, and why they may sit them all the same. */
  short: boolean; waiver: string | null;
  remark: string;
  /** What each area was rated, by term ('' where the school has no terms) and area. */
  areas: Record<string, Record<string, string>>;
}
export interface YearResults {
  classId: string; className: string; year: string;
  /** Whether the school has said how this year group's result is made; without it there is nothing to work out here. */
  structured: boolean;
  minAttendancePct: number;
  terms: { id: string; name: string }[];
  areas: ReportArea[];
  /** When the results went out to families (null: not yet). */
  releasedAt: string | null;
  students: YearStudent[];
}

export const AreasPut = z.object({
  classId: z.string().min(1),
  /** The term rated; none for a school without terms, and for the year's remark (area ''). */
  termId: z.string().min(1).nullable().default(null),
  ratings: z.array(z.object({ studentId: z.string().min(1), area: z.string().max(32), value: z.string().trim().max(600) })).min(1).max(5000),
});
export type AreasPut = z.infer<typeof AreasPut>;
export const WaiverPut = z.object({ studentId: z.string().min(1), reason: z.string().trim().max(300) });
export type WaiverPut = z.infer<typeof WaiverPut>;
