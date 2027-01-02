import { createHash, randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { RoleError, commitImport, deleteRole, exportRows, newId, kindXlsx, ownKind, previewImport, saveRole } from '@tangent/db';
import { itemName,
  PERMISSIONS, PERMISSION_CATALOG, initials, permissionAvailable, type ImportResult, type RoleDefSave,
  type EnquiryCreate, type EnquiryEnrol, type EnquiryPatch, type EnquiryRow, type EnquiryStage, type EnquiryApply, type ApplyInfo, type AdmissionStage, admissionStages, middleStages, papersMissing, gradeChoices, fmtDate, schoolToday, addDays, ageIssue, ageFor, MONTH_DAY, seatPools, seatPlaces, schoolZone, type AdmissionSlotPut, type AdmissionSlotRow, type AgeRule, type SeatRule, type AdmissionCategory, type PointRule, type AdmissionRanking, checkAnswers, type ApplyFileStart, type ApplyResult, type FieldDef, type FormCondition, type CustomValues, type ListItem, type RoleRow, type StaffCreate, type StaffPatch, type StaffRow, type StaffName, type StudentDetail, tx, type SecondParent } from '@tangent/contracts';
import { hashPassword, readablePassword } from '@tangent/security';
import { ApiError, forbidden, notFound } from '@tangent/nest-kit';
import type { TenantCtx } from '../tenancy/tenant.js';
import { AuthService } from '../auth/auth.service.js';
import { StudentsService } from './students.service.js';
import { FilesService } from './files.service.js';
import { PaymentsService } from './payments.service.js';
import { AuditService, Messenger, SettingsService, daySql } from './support.js';

type User = { id: string; name: string; permissions?: readonly string[] };
/** The person acting, with what their role lets them do. */
type Actor = User & { permissions: readonly string[] };

/** Permissions in `perms` the actor does not hold: a person gives no more access than they have, and changes no one who has more. */
const beyond = (actor: Actor, perms: readonly string[]) => perms.some((p) => !actor.permissions.includes(p));
/**
 * Whether this person holds the role the school was set up with (`locked`, the principal's): it keeps the keys to the school
 * and can give itself anything, so the rule that nobody gives more access than they have does not hold them back.
 */
export const holdsKeys = async (t: TenantCtx, userId: string): Promise<boolean> =>
  !!(await t.pool.query('select 1 from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = $1 and r.locked', [userId])).rowCount;
/** A permission that exists: an unknown name is refused by the role check with its own words, not counted as access. */
const real = (p: string) => (PERMISSIONS as readonly string[]).includes(p);
const SENSITIVE = new Set<string>(PERMISSION_CATALOG.filter((p) => p.sensitive).map((p) => p.key));

interface StaffSql {
  id: string; name: string; email: string | null; phone: string | null; status: string; designation: string; department: string | null; joined_on: string | null; max_periods: number; periods: string;
  invited: boolean; signed_in: boolean; custom: StaffRow['custom'] | null; manager_id: string | null; manager_name: string | null; looks_after: string[] | null; machine_id: string | null;
}

/** The school's admission rules (admissions.*) and the academic year applications are for. */
type AdmissionRules = { cutoff: string; ageRules: AgeRule[]; seats: SeatRule[]; categories: AdmissionCategory[]; points: PointRule[]; acceptDays: number; yearStarts: string; yearId: string | null };

/** Staff, the admissions pipeline and the roles that decide what each person may do. */
/** A role rule broken (packages/db roles.ts), as the API's error. */
async function roleCall<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e) { if (e instanceof RoleError) throw e.code === 'not_found' ? notFound('That role') : new ApiError(e.code, e.message, e.fields ? { fields: e.fields } : undefined); throw e; }
}

@Injectable()
export class PeopleService {
  constructor(
    private readonly audit: AuditService,
    private readonly messenger: Messenger,
    private readonly students: StudentsService,
    private readonly auth: AuthService,
    private readonly settings: SettingsService,
    private readonly files: FilesService,
    private readonly payments: PaymentsService,
  ) {}

  /** The school puts its staff into roles, unless Tangent holds its roles (roles.schoolEdits off): then Tangent does both. */
  private async schoolAssignsRoles(t: TenantCtx): Promise<boolean> {
    return (await this.settings.value<boolean>(t, 'roles.schoolEdits', true)) !== false;
  }

  // Staff

  /** A line manager is another member of staff, and the chain never comes back round to the person (A → B → A). */
  private async checkManager(t: TenantCtx, id: string | null, managerId: string | null | undefined): Promise<void> {
    if (!managerId) return;
    if (managerId === id) throw new ApiError('validation', tx('Someone cannot be their own line manager.'), { fields: { managerId: tx('Choose someone else.') } });
    if (!(await t.pool.query('select 1 from staff s join users u on u.id = s.user_id where s.user_id = $1', [managerId])).rowCount) throw new ApiError('validation', tx('Choose a line manager from the staff list.'), { fields: { managerId: tx('Choose from the list.') } });
    if (!id) return;
    const loop = await t.pool.query(
      `with recursive up(uid, depth) as (select manager_id, 1 from staff where user_id = $1
         union all select s.manager_id, up.depth + 1 from staff s join up on s.user_id = up.uid where up.depth < 50)
       select 1 from up where uid = $2 limit 1`, [managerId, id]);
    if (loop.rowCount) throw new ApiError('validation', tx('That would make them each other’s line manager.'), { fields: { managerId: tx('Choose someone else.') } });
  }

  /** The staff list; for `reader`, it says who has more access than they do (`above`: not theirs to change). */
  async staff(t: TenantCtx, q: { query?: string; id?: string } = {}, reader?: Actor): Promise<StaffRow[]> {
    const { rows } = await t.pool.query<StaffSql>(
      `select u.id, u.name, u.email, u.phone, u.status, s.designation, s.department, s.joined_on::text, s.max_periods_per_week max_periods, s.custom, s.looks_after, s.machine_id,
         u.invited_at is not null or u.password_hash is not null invited, u.last_login_at is not null signed_in, s.manager_id, m.name manager_name,
         (select count(*) from draft_slots ts where ts.teacher_id = u.id) periods
       from users u join staff s on s.user_id = u.id left join users m on m.id = s.manager_id
       where ($1::text is null or u.id = $1) and ($2::text is null or u.name ilike '%' || $2 || '%' or s.designation ilike '%' || $2 || '%' or s.department ilike '%' || $2 || '%')
       order by exists (select 1 from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = u.id and r.key = 'principal') desc, u.name limit 300`, [q.id ?? null, q.query?.replace(/[\\%_]/g, (c) => `\\${c}`) ?? null]);
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const [subs, roles] = await Promise.all([
      t.pool.query<{ user_id: string; id: string; name: string }>('select ss.user_id, s.id, s.name from staff_subjects ss join subjects s on s.id = ss.subject_id where ss.user_id = any($1) order by s.name', [ids]),
      t.pool.query<{ user_id: string; id: string; name: string; permissions: string[] }>('select ur.user_id, r.id, r.name, r.permissions from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = any($1) order by r.name', [ids]),
    ]);
    const above = reader && (await this.reach(t, reader));
    return rows.map((r) => ({
      ...(above && { above: r.id !== reader.id && above(roles.rows.filter((x) => x.user_id === r.id).flatMap((x) => x.permissions)) }),
      id: r.id, name: r.name, initials: initials(r.name), email: r.email, phone: r.phone, designation: r.designation, department: r.department,
      subjects: subs.rows.filter((s) => s.user_id === r.id).map((s) => ({ id: s.id, name: s.name })),
      roles: roles.rows.filter((x) => x.user_id === r.id).map((x) => ({ id: x.id, name: tx(x.name) })),
      periodsPerWeek: Number(r.periods), maxPeriods: r.max_periods, status: r.status === 'active' ? 'active' : 'inactive', joinedOn: r.joined_on,
      access: r.signed_in ? 'signed_in' : r.invited ? 'invited' : 'none', custom: r.custom ?? {}, managerId: r.manager_id, managerName: r.manager_name, looksAfter: r.looks_after ?? [], machineId: r.machine_id,
    }));
  }

  /** Active staff by name, with what they teach: what a picker needs and nothing more. */
  async names(t: TenantCtx): Promise<StaffName[]> {
    const { rows } = await t.pool.query<{ id: string; name: string; designation: string | null; email: string | null; subjects: { id: string; name: string }[]; teaches: boolean }>(
      `select u.id, u.name, s.designation, u.email,
         exists (select 1 from staff_subjects ss where ss.user_id = u.id) or exists (select 1 from draft_slots x where u.id in (x.teacher_id, x.cover_teacher_id))
           or exists (select 1 from classes c where c.class_teacher_id = u.id) teaches,
         coalesce((select json_agg(json_build_object('id', x.id, 'name', x.name) order by x.name) from staff_subjects ss join subjects x on x.id = ss.subject_id where ss.user_id = u.id), '[]') subjects
       from users u join staff s on s.user_id = u.id where u.status = 'active' order by u.name`);
    return rows.map((r) => ({ id: r.id, name: r.name, designation: r.designation, subjects: r.subjects, hasEmail: !!r.email, teaches: r.teaches }));
  }

  /** The classes and wings (`wing:` and its key) someone looks after must be the school's. */
  private async checkClasses(t: TenantCtx, looksAfter: string[]): Promise<void> {
    const wings = (await this.settings.value<{ key: string }[]>(t, 'classes.wings', [])).map((w) => `wing:${w.key}`);
    const ids = looksAfter.filter((x) => !wings.includes(x));
    if (!ids.length) return;
    const n = Number((await t.pool.query<{ n: string }>('select count(*) n from classes where id = any($1)', [ids])).rows[0]!.n);
    if (n !== new Set(ids).size) throw new ApiError('validation', tx('Choose classes from the list.'), { fields: { looksAfter: tx('Choose classes from the list.') } });
  }

  async createStaff(t: TenantCtx, user: Actor, body: StaffCreate): Promise<StaffRow> {
    // When only Tangent assigns roles, a new person starts with none (and sees nothing) until Tangent gives them one.
    const assigns = await this.schoolAssignsRoles(t);
    const picked = assigns ? (await t.pool.query<{ id: string; name: string; permissions: string[] }>('select id, name, permissions from roles where id = any($1)', [body.roleIds])).rows : [];
    if (assigns && picked.length !== new Set(body.roleIds).size) throw new ApiError('validation', 'Choose a role from the list.', { fields: { roleIds: 'Choose a role from the list.' } });
    const role = { name: picked.map((r) => r.name).join(', ') || 'none yet', permissions: picked.flatMap((r) => r.permissions) };
    if (await this.above(t, user, role.permissions)) throw forbidden(tx('This role has more access than yours. Someone with at least as much access gives it.'));
    await this.checkClasses(t, body.looksAfter);
    const staffLimit = t.info.entitlement.limits.staff;
    if (staffLimit && Number((await t.pool.query<{ n: string }>("select count(*) n from users where kind = 'staff' and status = 'active'")).rows[0]!.n) >= staffLimit) {
      throw new ApiError('locked', tx('Your plan allows {staffLimit} staff accounts. Ask Tangent to raise the limit.', { staffLimit }));
    }
    const dup = await t.pool.query('select 1 from users where lower(email) = $1', [body.email]);
    if (dup.rowCount) throw new ApiError('validation', 'Someone already uses that email.', { fields: { email: 'Someone already uses that email.' } });
    const custom = await this.settings.custom(t, 'staff', body.custom ?? {}, true);
    await this.checkManager(t, null, body.managerId);
    const id = newId('usr');
    // Where the school hands out passwords itself, nothing is sent: theirs is made on the Staff page (SignInsService).
    const given = await this.settings.givesSecrets(t), temp = readablePassword();
    const known = body.subjectIds.length ? (await t.pool.query<{ id: string }>('select id from subjects where id = any($1)', [body.subjectIds])).rows.map((s) => s.id) : [];
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      await client.query("insert into users (id, kind, name, email, phone, password_hash, invited_at) values ($1,'staff',$2,$3,$4,$5,$6)", [id, body.name, body.email, this.settings.phone(t, body.phone), given ? null : await hashPassword(temp), given ? null : new Date()]);
      await client.query('insert into staff (user_id, designation, department, joined_on, custom, manager_id, looks_after, machine_id, max_periods_per_week) values ($1,$2,$3,$8,$4,$5,$6,$7,$9)',
        [id, body.designation, body.department ?? null, JSON.stringify(custom), body.managerId ?? null, body.looksAfter, body.machineId || null,
          body.joinedOn === undefined ? schoolToday() : body.joinedOn, body.maxPeriods ?? (await this.settings.value<number>(t, 'timetable.weeklyLimit', 30))]);
      for (const s of known) await client.query('insert into staff_subjects (user_id, subject_id) values ($1,$2)', [id, s]);
      for (const r of picked) await client.query('insert into user_roles (user_id, role_id) values ($1,$2)', [id, r.id]);
      await client.query('commit');
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      if ((err as { constraint?: string }).constraint === 'staff_machine_id') throw new ApiError('validation', tx('Someone else has this number on the attendance machine.'), { fields: { machineId: tx('Someone else has this number on the attendance machine.') } });
      if ((err as { code?: string }).code === '23505') throw new ApiError('validation', 'Someone already uses that email or phone number.', { fields: { email: 'Someone already uses that email or phone number.' } });
      throw err;
    } finally {
      client.release();
    }
    if (!given) await this.messenger.inviteStaff(t, [{ name: body.name, phone: body.phone, email: body.email, password: temp }]);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'staff.added', entity: 'staff', entityId: id, detail: { name: body.name, role: role.name } });
    return (await this.staff(t, { id }))[0]!;
  }

  async patchStaff(t: TenantCtx, user: Actor, id: string, body: StaffPatch): Promise<StaffRow> {
    const me = id === user.id;
    if (me && (body.roleIds || body.status === 'inactive' || body.resetAuthenticator)) throw forbidden('You cannot change your own role, authenticator or switch yourself off. Ask another administrator.');
    const cur = (await t.pool.query<{ designation: string; email: string | null; phone: string | null; name: string }>(
      'select s.designation, u.email, u.phone, u.name from staff s join users u on u.id = s.user_id where s.user_id = $1', [id])).rows[0];
    if (!cur) throw notFound('That person');
    if (!me && (await this.above(t, user, await this.permsOf(t, id)))) throw forbidden(tx('This person has more access than you. Someone with at least as much access changes them.'));
    if (body.roleIds && !(await this.schoolAssignsRoles(t))) throw forbidden('Tangent assigns roles at your school. Ask Tangent to change this person’s role.');
    if (body.roleIds) {
      const rs = (await t.pool.query<{ permissions: string[] }>('select permissions from roles where id = any($1)', [body.roleIds])).rows;
      if (rs.length !== new Set(body.roleIds).size) throw new ApiError('validation', 'Choose a role from the list.', { fields: { roleIds: 'Choose a role from the list.' } });
      if (await this.above(t, user, rs.flatMap((r) => r.permissions))) throw forbidden(tx('This role has more access than yours. Someone with at least as much access gives it.'));
    }
    if (body.looksAfter) await this.checkClasses(t, body.looksAfter);
    // A new email or phone is how this person signs in from now on: they are signed out everywhere and told at the old one.
    const email = body.email && body.email !== cur.email?.toLowerCase() ? body.email : null;
    const phone = body.phone && this.settings.phone(t, body.phone) !== cur.phone ? this.settings.phone(t, body.phone) : null;
    const custom = body.custom ? await this.settings.custom(t, 'staff', body.custom, false) : null;
    await this.checkManager(t, id, body.managerId);
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      if (body.managerId !== undefined) await client.query('update staff set manager_id = $2 where user_id = $1', [id, body.managerId]);
      if (body.looksAfter) await client.query('update staff set looks_after = $2 where user_id = $1', [id, body.looksAfter]);
      if (body.joinedOn !== undefined) await client.query('update staff set joined_on = $2 where user_id = $1', [id, body.joinedOn]);
      if (body.maxPeriods !== undefined) await client.query('update staff set max_periods_per_week = $2 where user_id = $1', [id, body.maxPeriods]);
      if (body.machineId !== undefined) await client.query('update staff set machine_id = $2 where user_id = $1', [id, body.machineId || null]);
      if (body.name || body.email || body.phone) {
        // A changed email is how they sign in from now on.
        await client.query('update users set name = coalesce($2, name), email = coalesce($3, email), phone = coalesce($4, phone) where id = $1', [id, body.name ?? null, body.email ?? null, body.phone ? this.settings.phone(t, body.phone) : null]);
      }
      if (body.designation !== undefined || body.department !== undefined) {
        await client.query('update staff set designation = coalesce($2, designation), department = case when $3 then $4 else department end where user_id = $1',
          [id, body.designation ?? null, body.department !== undefined, body.department ?? null]);
      }
      if (custom) await client.query('update staff set custom = custom || $2::jsonb where user_id = $1', [id, JSON.stringify(custom)]);
      if (body.status) await client.query('update users set status = $2 where id = $1', [id, body.status]);
      // A lost phone: the person adds a new authenticator at their next sign-in.
      if (body.resetAuthenticator) await client.query('update users set totp_secret = null, totp_last = null where id = $1', [id]);
      if (body.status === 'inactive' || body.resetAuthenticator || (!me && (email || phone))) await client.query('update sessions set revoked_at = now() where user_id = $1 and revoked_at is null', [id]);
      if (body.subjectIds) {
        await client.query('delete from staff_subjects where user_id = $1', [id]);
        for (const s of body.subjectIds) await client.query('insert into staff_subjects (user_id, subject_id) select $1, id from subjects where id = $2', [id, s]);
      }
      if (body.roleIds) {
        await client.query('delete from user_roles where user_id = $1', [id]);
        for (const r of new Set(body.roleIds)) await client.query('insert into user_roles (user_id, role_id) values ($1,$2)', [id, r]);
      }
      await client.query('commit');
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      if ((err as { constraint?: string }).constraint === 'staff_machine_id') throw new ApiError('validation', tx('Someone else has this number on the attendance machine.'), { fields: { machineId: tx('Someone else has this number on the attendance machine.') } });
      if ((err as { code?: string }).code === '23505') throw new ApiError('validation', 'Someone already uses that email or phone number.', { fields: { email: 'Someone already uses that email or phone number.' } });
      throw err;
    } finally {
      client.release();
    }
    if (body.roleIds || body.looksAfter || body.status === 'inactive' || body.resetAuthenticator || (!me && (email || phone))) await this.auth.bumpVersion(t, id);
    if (!me && (email || phone)) {
      const said = tx('The sign-in {what, select, email {email} other {phone number}} of your Tangent account at {school} was changed by {by}. If you did not expect this, tell your school office.', { what: email ? 'email' : 'phone', school: t.info.shortName, by: user.name });
      if (email && cur.email) await this.messenger.send(t, { channel: 'email', to: cur.email, subject: tx('Your sign-in email was changed'), body: said }).catch(() => undefined);
      if (phone && cur.phone) await this.messenger.send(t, { channel: 'sms', to: cur.phone, body: said }).catch(() => undefined);
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'staff.changed', entity: 'staff', entityId: id, detail: body });
    return (await this.staff(t, { id }))[0]!;
  }

  /** A new first password for someone who has not signed in yet (lost the email, or was brought in by an import). */
  async inviteOne(t: TenantCtx, user: User, id: string): Promise<{ to: string }> {
    const p = (await t.pool.query<{ name: string; email: string | null; phone: string | null; status: string; last_login_at: string | null }>(
      "select name, email, phone, status, last_login_at from users where id = $1 and kind = 'staff'", [id])).rows[0];
    if (!p) throw notFound('That person');
    if (p.status !== 'active') throw new ApiError('validation', 'Switch them on first.');
    if (await this.settings.givesSecrets(t)) throw new ApiError('conflict', tx('Your school gives out passwords and PINs itself: make theirs on the Staff page.'));
    if (p.last_login_at) throw new ApiError('validation', tx('{name} has signed in already. If they forgot their password, they reset it from the sign-in page.', { name: p.name }));
    if (!p.email && !p.phone) throw new ApiError('validation', 'Add their email or phone first: there is nowhere to send the invite.');
    const temp = readablePassword();
    await t.pool.query('update users set password_hash = $2, invited_at = now() where id = $1', [id, await hashPassword(temp)]);
    await this.messenger.inviteStaff(t, [{ ...p, password: temp }]);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'staff.invited', entity: 'staff', entityId: id, detail: { name: p.name } });
    return { to: p.email ?? p.phone ?? '' };
  }

  /** Staff from a sheet, through the one import engine; they are invited from the Staff page once they are in. */
  async importStaff(t: TenantCtx, csv: string, user: Actor): Promise<ImportResult> {
    const input = { kind: 'staff', csv, fileName: 'Staff page' };
    // What the plan does not include sleeps in roles unseen: it is counted as held, so it neither blocks nor grants anything.
    const cfg = await this.settings.effective(t);
    // The keyholder imports any role; anyone else gives no more than they have.
    const by = { grants: (await holdsKeys(t, user.id)) ? [...PERMISSIONS] : [...user.permissions, ...PERMISSIONS.filter((p) => !permissionAvailable(p, cfg))] };
    const p = await previewImport(t.pool, input, by);
    if (p.missing.length) throw new ApiError('validation', tx('The first row must name the columns. Nothing is matched to {p0}.', { p0: p.missing.join(', ') }));
    const limit = t.info.entitlement.limits.staff;
    const count = Number((await t.pool.query<{ n: string }>("select count(*) n from users where kind = 'staff' and status = 'active'")).rows[0]!.n);
    if (limit && count + p.counts.create > limit) throw new ApiError('locked', tx('Your plan allows {limit} staff accounts and this sheet would make {p1}. Ask Tangent to raise the limit.', { limit, p1: count + p.counts.create }));
    const errors = p.rows.filter((r) => r.errors.length).map((r) => ({ line: r.line, message: r.errors.join(' ') }));
    if (p.counts.create + p.counts.update === 0) return { created: 0, updated: 0, skipped: p.counts.skip, errors };
    const batch = await commitImport(t.pool, input, user.name, by);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'staff.imported', entity: 'staff', detail: { created: batch.created, updated: batch.updated, skipped: batch.skipped } });
    return { created: batch.created, updated: batch.updated, skipped: p.counts.skip, errors };
  }

  /** Everyone on staff, in the import sheet's columns, so it can go back in after editing. */
  async exportStaff(t: TenantCtx): Promise<Buffer> {
    return kindXlsx((await ownKind(t.pool, 'staff'))!, await exportRows(t.pool, 'staff'), await this.settings.look(t));
  }

  // Admissions

  private enquiryRow(r: { id: string; child_name: string; grade_sought: number; guardian_name: string; phone: string; email: string | null; source: string; stage: EnquiryStage; test_on: string | null; note: string; student_id: string | null; created_at: Date; scores: Record<string, string> | null; docs: Record<string, string> | null; dob: string | null; stage_at: Date; admission_no: string | null ; second_parent: SecondParent | null;
    category: string; category_ref: string; points: string[]; draw_no: number | null; offered_on: string | null; accept_by: string | null; accepted_on: string | null;
    slot_id: string | null; slot_at: Date | null; slot_place: string | null; fee_paid: string | null; fee_paid_on: string | null; fee_ref: string; decline_reason: string;
    form_id: string | null; answers: CustomValues; form_title: string | null; form_fields: FieldDef[] | null; form_conditions: Record<string, FormCondition> | null }, rules: AdmissionRules): EnquiryRow {
    return {
      id: r.id, childName: r.child_name, initials: initials(r.child_name), gradeSought: r.grade_sought, guardianName: r.guardian_name, phone: r.phone, email: r.email, source: r.source,
      stage: r.stage, stageOn: r.test_on, scores: r.scores ?? {}, docs: r.docs ?? {}, dob: r.dob, declineReason: r.decline_reason, note: r.note, studentId: r.student_id, createdAt: r.created_at.toISOString(),
      stageAt: r.stage_at.toISOString(), admissionNo: r.admission_no, second: r.second_parent ?? null,
      category: r.category, categoryRef: r.category_ref, points: r.points, pointTotal: rules.points.filter((p) => r.points.includes(p.key)).reduce((a, p) => a + p.points, 0),
      drawNo: r.draw_no, offeredOn: r.offered_on, acceptBy: r.accept_by, acceptedOn: r.accepted_on,
      ageIssue: ageIssue(rules.ageRules, rules.cutoff, rules.yearStarts, r.grade_sought, r.dob),
      feePaid: r.fee_paid !== null ? { amount: Number(r.fee_paid), on: r.fee_paid_on ?? '', online: !!r.fee_ref && r.fee_ref !== 'office' } : null,
      slot: r.slot_id ? { id: r.slot_id, startsAt: new Date(r.slot_at!).toISOString(), place: r.slot_place ?? '' } : null,
      form: r.form_id ? { id: r.form_id, title: r.form_title ?? '', fields: r.form_fields ?? [], conditions: r.form_conditions ?? {}, answers: r.answers ?? {} } : null,
    };
  }

  private get enquirySql(): string {
    return `select e.id, e.child_name, e.grade_sought, e.guardian_name, e.phone, e.email, e.source, e.stage, e.test_on::text, e.note, e.student_id, e.created_at, e.scores, e.dob::text,
      (select coalesce(jsonb_object_agg(f.doc, f.day), '{}') from (select doc, ${daySql('min(created_at)')}::text as day from files where kind = 'student_document' and owner_id = e.id and doc <> '' and deleted_at is null and status not in ('uploading', 'infected') group by doc) f) || e.docs docs,
      e.stage_at, e.second_parent, s.admission_no, e.category, e.category_ref, e.points, e.draw_no, e.offered_on::text, e.accept_by::text, e.accepted_on::text,
      e.form_id, e.answers, fm.title form_title, fm.fields form_fields, fm.conditions form_conditions, e.slot_id, sl.starts_at slot_at, sl.place slot_place, e.fee_paid, e.fee_paid_on::text, e.fee_ref, e.decline_reason
      from enquiries e left join students s on s.id = e.student_id left join forms fm on fm.id = e.form_id left join admission_slots sl on sl.id = e.slot_id`;
  }

  /** The times the school holds its dated stages, newest last, with how many children each has booked. */
  async slots(t: TenantCtx): Promise<AdmissionSlotRow[]> {
    const { rows } = await t.pool.query<{ id: string; stage: string; grade: number | null; starts_at: Date; place: string; seats: number; booked: number }>(
      `select s.*, (select count(*)::int from enquiries e where e.slot_id = s.id and e.stage = s.stage) booked from admission_slots s order by s.starts_at, s.id`);
    return rows.map((r) => ({ id: r.id, stage: r.stage, grade: r.grade, startsAt: r.starts_at.toISOString(), place: r.place, seats: r.seats, booked: r.booked }));
  }

  async putSlot(t: TenantCtx, user: User, id: string | null, b: AdmissionSlotPut): Promise<AdmissionSlotRow[]> {
    const def = (await this.stagesOf(t)).find((s) => s.key === b.stage);
    if (!def?.needsDate) throw new ApiError('validation', tx('Slots are for a stage held on a day.'), { fields: { stage: tx('Choose a stage held on a day.') } });
    if (id) {
      const booked = Number((await t.pool.query<{ n: string }>('select count(*) n from enquiries where slot_id = $1 and stage = (select stage from admission_slots where id = $1)', [id])).rows[0]!.n);
      if (booked > b.seats) throw new ApiError('conflict', tx('{n} children are booked in this slot already.', { n: booked }), { fields: { seats: tx('At least {n}.', { n: booked }) } });
      const got = await t.pool.query('update admission_slots set stage = $2, grade = $3, starts_at = $4, place = $5, seats = $6 where id = $1', [id, b.stage, b.grade, b.startsAt, b.place, b.seats]);
      if (!got.rowCount) throw notFound('That slot');
    } else await t.pool.query('insert into admission_slots (id, stage, grade, starts_at, place, seats) values ($1,$2,$3,$4,$5,$6)', [newId('asl'), b.stage, b.grade, b.startsAt, b.place, b.seats]);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'admission.slot', entity: 'admission_slot', entityId: id ?? undefined, detail: { stage: def.name, at: b.startsAt, seats: b.seats } });
    return this.slots(t);
  }

  /** A slot goes; the children booked in it keep their day and are left to be booked again. */
  async deleteSlot(t: TenantCtx, user: User, id: string): Promise<AdmissionSlotRow[]> {
    const got = await t.pool.query('delete from admission_slots where id = $1', [id]);
    if (!got.rowCount) throw notFound('That slot');
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'admission.slot_removed', entity: 'admission_slot', entityId: id });
    return this.slots(t);
  }

  /** The school's admission form: the newest open form asked with every application, still before its closing day. */
  private async admissionForm(t: TenantCtx): Promise<{ id: string; title: string; intro: string; fields: FieldDef[]; conditions: Record<string, FormCondition> } | null> {
    return (await t.pool.query(`select id, title, intro, fields, conditions from forms where audience = 'admission' and status = 'open' and (closes_on is null or closes_on >= $1)
      order by created_at desc, id limit 1`, [schoolToday()])).rows[0] ?? null;
  }

  /** Answers checked against a form, with what is wrong named under each question (`answers.<key>`). */
  private answers(form: { fields: FieldDef[]; conditions: Record<string, FormCondition> }, given: Record<string, unknown>): CustomValues {
    const { values, errors } = checkAnswers(form, given);
    if (Object.keys(errors).length) throw new ApiError('validation', Object.values(errors)[0]!, { fields: Object.fromEntries(Object.entries(errors).map(([k, v]) => [`answers.${k}`, v])) });
    return values;
  }

  /** The school's admission rules, and the year applications are for: the newest academic year it has set up. */
  private async rules(t: TenantCtx): Promise<AdmissionRules> {
    const v = <T>(k: string, d: T) => this.settings.value<T>(t, k as never, d);
    const [cutoff, ageRules, seats, categories, points, acceptDays] = await Promise.all([v('admissions.ageCutoff', ''), v<AgeRule[]>('admissions.ageRules', []), v<SeatRule[]>('admissions.seats', []),
      v<AdmissionCategory[]>('admissions.categories', []), v<PointRule[]>('admissions.points', []), v('admissions.acceptDays', 0)]);
    const year = (await t.pool.query<{ id: string; starts: string }>('select id, starts_on::text starts from academic_years order by starts_on desc limit 1')).rows[0];
    return { cutoff, ageRules, seats, categories, points, acceptDays, yearStarts: year?.starts ?? schoolToday(), yearId: year?.id ?? null };
  }

  /** The category and points an application claims, checked against the school's lists; a reference where the category asks for one. */
  private claims(rules: AdmissionRules, b: { category?: string; categoryRef?: string; points?: string[] }, cur?: EnquiryRow): { category: string; ref: string; points: string[] } {
    const fields: Record<string, string> = {};
    const category = b.category ?? cur?.category ?? '';
    const cat = rules.categories.find((c) => c.key === category);
    // A category the school has since removed stays on the applications that have it, but none is given it anew.
    if (b.category && b.category !== cur?.category && !cat) fields.category = tx('Choose one of the school’s categories.');
    const ref = cat?.refLabel ? (b.categoryRef ?? cur?.categoryRef ?? '').trim() : '';
    if (cat?.refLabel && !ref) fields.categoryRef = tx('Enter the {label}.', { label: cat.refLabel });
    const points = [...new Set(b.points ?? cur?.points ?? [])];
    if (b.points) {
      if (b.points.some((k) => !rules.points.some((p) => p.key === k))) fields.points = tx('Choose from the school’s points.');
      const groups = rules.points.filter((p) => p.group && points.includes(p.key)).map((p) => p.group);
      const twice = groups.find((g, i) => groups.indexOf(g) !== i);
      if (twice) fields.points = tx('Only one of “{group}”.', { group: twice });
    }
    if (Object.keys(fields).length) throw new ApiError('validation', Object.values(fields)[0]!, { fields });
    return { category, ref, points };
  }

  /** A grade's seats and who holds them (offers and children enrolled into the admission year), without `except`; null: no limit. */
  private async seats(t: TenantCtx, rules: AdmissionRules, grade: number, except = '') {
    const rule = rules.seats.find((s) => s.grades.includes(grade));
    if (!rule) return null;
    const seatStages = (await this.stagesOf(t)).filter((s) => s.takesSeat).map((s) => s.key);
    const taken = Object.fromEntries((await t.pool.query<{ category: string; n: number }>(
      `select e.category, count(*)::int n from enquiries e left join students s on s.id = e.student_id left join classes c on c.id = s.class_id
       where e.grade_sought = $1 and e.id <> $2 and (e.stage = any($3) or (e.stage = 'enrolled' and c.year_id = $4)) group by e.category`, [grade, except, seatStages, rules.yearId])).rows.map((r) => [r.category, r.n]));
    return { seats: rule.seats, ...seatPools(rule.seats, rules.categories, taken) };
  }

  /** The school's stages from the first enquiry to enrolment (a list saved before stages were its own reads as the old three). */
  private async stagesOf(t: TenantCtx): Promise<AdmissionStage[]> {
    return admissionStages(await this.settings.value<unknown>(t, 'admissions.stages', undefined));
  }

  /** What an online application asks papers for: the first stage's, and of the one it lands in (the first the school added). */
  private landing(stages: AdmissionStage[]): { key: string; documents: string[] } {
    const at = middleStages(stages)[0] ?? stages[0]!;
    return { key: at.key, documents: [...new Set([...stages[0]!.documents, ...at.documents])] };
  }

  /** The other parent as kept on an application: their phone in the school's form, checked now rather than at enrolment. */
  private second(t: TenantCtx, p: SecondParent | null | undefined): string | null {
    return p ? JSON.stringify({ ...p, phone: this.settings.phone(t, p.phone, 'second.phone') }) : null;
  }

  async enquiries(t: TenantCtx): Promise<EnquiryRow[]> {
    const rules = await this.rules(t);
    const { rows } = await t.pool.query(`${this.enquirySql} where s.erased_at is null order by e.created_at desc, e.id limit 300`);
    return rows.map((r) => this.enquiryRow(r, rules));
  }

  private async enquiry(t: TenantCtx, id: string, rules?: AdmissionRules): Promise<EnquiryRow> {
    const { rows } = await t.pool.query(`${this.enquirySql} where e.id = $1`, [id]);
    if (!rows[0]) throw notFound('That application');
    return this.enquiryRow(rows[0], rules ?? await this.rules(t));
  }

  /**
   * A grade's open applications in the order seats go: most points, then the best score at the latest scored stage, then the
   * draw of lots, then who applied first; with the grade's seats by category.
   */
  async ranking(t: TenantCtx, grade: number): Promise<AdmissionRanking> {
    const rules = await this.rules(t);
    const stages = await this.stagesOf(t);
    const scored = stages.filter((s) => s.scored).map((s) => s.key).reverse();
    const all = (await t.pool.query(`${this.enquirySql} where e.grade_sought = $1 and e.stage not in ('enrolled', 'declined')`, [grade])).rows.map((r) => this.enquiryRow(r, rules));
    const scoreOf = (r: EnquiryRow) => scored.map((k) => r.scores[k]).find((x) => x) ?? '';
    const num = (s: string) => { const n = Number.parseFloat(s); return Number.isFinite(n) ? n : -Infinity; };
    const sorted = all.map((r) => ({ ...r, score: scoreOf(r) })).sort((a, b) => b.pointTotal - a.pointTotal || num(b.score) - num(a.score)
      || (a.drawNo ?? Number.MAX_SAFE_INTEGER) - (b.drawNo ?? Number.MAX_SAFE_INTEGER) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    const s = await this.seats(t, rules, grade);
    // The seats count offers already made, so a holder's seat is in `taken` and the walk passes over it.
    const holding = new Set(stages.filter((x) => x.takesSeat).map((x) => x.key));
    const places = s ? seatPlaces(s.pools, sorted.map((r) => ({ category: r.category, holds: holding.has(r.stage) }))) : [];
    const rows = sorted.map((r, i) => ({ ...r, rank: i + 1, place: places[i]?.place ?? null, waitNo: places[i]?.waitNo ?? null }));
    const drawn = (await t.pool.query<{ at: Date | null }>("select max(drawn_at) at from enquiries where grade_sought = $1 and stage not in ('enrolled', 'declined')", [grade])).rows[0]?.at ?? null;
    return { grade, seats: s?.seats ?? null, pools: s?.pools ?? [], rows, drawnOn: drawn ? drawn.toISOString() : null };
  }

  /** Draws lots once for a grade's open applications: each gets a place that breaks ties in the ranked list, kept in the log. */
  async draw(t: TenantCtx, user: User, grade: number): Promise<AdmissionRanking> {
    const open = (await t.pool.query<{ id: string; draw_no: number | null }>("select id, draw_no from enquiries where grade_sought = $1 and stage not in ('enrolled', 'declined') order by id", [grade])).rows;
    if (!open.length) throw new ApiError('validation', tx('No open application in this grade to draw for.'));
    if (open.some((r) => r.draw_no !== null)) throw new ApiError('conflict', tx('Lots were already drawn for this grade.'));
    const order = open.map((r) => r.id);
    for (let i = order.length - 1; i > 0; i--) { const j = randomInt(i + 1); [order[i], order[j]] = [order[j]!, order[i]!]; }
    await t.pool.query('update enquiries set draw_no = d.n, drawn_at = now() from unnest($1::text[]) with ordinality d(id, n) where enquiries.id = d.id', [order]);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'admission.drawn', entity: 'enquiry', entityId: `grade:${grade}`, detail: { grade, n: order.length } });
    return this.ranking(t, grade);
  }

  async createEnquiry(t: TenantCtx, user: User, body: EnquiryCreate): Promise<EnquiryRow> {
    const id = newId('enq');
    const c = this.claims(await this.rules(t), body);
    await t.pool.query('insert into enquiries (id, child_name, grade_sought, guardian_name, phone, email, source, note, second_parent, dob, category, category_ref, points) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',
      [id, body.childName, body.gradeSought, body.guardianName, this.settings.phone(t, body.phone), body.email || null, body.source, body.note, this.second(t, body.second), body.dob ?? null, c.category, c.ref, JSON.stringify(c.points)]);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'admission.enquiry', entity: 'enquiry', entityId: id, detail: { child: body.childName } });
    return this.enquiry(t, id);
  }

  /**
   * Changes an application: its details, the stage it is in (with that stage's day when it happens on one), the score at a
   * scored stage, and which documents came in. Entering a stage the family hears about tells them.
   */
  async patchEnquiry(t: TenantCtx, user: User, id: string, body: EnquiryPatch): Promise<EnquiryRow> {
    const rules = await this.rules(t);
    const cur = await this.enquiry(t, id, rules);
    if (cur.stage === 'enrolled') throw new ApiError('conflict', tx('This child is already enrolled. Change them from the Students page.'));
    if (body.stage === 'enrolled') throw new ApiError('validation', tx('Use “Enrol” to turn an application into a student.'));
    const stages = await this.stagesOf(t);
    const moving = body.stage !== undefined && body.stage !== cur.stage;
    // A stage the school has since removed keeps the cards still in it, but nobody moves a card into it.
    if (moving && !['declined', ...stages.map((s) => s.key)].includes(body.stage!)) throw new ApiError('validation', tx('Your school does not use that stage.'));
    const stage = body.stage ?? cur.stage;
    const def = stages.find((s) => s.key === stage);
    // A slot belongs to the stage too: booking one gives the stage its day; moving on leaves the last one.
    let slotId = moving ? body.slotId ?? null : body.slotId === undefined ? cur.slot?.id ?? null : body.slotId;
    let slotOn: string | null = null;
    if (slotId && (moving || slotId !== cur.slot?.id)) {
      const sl = (await t.pool.query<{ stage: string; grade: number | null; seats: number; day: string; booked: number }>(
        `select s.stage, s.grade, s.seats, (s.starts_at at time zone $3)::date::text as day, (select count(*)::int from enquiries e where e.slot_id = s.id and e.id <> $2 and e.stage = s.stage) booked
         from admission_slots s where s.id = $1`, [slotId, id, schoolZone()])).rows[0];
      if (!sl) throw new ApiError('validation', tx('That slot is no longer there. Pick another.'), { fields: { slotId: tx('Pick another slot.') } });
      if (sl.stage !== stage || (sl.grade !== null && sl.grade !== (body.gradeSought ?? cur.gradeSought))) throw new ApiError('validation', tx('That slot is for another stage or grade.'), { fields: { slotId: tx('Pick another slot.') } });
      if (sl.booked >= sl.seats) throw new ApiError('conflict', tx('That slot is full. Pick another, or add seats to it.'), { fields: { slotId: tx('This slot is full.') } });
      slotOn = sl.day;
    } else if (slotId) slotOn = cur.stageOn;
    // The day belongs to the stage: moving on clears the last one's, and a stage that happens on a day needs one.
    let stageOn = slotOn ?? (moving ? body.stageOn ?? null : body.stageOn === undefined ? cur.stageOn : body.stageOn);
    if (def?.needsDate && !stageOn) throw new ApiError('validation', tx('Pick the day of “{stage}”.', { stage: def.name }), { fields: { stageOn: tx('Pick the day.') } });
    if (!def?.needsDate) { stageOn = null; slotId = null; }
    const scores = { ...cur.scores };
    if (body.score !== undefined) {
      if (!def?.scored) throw new ApiError('validation', tx('This stage has no score.'), { fields: { score: tx('No score here.') } });
      if (body.score) scores[stage] = body.score; else delete scores[stage];
    }
    // Documents are the ones the school's stages ask for; one that is no longer asked for can still be unticked.
    const docs = { ...cur.docs };
    const asked = new Set(stages.flatMap((s) => s.documents));
    for (const [name, got] of Object.entries(body.docs ?? {})) {
      if (got && !asked.has(name)) throw new ApiError('validation', tx('“{name}” is not one of the documents your school asks for.', { name }));
      if (got) docs[name] = docs[name] ?? schoolToday(); else delete docs[name];
    }
    // A needed document holds the child at its stage until it is in.
    const missing = moving && stage !== 'declined' && stages.findIndex((s) => s.key === stage) > stages.findIndex((s) => s.key === cur.stage) ? papersMissing(stages, stage, docs) : [];
    if (missing.length) throw new ApiError('validation', tx('Needed first: {names}.', { names: missing.map((d) => tx(d)).join(', ') }), { fields: { docs: tx('Needed first: {names}.', { names: missing.map((d) => tx(d)).join(', ') }) } });
    const c = this.claims(rules, body, cur);
    // The office takes the fee at the desk, or takes back its own mark; a fee paid online is the provider's record.
    let fee = cur.feePaid;
    if (body.feePaid !== undefined && body.feePaid !== !!cur.feePaid) {
      if (cur.feePaid?.online) throw new ApiError('conflict', tx('This fee was paid online. Refund it through the payment provider.'));
      const amount = Number(await this.settings.value<number>(t, 'admissions.applicationFee', 0)) || 0;
      if (body.feePaid && amount <= 0) throw new ApiError('validation', tx('Your school charges no application fee. Set one in Settings first.'));
      fee = body.feePaid ? { amount, on: schoolToday(), online: false } : null;
    }
    // Answers go to the application's own form, else the school's open one; the family's response to it follows.
    let form = cur.form;
    if (body.answers !== undefined) {
      const f = cur.form ?? await this.admissionForm(t);
      if (!f) throw new ApiError('validation', tx('The school has no admission form open.'));
      form = { id: f.id, title: f.title, fields: f.fields, conditions: f.conditions, answers: this.answers(f, body.answers) };
      await t.pool.query(`insert into form_responses (id, form_id, by_name, answers, enquiry_id) values ($1,$2,$3,$4,$5)
        on conflict (enquiry_id) where enquiry_id is not null do update set answers = excluded.answers`, [newId('frs'), form.id, body.guardianName ?? cur.guardianName, JSON.stringify(form.answers), id]);
    }
    // An offer takes a seat: one must be left in the grade for the application's category (or an open one).
    const grade = body.gradeSought ?? cur.gradeSought;
    const seat = !!def?.takesSeat;
    if (seat && (moving || grade !== cur.gradeSought || c.category !== cur.category)) {
      const s = await this.seats(t, rules, grade, id);
      if (s && !s.left(c.category)) throw new ApiError('conflict', tx('Every seat this application can take in its grade is offered or taken. Raise the seats in Settings, or decline another offer first.'));
    }
    // An offer's dates: offered today, to accept within the school's days; leaving the offer for another stage clears them.
    const today = schoolToday();
    let offer = { on: cur.offeredOn, by: cur.acceptBy, accepted: cur.acceptedOn };
    if (moving) offer = seat ? { on: today, by: rules.acceptDays > 0 ? addDays(today, rules.acceptDays) : null, accepted: null } : { on: null, by: null, accepted: null };
    if (body.accepted !== undefined) {
      if (!seat) throw new ApiError('validation', tx('Only an offer is accepted.'));
      offer.accepted = body.accepted ? offer.accepted ?? today : null;
    }
    await t.pool.query(
      `update enquiries set stage = $2, test_on = $3, note = $4, child_name = coalesce($5, child_name), grade_sought = coalesce($6, grade_sought), guardian_name = coalesce($7, guardian_name),
         phone = coalesce($8, phone), email = case when $9::text is null then email else nullif($9, '') end, source = coalesce($10, source), scores = $11, docs = $12, updated_at = now(),
         stage_at = case when $13 then now() else stage_at end, second_parent = case when $14 then $15::jsonb else second_parent end,
         dob = case when $16 then $17::date else dob end, category = $18, category_ref = $19, points = $20, offered_on = $21, accept_by = $22, accepted_on = $23,
         form_id = $24, answers = $25, slot_id = $26, fee_paid = $27, fee_paid_on = $28, fee_ref = case when $27::numeric is null then '' when $29 then 'office' else fee_ref end,
         decline_reason = case when $2 <> 'declined' then '' else coalesce($30, decline_reason) end where id = $1`,
      [id, stage, stageOn, body.note ?? cur.note, body.childName ?? null, body.gradeSought ?? null, body.guardianName ?? null, body.phone ? this.settings.phone(t, body.phone) : null, body.email ?? null, body.source ?? null,
        JSON.stringify(scores), JSON.stringify(docs), moving, body.second !== undefined, this.second(t, body.second), body.dob !== undefined, body.dob ?? null,
        c.category, c.ref, JSON.stringify(c.points), offer.on, offer.by, offer.accepted, form?.id ?? null, JSON.stringify(form?.answers ?? {}), slotId, fee?.amount ?? null, fee?.on || null, !!fee && !fee.online, body.declineReason ?? null]);
    const slotAt = slotId ? (await t.pool.query<{ at: Date; place: string }>('select starts_at at, place from admission_slots where id = $1', [slotId])).rows[0] ?? null : null;
    if (moving && def?.tellFamily && (cur.phone || cur.email)) {
      const school = (await this.settings.effective(t)).school.name;
      await this.messenger.notify(t, seat ? 'admissions.offer' : 'admissions.stage',
        [{ to: cur.phone, email: cur.email, vars: { child: cur.childName, stage: () => itemName(def), date: () => slotAt ? tx('{day} at {time}{place}', { day: fmtDate(slotAt.at, 'day'), time: fmtDate(slotAt.at, 'time'), place: slotAt.place ? ` · ${slotAt.place}` : '' }) : stageOn ? fmtDate(stageOn, 'day') : '', school,
          acceptBy: () => offer.by ? tx('Please accept it by {date}.', { date: fmtDate(offer.by, 'day') }) : '' } }]);
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: moving ? 'admission.moved' : 'admission.changed', entity: 'enquiry', entityId: id, detail: { child: cur.childName, to: stage } });
    return this.enquiry(t, id);
  }

  async enrol(t: TenantCtx, user: User, id: string, body: EnquiryEnrol): Promise<StudentDetail> {
    const e = await this.enquiry(t, id);
    if (e.stage === 'enrolled') throw new ApiError('conflict', tx('This child is already enrolled.'));
    if (e.stage === 'declined') throw new ApiError('conflict', tx('This application was declined. Move it back to a stage first.'));
    if (e.phone.trim().length < 8) throw new ApiError('validation', tx('Add the guardian’s phone number to the application first.'));
    const stages = await this.stagesOf(t);
    const missing = papersMissing(stages, 'enrolled', e.docs);
    if (missing.length) throw new ApiError('validation', tx('Needed first: {names}.', { names: missing.map((d) => tx(d)).join(', ') }));
    // What the office typed in the form wins over what the application brought.
    const brought = await this.fromApplication(t, e);
    const typed = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined && v !== ''));
    const student = await this.students.create(t, { name: e.childName, guardianName: e.guardianName, guardianPhone: e.phone, guardianEmail: e.email ?? '', second: e.second ?? undefined,
      ...brought, ...typed, classId: body.classId, dob: body.dob, custom: { ...brought.custom, ...body.custom } }, { ...user, permissions: user.permissions ?? [] }, e.docs, id);
    await t.pool.query("update enquiries set stage = 'enrolled', student_id = $2, updated_at = now(), stage_at = now() where id = $1", [id, student.id]);
    if (stages.at(-1)!.tellFamily) await this.messenger.notify(t, 'admissions.stage', [{ to: e.phone, email: e.email, vars: { child: e.childName, stage: () => itemName(stages.at(-1)!), date: '', school: (await this.settings.effective(t)).school.name, acceptBy: '' } }]);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'admission.enrolled', entity: 'enquiry', entityId: id, detail: { child: e.childName, admissionNo: student.admissionNo } });
    return student;
  }

  /**
   * What an application brings to the student record: answers to questions whose key is one of the student's own fields
   * (Settings → Fields), and a gender, blood group or address asked as `gender`, `blood_group` or `address` where the
   * school's lists have the answer; its admission category where the school has a fee category of the same key.
   */
  private async fromApplication(t: TenantCtx, e: EnquiryRow): Promise<{ custom?: CustomValues; gender?: string; bloodGroup?: string; address?: string; feeCategory?: string }> {
    const a = e.form?.answers ?? {};
    const own = (await this.settings.value<{ student?: FieldDef[] }>(t, 'fields.custom', {})).student ?? [];
    const custom = Object.fromEntries(Object.entries(a).filter(([k]) => own.some((f) => f.key === k)));
    const listed = async (setting: string, v: unknown) => typeof v === 'string' && (await this.settings.value<ListItem[]>(t, setting as never, [])).some((x) => x.key === v) ? v : undefined;
    const fees = (await this.settings.value<ListItem[]>(t, 'fees.categories' as never, [])).some((x) => x.key === e.category) ? e.category : undefined;
    return { ...(Object.keys(custom).length ? { custom } : {}), gender: await listed('lists.genders', a.gender), bloodGroup: await listed('lists.bloodGroups', a.blood_group),
      ...(typeof a.address === 'string' && a.address.trim() ? { address: a.address.trim().slice(0, 200) } : {}), ...(fees ? { feeCategory: fees } : {}) };
  }

  // The online application (admissions.onlineForm)

  private async applyOpen(t: TenantCtx): Promise<boolean> {
    const cfg = await this.settings.effective(t);
    return cfg.features.includes('people.admissions') && (await this.settings.value<boolean>(t, 'admissions.onlineForm', false)) === true;
  }

  async applyInfo(t: TenantCtx): Promise<ApplyInfo> {
    const classes = (await t.pool.query<{ grade: number; name: string; section: string }>('select grade, name, section from classes c join academic_years y on y.id = c.year_id and y.current')).rows;
    const rules = await this.rules(t);
    const grades = gradeChoices(classes).map((g) => ({ value: g.value, label: g.name }));
    const form = await this.admissionForm(t);
    return { open: await this.applyOpen(t), school: (await this.settings.effective(t)).school.name, country: t.info.country ?? '', grades,
      ageGrades: MONTH_DAY.test(rules.cutoff) ? grades.map((g) => g.value).filter((g) => ageFor(rules.ageRules, g)) : [],
      form: form && { title: form.title, intro: form.intro, fields: form.fields, conditions: form.conditions }, documents: this.landing(await this.stagesOf(t)).documents,
      fee: Number(await this.settings.value<number>(t, 'admissions.applicationFee', 0)) || 0 };
  }

  /**
   * A family applies from the school's page: it lands in the first stage, found through the school's "Website" source. A form
   * filled by a robot (the hidden field) looks accepted and is dropped; one address sends at most five an hour; the same child
   * and phone within a month is the same application.
   */
  async apply(t: TenantCtx, body: EnquiryApply, from: string): Promise<ApplyResult> {
    if (!(await this.applyOpen(t))) throw forbidden(tx('The school is not taking applications online. Please call the office.'));
    if (body.website) return { ok: true, payUrl: null, fee: 0 };
    const info = await this.applyInfo(t);
    if (!info.grades.some((g) => g.value === body.gradeSought)) throw new ApiError('validation', tx('Choose one of the school’s grades.'), { fields: { gradeSought: tx('Choose from the list.') } });
    // The grade's age rule: the family gives the birthday, and a child outside the ages is not taken online (the office can still).
    const rules = await this.rules(t);
    const age = ageFor(rules.ageRules, body.gradeSought);
    if (age && MONTH_DAY.test(rules.cutoff)) {
      if (!body.dob) throw new ApiError('validation', tx('Enter the child’s date of birth.'), { fields: { dob: tx('Enter the date of birth.') } });
      const issue = ageIssue(rules.ageRules, rules.cutoff, rules.yearStarts, body.gradeSought, body.dob);
      if (issue) {
        const date = fmtDate(issue.on, 'day');
        const say = issue.max ? tx('For this grade a child is {min} to under {max} years old on {date}.', { min: issue.min, max: issue.max, date }) : tx('For this grade a child is at least {min} years old on {date}.', { min: issue.min, date });
        throw new ApiError('validation', say, { fields: { dob: say } });
      }
    }
    const phone = this.settings.phone(t, body.phone, 'phone');
    const hash = createHash('sha256').update(`${t.info.id}|${from}`).digest('hex');
    const recent = Number((await t.pool.query<{ n: string }>("select count(*) n from enquiries where from_hash = $1 and created_at > now() - interval '1 hour'", [hash])).rows[0]!.n);
    if (recent >= 5) throw new ApiError('rate_limited', tx('Too many applications from here. Try again in an hour.'), { retryAfter: 3600 });
    if ((await t.pool.query("select 1 from enquiries where phone = $1 and lower(child_name) = lower($2) and created_at > now() - interval '30 days'", [phone, body.childName])).rowCount) {
      throw new ApiError('conflict', tx('We already have an application for {child} from this phone number. The school will be in touch.', { child: body.childName }));
    }
    const land = this.landing(await this.stagesOf(t));
    const form = await this.admissionForm(t);
    const answers = form ? this.answers(form, body.answers) : {};
    // Each paper is for a document the first stage asks for, and one this address uploaded.
    const bad = body.files.find((f) => !land.documents.includes(f.doc));
    if (bad) throw new ApiError('validation', tx('“{name}” is not one of the documents your school asks for.', { name: bad.doc }));
    const sources = await this.settings.value<string[]>(t, 'admissions.sources', []);
    const source = sources.find((x) => x.toLowerCase() === 'website') ?? 'Website';
    const id = newId('enq');
    await t.pool.query('insert into enquiries (id, child_name, grade_sought, guardian_name, phone, email, source, note, stage, dob, from_hash, second_parent, form_id, answers) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',
      [id, body.childName, body.gradeSought, body.guardianName, phone, body.email || null, source, body.note, land.key, body.dob ?? null, hash, this.second(t, body.second), form?.id ?? null, JSON.stringify(answers)]);
    if (form) await t.pool.query('insert into form_responses (id, form_id, by_name, answers, from_hash, enquiry_id) values ($1,$2,$3,$4,$5,$6)', [newId('frs'), form.id, body.guardianName, JSON.stringify(answers), hash, id]);
    const docs: Record<string, string> = {};
    for (const f of body.files) {
      const got = await t.pool.query("update files set owner_id = $1, doc = $2 where id = $3 and kind = 'student_document' and owner_id = $4 and deleted_at is null", [id, f.doc, f.fileId, `apply:${hash}`]);
      if (got.rowCount) docs[f.doc] = schoolToday();
    }
    if (Object.keys(docs).length) await t.pool.query('update enquiries set docs = $2 where id = $1', [id, JSON.stringify(docs)]);
    await this.audit.record(t, { actorId: null, actorName: body.guardianName, action: 'admission.applied', entity: 'enquiry', entityId: id, detail: { child: body.childName, online: true } });
    await this.messenger.notify(t, 'admissions.received', [{ to: phone, email: body.email || null, vars: { child: body.childName, school: info.school } }]);
    // The fee is paid on the provider's page; a school that takes no payments online collects it at the office.
    const payUrl = info.fee > 0 ? await this.payments.applicationOrder(t, id, info.fee, { child: body.childName, phone, email: body.email || null }) : null;
    return { ok: true, payUrl, fee: info.fee };
  }

  /** A paper uploaded with an online application, before it is sent: at most twelve an hour from one address. */
  async applyFile(t: TenantCtx, b: ApplyFileStart, from: string) {
    if (!(await this.applyOpen(t))) throw forbidden(tx('The school is not taking applications online. Please call the office.'));
    const owner = `apply:${createHash('sha256').update(`${t.info.id}|${from}`).digest('hex')}`;
    const recent = Number((await t.pool.query<{ n: string }>("select count(*) n from files where owner_id = $1 and created_at > now() - interval '1 hour'", [owner])).rows[0]!.n);
    if (recent >= 12) throw new ApiError('rate_limited', tx('Too many files from here. Try again in an hour.'), { retryAfter: 3600 });
    return this.files.startApplication(t, owner, b);
  }

  /** The upload of an application's paper finished: checked like any upload, and only by the address that started it. */
  async applyFileDone(t: TenantCtx, id: string, from: string) {
    const owner = `apply:${createHash('sha256').update(`${t.info.id}|${from}`).digest('hex')}`;
    if (!(await t.pool.query('select 1 from files where id = $1 and owner_id = $2', [id, owner])).rowCount) throw notFound('That file');
    const f = await this.files.done(t, null, id);
    return { id: f.id, name: f.name, bytes: f.bytes };
  }

  // Roles

  private async mayEditRoles(t: TenantCtx): Promise<void> {
    if ((await this.settings.value<boolean>(t, 'roles.schoolEdits', true)) === false) throw forbidden('Tangent holds the school’s roles. Ask Tangent to change them.');
  }

  /** Whether `perms` reach past what the actor holds, counting only what the school's plan includes (the rest sleeps unseen). */
  /**
   * Whether giving these permissions would hand out power the person lacks: any sensitive one (settings and roles, staff, money,
   * contacts, results; PERMISSION_CATALOG's `sensitive`) they do not hold. Everyday work is not held back: the office manager
   * puts a new teacher in the Teacher role though they mark no roll call themselves.
   */
  private async above(t: TenantCtx, user: Actor, perms: readonly string[]): Promise<boolean> { return (await this.reach(t, user))(perms); }

  async reach(t: TenantCtx, user: Actor): Promise<(perms: readonly string[]) => boolean> {
    if (await holdsKeys(t, user.id)) return () => false;
    const cfg = await this.settings.effective(t);
    return (perms) => beyond(user, perms.filter((p) => SENSITIVE.has(p) && permissionAvailable(p, cfg)));
  }

  /** Everything a person's roles let them do. */
  private async permsOf(t: TenantCtx, userId: string): Promise<string[]> {
    return (await t.pool.query<{ p: string }>('select distinct jsonb_array_elements_text(r.permissions) p from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = $1', [userId])).rows.map((r) => r.p);
  }

  /** A role is made, changed or removed only by someone holding everything it has, before and after. */
  private async mayChangeRole(t: TenantCtx, user: Actor, id: string | null, next: readonly string[], inPlan: (p: string) => boolean = () => true): Promise<void> {
    const now = id ? (await t.pool.query<{ permissions: string[] }>('select permissions from roles where id = $1', [id])).rows[0]?.permissions ?? [] : [];
    // What the school's plan does not include sleeps in a role unseen; it is neither given nor taken here.
    if (!(await holdsKeys(t, user.id)) && beyond(user, [...now, ...next].filter(inPlan))) throw forbidden(tx('This role has more access than yours. Someone with at least as much access changes it.'));
  }

  /** A role the school makes or changes: only permissions its plan includes (a module or feature it has). */
  async saveRole(t: TenantCtx, user: Actor, id: string | null, body: RoleDefSave): Promise<RoleRow[]> {
    await this.mayEditRoles(t);
    const cfg = await this.settings.effective(t);
    // Permissions outside the plan are refused by the role check below, with its own words.
    await this.mayChangeRole(t, user, id, body.permissions, (p) => real(p) && permissionAvailable(p, cfg));
    await roleCall(() => saveRole(t.pool, { id: user.id, name: user.name }, id, body, (p) => permissionAvailable(p, cfg)));
    return this.roles(t, user);
  }

  async deleteRole(t: TenantCtx, user: Actor, id: string): Promise<RoleRow[]> {
    await this.mayEditRoles(t);
    const cfg = await this.settings.effective(t);
    await this.mayChangeRole(t, user, id, [], (p) => real(p) && permissionAvailable(p, cfg));
    await roleCall(() => deleteRole(t.pool, { id: user.id, name: user.name }, id));
    return this.roles(t, user);
  }

  async roles(t: TenantCtx, reader: Actor): Promise<RoleRow[]> {
    const { rows } = await t.pool.query<{ id: string; key: string; name: string; description: string; permissions: string[]; locked: boolean; people: string }>(
      'select r.id, r.key, r.name, r.description, r.permissions, r.locked, (select count(*) from user_roles ur where ur.role_id = r.id) people from roles r order by r.locked desc, r.name');
    const known = new Set<string>(PERMISSIONS);
    const above = await this.reach(t, reader);
    return rows.map((r) => ({ above: above(r.permissions), id: r.id, key: r.key, name: r.name, description: r.description, permissions: r.permissions.filter((p) => known.has(p)) as RoleRow['permissions'], locked: r.locked, people: Number(r.people) }));
  }
}
