import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { STAFF_PASSWORD, startHarness, type Harness } from './harness.js';

/** Which roles use the admin on the web (web.use), and a school with one admin, whose own requests nobody else could decide. */
let h: Harness;
let admin: string;
beforeAll(async () => { h = await startHarness(); admin = await h.login(); }, 240_000);
afterAll(async () => { await h?.close(); });

const signIn = (identifier: string, client?: 'mobile') => h.call('POST', '/v1/auth/login', { body: { identifier, password: STAFF_PASSWORD, client: client ?? 'web' } });
/** Takes a permission from every role that has it, but for these people's; gives it back after. */
async function only(permission: string, keep: string[], run: () => Promise<void>): Promise<void> {
  const roles = await h.schoolSql<{ id: string; permissions: string[] }>('select id, permissions from roles');
  const drop = await h.schoolSql<{ user_id: string; role_id: string }>('select ur.user_id, ur.role_id from user_roles ur join roles r on r.id = ur.role_id where r.permissions ? $1 and not ur.user_id = any($2)', [permission, keep]);
  for (const d of drop) await h.schoolSql('delete from user_roles where user_id = $1 and role_id = $2', [d.user_id, d.role_id]);
  try { await run(); } finally {
    for (const d of drop) await h.schoolSql('insert into user_roles (user_id, role_id) values ($1,$2) on conflict do nothing', [d.user_id, d.role_id]);
    for (const r of roles) await h.schoolSql('update roles set permissions = $2 where id = $1', [r.id, JSON.stringify(r.permissions)]);
  }
}

describe('a role kept to the app', () => {
  it('cannot sign in to the web, or carry on there, while the app keeps working', async () => {
    const who = h.people.classTeacher.email;
    const id = await h.userId(who);
    const before = await h.login(who);
    expect((await h.call('GET', '/v1/students?page=1', { token: before })).status).toBe(200);
    const mine = await h.schoolSql<{ id: string; permissions: string[] }>('select r.id, r.permissions from roles r join user_roles ur on ur.role_id = r.id where ur.user_id = $1', [id]);
    for (const r of mine) await h.schoolSql("update roles set permissions = permissions - 'web.use' where id = $1", [r.id]);
    try {
      await h.schoolSql('update users set token_version = token_version + 1 where id = $1', [id]);
      const web = await signIn(who);
      expect(web.status).toBe(403);
      expect(web.json.message).toMatch(/works in the school’s app/);
      const app = await signIn(who, 'mobile');
      expect(app.status).toBe(200);
      const token = app.json.step === 'done' ? app.json.tokens.accessToken : (await h.call('POST', '/v1/auth/verify', { body: { challengeId: app.json.challenge.challengeId, code: await h.codeSentTo(who), client: 'mobile' } })).json.accessToken;
      expect((await h.call('GET', '/v1/f/me', { token })).status).toBe(200);
      // The app's sign-in is no way round it: the admin's own routes stay shut.
      expect((await h.call('GET', '/v1/students?page=1', { token })).status).toBe(403);
      expect((await h.call('GET', '/v1/approvals', { token })).status).toBe(403);
    } finally { for (const r of mine) await h.schoolSql('update roles set permissions = $2 where id = $1', [r.id, JSON.stringify(r.permissions)]); }
  });

  it('is invited to the app, not to the admin', async () => {
    const [role] = await h.schoolSql<{ id: string }>("insert into roles (id, key, name, permissions) values ('rol_apponly', 'app_only', 'App only', '[\"attendance.mark\"]') returning id");
    const add = (email: string, phone: string, roleIds: string[]) => h.call('POST', '/v1/staff', { token: admin, body: { name: 'Meera App', email, phone, designation: 'Teacher', roleIds } });
    expect((await add('meera.app@example.test', '+919822099001', [role!.id])).status).toBe(201);
    const m = (await h.registry.query("select body, mail from sandbox_messages where to_addr = 'meera.app@example.test' order by created_at desc limit 1")).rows[0];
    expect(m.body).toMatch(/install .*Sign in with/s);
    expect(m.mail?.action).toBeUndefined();
  });
});

describe('a setting change that waits for a second person', () => {
  it('still applies when another setting was saved meanwhile, and not when that same one was', async () => {
    const change = async (changes: object) => (await h.call('PATCH', '/v1/settings', { token: admin, body: { expectedVersion: (await h.call('GET', '/v1/settings', { token: admin })).json.version, changes } })).json;
    // Only the principal here may change settings, so they decide with their password (below).
    const yes = (id: string) => h.call('POST', `/v1/approvals/${id}/decision`, { token: admin, body: { decision: 'approve', password: STAFF_PASSWORD } });
    const [one, two] = [await change({ 'fees.refundApprovalAbove': 777 }), await change({ 'payroll.secondPerson': false })];
    await h.setSettings({ 'school.tagline': 'Changed meanwhile' });
    expect((await yes(one.approvalId)).status).toBe(200);
    expect((await yes(two.approvalId)).status).toBe(200);
    const late = await change({ 'fees.refundApprovalAbove': 888 });
    await h.setSettings({ 'fees.refundApprovalAbove': 999 });
    expect((await yes(late.approvalId)).status).toBe(409);
    await h.setSettings({ 'payroll.secondPerson': true, 'fees.refundApprovalAbove': 5000 });
  });
});

describe('a school with one admin', () => {
  it('lets them decide their own request with their password, and says so; two admins, or the setting off, do not', async () => {
    const me = await h.userId(h.people.principal.email);
    const ask = async (n: number) => {
      const r = await h.call('PATCH', '/v1/settings', { token: admin, body: { expectedVersion: (await h.call('GET', '/v1/settings', { token: admin })).json.version, changes: { 'fees.refundApprovalAbove': n } } });
      expect(r.status).toBeLessThan(300);
      const [a] = await h.schoolSql<{ id: string }>("select id from approvals where kind = 'settings' and status = 'pending' order by created_at desc limit 1");
      return a!.id;
    };
    const decide = (id: string, body: object) => h.call('POST', `/v1/approvals/${id}/decision`, { token: admin, body });
    const first = await ask(1234);
    const others = await h.schoolSql<{ n: string }>("select count(distinct ur.user_id) n from user_roles ur join roles r on r.id = ur.role_id where r.permissions ?& array['approvals.decide','settings.manage'] and ur.user_id <> $1", [me]);
    if (Number(others[0]!.n)) {
      expect((await decide(first, { decision: 'approve' })).status).toBe(403);
      expect((await h.call('GET', '/v1/approvals?view=waiting', { token: admin })).json.map((r: any) => r.id)).not.toContain(first);
    }
    await only('settings.manage', [me], async () => {
      const row = (await h.call('GET', '/v1/approvals?view=waiting', { token: admin })).json.find((r: any) => r.id === first);
      expect(row).toMatchObject({ alone: true });
      await h.setSettings({ 'approvals.alone': false });
      expect((await decide(first, { decision: 'approve', password: STAFF_PASSWORD })).status).toBe(403);
      await h.setSettings({ 'approvals.alone': true });
      expect((await decide(first, { decision: 'approve' })).json.fields).toHaveProperty('password');
      expect((await decide(first, { decision: 'approve', password: 'not-this-one' })).status).toBe(400);
      expect((await decide(first, { decision: 'approve', password: STAFF_PASSWORD })).status).toBe(200);
      expect((await h.schoolSql<{ action: string }>('select action from audit_log where entity_id = $1 order by at desc limit 1', [first]))[0]!.action).toBe('approval.alone');
    });
  });
});
