import { DEFAULT_HEALTH_KINDS, tx, type FileKind, type HealthKind } from '@tangent/contracts';
import { ApiError, forbidden, notFound } from '@tangent/nest-kit';
import type { AuthedUser, TenantCtx } from '../tenancy/tenant.js';
import type { FamilyService } from './family.service.js';
import { maySee, type SettingsService } from './support.js';

/** What the modules of a small centre's day share (daily report, progress, health, daycare, stock). */
export type Actor = { id: string; name: string; permissions: readonly string[] };
export type Kid = { id: string; name: string; classId: string; className: string; grade: number };
export type FileRef = { id: string; name: string };

/** Someone on the staff using the app, where their role lets them do this. */
export async function appStaff(f: FamilyService, t: TenantCtx, u: AuthedUser, permission: string): Promise<Actor> {
  const w = await f.who(t, u);
  if (w.kind !== 'staff' || !w.perms.includes(permission)) throw forbidden(tx('You do not have access to this. Ask your principal to change your role.'));
  return { id: w.id, name: w.name, permissions: w.perms };
}

/** A parent in the app, for one of their own children. */
export async function appParent(f: FamilyService, t: TenantCtx, u: AuthedUser, studentId: string): Promise<{ id: string; name: string }> {
  const w = await f.who(t, u);
  if (w.kind === 'student') throw forbidden(tx('A parent does this from their own account.'));
  if (!w.children.includes(studentId)) throw notFound(tx('That student'));
  return { id: w.id, name: w.name };
}

/** A child of the school, seen by someone who works with their class. */
export async function kidOf(t: TenantCtx, who: Actor, studentId: string): Promise<Kid> {
  const k = (await t.pool.query<Kid>(`select s.id, s.name, s.class_id "classId", c.name "className", c.grade from students s join classes c on c.id = s.class_id where s.id = $1 and s.status = 'active'`, [studentId])).rows[0];
  if (!k) throw notFound(tx('That student'));
  await maySee(t, who, k.classId);
  return k;
}

export async function classNamed(t: TenantCtx, classId: string): Promise<{ id: string; name: string; grade: number }> {
  const c = (await t.pool.query<{ id: string; name: string; grade: number }>('select id, name, grade from classes where id = $1', [classId])).rows[0];
  if (!c) throw notFound(tx('That class'));
  return c;
}

/** Refuses a list that names a child outside the class. */
export async function allInClass(t: TenantCtx, classId: string, studentIds: string[]): Promise<void> {
  const n = Number((await t.pool.query<{ n: string }>("select count(*) n from students where id = any($1) and class_id = $2 and status = 'active'", [studentIds, classId])).rows[0]!.n);
  if (n !== new Set(studentIds).size) throw notFound(tx('That student'));
}

/** The files these ids name, in order, without those that are gone. */
export async function filesOf(t: TenantCtx, ids: string[]): Promise<(ids: string[]) => FileRef[]> {
  const files = new Map((ids.length ? (await t.pool.query<FileRef>('select id, name from files where id = any($1) and deleted_at is null', [ids])).rows : []).map((f) => [f.id, f]));
  return (own) => own.map((id) => files.get(id)).filter((f): f is FileRef => !!f);
}

/** Files attached to a record are of its kind and still there; `had`: those it already carried. */
export async function filesThere(t: TenantCtx, who: { id: string }, kind: FileKind, ids: string[], had: string[] = []): Promise<void> {
  const fresh = [...new Set(ids.filter((id) => !had.includes(id)))];
  if (!fresh.length) return;
  const n = Number((await t.pool.query<{ n: string }>('select count(*) n from files where id = any($1) and kind = $2 and created_by = $3 and deleted_at is null', [fresh, kind, who.id])).rows[0]!.n);
  if (n !== fresh.length) throw new ApiError('validation', tx('An attached file is missing. Attach it again.'), { fields: { fileIds: tx('An attached file is missing. Attach it again.') } });
}

/** Who gets the school's messages about each child. */
export async function familiesOf(t: TenantCtx, studentIds: string[]): Promise<{ studentId: string; student: string; to: string; email: string | null }[]> {
  const { rows } = await t.pool.query<{ student_id: string; student: string; phone: string | null; email: string | null }>(
    `select distinct sg.student_id, s.name student, g.phone, g.email from student_guardians sg join guardians g on g.id = sg.guardian_id join students s on s.id = sg.student_id
     where sg.student_id = any($1) and sg.gets_messages and (g.phone is not null or g.email is not null)`, [studentIds]);
  return rows.map((r) => ({ studentId: r.student_id, student: r.student, to: r.phone ?? '', email: r.email }));
}

/** The allergies and conditions each child's grown-ups must know (the kinds marked so), for whoever may read health notes. */
export async function healthAlerts(t: TenantCtx, settings: SettingsService, who: { permissions: readonly string[] }, studentIds: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!studentIds.length || !who.permissions.includes('health.read') || !(await settings.effective(t)).modules.includes('health')) return out;
  const kinds = (await settings.value<HealthKind[]>(t, 'health.kinds', DEFAULT_HEALTH_KINDS)).filter((k) => k.alert).map((k) => k.key);
  const { rows } = await t.pool.query<{ student_id: string; text: string }>('select student_id, text from health_notes where student_id = any($1) and kind = any($2) order by created_at', [studentIds, kinds]);
  for (const r of rows) out.set(r.student_id, [...(out.get(r.student_id) ?? []), r.text]);
  return out;
}

export const notFuture = (date: string, today: string, field: string): void => {
  if (date > today) throw new ApiError('validation', tx('This day has not come yet.'), { fields: { [field]: tx('Pick today or an earlier day.') } });
};
