import { z } from 'zod';
import { isLanguage, localizedLabels } from './i18n.js';

/**
 * Steps and approvals (docs/one-shot-plan.md §3.6.1): each request the school decides goes through the school's own steps,
 * in order. One step (anyone allowed to decide that kind) is how every school starts; a school adds steps (the bursar, then
 * the principal for a large waiver), says who takes each one, and what happens when a step waits too long.
 */
export const WORKFLOW_PROCESSES = ['leave', 'fee_waiver', 'notice', 'admission', 'photo', 'receipt_cancel', 'staff_leave', 'gate_pass', 'certificate', 'visitor', 'results', 'recheck', 'condonation', 'payroll', 'withdrawal', 'reevaluation', 'correction', 'syllabus'] as const;
export type WorkflowProcess = (typeof WORKFLOW_PROCESSES)[number];
export const PROCESS_LABELS: Record<WorkflowProcess, string> = localizedLabels({
  leave: 'Leave requests', fee_waiver: 'Fee waivers and concessions', notice: 'Notices before they go out', admission: 'Admissions',
  photo: 'Photos families send', receipt_cancel: 'Cancelled receipts', staff_leave: 'Staff leave', gate_pass: 'Gate passes (leaving early)', certificate: 'Certificates',
  visitor: 'Visitors staff invite', results: 'Exam results before they go out', recheck: 'Rechecks families ask for', condonation: 'Low attendance families ask the school to excuse', payroll: 'The month’s pay before it is paid',
  withdrawal: 'Leaving the school (transfer certificate)', reevaluation: 'Papers families ask to have marked again', correction: 'Corrections families ask for on a child’s record', syllabus: 'Syllabus plans before they are taught',
});

/** The module or feature each kind of request belongs to: a school without it has none of them, and no steps to set (null: every school). */
export const PROCESS_NEEDS: Record<WorkflowProcess, string | null> = {
  leave: 'attendance.leave', fee_waiver: 'fees', notice: 'notices', admission: 'people.admissions', photo: null, receipt_cancel: 'fees', staff_leave: 'staffAttendance.leave', gate_pass: 'visitors.gatePass',
  certificate: 'certificates', visitor: 'visitors.invites', results: 'exams', recheck: 'exams', condonation: 'attendance.condonation', payroll: 'payroll', withdrawal: 'certificates', reevaluation: 'exams', correction: 'people.corrections', syllabus: 'syllabus',
};

/** Who takes a step: whoever may decide the kind (its permissions), a role, one named person, or the child's class teacher. */
export const STEP_ACTORS = ['permission', 'role', 'person', 'classTeacher', 'lineManager'] as const;
export const STEP_ACTOR_LABELS: Record<(typeof STEP_ACTORS)[number], string> = localizedLabels({
  permission: 'Anyone allowed to decide it', role: 'Someone with a role', person: 'One person', classTeacher: 'The child’s class teacher',
  lineManager: 'The line manager of the person who asked',
});
/** When a step waits longer than its days: remind whoever takes it, let anyone allowed to decide the kind take it, or approve it. */
export const STEP_TIMEOUTS = ['remind', 'escalate', 'approve'] as const;
export const STEP_TIMEOUT_LABELS: Record<(typeof STEP_TIMEOUTS)[number], string> = localizedLabels({
  remind: 'Remind them', escalate: 'Anyone allowed to decide may take it', approve: 'Approve it',
});

export const StepDef = z.object({
  key: z.string().regex(/^[a-z0-9_-]{1,24}$/),
  name: z.string().trim().min(1, 'Name the step').max(40),
  names: z.record(z.string().refine(isLanguage), z.string().trim().max(40)).optional(),
  who: z.enum(STEP_ACTORS).default('permission'),
  /** The role's key or the person's id, for `role` and `person`. */
  ref: z.string().max(40).optional(),
  /** The step is only needed when the request's amount is above this (whole units of the school's currency). */
  above: z.number().int().min(0).optional(),
  days: z.number().int().min(1).max(60).optional(),
  then: z.enum(STEP_TIMEOUTS).optional(),
}).refine((s) => !['role', 'person'].includes(s.who) || !!s.ref, { message: 'Choose who takes this step', path: ['ref'] });
export type StepDef = z.infer<typeof StepDef>;

const Steps = z.array(StepDef).min(1).max(6).refine((l) => new Set(l.map((s) => s.key)).size === l.length, 'Two steps have the same key').optional();
export const WorkflowsSetting = z.object(Object.fromEntries(WORKFLOW_PROCESSES.map((p) => [p, Steps])) as Record<WorkflowProcess, typeof Steps>);
export type WorkflowsSetting = z.infer<typeof WorkflowsSetting>;

export const DEFAULT_STEP: StepDef = { key: 'decide', name: 'Decide', who: 'permission' };

/**
 * Who decides each kind before a school changes it (Approvals → Settings shows these and the school edits them): a child's
 * leave and early pick-up go to their class teacher, a member of staff's leave to their line manager, and after the days each
 * step allows, anyone allowed to decide the kind may take it. The rest go to anyone allowed to decide them.
 */
export const DEFAULT_WORKFLOWS: Partial<Record<WorkflowProcess, StepDef[]>> = {
  leave: [{ key: 'class-teacher', name: 'Class teacher', who: 'classTeacher', days: 2, then: 'escalate' }],
  gate_pass: [{ key: 'class-teacher', name: 'Class teacher', who: 'classTeacher', days: 1, then: 'escalate' }],
  staff_leave: [{ key: 'line-manager', name: 'Line manager', who: 'lineManager', days: 2, then: 'escalate' }],
  // A child leaving takes their transfer certificate once the accounts say nothing is owed (a school with no accountant skips to the next).
  // What a family sends about their child's record goes to the office that keeps it; the head takes what waits too long.
  photo: [{ key: 'office', name: 'Office', who: 'role', ref: 'office', days: 2, then: 'escalate' }],
  correction: [{ key: 'office', name: 'Office', who: 'role', ref: 'office', days: 2, then: 'escalate' }],
  // A certificate is prepared by the office and signed by the head (a school with no office, or no head, skips that step).
  certificate: [{ key: 'prepare', name: 'Office prepares', who: 'role', ref: 'office', days: 2, then: 'escalate' }, { key: 'sign', name: 'Head signs', who: 'role', ref: 'principal' }],
  withdrawal: [{ key: 'dues',name: 'Accounts check the dues', who: 'role', ref: 'accountant', days: 2, then: 'escalate' }, { key: 'issue', name: 'Issue', who: 'permission' }],
};

/** A kind's steps as a school starts with them. */
export const defaultSteps = (kind: string): StepDef[] => DEFAULT_WORKFLOWS[kind as WorkflowProcess] ?? [DEFAULT_STEP];

/** The steps a request goes through: the school's for its kind (those its amount calls for), else the kind's starting steps. */
export function stepsFor(setting: WorkflowsSetting | undefined, kind: string, amount?: number): StepDef[] {
  const own = (setting as Record<string, StepDef[] | undefined> | undefined)?.[kind];
  const steps = (own?.length ? own : defaultSteps(kind)).filter((s) => s.above === undefined || (amount ?? 0) > s.above);
  return steps.length ? steps : [DEFAULT_STEP];
}

/** One step taken: who, when, what they said. */
export interface StepDone { key: string; name: string; by: string; at: string; note: string }
