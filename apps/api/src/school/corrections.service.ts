import { Body, Controller, Get, HttpCode, Injectable, Param, Post } from '@nestjs/common';
import { CorrectionAsk, listKey, schoolToday, tx, type CorrectableField, type CorrectionsView, type ListItem } from '@tangent/contracts';
import { newId } from '@tangent/db';
import { ApiError, ZodPipe, forbidden, notFound } from '@tangent/nest-kit';
import { keep } from './approval-text.js';
import { CurrentUser, RequireModule } from '../auth/guards.js';
import { Tenant, type AuthedUser, type TenantCtx } from '../tenancy/tenant.js';
import { ApprovalsService } from './approvals.service.js';
import { FamilyService } from './family.service.js';
import { AuditService, Messenger, SettingsService, announceApproval } from './support.js';

/** The column each field is kept in, and the approval title that names it. */
const COLUMN: Record<CorrectableField, string> = { name: 'name', nameLocal: 'name_local', dob: 'dob', bloodGroup: 'blood_group' };
const TITLE: Record<CorrectableField, 'correctName' | 'correctNameLocal' | 'correctDob' | 'correctBloodGroup'> = { name: 'correctName', nameLocal: 'correctNameLocal', dob: 'correctDob', bloodGroup: 'correctBloodGroup' };
type Asked = { studentId: string; field: CorrectableField; value: string; from: string; given: string | null; family: string | null };

/**
 * A family asks the school to correct their child's record (the name, the date of birth…), where the school takes corrections
 * (people.corrections) and only on the fields it lists (students.correctable). The school's steps decide; the yes changes the
 * record and undo puts back what it held.
 */
@Injectable()
export class CorrectionsService {
  constructor(private readonly settings: SettingsService, private readonly audit: AuditService, private readonly messenger: Messenger, approvals: ApprovalsService) {
    approvals.effect('correction', {
      done: 'Record corrected',
      check: async (t, r, decision) => {
        const p = r.payload as Asked;
        if (decision === 'approve' && !(await t.pool.query("select 1 from students where id = $1 and status = 'active'", [p.studentId])).rowCount) throw notFound(tx('That student'));
      },
      apply: async (client, r, decision) => {
        const p = r.payload as Asked;
        if (decision !== 'approve' && decision !== 'undo') return;
        const col = COLUMN[p.field];
        const to = decision === 'approve' ? p.value : p.from;
        // A corrected name is the whole name, as the office's edit of it is; undo gives back the parts it had.
        const parts = p.field === 'name' ? (decision === 'approve' ? ', given_name = null, family_name = null' : ', given_name = $3, family_name = $4') : '';
        await client.query(`update students set ${col} = $2${parts} where id = $1`, [p.studentId, to === '' ? null : to, ...(p.field === 'name' && decision === 'undo' ? [p.given, p.family] : [])]);
      },
      tell: async (t, r, status) => {
        const p = r.payload as Asked;
        if (status !== 'approved' && status !== 'rejected') return;
        if (status === 'approved') {
          await this.audit.record(t, { actorId: null, actorName: tx('Correction'), action: 'student.edited', entity: 'student', entityId: p.studentId, detail: { fields: p.field } });
        }
        const note = status === 'rejected' ? (await t.pool.query<{ n: string }>('select decision_note n from approvals where id = $1', [r.id])).rows[0]?.n ?? '' : '';
        const g = await t.pool.query<{ phone: string | null; email: string | null; name: string }>(
          'select g.phone, g.email, s.name from students s join student_guardians sg on sg.student_id = s.id and sg.gets_messages join guardians g on g.id = sg.guardian_id where s.id = $1', [p.studentId]);
        await this.messenger.notify(t, status === 'approved' ? 'student.corrected' : 'student.notCorrected', g.rows.filter((x) => x.phone || x.email).map((x) => ({ to: x.phone ?? '', email: x.email, vars: { student: x.name, note } })));
      },
    });
  }

  private async fields(t: TenantCtx): Promise<CorrectableField[]> {
    return this.settings.value<CorrectableField[]>(t, 'students.correctable', ['name', 'dob', 'bloodGroup']);
  }

  /** What the family may correct on this child, with what the record holds, and what they asked before. */
  async view(t: TenantCtx, studentId: string): Promise<CorrectionsView> {
    const s = (await t.pool.query<Record<string, string | null>>("select name, name_local, dob::text dob, blood_group from students where id = $1 and status = 'active'", [studentId])).rows[0];
    if (!s) throw notFound(tx('That student'));
    const asks = await t.pool.query<{ id: string; payload: Asked; status: string; decision_note: string | null; created_at: Date }>(
      "select id, payload, status, decision_note, created_at from approvals where kind = 'correction' and subject_ref = $1 and status in ('pending','approved','rejected') order by created_at desc limit 20", [studentId]);
    return {
      fields: (await this.fields(t)).map((key) => ({ key, value: s[COLUMN[key]] ?? '' })),
      asks: asks.rows.map((r) => ({ id: r.id, field: r.payload.field, from: r.payload.from, value: r.payload.value, status: r.status, answer: r.status === 'rejected' ? r.decision_note ?? '' : '', at: r.created_at.toISOString() })),
    };
  }

  /** The new value as the record keeps it, checked as the office's own edit checks it; throws with the field named. */
  private async checked(t: TenantCtx, field: CorrectableField, value: string): Promise<string> {
    const bad = (m: string) => new ApiError('validation', m, { fields: { value: m } });
    if (field === 'name' && value.length < 2) throw bad(tx('Write the full name.'));
    if (field === 'dob') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) throw bad(tx('Choose the date.'));
      if (value >= schoolToday()) throw bad(tx('A date of birth is before today.'));
    }
    if (field === 'bloodGroup') {
      const key = listKey(await this.settings.value<ListItem[]>(t, 'lists.bloodGroups', []), value);
      if (!key) throw bad(tx('Choose from the list.'));
      return key;
    }
    return value;
  }

  async ask(t: TenantCtx, by: { id: string; name: string }, studentId: string, b: CorrectionAsk): Promise<{ status: 'pending' }> {
    if (!(await this.fields(t)).includes(b.field)) throw forbidden(tx('The school does not take corrections to this in the app.'));
    const s = (await t.pool.query<Record<string, string | null>>("select name, name_local, dob::text dob, blood_group, given_name, family_name from students where id = $1 and status = 'active'", [studentId])).rows[0];
    if (!s) throw notFound(tx('That student'));
    const value = await this.checked(t, b.field, b.value);
    const from = s[COLUMN[b.field]] ?? '';
    if (value === from) throw new ApiError('validation', tx('The record already says this.'), { fields: { value: tx('The record already says this.') } });
    // One request a field at a time: asking again replaces the one still waiting.
    await t.pool.query("update approvals set status = 'withdrawn', decided_at = now() where kind = 'correction' and subject_ref = $1 and payload->>'field' = $2 and status = 'pending'", [studentId, b.field]);
    const aid = newId('apr');
    const sub = b.note ? keep('correctToWhy', { from: from || '—', to: value, reason: b.note }) : keep('correctTo', { from: from || '—', to: value });
    await t.pool.query("insert into approvals (id, kind, title, subtitle, requester_name, requested_by, subject_ref, payload) values ($1,'correction',$2,$3,$4,$5,$6,$7)",
      [aid, keep(TITLE[b.field], { name: s.name ?? '' }), sub, by.name, by.id, studentId,
        JSON.stringify({ studentId, field: b.field, value, from, given: s.given_name ?? null, family: s.family_name ?? null } satisfies Asked)]);
    await announceApproval(t, aid);
    await this.audit.record(t, { actorId: by.id, actorName: by.name, action: 'student.correction_asked', entity: 'student', entityId: studentId, detail: { field: b.field } });
    return { status: 'pending' };
  }
}

/** The app: a parent asks for their child's record to be corrected, and sees where each request stands. */
@Controller('v1/f/students')
@RequireModule('people.corrections')
export class FamilyCorrectionsController {
  constructor(private readonly c: CorrectionsService, private readonly f: FamilyService) {}

  private async parent(t: TenantCtx, u: AuthedUser, studentId: string) {
    const w = await this.f.who(t, u);
    if (w.kind !== 'guardian' || !w.children.includes(studentId)) throw forbidden(tx('A parent asks for a correction to their own child’s record.'));
    return w;
  }

  @Get(':id/corrections')
  async view(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<CorrectionsView> {
    await this.parent(t, u, id);
    return this.c.view(t, id);
  }

  @Post(':id/corrections') @HttpCode(200)
  async ask(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(CorrectionAsk)) b: CorrectionAsk) {
    const w = await this.parent(t, u, id);
    return this.c.ask(t, { id: w.id, name: w.name }, id, b);
  }
}
