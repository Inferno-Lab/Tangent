import { Injectable, type OnModuleInit } from '@nestjs/common';
import { movedOn, type Job } from '@tangent/db';
import { PROCESS_NEEDS, admissionStages, middleStages, localizedLabels, textLang, PERMISSIONS, type AttendanceMarkDef, roundToCurrency, fmtDate, fmtMoney, initials, stepsFor, tx, WORKFLOW_PROCESSES, type ApprovalDecision, type ApprovalKind, type ApprovalRow, type Permission, type StepDef, type StepDone, type WorkflowsSetting } from '@tangent/contracts';
import { schoolContext } from '@tangent/tenancy';
import { checkSchoolChanges } from '@tangent/config-engine';
import { ApiError, forbidden, notFound } from '@tangent/nest-kit';
import { approvalText, keep, said } from './approval-text.js';
import { filesOf } from './early-years.js';
import { TenantService, type TenantCtx } from '../tenancy/tenant.js';
import { AuthService } from '../auth/auth.service.js';
import { HubService } from './hub.service.js';
import { AttendanceService, leaveOnRegister } from './attendance.service.js';
import { settleCredit, unsettleCredit } from './billing.js';
import { NoticesService } from './notices.service.js';
import { AuditService, Messenger, SettingsService, approvalHooks, statusWord } from './support.js';

interface Row {
  id: string; kind: ApprovalKind; title: string; subtitle: string; requester_name: string; requested_by: string | null; subject_ref: string | null;
  payload: Record<string, unknown>; status: ApprovalRow['status']; created_at: Date; decided_at: Date | null; decision_note?: string; decided_by_name?: string | null;
  step: number; step_at: Date; steps_done: (StepDone & { byId?: string })[]; escalated: boolean;
  /** This person may decide it though they asked for it, or took an earlier step: nobody else could. */
  alone?: boolean;
}
type Person = { id: string; name: string; permissions: readonly string[] };
/** Stands for the time limit when a step waiting too long is approved by itself. */
const SYSTEM = 'system';

const TONE: Record<ApprovalKind, ApprovalRow['tone']> = {
  leave: 'blue', fee_waiver: 'mint', attendance: 'amber', notice: 'violet', admission: 'coral', photo: 'violet', receipt_cancel: 'coral', settings: 'amber',
  staff_leave: 'blue', gate_pass: 'amber', certificate: 'mint', visitor: 'violet', results: 'mint', recheck: 'amber', condonation: 'amber', payroll: 'mint', correction: 'violet', syllabus: 'blue',
};
const ACTION = localizedLabels<Record<ApprovalKind, string>>({
  leave: 'Approve', fee_waiver: 'Approve', attendance: 'Remind', notice: 'Publish', admission: 'Approve', photo: 'Use photo', receipt_cancel: 'Cancel receipt', settings: 'Apply',
  staff_leave: 'Approve', gate_pass: 'Approve', certificate: 'Issue', visitor: 'Approve', results: 'Publish', recheck: 'Accept', condonation: 'Excuse', payroll: 'Approve', correction: 'Correct', syllabus: 'Approve',
});
// The module or feature each kind belongs to (a school without it has none of them); null: every school. The two that only change
// another kind's steps are no kinds of their own.
const { withdrawal: _leaving, reevaluation: _again, ...PROCESS_KINDS } = PROCESS_NEEDS;
const KIND_NEEDS: Record<ApprovalKind, string | null> = { ...PROCESS_KINDS, attendance: 'attendance', settings: null };
/** What a person needs to be allowed to decide each kind (a starting role holds each set: roles.test). */
const NEEDS: Record<ApprovalKind, Permission[]> = {
  leave: ['approvals.decide'], fee_waiver: ['approvals.decide', 'fees.waive'], notice: ['approvals.decide', 'notices.publish'], admission: ['approvals.decide'], attendance: ['attendance.read', 'classes.all'],
  photo: ['approvals.decide', 'students.read'], receipt_cancel: ['approvals.decide', 'fees.waive'], settings: ['approvals.decide', 'settings.manage'],
  staff_leave: ['approvals.decide'], gate_pass: ['approvals.decide'], certificate: ['approvals.decide', 'certificates.issue'], visitor: ['approvals.decide'],
  results: ['approvals.decide', 'exams.publish'], recheck: ['approvals.decide', 'exams.publish'], condonation: ['approvals.decide', 'attendance.read'], payroll: ['approvals.decide', 'payroll.read'], correction: ['approvals.decide', 'students.read'], syllabus: ['approvals.decide', 'syllabus.read'],
};
export const DECIDES: Readonly<Record<ApprovalKind, readonly Permission[]>> = NEEDS;
type Client = { query: (q: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }> };
/**
 * What a module does when one of its requests is decided: `check` before anything is saved (it may refuse, like a certificate
 * while fees are owed), `apply` inside the decision's transaction, `tell` after it (messages), and `done` the line shown.
 */
export interface ApprovalEffect {
  check?: (t: TenantCtx, r: { id: string; subject_ref: string | null; payload: Record<string, unknown> }, decision: ApprovalDecision['decision']) => Promise<void>;
  apply?: (client: Client, r: { id: string; subject_ref: string | null; payload: Record<string, unknown> }, decision: ApprovalDecision['decision'], by: { id: string; name: string }, t: TenantCtx) => Promise<void>;
  tell?: (t: TenantCtx, r: { id: string; subject_ref: string | null; payload: Record<string, unknown> }, status: string) => Promise<void>;
  done: string;
}

@Injectable()
export class ApprovalsService implements OnModuleInit {
  constructor(
    private readonly audit: AuditService,
    private readonly messenger: Messenger,
    private readonly settings: SettingsService,
    private readonly attendance: AttendanceService,
    private readonly notices: NoticesService,
    private readonly hubs: HubService,
    private readonly tenants: TenantService,
    private readonly auth: AuthService,
  ) {}

  private readonly effects = new Map<ApprovalKind, ApprovalEffect>();
  /** A module says what its kind of request does when decided (each module's service registers its own). */
  effect(kind: ApprovalKind, e: ApprovalEffect): void {
    this.effects.set(kind, e);
  }

  onModuleInit(): void {
    approvalHooks.announce = (t, id) => this.announce(t, id);
    this.hubs.handle('approvals.timeLimits', async (job: Job) => {
      const s = await this.hubs.schoolPool(job.schoolId ?? '');
      return s ? this.timeLimits(await this.tenants.resolve(s.slug)) : 'School not found.';
    });
  }

  private async toRow(t: TenantCtx, r: Row, doneText: string, steps: StepDef[]): Promise<ApprovalRow> {
    // What the person deciding looks at: a leave's papers, and the new photo itself.
    const p = r.payload as { fileIds?: string[]; fileId?: string };
    const ids = r.kind === 'leave' ? p.fileIds ?? [] : r.kind === 'photo' && p.fileId ? [p.fileId] : [];
    const lang = schoolContext.getStore()?.lang ?? 'en';
    const cur = steps[Math.min(r.step, steps.length - 1)]!;
    return {
      step: { name: cur.names?.[lang] || tx(cur.name), at: Math.min(r.step, steps.length - 1) + 1, of: steps.length, done: (r.steps_done ?? []).map((d) => ({ ...d, by: said(d.by), note: said(d.note ?? '') })) },
      id: r.id, kind: r.kind, ...approvalText(r), initials: initials(r.requester_name), tone: TONE[r.kind], action: ACTION[r.kind], doneText,
      status: r.status, createdAt: r.created_at.toISOString(), decidedAt: r.decided_at?.toISOString() ?? null,
      ...(r.alone ? { alone: true } : {}), requesterId: r.requested_by, requesterName: r.requester_name, decidedByName: r.decided_by_name ?? null, decisionNote: said(r.decision_note ?? ''),
      ...(r.kind === 'leave' ? { note: String((r.payload as { note?: string }).note ?? '') } : {}),
      ...(ids.length ? { files: (await filesOf(t, ids))(ids) } : {}),
      ...(r.kind === 'settings' ? { changes: Object.entries((r.payload as { changes?: Record<string, unknown> }).changes ?? {})
        .map(([key, after]) => ({ key, before: (r.payload as { before?: Record<string, unknown> }).before?.[key] ?? null, after })) } : {}),
    };
  }

  private async doneText(t: TenantCtx, r: Row): Promise<string> {
    if (r.kind === 'leave') return tx('Leave request reviewed');
    if (r.kind === 'fee_waiver') return (r.payload as { cancel?: boolean }).cancel ? tx('Invoice cancelled') : tx('Waiver approved');
    if (r.kind === 'receipt_cancel') return tx('Receipt cancelled');
    if (r.kind === 'admission') return tx('Admission approved');
    if (r.kind === 'photo') return tx('New photo in use');
    if (r.kind === 'settings') return tx('Setting changed');
    const own = this.effects.get(r.kind);
    if (own) return tx(own.done);
    const noticeId = (r.payload as { noticeId?: string }).noticeId;
    const n = noticeId ? await t.pool.query<{ n: string }>(
      `select count(distinct sg.guardian_id) n from notices x left join students s on x.class_id is null or s.class_id = x.class_id
       join student_guardians sg on sg.student_id = s.id where x.id = $1`, [noticeId]) : null;
    return tx('Notice sent to {n, plural, one {# family} other {# families}}', { n: Number(n?.rows[0]?.n ?? 0) });
  }

  private flow(t: TenantCtx): Promise<WorkflowsSetting> {
    return this.settings.value<WorkflowsSetting>(t, 'workflows.steps', {});
  }

  /**
   * A request's steps: the school's for its process (its kind, or the one it names, as a leaving certificate names `withdrawal`;
   * the ones its amount calls for), else the ones every school starts with.
   */
  private stepsOf(flow: WorkflowsSetting, r: Row): StepDef[] {
    const { amount } = r.payload as { amount?: unknown };
    return stepsFor(flow, this.processOf(r), typeof amount === 'number' ? amount : undefined);
  }

  private processOf(r: Row): string {
    const { process } = r.payload as { process?: unknown };
    return typeof process === 'string' ? process : r.kind;
  }

  /** Whether anyone active holds the role: a step for a role nobody holds goes to anyone allowed, never waits out its days. */
  private async held(t: TenantCtx, role: string): Promise<boolean> {
    return !!(await t.pool.query("select 1 from user_roles ur join roles ro on ro.id = ur.role_id join users u on u.id = ur.user_id and u.status = 'active' where ro.key = $1 limit 1", [role])).rowCount;
  }

  /** Whether the person a step names still works here: a step for someone who left goes to anyone allowed too. */
  private async there(t: TenantCtx, id: string | undefined): Promise<boolean> {
    return !!(await t.pool.query("select 1 from users where id = $1 and status = 'active'", [id])).rowCount;
  }

  /** Whether this person takes the request's step now: whoever the step names, or (once it waited past its days) anyone allowed. */
  private async takes(t: TenantCtx, user: Person, r: Row, flow: WorkflowsSetting, roles: () => Promise<string[]>): Promise<boolean> {
    const steps = this.stepsOf(flow, r);
    const s = steps[Math.min(r.step, steps.length - 1)]!;
    const allowed = NEEDS[r.kind].every((p) => user.permissions.includes(p));
    if (r.escalated && allowed) return true;
    if (s.who === 'role') return (await this.held(t, s.ref ?? '')) ? (await roles()).includes(s.ref ?? '') : allowed;
    if (s.who === 'person') return (await this.there(t, s.ref)) ? user.id === s.ref : allowed;
    // The child's class teacher; a request about no child, or a class with no class teacher, goes to anyone allowed to decide it.
    if (s.who === 'classTeacher') {
      const teacher = await this.classTeacherOf(t, r);
      return teacher ? teacher === user.id : allowed;
    }
    // The line manager of whoever asked; someone with no manager goes to anyone allowed to decide it.
    if (s.who === 'lineManager') {
      const manager = await this.managerOf(t, r);
      return manager ? manager === user.id : allowed;
    }
    return allowed;
  }

  /**
   * Moves an open request past a starting step for a role nobody holds (a school with no office), and gives the step it waits
   * at. The last step, and the steps a school wrote itself, are never passed over: those go to anyone allowed.
   */
  private async passOver(t: TenantCtx, r: Row): Promise<StepDef | undefined> {
    const flow = await this.flow(t);
    const steps = this.stepsOf(flow, r);
    let at = r.step;
    if (!(flow as Record<string, StepDef[] | undefined>)[this.processOf(r)]?.length) {
      while (steps[at + 1] && steps[at]!.who === 'role' && !(await this.held(t, steps[at]!.ref ?? ''))) at++;
    }
    if (at !== r.step) await t.pool.query("update approvals set step = $2, step_at = now() where id = $1 and status = 'pending' and step = $3", [r.id, at, r.step]);
    return steps[at];
  }

  private async classTeacherOf(t: TenantCtx, r: Row): Promise<string | null> {
    if (!r.subject_ref) return null;
    return (await t.pool.query<{ id: string }>("select u.id from students st join classes c on c.id = st.class_id join users u on u.id = c.class_teacher_id and u.status = 'active' where st.id = $1", [r.subject_ref])).rows[0]?.id ?? null;
  }

  private async managerOf(t: TenantCtx, r: Row): Promise<string | null> {
    // Who asked; a member of staff's own leave from before requests named their asker is about them.
    const asker = r.requested_by || (r.kind === 'staff_leave' ? r.subject_ref : null);
    if (!asker) return null;
    return (await t.pool.query<{ manager_id: string | null }>("select s.manager_id from staff s join users u on u.id = s.manager_id and u.status = 'active' where s.user_id = $1", [asker])).rows[0]?.manager_id ?? null;
  }

  /** Whether this person asked for it or took an earlier step, so a second person takes this one. */
  private second(user: Person, r: Row): boolean {
    return r.kind !== 'attendance' && (r.requested_by === user.id || (r.steps_done ?? []).some((d) => d.byId === user.id));
  }

  /** Whether nobody is left to be that second person: whoever may decide the kind, or the one the step names. */
  private async alone(t: TenantCtx, user: Person, r: Row, flow: WorkflowsSetting): Promise<boolean> {
    if (!NEEDS[r.kind].every((p) => user.permissions.includes(p))) return false;
    const out = [user.id, r.requested_by, ...(r.steps_done ?? []).map((d) => d.byId)];
    if (!(await this.settings.nobodyElse(t, NEEDS[r.kind], out))) return false;
    const steps = this.stepsOf(flow, r);
    return !(await this.takers(t, r, steps[Math.min(r.step, steps.length - 1)]!, false)).some((p) => !out.includes(p.id));
  }

  private rolesOf(t: TenantCtx, userId: string): () => Promise<string[]> {
    let got: Promise<string[]> | null = null;
    return () => (got ??= t.pool.query<{ key: string }>('select r.key from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = $1', [userId]).then((x) => x.rows.map((y) => y.key)));
  }

  /** The open requests whose step this person takes now (of the kinds the school has). */
  private async waitingFor(t: TenantCtx, user: Person, extra = ''): Promise<Row[]> {
    const [flow, kinds] = await Promise.all([this.flow(t), this.kinds(t)]);
    const { rows } = await t.pool.query<Row>(`select a.*, (select name from users u where u.id = a.decided_by) decided_by_name from approvals a where a.status = 'pending' and a.kind = any($1) ${extra} order by a.created_at, a.id limit 500`, [kinds]);
    const roles = this.rolesOf(t, user.id);
    const out: Row[] = [];
    // A request never waits for the person who asked it: someone else decides it, unless there is nobody else.
    for (const r of rows) {
      if (r.kind === 'attendance') continue;
      if (this.second(user, r)) { if (await this.alone(t, user, r, flow)) out.push({ ...r, alone: true }); } else if (await this.takes(t, user, r, flow, roles)) out.push(r);
    }
    return out;
  }

  /** The queue behind "Needs you": open requests, plus one line for classes that have not marked attendance. */
/** Request kinds the school has: a fee waiver needs Fees, a notice Notices, an admission the Admissions feature. */
  async kinds(t: TenantCtx): Promise<ApprovalKind[]> {
    const cfg = await this.settings.effective(t);
    const has = (k: string) => cfg.modules.includes(k) || cfg.features.includes(k);
    return (Object.entries(KIND_NEEDS) as [ApprovalKind, string | null][]).filter(([, need]) => !need || has(need)).map(([k]) => k);
  }

  /** The kinds this person may act on: a module the school has, and the permissions to decide it (a teacher sees no fee waivers). */
  private async mine(t: TenantCtx, perms: readonly string[]): Promise<ApprovalKind[]> {
    return (await this.kinds(t)).filter((k) => NEEDS[k].every((p) => perms.includes(p)));
  }

  async needsYou(t: TenantCtx, user: Person): Promise<ApprovalRow[]> {
    const kinds = await this.mine(t, user.permissions);
    const order = { leave: 1, staff_leave: 1, fee_waiver: 2, notice: 3 } as Record<string, number>;
    const rows = (await this.waitingFor(t, user, "and a.kind in ('leave','staff_leave','fee_waiver','notice')")).sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9)).slice(0, 8);
    const flow = await this.flow(t);
    const items = await Promise.all(rows.map(async (r) => this.toRow(t, r, await this.doneText(t, r), this.stepsOf(flow, r))));
    const unmarked = kinds.includes('attendance') ? await this.attendance.unmarked(t) : [];
    if (unmarked.length) {
      // A reminder already sent for this register stays done after a reload: the server holds it, not the page.
      const reminded = await this.attendance.remindedAt(t);
      items.splice(2, 0, {
        id: 'att_reminder', kind: 'attendance', title: tx('{n, plural, one {# class has} other {# classes have}} not marked', { n: unmarked.length }), subtitle: unmarked.map((c) => c.name).join(' · '),
        initials: 'AT', tone: 'amber', action: ACTION.attendance, doneText: tx('Reminder sent to {n, plural, one {# teacher} other {# teachers}}', { n: unmarked.length }), status: reminded ? 'approved' : 'pending', createdAt: new Date().toISOString(), decidedAt: reminded,
      });
    }
    return items;
  }

  /**
   * The Approvals page: what waits for this person (kinds they may decide), what they sent (a teacher's notice, an office
   * waiver), and what has been decided, with who decided and why.
   */
  async list(t: TenantCtx, user: Person, view: 'waiting' | 'sent' | 'decided' = 'waiting', kind?: ApprovalKind): Promise<ApprovalRow[]> {
    const flow = await this.flow(t);
    if (view === 'waiting') {
      const rows = (await this.waitingFor(t, user)).filter((r) => !kind || r.kind === kind).reverse().slice(0, 200);
      return Promise.all(rows.map(async (r) => this.toRow(t, r, await this.doneText(t, r), this.stepsOf(flow, r))));
    }
    const mine = await this.mine(t, user.permissions);
    // Decided: the kinds this person may decide, and every request they took a step on (a class teacher's leave answers).
    const where = view === 'sent' ? 'a.requested_by = $4' : "a.status <> 'pending' and (a.kind = any($3) or a.decided_by = $4 or a.steps_done @> jsonb_build_array(jsonb_build_object('byId', $4::text)))";
    const { rows } = await t.pool.query<Row>(
      `select a.*, (select name from users u where u.id = a.decided_by) decided_by_name from approvals a
       where ${where} and ($2::text is null or a.kind = $2) and a.kind = any($1) and $3::text[] is not null and $4::text is not null order by coalesce(a.decided_at, a.created_at) desc, a.id limit 200`,
      [await this.kinds(t), kind ?? null, mine, user.id]);
    return Promise.all(rows.map(async (r) => this.toRow(t, r, await this.doneText(t, r), this.stepsOf(flow, r))));
  }

  async counts(t: TenantCtx, user: Person): Promise<{ admissions: number; approvals: number; messages: number }> {
    const perms = user.permissions;
    const [cfg, kinds] = await Promise.all([this.settings.effective(t), this.mine(t, perms)]);
    const { rows } = await t.pool.query<{ admissions: string; approvals: string; messages: string }>(
      "select (select count(*) from enquiries where stage not in ('enrolled', 'declined') and (stage <> 'enquiry' or $3)) admissions, (select count(*) from approvals where status = 'pending' and kind = any($1)) approvals, (select count(distinct m.thread_id) from thread_messages m join threads x on x.id = m.thread_id where x.status = 'open' and m.from_kind = 'guardian' and m.read_at is null and ($2::text is null or x.assigned_to = $2)) messages",
      // An application counts at whatever stage the school puts it in; with no stage between, the enquiry itself is the work.
      [kinds, perms.includes('classes.all') || user.id.startsWith('support:') ? null : user.id, !middleStages(admissionStages(cfg.settings['admissions.stages'])).length]);
    // A badge for a module the school does not have would point at a page it cannot open.
    return {
      admissions: cfg.features.includes('people.admissions') && perms.includes('admissions.read') ? Number(rows[0]!.admissions) : 0,
      approvals: (await this.waitingFor(t, user)).length,
      messages: cfg.modules.includes('chat') && perms.includes('messages.read') ? Number(rows[0]!.messages) : 0,
    };
  }

  async decide(t: TenantCtx, user: Person, id: string, body: ApprovalDecision): Promise<ApprovalRow> {
    const { rows } = await t.pool.query<Row>('select * from approvals where id = $1', [id]);
    const r = rows[0];
    if (!r) throw notFound('That request');
    const flow = await this.flow(t);
    const steps = this.stepsOf(flow, r);
    const step = steps[Math.min(r.step, steps.length - 1)]!;
    const system = user.id === SYSTEM;
    const alone = !system && this.second(user, r) && (await this.alone(t, user, r, flow));
    // Undo is for whoever may decide the kind; a step for whoever the school's steps name.
    const may = system || alone || (body.decision === 'undo' ? NEEDS[r.kind].every((p) => user.permissions.includes(p)) : await this.takes(t, user, r, flow, this.rolesOf(t, user.id)));
    if (!may) throw forbidden(r.status === 'pending' && steps.length > 1 ? tx('This step is for someone else: {step}.', { step: step.names?.[textLang()] || tx(step.name) }) : 'You are not allowed to decide this kind of request.');
    // A second person decides: never the one who asked, and each step someone who has not taken one before.
    if (r.requested_by === user.id && r.kind !== 'attendance' && !alone) throw forbidden('Someone else decides a request you made.');
    if (body.decision === 'undo' ? r.status === 'pending' : r.status !== 'pending') throw new ApiError('conflict', body.decision === 'undo' ? 'That request is still open.' : 'Someone has already decided this request.');
    // The step the person saw: a colleague who took it first moved the request on, and this press was meant for that step.
    if (body.decision !== 'undo' && body.step != null && Math.min(r.step, steps.length - 1) + 1 !== body.step) throw new ApiError('conflict', tx('Someone has already taken this step.'));
    if (body.decision !== 'undo' && !alone && (r.steps_done ?? []).some((d) => d.byId === user.id)) throw forbidden('You took an earlier step: someone else takes this one.');
    // Saying yes to one's own request takes the password again; saying no, or taking it back, gives nothing away.
    if (alone && body.decision === 'approve') await this.auth.confirmPassword(t, user.id, body.password);
    const done = [...(r.steps_done ?? []), { key: step.key, name: step.name, by: user.name, byId: user.id, at: new Date().toISOString(), note: body.note ?? '', decision: body.decision }];
    // An approval with steps still to come moves to the next step; only the last one acts.
    if (body.decision === 'approve' && r.step + 1 < steps.length) {
      const moved = await t.pool.query("update approvals set step = step + 1, step_at = now(), escalated = false, steps_done = $2 where id = $1 and status = 'pending' and step = $3", [id, JSON.stringify(done), r.step]);
      if (!moved.rowCount) throw new ApiError('conflict', 'Someone has already decided this request.');
      await this.audit.record(t, { actorId: system ? null : user.id, actorName: user.name, action: alone ? 'approval.alone' : 'approval.step', entity: r.kind, entityId: id, detail: { title: r.title, step: step.name } });
      // The next step's people hear it is theirs now.
      await this.announce(t, id);
      const after = (await t.pool.query<Row>('select * from approvals where id = $1', [id])).rows[0]!;
      return this.toRow(t, after, await this.doneText(t, after), steps);
    }
    const next = body.decision === 'approve' ? 'approved' : body.decision === 'reject' ? 'rejected' : 'pending';
    if (r.kind === 'settings' && body.decision === 'undo') throw new ApiError('conflict', 'A setting that was changed is changed back from Settings.');
    const effect = this.effects.get(r.kind);
    if (effect?.check) await effect.check(t, r, body.decision);
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      // The request is held while it is decided, so two people deciding at once cannot both apply it.
      const held = (await client.query<{ status: string; step: number }>('select status, step from approvals where id = $1 for update', [id])).rows[0];
      if (!held || held.step !== r.step || (body.decision === 'undo' ? held.status === 'pending' : held.status !== 'pending')) {
        throw new ApiError('conflict', body.decision === 'undo' ? 'That request is still open.' : 'Someone has already decided this request.');
      }
      // A settings change applies while the request is held: if the settings moved on since it was asked for, nothing is decided.
      if (r.kind === 'settings' && body.decision === 'approve') {
        const p = r.payload as { changes: Record<string, unknown>; note?: string; before?: Record<string, unknown> };
        // Asked before Tangent took the setting over (or locked it): the school may no longer change it.
        const ent = t.info.entitlement;
        const gone = checkSchoolChanges(p.changes, { locks: ent.locks ?? [], overrides: ent.overrides ?? {} }, PERMISSIONS);
        if (gone.length) throw new ApiError('conflict', gone[0]!.message);
        if (movedOn(p.before ?? {}, (await this.settings.effective(t)).settings as Record<string, unknown>)) throw new ApiError('conflict', tx('Someone changed this setting after it was asked for. Decline this request, and ask again if it is still needed.'));
        await this.settings.apply(t, { id: r.requested_by ?? user.id, name: `${r.requester_name}, approved by ${user.name}` }, p.changes, p.note ?? '');
      }
      let payload = r.payload;
      if (effect?.apply) await effect.apply(client as unknown as Client, r, body.decision, { id: system ? '' : user.id, name: user.name }, t);
      if (r.kind === 'fee_waiver') payload = await this.applyWaiver(client, r, body.decision, payload);
      if (r.kind === 'notice') await this.applyNotice(client, r, body.decision, user.id);
      if (r.kind === 'photo') await this.applyPhoto(client, r, body.decision);
      if (r.kind === 'receipt_cancel') await this.applyReceiptCancel(client, r, body.decision);
      await client.query('update approvals set status = $2, decided_by = $3, decided_at = $4, payload = $5, decision_note = $6, step = $7, steps_done = $8, escalated = false, step_at = now() where id = $1',
        [id, next, body.decision === 'undo' || system ? null : user.id, body.decision === 'undo' ? null : new Date(), JSON.stringify(payload), body.decision === 'undo' ? '' : body.note ?? '',
          body.decision === 'undo' ? 0 : r.step, JSON.stringify(body.decision === 'undo' ? [] : done)]);
      await client.query('commit');
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    await this.audit.record(t, { actorId: system ? null : user.id, actorName: user.name, action: alone && body.decision === 'approve' ? 'approval.alone' : `approval.${body.decision}`, entity: r.kind, entityId: id, detail: { title: r.title } });
    if (body.decision !== 'undo' && r.kind === 'leave') await this.tellLeave(t, r, next);
    // A child's leave answers for days already marked: absent becomes leave on approval, and back again when it is undone.
    const lp = r.payload as { studentLeave?: boolean; studentId?: string; from?: string; to?: string; halfDay?: string | null };
    if (r.kind === 'leave' && lp.studentLeave && lp.studentId && lp.from && lp.to && (next === 'approved' || (body.decision === 'undo' && r.status === 'approved'))) {
      await leaveOnRegister(t.pool, await this.settings.value<AttendanceMarkDef[]>(t, 'attendance.statuses', []), { studentId: lp.studentId, from: lp.from, to: lp.to, halfDay: lp.halfDay ?? null }, next === 'approved');
    }
    if (body.decision === 'approve' && r.kind === 'receipt_cancel') await this.tellReceiptCancelled(t, r);
    if (body.decision === 'approve' && r.kind === 'notice') await this.notices.approved(t, String((r.payload as { noticeId?: string }).noticeId ?? ''), (r.payload as { tell?: boolean }).tell !== false);
    if (body.decision !== 'undo' && effect?.tell) await effect.tell(t, r, next).catch(() => undefined);
    // Undone, it waits at its first step again, past the ones nobody can take.
    if (body.decision === 'undo') await this.passOver(t, { ...r, step: 0 });
    const after = await t.pool.query<Row>('select * from approvals where id = $1', [id]);
    return this.toRow(t, after.rows[0]!, await this.doneText(t, after.rows[0]!), steps);
  }

  /**
   * Steps that waited past their days (run each morning per school): remind whoever takes them, let anyone allowed take them,
   * or approve them, as the school's steps say. A reminder goes once a day until someone acts.
   */
  async timeLimits(t: TenantCtx): Promise<string> {
    const flow = await this.flow(t);
    const { rows } = await t.pool.query<Row>("select * from approvals where status = 'pending' and kind = any($1)", [[...WORKFLOW_PROCESSES]]);
    let reminded = 0, escalated = 0, approved = 0;
    for (const r of rows) {
      const steps = this.stepsOf(flow, r);
      const s = steps[Math.min(r.step, steps.length - 1)]!;
      if (!s.days || Date.now() - r.step_at.getTime() < s.days * 86_400_000) continue;
      if (s.then === 'approve') {
        await this.decide(t, { id: SYSTEM, name: keep('timeLimit'), permissions: [] }, r.id, { decision: 'approve', note: keep('approvedAlone', { days: String(s.days) }) });
        approved++;
        continue;
      }
      if (s.then === 'escalate' && !r.escalated) {
        await t.pool.query('update approvals set escalated = true where id = $1', [r.id]);
        escalated++;
      }
      const to = await this.takers(t, r, s, r.escalated || s.then === 'escalate');
      await this.messenger.notify(t, 'approval.waiting', to.map((p) => ({ to: p.phone ?? '', email: p.email, vars: { name: p.name.split(' ')[0]!, title: () => approvalText(r).title, days: String(s.days) } })));
      reminded += to.length;
    }
    return `${reminded} reminded, ${escalated} escalated, ${approved} approved`;
  }

  /**
   * Tells whoever takes a waiting request's step now that it is theirs (it used to wait unseen until its time limit): a child's
   * leave or early pick-up goes to their class teacher where the school keeps the first step to everyone allowed, not to the
   * whole office; never to the person who asked.
   */
  async announce(t: TenantCtx, id: string): Promise<void> {
    const r = (await t.pool.query<Row>("select * from approvals where id = $1 and status = 'pending'", [id])).rows[0];
    if (!r || r.kind === 'attendance') return;
    const s = await this.passOver(t, r);
    if (!s) return;
    let to = await this.takers(t, r, s, false);
    to = to.filter((p) => p.id !== r.requested_by && (p.phone || p.email));
    await this.messenger.notify(t, 'approval.new', to.map((p) => ({ to: p.phone ?? '', email: p.email, vars: { name: p.name.split(' ')[0]!, title: () => approvalText(r).title } })));
  }

  /** The people who take a step (or, escalated, everyone allowed to decide the kind). */
  private async takers(t: TenantCtx, r: Row, s: StepDef, anyAllowed: boolean): Promise<{ id: string; name: string; phone: string | null; email: string | null }[]> {
    const base = "select distinct u.id, u.name, u.phone, u.email from users u where u.status = 'active' and u.kind = 'staff'";
    // A line manager or class teacher where there is one; otherwise (as `takes` decides) anyone allowed to decide the kind.
    const one = anyAllowed ? null : s.who === 'lineManager' ? await this.managerOf(t, r) : s.who === 'classTeacher' ? await this.classTeacherOf(t, r) : null;
    if (one) return (await t.pool.query(`${base} and u.id = $1`, [one])).rows;
    if (anyAllowed || s.who === 'permission' || s.who === 'lineManager' || s.who === 'classTeacher' || (s.who === 'role' && !(await this.held(t, s.ref ?? ''))) || (s.who === 'person' && !(await this.there(t, s.ref)))) {
      return (await t.pool.query(`${base} and exists (select 1 from user_roles ur join roles ro on ro.id = ur.role_id where ur.user_id = u.id and ro.permissions @> $1::jsonb)`, [JSON.stringify(NEEDS[r.kind])])).rows;
    }
    if (s.who === 'role') return (await t.pool.query(`${base} and exists (select 1 from user_roles ur join roles ro on ro.id = ur.role_id where ur.user_id = u.id and ro.key = $1)`, [s.ref])).rows;
    return (await t.pool.query(`${base} and u.id = $1`, [s.ref])).rows;
  }

  /**
   * A waiver adds to what an invoice already has waived, never more than is left to pay; undo takes back only what this request
   * added, so other waivers on the invoice stay. A request from an invoice names it and the amount; older ones take a percentage
   * off the student's first unpaid fee of a head that takes concessions. A decline changes nothing: nothing was applied yet.
   */
  private async applyWaiver(client: { query: (q: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> }, r: Row, decision: ApprovalDecision['decision'], payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const named = !!payload.invoiceId && payload.amount !== undefined;
    if (decision === 'approve') {
      const target = named ? String(payload.invoiceId) : ((await client.query(
        `select i.id from fee_invoices i where i.student_id = $1 and i.head in (select key from fee_heads where concession)
           and invoice_owed(i) > 0 order by i.due_on limit 1`, [r.subject_ref])).rows[0] as { id: string } | undefined)?.id;
      if (!target) throw new ApiError('conflict', 'This student has no unpaid fee that takes concessions to reduce.');
      const inv = (await client.query('select amount, waived_amount from fee_invoices where id = $1 for update', [target])).rows[0] as { amount: number; waived_amount: number } | undefined;
      if (!inv) throw new ApiError('conflict', 'That invoice no longer exists.');
      const paid = Number(((await client.query('select invoice_paid(i) p from fee_invoices i where i.id = $1', [target])).rows[0] as { p: string }).p);
      const add = named ? Number(payload.amount) : roundToCurrency((inv.amount * Number(payload.percent ?? 0)) / 100);
      const waived = Math.min(inv.amount - paid, inv.waived_amount + add);
      if (waived <= inv.waived_amount) throw new ApiError('conflict', 'Nothing is left to waive on this invoice.');
      await client.query('update fee_invoices set waived_amount = $2 where id = $1', [target, waived]);
      return { ...payload, invoiceId: target, before: inv.waived_amount, waived };
    }
    if (decision === 'undo' && payload.invoiceId && payload.waived !== undefined) {
      const added = Number(payload.waived) - Number(payload.before ?? 0);
      await client.query('update fee_invoices set waived_amount = greatest(0, waived_amount - $2) where id = $1', [payload.invoiceId, added]);
      const { before: _b, waived: _w, invoiceId, ...rest } = payload;
      return named ? { ...rest, invoiceId } : rest;
    }
    return payload;
  }

  /** Cancels a desk receipt: its money leaves the totals (as refunded), and the receipt stays, marked cancelled with why. */
  private async applyReceiptCancel(client: { query: (q: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> }, r: Row, decision: ApprovalDecision['decision']): Promise<void> {
    const p = r.payload as { paymentId?: string; reason?: string };
    // A receipt is every line under its number, and any credit it left goes with it.
    const no = "(select receipt_no from payments where id = $1)";
    if (decision === 'approve') {
      await client.query(`update payments set refunded = amount, cancelled_at = now(), cancel_reason = $2 where receipt_no = ${no} and cancelled_at is null`, [p.paymentId, p.reason ?? '']);
      await client.query(`insert into fee_credits (id, student_id, amount, receipt_no, note) select 'fcr_' || substr(md5(random()::text), 1, 12), student_id, -sum(amount), receipt_no, 'cancelled'
        from fee_credits where receipt_no = ${no} group by student_id, receipt_no having sum(amount) <> 0`, [p.paymentId]);
      const who = (await client.query(`select distinct student_id from fee_credits where receipt_no = ${no}`, [p.paymentId])).rows as { student_id: string }[];
      const number = (await client.query(`select ${no} n`, [p.paymentId])).rows[0]?.n as string;
      for (const s of who) await settleCredit(client, s.student_id, tx('Its credit came from receipt {number}, which was cancelled.', { number }), number);
    }
    if (decision === 'undo') {
      await client.query(`update payments set refunded = 0, cancelled_at = null, cancel_reason = '' where receipt_no = ${no}`, [p.paymentId]);
      await client.query(`delete from fee_credits where receipt_no = ${no} and note = 'cancelled'`, [p.paymentId]);
      await unsettleCredit(client, (await client.query(`select ${no} n`, [p.paymentId])).rows[0]?.n as string);
    }
  }

  /** A family holding a receipt the office cancelled hears it no longer counts, and why. */
  private async tellReceiptCancelled(t: TenantCtx, r: Row): Promise<void> {
    const p = r.payload as { paymentId?: string; reason?: string };
    const fam = (await t.pool.query<{ phone: string | null; email: string | null; receipt_no: string; amount: number }>(
      `select g.phone, g.email, p.receipt_no, p.amount from payments p join fee_invoices i on i.id = p.invoice_id join student_guardians sg on sg.student_id = i.student_id and sg.gets_bills
       join guardians g on g.id = sg.guardian_id where p.id = $1`, [p.paymentId ?? ''])).rows;
    await this.messenger.notify(t, 'fees.receiptCancelled', fam.filter((f) => f.phone || f.email).map((f) => ({ to: f.phone ?? '', email: f.email, vars: { receipt: f.receipt_no, amount: () => fmtMoney(Number(f.amount)), reason: p.reason ?? '' } })));
  }

  private async applyNotice(client: { query: (q: string, p?: unknown[]) => Promise<unknown> }, r: Row, decision: ApprovalDecision['decision'], userId: string): Promise<void> {
    const noticeId = (r.payload as { noticeId?: string }).noticeId;
    if (!noticeId) return;
    // Approval publishes after the decision is saved (now, or at its scheduled time); a decline sends it back to its author as a draft.
    if (decision !== 'approve') await client.query("update notices set status = $2, published_at = null where id = $1", [noticeId, decision === 'undo' ? 'pending' : 'draft']);
    else await client.query("update notices set status = 'draft' where id = $1 and status = 'pending'", [noticeId]);
    void userId;
  }

  /** A family's new photo of their child becomes the child's photo (the old one goes); declined, it is deleted. */
  private async applyPhoto(client: { query: (q: string, p?: unknown[]) => Promise<unknown> }, r: Row, decision: ApprovalDecision['decision']): Promise<void> {
    const p = r.payload as { fileId?: string; studentId?: string };
    if (!p.fileId || !p.studentId) return;
    if (decision === 'approve') {
      await client.query("update files set deleted_at = now() where kind = 'student_photo' and owner_id = $1 and id <> $2 and deleted_at is null", [p.studentId, p.fileId]);
      await client.query('update files set owner_id = $1 where id = $2', [p.studentId, p.fileId]);
    } else if (decision === 'reject') await client.query('update files set deleted_at = now() where id = $1', [p.fileId]);
  }

  /** Tells whoever asked: the family for a child's leave, the staff member for their own. */
  async tellLeave(t: TenantCtx, r: { subject_ref: string | null; payload: Record<string, unknown> }, status: string): Promise<void> {
    if (!r.subject_ref) return;
    const p = r.payload as { studentLeave?: boolean; from?: string; to?: string };
    const who = p.studentLeave
      ? await t.pool.query<{ phone: string | null; email: string | null; name: string }>(
        'select g.phone, g.email, s.name from students s join student_guardians sg on sg.student_id = s.id and sg.gets_messages join guardians g on g.id = sg.guardian_id where s.id = $1', [r.subject_ref])
      : await t.pool.query<{ phone: string | null; email: string | null; name: string }>("select phone, email, 'you' as name from users where id = $1", [r.subject_ref]);
    await this.messenger.notify(t, 'leave.decided', who.rows.filter((w) => w.phone || w.email).map((w) => ({
      to: w.phone ?? '', email: w.email, vars: { who: w.name, from: () => p.from ? fmtDate(p.from) : '', to: () => p.to ? fmtDate(p.to) : '', status: () => statusWord(status) },
    })));
  }

}
