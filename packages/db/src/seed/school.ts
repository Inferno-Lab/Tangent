import { COUNTRY_DEFAULTS, SCHOOL_YEAR_STARTS, addDays, toE164, packSettings, packVersion, classSections, SCHOOL_TYPES, TYPE_ROLES, typeSettings, KEYS_TO_THE_SCHOOL, rolesFor, type SchoolType, type TypeClass, withWholeSchool, type RoleTemplate, schoolToday } from '@tangent/contracts';
import type { Pool, PoolClient } from 'pg';
import { newId } from '../ids.js';
import { bulkInsert } from './bulk.js';

/**
 * What a new school starts with, and nothing more: its year, the roles from the console's starting roles, its first admin
 * (the principal), its details and its country's and curriculum's starter pack of settings. A school started `empty` also
 * gets its type's day, subjects and the classes chosen; one started for an `import` brings its own in its files. Its people and its history
 * come in through the import engine (Moving in), never from here.
 */
export interface SeedInput {
  school: {
    name: string;
    shortName: string;
    tagline: string;
    place?: string;
    phone: string;
    email: string;
    address: string;
    color: string;
    logoText: string;
    language: string;
    /** Where the school is (ISO country): every school has one, and its zone, locale and currency default from it. */
    country: string;
    timezone?: string;
    locale?: string;
    currency?: string;
  };
  admin: { name: string; email: string; phone: string; passwordHash: string; designation?: string; department?: string };
  modules: string[];
  /** `empty`: a starter bell and subjects to begin with. `import`: none, since the school's files bring its own. */
  data?: 'empty' | 'import';
  /** The curriculum the school starts from (packs.ts); its country comes from `school.country`. None given: no curriculum pack. */
  curriculum?: string;
  /** The kind of school (school-types.ts), as the console keeps it; none given: a school. */
  type?: SchoolType;
  /** The classes it opens with (only `empty`; an import brings its own). */
  classes?: TypeClass[];
  /** Settings chosen for this school over what its packs give. */
  settings?: Record<string, unknown>;
  /** The starting roles the console keeps (Blueprints → Starting roles); the built-in ones when not given. */
  roleTemplates?: RoleTemplate[];
  today?: string;
}

export interface SeedReport {
  staff: number;
  ms: number;
}

export async function seedSchool(pool: Pool, input: SeedInput): Promise<SeedReport> {
  const started = Date.now();
  const client = await pool.connect();
  try {
    await client.query('begin');
    await run(client, input);
    // Phones in international form, as the school keeps them (a local number takes the school's country).
    const country = input.school.country;
    const rows = (await client.query<{ id: string; v: string }>("select id, phone v from users where phone is not null and phone <> ''")).rows;
    for (const r of rows) {
      const e = toE164(r.v, country);
      if (e && e !== r.v) await client.query('update users set phone = $2 where id = $1', [r.id, e]);
    }
    await client.query('commit');
    return { staff: 1, ms: Date.now() - started };
  } catch (err) {
    await client.query('rollback').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

async function run(db: PoolClient, input: SeedInput): Promise<void> {
  const type = input.type ?? SCHOOL_TYPES[0]!;
  const roles = input.roleTemplates?.length ? input.roleTemplates : TYPE_ROLES[type.key] ?? TYPE_ROLES[SCHOOL_TYPES[0]!.key]!;
  // Today on the school's own clock, and the school year it is in: from the month its country's school year starts.
  const where = { ...COUNTRY_DEFAULTS[input.school.country], ...(input.school.timezone ? { zone: input.school.timezone } : {}) };
  const today = input.today ?? schoolToday(new Date(), where.zone ?? 'UTC');
  const month = SCHOOL_YEAR_STARTS[input.school.country] ?? 1;
  const year = Number(today.slice(0, 4));
  const startY = Number(today.slice(5, 7)) >= month ? year : year - 1;
  const starts = `${startY}-${String(month).padStart(2, '0')}-01`;
  const ends = addDays(month === 1 ? `${startY + 1}-01-01` : `${startY + 1}-${String(month).padStart(2, '0')}-01`, -1);
  await db.query('insert into academic_years (id,label,starts_on,ends_on,current) values ($1,$2,$3,$4,true)', [
    'yr_current', month === 1 ? String(startY) : `${startY}–${String(startY + 1).slice(2)}`, starts, ends,
  ]);
  await bulkInsert(db, 'roles', ['id', 'key', 'name', 'description', 'permissions', 'locked'],
    (type.countryRoles ? rolesFor(input.school.country, roles) : roles).map((t) => [`role_${t.key}`, t.key, t.name, t.description, JSON.stringify(t.key === 'principal' ? [...new Set([...withWholeSchool(t.permissions), ...KEYS_TO_THE_SCHOOL])] : withWholeSchool(t.permissions)), t.key === 'principal']));
  if (input.data !== 'import') {
    // Lessons are numbered from 0 in the day's order; breaks take numbers of their own, past any lesson's.
    let lesson = 0;
    await bulkInsert(db, 'periods', ['idx', 'label', 'starts_at', 'ends_at', 'kind'], type.day.map((p, i) => [p.kind === 'period' ? lesson++ : 40 + i, p.label, p.from, p.to, p.kind]));
    await bulkInsert(db, 'subjects', ['id', 'name', 'color', 'per_week'], type.subjects.map((s) => [newId('sub'), s.name, s.color, s.perWeek]));
    await bulkInsert(db, 'classes', ['id', 'year_id', 'name', 'grade', 'section'], classSections(input.classes ?? []).map((c) => [newId('cls'), 'yr_current', c.name, c.grade, c.section]));
  }
  const adminId = newId('usr');
  await bulkInsert(db, 'users', ['id', 'kind', 'name', 'email', 'phone', 'password_hash'], [
    [adminId, 'staff', input.admin.name, input.admin.email.toLowerCase(), input.admin.phone, input.admin.passwordHash],
  ]);
  await db.query("insert into staff (user_id, designation, department, joined_on) values ($1,$2,$3,$4)", [adminId, input.admin.designation || type.admin.designation, input.admin.department || type.admin.department, today]);
  await db.query('insert into user_roles (user_id, role_id) values ($1,$2)', [adminId, 'role_principal']);
  const s = input.school;
  const settings: [string, unknown][] = [
    ['school.name', s.name], ['school.shortName', s.shortName], ['school.tagline', s.tagline], ['school.place', s.place ?? ''], ['school.phone', s.phone],
    ['school.email', s.email], ['school.address', s.address], ['school.language', s.language], ['brand.color', s.color], ['brand.logoText', s.logoText],
    ['school.country', s.country], ['school.timezone', s.timezone ?? where.zone ?? 'UTC'], ['school.locale', s.locale ?? where.locale ?? 'en'], ['school.currency', s.currency ?? where.currency ?? 'USD'],
    ['approvals.notice', 'required'], ['attendance.notifyParents', true], ['attendance.lockAfterDays', 2], ['fees.lateFeePct', 0], ['fees.remindDaysBefore', 3],
    ['attendance.goalPct', 95], ['homework.goalPct', 85], ['security.twoFactor', true],
  ];
  // Its country's, curriculum's and type's starter pack, so a new school has nothing to set up (docs/one-shot-plan.md §3.2).
  const seen = new Set(settings.map(([k]) => k));
  const pack = packSettings(s.country, input.curriculum ?? 'Other', type);
  for (const [k, v] of Object.entries(pack)) if (!seen.has(k)) settings.push([k, v]);
  // What the kind of school sets, and what was chosen for this one, win over Tangent's own first values above.
  const chosen = Object.entries({ ...typeSettings(type, s.country), ...input.settings });
  await bulkInsert(db, 'settings', ['key', 'value', 'updated_by'], [...new Map([...settings, ...chosen])].map(([k, v]) => [k, JSON.stringify(v), 'system']),
    // A migration may have written one already (the app's roles and layout, 0017).
    { onConflict: 'on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by' });
  await bulkInsert(db, 'meta', ['key', 'value'], [
    ['settings.version', JSON.stringify(1)], ['timetable.version', JSON.stringify(1)], ['timetable.publishedAt', JSON.stringify(new Date().toISOString())],
    ['seeded.mode', JSON.stringify(input.data ?? 'empty')],
    // What the packs gave, so a newer pack can tell its own old value from one the school chose (console, Starter packs).
    ['packs.given', JSON.stringify({ values: pack, country: s.country, curriculum: input.curriculum ?? 'Other', type: type.key, version: packVersion(s.country, input.curriculum ?? 'Other', type), at: new Date().toISOString() })],
  ]);
  await db.query("insert into audit_log (id, actor_id, actor_name, action, entity, detail) values ($1,$2,$3,'school.created','school',$4)", [
    newId('aud'), adminId, 'System', JSON.stringify({ name: s.name }),
  ]);
}
