import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { STAFF_PASSWORD, startHarness, type Harness } from './harness.js';

// A school with no text messages hands out everyone's password or PIN itself (security.schoolGivesSecrets).
let h: Harness;
let admin: string;
let parent: string;
beforeAll(async () => {
  h = await startHarness();
  admin = await h.login();
  parent = await h.login(h.people.parentOfTwo.phone);
}, 240_000);
afterAll(async () => { await h?.close(); });

const list = async (who: string, token = admin, more = '') => h.call('GET', `/v1/sign-ins?who=${who}${more}`, { token });
const give = (who: string, ids: string[], token = admin) => h.call('POST', '/v1/sign-ins', { token, body: { who, ids } });
const signIn = (identifier: string, secret: Record<string, string>, client = 'mobile') => h.call('POST', '/v1/auth/login', { body: { identifier, client, ...secret } });

describe('passwords and PINs the school hands out', () => {
  it('makes none while people set their own', async () => {
    expect((await list('family')).status).toBe(409);
  });

  it('makes a family’s, which signs in with no code, and ends the sessions the old one held', async () => {
    await h.setSettings({ 'security.schoolGivesSecrets': true, 'app.roles': ['parent', 'teacher', 'student', 'driver'] });
    expect((await h.call('GET', '/v1/brand')).json.signIn.parent).toMatchObject({ given: true, codeAfter: false, codeInstead: false });
    const families = (await list('family')).json as { id: string; about: string; signsInWith: string; has: boolean; why: string }[];
    const phones = families.map((f) => f.signsInWith).filter(Boolean);
    expect(new Set(phones).size).toBe(phones.length);
    const me = families.find((f) => f.signsInWith.includes(h.people.parentOfTwo.phone))!;
    expect(me.about.split(';').length).toBeGreaterThanOrEqual(2);
    const made = await give('family', [me.id]);
    expect(made.status, made.text).toBe(200);
    const g = made.json[0], secret = g.pin ? { pin: g.pin } : { password: g.password };
    expect((await h.call('GET', '/v1/f/me', { token: parent })).status).toBe(401);
    const ok = await signIn(h.people.parentOfTwo.phone, secret);
    expect(ok.json.step, ok.text).toBe('done');
    parent = ok.json.tokens.accessToken;
    // Said once: neither the list nor the log says it again.
    expect((await list('family')).text).not.toContain(g.pin ?? g.password);
    expect(JSON.stringify(await h.schoolSql("select detail from audit_log where action = 'auth.given'"))).not.toContain(g.pin ?? g.password);
  });

  it('gives a family that never had the app its login', async () => {
    const without = ((await list('family')).json as { id: string; has: boolean; why: string; signsInWith: string }[]).filter((f) => !f.why && !f.has).slice(0, 3);
    if (!without.length) return;
    const made = await give('family', without.map((f) => f.id));
    expect(made.status, made.text).toBe(200);
    expect(made.json).toHaveLength(without.length);
    const after = (await list('family')).json as { id: string; has: boolean }[];
    for (const f of without) expect(after.find((x) => x.id === f.id)!.has).toBe(true);
  });

  it('lets nobody change their own, and says to ask the school', async () => {
    for (const [method, path, body] of [
      ['POST', '/v1/f/me/contact', { phone: '+919876500001' }], ['PUT', '/v1/f/me/pin', { pin: '482915' }], ['POST', '/v1/auth/password', { current: STAFF_PASSWORD, next: 'another-Pass-91' }],
    ] as const) {
      const r = await h.call(method, path, { token: parent, body });
      expect(r.status, `${path}: ${r.text}`).toBe(403);
      expect(r.text).toContain('school office');
    }
    const reset = await h.call('POST', '/v1/auth/reset/start', { body: { identifier: h.people.parentOfTwo.phone } });
    expect(reset.status).toBe(403);
  });

  it('makes staff theirs, with no code after it on the web', async () => {
    const teacher = h.people.classTeacher.email;
    const staff = (await list('staff')).json as { id: string; signsInWith: string; why: string }[];
    const id = await h.userId(teacher);
    expect(staff.find((s) => s.id === id)!.why).toBe('');
    const [g] = (await give('staff', [id])).json;
    expect(g.password).toMatch(/^[a-z0-9]{4}(-[a-z0-9]{4})+$/);
    expect((await signIn(teacher, { password: STAFF_PASSWORD }, 'web')).status).toBe(401);
    expect((await signIn(teacher, { password: g.password }, 'web')).json.step).toBe('done');
  });

  it('refuses one’s own, someone above, a person not on the list, and anyone who may not edit them', async () => {
    const own = await h.userId(h.people.principal.email);
    expect((await give('staff', [own])).status).toBe(400);
    expect((await give('family', ['gua_nobody'])).status).toBe(404);
    expect((await list('family', parent)).status).toBe(403);
    expect((await give('staff', [own], parent)).status).toBe(403);
    // Someone who edits staff but holds less than the head cannot make the head's.
    const hr = await h.userId(h.people.office.email);
    await h.schoolSql("insert into roles (id, key, name, description, permissions) values ('rol_hr', 'hr_only', 'HR', '', '[\"web.use\",\"staff.read\",\"staff.write\"]')");
    await h.schoolSql('delete from user_roles where user_id = $1', [hr]);
    await h.schoolSql("insert into user_roles (user_id, role_id) values ($1, 'rol_hr')", [hr]);
    const [g] = (await give('staff', [hr])).json;
    const clerk = (await signIn(h.people.office.email, { password: g.password }, 'web')).json.tokens.accessToken;
    expect((await give('staff', [own], clerk)).status).toBe(400);
    expect((await list('family', clerk)).status).toBe(403);
  });
});

describe('changing one’s own phone or email', () => {
  it('takes only what the role signs in with', async () => {
    await h.setSettings({ 'security.schoolGivesSecrets': false });
    const rule = (await h.call('GET', '/v1/brand')).json.signIn;
    await h.setSettings({ 'app.signIn': { ...Object.fromEntries(Object.entries(rule).map(([k, v]: [string, any]) => [k, { with: v.with, secret: v.secret, codeAfter: v.codeAfter, codeInstead: v.codeInstead }])), parent: { with: 'phone', secret: 'password', codeAfter: false, codeInstead: false } } });
    const email = await h.call('POST', '/v1/f/me/contact', { token: parent, body: { email: 'new.parent@example.com' } });
    expect(email.status, email.text).toBe(400);
    expect((await h.call('POST', '/v1/f/me/contact', { token: parent, body: { phone: '+919876500001' } })).status).toBe(200);
  });
});
