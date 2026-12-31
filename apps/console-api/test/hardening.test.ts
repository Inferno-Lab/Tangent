import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rememberPreviousSealKey, seal, sealedWith, unseal } from '@tangent/security';
import { Bootstrap } from '../src/ops.js';
import { startHarness, wizardPayload, type Harness } from './harness.js';

// The console's own guards: one person alone cannot loosen the rules, change who is a super admin, take a school's records or
// reset a school's staff member's authenticator; its history shows when it was changed; every stored secret survives a new key.
let h: Harness;
let t: string;
let second: string;
let id: string;
const SECOND = { name: 'Second Admin', email: 'second@tangent.uno', roles: ['super_admin'] };

const rules = async () => (await h.c('GET', '/console/v1/policy', { token: t })).json;
const approve = (actionId: string, token = second) => h.c('POST', `/console/v1/actions/${actionId}/approve`, { token });
const team = async () => (await h.c('GET', '/console/v1/team', { token: t })).json as { id: string; email: string; roles: string[]; status: string }[];
const inviteLink = async (email: string) => /\/join\?token=(\S+)/.exec((await h.registry.query(
  "select body from sandbox_messages where to_addr = $1 order by created_at desc limit 1", [email])).rows[0]?.body ?? '')?.[1];

beforeAll(async () => {
  h = await startHarness();
  t = await h.signIn();
  // With one super admin there is nobody to ask: making the second one goes at once (the alert says so).
  const first = await h.c('POST', '/console/v1/team', { token: t, body: SECOND });
  expect(first.json.pending).toBeUndefined();
  expect(first.json.link).toContain('/join?token=');
  expect((await h.c('POST', '/console/v1/auth/join', { body: { token: new URL(first.json.link).searchParams.get('token'), password: 'another-long-pass' } })).status).toBe(200);
  second = await h.signIn('second@tangent.uno', 'another-long-pass');
  const r = await h.c('POST', '/console/v1/wizard/launch', { token: t, body: { payload: wizardPayload('guardschool') } });
  for (let i = 0; i < 400; i++) {
    const run = (await h.c('GET', `/console/v1/runs/${r.json.id}`, { token: t })).json;
    if (run.status === 'succeeded') break;
    if (run.status === 'failed') throw new Error('launch failed');
    await new Promise((ok) => setTimeout(ok, 100));
  }
  id = (await h.c('GET', '/console/v1/schools', { token: t })).json.find((s: { slug: string }) => s.slug === 'guardschool').id;
}, 240_000);
afterAll(async () => {
  await h?.close();
});

describe('the rules for risky changes', () => {
  it('tightens at once, and loosens only when another super admin confirms', async () => {
    const before = await rules();
    const tighter = await h.c('PUT', '/console/v1/policy', { token: t, body: { ...before, approvals: { ...before.approvals, 'backup.take': { needed: true, roles: ['super_admin'] } } } });
    expect(tighter.json.approvals['backup.take'].needed).toBe(true);
    const looser = await h.c('PUT', '/console/v1/policy', { token: t, body: { ...tighter.json, approvals: { ...tighter.json.approvals, 'school.erase': { needed: false, roles: ['super_admin'] } } } });
    expect(looser.json).toMatchObject({ pending: true });
    expect((await rules()).approvals['school.erase'].needed).toBe(true);
    // Not the person who asked; the other one, and then it applies.
    expect((await approve(looser.json.actionId, t)).status).toBe(403);
    expect((await approve(looser.json.actionId)).json.status).toBe('done');
    expect((await rules()).approvals['school.erase'].needed).toBe(false);
  });

  it('applies a loosening only to the rules it was asked against', async () => {
    const now = await rules();
    const asked = await h.c('PUT', '/console/v1/policy', { token: t, body: { ...now, halt: { ...now.halt, p95Ms: now.halt.p95Ms + 500 } } });
    expect(asked.json.pending).toBe(true);
    // Someone changes the rules meanwhile (tightening goes at once).
    await h.c('PUT', '/console/v1/policy', { token: second, body: { ...now, approvals: { ...now.approvals, 'school.erase': { needed: true, roles: ['super_admin'] } } } });
    const r = await approve(asked.json.actionId);
    expect(r.json.status).toBe('failed');
    expect(r.json.summary).toMatch(/changed after this was asked/);
  });

  it('keeps what is always a second person’s, freezes at once and lifts only with a second person', async () => {
    const now = await rules();
    const off = await h.c('PUT', '/console/v1/policy', { token: t, body: { ...now, approvals: { ...now.approvals, 'team.grant': { needed: false, roles: ['super_admin'] }, 'pack.apply': { needed: false, roles: ['super_admin'] } } } });
    expect(off.json.approvals['team.grant'].needed).toBe(true);
    expect(off.json.approvals['pack.apply'].needed).toBe(true);
    const frozen = await h.c('PUT', '/console/v1/policy', { token: t, body: { ...off.json, freeze: true, freezeReason: 'Incident on cell one' } });
    expect(frozen.json.freeze).toBe(true);
    const lift = await h.c('PUT', '/console/v1/policy', { token: t, body: { ...frozen.json, freeze: false, freezeReason: '' } });
    expect(lift.json.pending).toBe(true);
    expect((await approve(lift.json.actionId)).json.status).toBe('done');
    expect((await rules()).freeze).toBe(false);
  });

  it('refuses rules that do not make sense, and these requests as bare actions', async () => {
    const now = await rules();
    expect((await h.c('PUT', '/console/v1/policy', { token: t, body: { ...now, halt: 'fast' } })).status).toBe(400);
    expect((await h.c('PUT', '/console/v1/policy', { token: t, body: { ...now, waves: [] } })).status).toBe(400);
    for (const action of ['policy.change', 'team.grant', 'school.export', 'staff.authenticator']) {
      expect((await h.c('POST', '/console/v1/actions', { token: t, body: { action, schoolId: id, params: {} } })).status).toBe(400);
    }
  });

  it('lets the roles a rule names approve it, never an auditor', async () => {
    const now = await rules();
    const looser = await h.c('PUT', '/console/v1/policy', { token: t, body: { ...now, approvals: { ...now.approvals, 'school.move': { needed: true, roles: ['super_admin', 'implementation', 'auditor'] } } } });
    expect((await approve(looser.json.actionId)).json.status).toBe('done');
    await h.invite(t, { name: 'Ivy Impl', email: 'ivy@tangent.uno', roles: ['implementation'] }, 'ivy-long-password');
    await h.invite(t, { name: 'Abe Audit', email: 'abe@tangent.uno', roles: ['auditor'] }, 'abe-long-password');
    const ivy = await h.signIn('ivy@tangent.uno', 'ivy-long-password');
    const abe = await h.signIn('abe@tangent.uno', 'abe-long-password');
    const asked = await h.c('POST', '/console/v1/actions', { token: t, body: { action: 'school.move', schoolId: id, params: { cell: 'nowhere' } } });
    expect(asked.json.status).toBe('pending_approval');
    expect((await approve(asked.json.id, abe)).status).toBe(403);
    // Ivy may decide it: the move itself fails (there is no such cell), which is the point of approving it here.
    expect((await approve(asked.json.id, ivy)).json.status).toBe('failed');
  });
});

describe('who is a super admin', () => {
  it('waits for the other super admin to invite one, then sends the link only to the person', async () => {
    const r = await h.c('POST', '/console/v1/team', { token: t, body: { name: 'Third Admin', email: 'third@tangent.uno', roles: ['super_admin'] } });
    expect(r.json).toMatchObject({ pending: true, sent: false });
    expect(r.json.link).toBeUndefined();
    expect((await team()).some((m) => m.email === 'third@tangent.uno')).toBe(false);
    expect((await approve(r.json.actionId)).json.status).toBe('done');
    expect((await team()).find((m) => m.email === 'third@tangent.uno')?.status).toBe('invited');
    expect(await inviteLink('third@tangent.uno')).toBeTruthy();
  });

  it('waits to make someone a super admin, or to switch one off, and takes other changes at once', async () => {
    await h.invite(t, { name: 'Sam Support', email: 'sam@tangent.uno', roles: ['support'] }, 'sam-long-password');
    const sam = (await team()).find((m) => m.email === 'sam@tangent.uno')!;
    expect((await h.c('PUT', `/console/v1/team/${sam.id}`, { token: t, body: { roles: ['support', 'auditor'] } })).json).toEqual({});
    const up = await h.c('PUT', `/console/v1/team/${sam.id}`, { token: t, body: { roles: ['super_admin'] } });
    expect(up.json.pending).toBe(true);
    expect((await team()).find((m) => m.email === 'sam@tangent.uno')!.roles).toEqual(['support', 'auditor']);
    const me = (await team()).find((m) => m.email === 'second@tangent.uno')!;
    const off = await h.c('PUT', `/console/v1/team/${me.id}`, { token: t, body: { status: 'disabled' } });
    expect(off.json.pending).toBe(true);
    // The person it is about may say no.
    expect((await h.c('POST', `/console/v1/actions/${off.json.actionId}/reject`, { token: second, body: { note: 'Not without talking to me' } })).json.status).toBe('rejected');
    expect((await team()).find((m) => m.email === 'second@tangent.uno')!.status).toBe('active');
  });
});

describe('a school’s records and its staff’s authenticators', () => {
  it('downloads every record only once a second person agrees, for a day, for the person who asked', async () => {
    const get = (token = t) => h.c('GET', `/console/v1/schools/${id}/import/export`, { token });
    expect((await get()).status).toBe(403);
    const asked = await h.c('POST', `/console/v1/schools/${id}/import/export/request`, { token: t });
    expect(asked.json.status).toBe('pending_approval');
    // Asking again finds the same request.
    expect((await h.c('POST', `/console/v1/schools/${id}/import/export/request`, { token: t })).json.id).toBe(asked.json.id);
    expect((await approve(asked.json.id)).json.status).toBe('done');
    expect((await get()).status).toBe(200);
    expect((await h.c('POST', `/console/v1/schools/${id}/import/export/request`, { token: t })).json.id).toBe(asked.json.id);
    expect((await get(second)).status).toBe(403);
  });

  it('resets a staff member’s authenticator once a second person agrees', async () => {
    const staff = (await h.c('GET', `/console/v1/schools/${id}/config`, { token: t })).json.staff as { id: string; name: string }[];
    const asked = await h.c('POST', `/console/v1/schools/${id}/staff/${staff[0]!.id}/authenticator/reset`, { token: t });
    expect(asked.json).toMatchObject({ status: 'pending_approval', action: 'staff.authenticator' });
    expect(asked.json.asked).toContain(staff[0]!.name);
    expect((await approve(asked.json.id)).json.status).toBe('done');
    expect((await h.c('POST', `/console/v1/schools/${id}/staff/nobody/authenticator/reset`, { token: t })).status).toBe(404);
  });
});

describe('a password Tangent hands to a school’s staff', () => {
  it('is made only where the school hands out passwords, and is written down without being kept', async () => {
    const [who] = (await h.c('GET', `/console/v1/schools/${id}/config`, { token: t })).json.staff as { id: string; name: string }[];
    const make = (user = who!.id) => h.c('POST', `/console/v1/schools/${id}/staff/${user}/password`, { token: t });
    expect((await make()).status).toBe(409);
    const cfg = (await h.c('GET', `/console/v1/schools/${id}/config`, { token: t })).json;
    const asked = await h.c('PATCH', `/console/v1/schools/${id}/config`, { token: t, body: { expectedVersion: cfg.version, changes: { 'security.schoolGivesSecrets': true } } });
    // Turning it on ends the codes, so a second person at Tangent agrees first.
    expect(asked.json, asked.text).toMatchObject({ pending: true });
    expect((await make()).status).toBe(409);
    expect((await approve(asked.json.actionId)).json.status).toBe('done');
    const made = await make();
    expect(made.status, made.text).toBe(200);
    expect(made.json).toMatchObject({ id: who!.id, name: who!.name });
    expect(made.json.password).toMatch(/^[a-z0-9]{4}(-[a-z0-9]{4})+$/);
    expect((await make('nobody')).status).toBe(404);
    const log = JSON.stringify((await h.c('GET', '/console/v1/audit', { token: t })).json);
    expect(log).toContain('staff.password_given');
    expect(log).not.toContain(made.json.password);
  });
});

describe('my sign-ins', () => {
  it('lists where I am signed in and ends another one, never this one', async () => {
    const other = await h.signIn();
    const list = (await h.c('GET', '/console/v1/auth/sessions', { token: t })).json as { id: string; current: boolean; device: string }[];
    expect(list.filter((s) => s.current)).toHaveLength(1);
    const mine = list.find((s) => s.current)!;
    expect((await h.c('DELETE', `/console/v1/auth/sessions/${mine.id}`, { token: t })).status).toBe(400);
    const otherId = (await h.c('GET', '/console/v1/auth/sessions', { token: other })).json.find((s: { current: boolean }) => s.current).id;
    expect((await h.c('DELETE', `/console/v1/auth/sessions/${otherId}`, { token: t })).status).toBe(204);
    expect((await h.c('GET', '/console/v1/fleet', { token: other })).status).toBe(401);
    expect((await h.c('DELETE', `/console/v1/auth/sessions/${otherId}`, { token: second })).status).toBe(404);
  });
});

describe('the console’s history', () => {
  it('is a chain: a line changed or taken out afterwards shows', async () => {
    const check = async () => (await h.c('GET', '/console/v1/audit/verify', { token: t })).json;
    expect(await check()).toMatchObject({ ok: true, brokenAt: null });
    const rows = (await h.registry.query<{ id: string }>('select id from console_audit where hash is not null order by seq')).rows;
    expect(rows.length).toBeGreaterThan(5);
    const mid = rows[Math.floor(rows.length / 2)]!.id;
    await h.registry.query("update console_audit set actor = 'someone-else' where id = $1", [mid]);
    expect((await check()).brokenAt).toMatchObject({ id: mid, why: 'changed' });
    await h.registry.query('delete from console_audit where id = $1', [mid]);
    expect((await check()).brokenAt).toMatchObject({ why: 'missing-before' });
  });
});

describe('a new SECRETS_KEY', () => {
  it('re-seals what was sealed with the previous key, and leaves what no key opens', async () => {
    const key = 'test-secret-key-for-sealing-0123456789';
    const old = 'the-key-before-this-one-0123456789';
    rememberPreviousSealKey(old);
    const user = (await h.registry.query<{ id: string }>("select id from console_users where email = 'sam@tangent.uno'")).rows[0]!.id;
    await h.registry.query('update console_users set totp_secret = $2 where id = $1', [user, seal('JBSWY3DPEHPK3PXP', old)]);
    const lost = (await h.registry.query<{ id: string }>("select id from console_users where email = 'ivy@tangent.uno'")).rows[0]!.id;
    await h.registry.query('update console_users set totp_secret = $2 where id = $1', [lost, seal('JBSWY3DPEHPK3PXP', 'a-key-nobody-has-0123456789')]);
    const r = await h.console.get(Bootstrap).reseal();
    expect(r.failed).toEqual([expect.stringContaining(lost)]);
    expect(r.resealed).toBeGreaterThanOrEqual(1);
    const now = (await h.registry.query<{ totp_secret: string }>('select totp_secret from console_users where id = $1', [user])).rows[0]!.totp_secret;
    expect(sealedWith(now, key)).toBe(true);
    expect(unseal(now, key)).toBe('JBSWY3DPEHPK3PXP');
    // The schools' database addresses were sealed with the current key already, and still open.
    const s = (await h.registry.query<{ db_url_sealed: string }>('select db_url_sealed from schools where id = $1', [id])).rows[0]!;
    expect(sealedWith(s.db_url_sealed, key)).toBe(true);
  });
});
