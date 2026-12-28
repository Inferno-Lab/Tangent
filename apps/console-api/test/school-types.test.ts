import { pg } from '@tangent/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COUNTRY_PACKS, SCHOOL_TYPES, SchoolSettingsSchema, TYPE_ROLES, type PackPart, type SchoolType } from '@tangent/contracts';
import { catalogueName } from '@tangent/config-engine';
import { startHarness, wizardPayload, type Harness } from './harness.js';

// A kind of school is a set of starting values (docs/preschool-plan.md §2): what the wizard hands a new school, what Blueprints
// can change about it, and what a running school is offered when Tangent changes its kind.
let h: Harness;
let t: string;
const preschool = SCHOOL_TYPES.find((x) => x.key === 'preschool')!;
const slug = 'littlesteps';
let db: pg.Pool;

const launch = async (payload: object) => {
  const r = await h.c('POST', '/console/v1/wizard/launch', { token: t, body: { payload, dryRun: false } });
  expect([r.status, r.json]).toMatchObject([200, {}]);
  for (let i = 0; i < 600; i++) {
    const run = (await h.c('GET', `/console/v1/runs/${r.json.id}`, { token: t })).json;
    if (run.status === 'succeeded' || run.status === 'failed') return run;
    await new Promise((ok) => setTimeout(ok, 100));
  }
  throw new Error('run did not finish');
};
const payload = (over: Record<string, unknown> = {}) => {
  const base = wizardPayload(slug) as Record<string, Record<string, unknown>>;
  return { ...base, basics: { ...base.basics, schoolType: 'preschool', board: 'Other' }, plan: { plan: 'preschool', modules: preschool.modules, features: preschool.features, students: 60 },
    classes: { rows: [...preschool.classes.slice(0, 3), { ...preschool.classes[3]!, sections: 2 }] }, admin: { ...base.admin, ...preschool.admin }, ...over };
};
const approve = async (id: string) => {
  const two = await h.signIn('approver@tangent.uno', 'approver-pass-2026');
  return h.c('POST', `/console/v1/actions/${id}/approve`, { token: two });
};

beforeAll(async () => {
  h = await startHarness();
  t = await h.signIn();
  expect((await h.invite(t, { name: 'Second Person', email: 'approver@tangent.uno', roles: ['super_admin'] }, 'approver-pass-2026')).status).toBeLessThan(300);
}, 240_000);
afterAll(async () => { await db?.end(); await h?.close(); });

describe('a preschool set up in the wizard', () => {
  let school: string;
  it('says on the review what it will be, and refuses a kind, a feature or a setting that is not there', async () => {
    const r = (await h.c('POST', '/console/v1/wizard/review', { token: t, body: payload() })).json;
    expect(r.problems).toEqual([]);
    expect(Object.fromEntries(r.summary.map((s: { label: string; detail: string }) => [s.label, s.detail]))).toMatchObject({ 'Classes': 'Playgroup, Nursery, LKG, UKG A, UKG B' });
    const bad = (await h.c('POST', '/console/v1/wizard/review', { token: t, body: payload({ basics: { ...(payload().basics as object), schoolType: 'circus' }, settings: { 'attendance.registers': 'hourly' } }) })).json;
    expect(bad.problems.join(' ')).toMatch(/circus/);
    expect(bad.problems).toHaveLength(2);
  });

  it('starts with its own classes, day, learning areas, roles, marks and phases, and nothing of a big school’s', async () => {
    const run = await launch(payload({ settings: { 'visitors.pickupPhoto': false } }));
    expect([run.status, run.steps.filter((s: { status: string }) => s.status === 'failed')]).toEqual(['succeeded', []]);
    const token = await h.schoolSignIn(slug);
    const get = async (p: string) => (await h.s('GET', p, { school: slug, token })).json;
    const cfg = await get('/v1/config');
    expect(cfg.modules).not.toEqual(expect.arrayContaining(['timetable']));
    expect(cfg.modules).toEqual(expect.arrayContaining(['fees', 'transport', 'diary']));
    expect(cfg.features).not.toContain('attendance.periodWise');
    expect((await get('/v1/classes')).map((c: { name: string }) => c.name)).toEqual(['Playgroup', 'Nursery', 'LKG', 'UKG A', 'UKG B']);
    db = new pg.Pool({ connectionString: Object.assign(new URL(h.server.url), { pathname: `/school_${slug}` }).toString(), max: 2 });
    const values = Object.fromEntries((await db.query('select key, value from settings')).rows.map((r) => [r.key, r.value]));
    expect(values['admissions.stages']).toEqual([]);
    expect((values['attendance.statuses'] as { key: string }[]).map((m) => m.key)).toEqual(['present', 'absent']);
    expect(values['visitors.pickupPhoto']).toBe(false);
    for (const k of ['admissions.categories', 'fees.concessions']) expect(k in values, k).toBe(false);
    expect((await db.query("select label from periods order by starts_at")).rows.map((r) => r.label)).toEqual(preschool.day.map((d) => d.label));
    expect((await db.query('select name from subjects order by name')).rows.map((r) => r.name)).toEqual(preschool.subjects.map((s) => s.name).sort());
    expect((await db.query('select key, name from roles order by key')).rows).toEqual(TYPE_ROLES.preschool!.map((r) => ({ key: r.key, name: r.name })).sort((a, b) => a.key.localeCompare(b.key)));
    expect((await db.query('select designation from staff')).rows).toEqual([{ designation: 'Centre head' }]);
    school = (await h.c('GET', `/console/v1/schools/${slug}`, { token: t })).json.id;
    expect((await h.c('GET', `/console/v1/schools/${slug}`, { token: t })).json).toMatchObject({ schoolType: 'preschool', plan: 'preschool' });
  }, 120_000);

  it('is up to date with its own pack, and becomes a school only part by part, keeping what it changed itself', async () => {
    const preview = async (type: string) => (await h.c('GET', `/console/v1/schools/${school}/packs/preview?country=IN&curriculum=Other&type=${type}`, { token: t })).json as PackPart[];
    // Only what this school was set up with differently is offered.
    expect((await preview('')).flatMap((p) => p.changes.map((c) => c.key))).toEqual(['visitors.pickupPhoto']);
    const parts = await preview('school');
    const plan = parts.find((p) => p.group === 'modules-and-features')!.changes;
    expect(plan.map((c) => c.key)).toEqual(['added', 'removed']);
    // What only the preschool type switched on goes back to its own default.
    expect(plan[1]!.before).toEqual(['people.followups', 'ptm.committee', 'visitors.handover'].map(catalogueName));
    // What only the preschool pack set is offered back at Tangent's default.
    expect(parts.flatMap((p) => p.changes).find((c) => c.key === 'attendance.statuses')).toMatchObject({ own: false, after: SchoolSettingsSchema.shape['attendance.statuses'].parse(undefined) });
    const asked = (await h.c('POST', `/console/v1/schools/${school}/packs/apply`, { token: t, body: { country: 'IN', curriculum: 'Other', type: 'school', groups: ['modules-and-features', 'fees'], replace: [] } })).json;
    expect(asked.status).toBe('pending_approval');
    expect((await approve(asked.actionId)).json).toMatchObject({ status: 'done' });
    const fees = (await db.query("select value from settings where key = 'fees.concessions'")).rows[0]?.value;
    expect(fees).toEqual(COUNTRY_PACKS.IN!['fees.concessions']);
    // Attendance was not chosen, so its two marks stay.
    expect((await db.query("select value from settings where key = 'attendance.statuses'")).rows[0].value).toHaveLength(2);
    const now = (await h.c('GET', `/console/v1/schools/${slug}`, { token: t })).json;
    expect(now.schoolType).toBe('school');
    expect(now.entitlement.features).not.toHaveProperty('school.options', false);
  });
});

describe('Blueprints → School types', () => {
  it('starts with Tangent’s own, and a changed or new one is what the next school gets', async () => {
    expect((await h.c('GET', '/console/v1/school-types', { token: t })).json.map((x: SchoolType) => x.key)).toEqual(['school', 'preschool']);
    const own: SchoolType = { ...structuredClone(preschool), key: 'daycare', name: 'Daycare', settings: { ...preschool.settings, 'attendance.registers': 'day' } };
    const put = await h.c('PUT', '/console/v1/school-types', { token: t, body: [...SCHOOL_TYPES, own] });
    expect(put.status).toBe(200);
    const roles = [...TYPE_ROLES.preschool!, { key: 'carer', name: 'Carer', description: '', permissions: ['students.read'] }];
    expect((await h.c('PUT', '/console/v1/role-templates?type=daycare', { token: t, body: roles })).json).toHaveLength(4);
    expect((await h.c('GET', '/console/v1/role-templates', { token: t })).json.map((r: { key: string }) => r.key)).not.toContain('carer');
  });
  it('refuses a type with a module or a setting that does not exist or is wrong, and removing one a school is', async () => {
    const save = (x: SchoolType[]) => h.c('PUT', '/console/v1/school-types', { token: t, body: x });
    expect((await save([SCHOOL_TYPES[0]!, { ...preschool, modules: ['circus'] }])).json.message).toMatch(/circus/);
    expect((await save([SCHOOL_TYPES[0]!, { ...preschool, settings: { 'attendance.registers': 'hourly' } }])).status).toBe(400);
    expect((await save([preschool])).status).toBe(400);
    await h.registry.query("update schools set school_type = 'preschool' where slug = $1", [slug]);
    expect((await save([SCHOOL_TYPES[0]!])).status).toBe(409);
  });
  it('is Tangent’s own to change: someone who may only look cannot', async () => {
    await h.invite(t, { name: 'Looks Only', email: 'looks@tangent.uno', roles: ['support'] }, 'looks-pass-2026x');
    const who = await h.signIn('looks@tangent.uno', 'looks-pass-2026x');
    expect((await h.c('PUT', '/console/v1/school-types', { token: who, body: SCHOOL_TYPES })).status).toBe(403);
  });
});
