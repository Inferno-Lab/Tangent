import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startHarness, type Harness } from './harness.js';
import { deviceOf, easyPin } from '@tangent/contracts';

let h: Harness;
let parent: string;
let teacher: string;
beforeAll(async () => {
  h = await startHarness();
  parent = await h.login(h.people.parentOfOne.phone);
  teacher = await h.login(h.people.classTeacher.email);
}, 240_000);
afterAll(async () => {
  await h?.close();
});

const call = (token: string, method: string, path: string, body?: unknown, headers?: Record<string, string>) => h.call(method, path, { token, body, headers });

describe('signing in to the app with a PIN', () => {
  it('refuses easy PINs', () => {
    for (const p of ['111111', '123456', '654321', '121212', '123123', '012345']) expect(easyPin(p), p).toBe(true);
    for (const p of ['482915', '730264', '135790']) expect(easyPin(p), p).toBe(false);
  });

  it('is set once after a code, signs a family straight in, stops after ten wrong tries, and never works on the web', async () => {
    const phone = h.people.parentOfOne.phone;
    const login = (pin: string, client = 'mobile') => h.call('POST', '/v1/auth/login', { body: { identifier: phone, pin, client } });
    // The school's app signs in with passwords until Tangent sets PINs.
    expect((await h.call('GET', '/v1/brand')).json.signIn).toBe('password');
    expect((await login('482915')).status).toBe(400);
    await h.setSettings({ 'app.signIn': 'pin' });
    expect((await h.call('GET', '/v1/brand')).json.signIn).toBe('pin');
    // No PIN yet: sign in with a code and set one.
    expect((await login('482915')).status).toBe(409);
    expect((await call(parent, 'GET', '/v1/f/me')).json.hasPin).toBe(false);
    expect((await call(parent, 'PUT', '/v1/f/me/pin', { pin: '123456' })).status).toBe(400);
    expect((await call(parent, 'PUT', '/v1/f/me/pin', { pin: '482915' })).status).toBe(204);
    expect((await call(parent, 'GET', '/v1/f/me')).json.hasPin).toBe(true);
    // A family is in with the PIN alone; the web never takes one.
    const ok = await login('482915');
    expect(ok.status, ok.text).toBe(200);
    expect(ok.json.step).toBe('done');
    expect((await login('482915', 'web')).status).toBe(400);
    expect((await login('482916')).status).toBe(401);
    // Ten wrong PINs and it must be set again after a one-time code.
    await h.schoolSql('update users set pin_failed = 10 where phone = $1', [phone]);
    expect((await login('482915')).status).toBe(409);
    const fresh = await h.login(phone);
    expect((await call(fresh, 'PUT', '/v1/f/me/pin', { pin: '730264' })).status).toBe(204);
    expect((await login('730264')).json.step).toBe('done');
    // Long after signing in, changing it asks for the one it replaces.
    await h.schoolSql("update sessions set created_at = now() - interval '1 hour' where user_id = (select id from users where phone = $1)", [phone]);
    expect((await call(fresh, 'PUT', '/v1/f/me/pin', { pin: '135790' })).status).toBe(400);
    expect((await call(fresh, 'PUT', '/v1/f/me/pin', { pin: '135790', current: '730264' })).status).toBe(204);
    await h.setSettings({ 'app.signIn': 'password' });
  });
});

describe('the account', () => {
  it('names devices in plain words', () => {
    expect(deviceOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36')).toBe('Chrome, Windows');
    expect(deviceOf('Dart/3.5 (dart:io)')).toBe('Tangent app');
    expect(deviceOf(null)).toBe('Unknown device');
  });

  it('changes an email only with the code sent to the new one, and never to one someone else has', async () => {
    const taken = (await h.schoolSql("select email from users where kind = 'staff' and email is not null and email <> $1 limit 1", [h.people.classTeacher.email]))[0].email;
    expect((await call(teacher, 'POST', '/v1/me/contact', { email: taken })).status).toBe(409);
    expect((await call(teacher, 'POST', '/v1/me/contact', { email: h.people.classTeacher.email })).status).toBe(400);
    expect((await call(teacher, 'POST', '/v1/me/contact', { phone: '+14155550111', email: 'x@example.org' })).status).toBe(400);
    const ch = (await call(teacher, 'POST', '/v1/me/contact', { email: 'kavita.new@example.org' })).json;
    expect(ch).toMatchObject({ channel: 'email', maskedTo: expect.stringMatching(/@example\.org$/), resendInSeconds: expect.any(Number) });
    // Someone else cannot use the code sent to the new address.
    const wrong = await call(parent, 'POST', '/v1/f/me/contact/confirm', { challengeId: ch.challengeId, code: await h.codeSentTo('kavita.new@example.org') });
    expect(wrong.status, JSON.stringify(wrong.json)).toBe(401);
    expect((await call(teacher, 'POST', '/v1/me/contact/confirm', { challengeId: ch.challengeId, code: '000000' })).status).toBe(401);
    const ch2 = (await call(teacher, 'POST', '/v1/me/contact', { email: 'kavita.new@example.org' })).json;
    const code = await h.codeSentTo('kavita.new@example.org');
    expect((await call(teacher, 'POST', '/v1/me/contact/confirm', { challengeId: ch2.challengeId, code })).status).toBe(204);
    expect((await h.schoolSql("select email from users where email = 'kavita.new@example.org'"))).toHaveLength(1);
    // Spent: the same code does nothing twice.
    expect((await call(teacher, 'POST', '/v1/me/contact/confirm', { challengeId: ch2.challengeId, code })).status).toBe(401);
  });

  it('changes a parent’s phone on the family’s record too', async () => {
    const r0 = await call(parent, 'POST', '/v1/f/me/contact', { phone: '+91 98220 55555' });
    expect(r0.status, JSON.stringify(r0.json)).toBe(200);
    const ch = r0.json;
    expect(ch.channel).toBe('sms');
    expect((await call(parent, 'POST', '/v1/f/me/contact/confirm', { challengeId: ch.challengeId, code: await h.codeSentTo('+919822055555') })).status).toBe(204);
    const g = await h.schoolSql("select g.phone from guardians g join users u on u.id = g.user_id where u.phone = '+919822055555'");
    expect(g[0].phone).toBe('+919822055555');
  });

  it('lists where someone is signed in and signs one out, but not the one asking', async () => {
    const other = await h.login('kavita.new@example.org');
    const list = (await call(teacher, 'GET', '/v1/me/sessions')).json;
    expect(list.length).toBeGreaterThanOrEqual(2);
    const me = list.find((s: any) => s.current);
    const them = list.find((s: any) => !s.current);
    expect((await call(teacher, 'DELETE', `/v1/me/sessions/${me.id}`)).status).toBe(400);
    expect((await call(teacher, 'DELETE', `/v1/me/sessions/${them.id}`)).status).toBe(204);
    expect((await call(teacher, 'DELETE', `/v1/me/sessions/${them.id}`)).status).toBe(404);
    // Signed out there: that session can no longer refresh.
    expect((await call(teacher, 'GET', '/v1/me/sessions')).json.some((s: any) => s.id === them.id)).toBe(false);
    expect(other).toBeTruthy();
  });
});

describe('a copy of a family’s data', () => {
  it('zips every kind of record the school keeps about them and their children', async () => {
    const { unzip } = await import('@tangent/db');
    const admin = await h.login();
    expect((await call(parent, 'POST', '/v1/f/data-requests', { kind: 'access', note: 'Please send me a copy.' })).status).toBe(200);
    const req = (await call(admin, 'GET', '/v1/privacy/requests')).json.find((r: any) => r.fromApp && r.kind === 'access');
    expect((await call(teacher, 'GET', `/v1/privacy/requests/${req.id}/export`)).status).toBe(403);
    const res = await h.call('GET', `/v1/privacy/requests/${req.id}/export`, { token: admin });
    expect(res.status).toBe(200);
    const files = unzip(res.raw);
    expect([...files.keys()]).toEqual(expect.arrayContaining(['account.csv', 'students.csv', 'guardians.csv', 'attendance.csv', 'fees.csv']));
    expect(files.get('students.csv')!.toString('utf8')).toContain('admission_no');
    // Logged at the office (a name in words): answered by hand.
    const office = (await call(admin, 'POST', '/v1/privacy/requests', { kind: 'access', subjectName: 'Someone', requestedBy: 'At the desk', note: '' })).json;
    expect((await call(admin, 'GET', `/v1/privacy/requests/${office.id}/export`)).status).toBe(400);
  });
});
