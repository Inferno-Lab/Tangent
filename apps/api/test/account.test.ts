import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { STAFF_PASSWORD, startHarness, type Harness } from './harness.js';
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

  it('is set with the reset code, signs a family straight in, stops after ten wrong tries, and never works on the web', async () => {
    const phone = h.people.parentOfOne.phone;
    const login = (pin: string, client = 'mobile') => h.call('POST', '/v1/auth/login', { body: { identifier: phone, pin, client } });
    const setWithCode = async (pin: string) => {
      const reset = (await h.call('POST', '/v1/auth/reset/start', { body: { identifier: phone } })).json;
      return h.call('POST', '/v1/auth/reset/finish', { body: { challengeId: reset.challengeId, code: await h.codeSentTo(phone), pin } });
    };
    // Families sign in with a password until Tangent gives their role PINs; a PIN then is a wrong sign-in, said the same way.
    expect((await h.call('GET', '/v1/brand')).json.signIn.parent.secret).toBe('password');
    expect((await login('482915')).status).toBe(401);
    await h.setSettings({ 'app.signIn': { parent: { secret: 'pin' } } });
    expect((await h.call('GET', '/v1/brand')).json.signIn.parent).toEqual({ with: 'both', secret: 'pin', codeAfter: false, codeInstead: false });
    // No PIN yet: set one with the code.
    await h.schoolSql('update users set pin_hash = null, pin_failed = 0 where phone = $1', [phone]);
    expect((await login('482915')).status).toBe(409);
    expect((await setWithCode('123456')).status).toBe(400);
    expect((await setWithCode('482915')).status).toBe(204);
    // A family is in with the PIN alone; the web never takes one; a password is not this role's way in.
    const ok = await login('482915');
    expect(ok.status, ok.text).toBe(200);
    expect(ok.json.step).toBe('done');
    expect((await login('482915', 'web')).status).toBe(400);
    expect((await login('482916')).status).toBe(401);
    expect((await h.call('POST', '/v1/auth/login', { body: { identifier: phone, password: STAFF_PASSWORD, client: 'mobile' } })).status).toBe(401);
    // Ten wrong PINs and it must be set again with a code.
    await h.schoolSql('update users set pin_failed = 10 where phone = $1', [phone]);
    expect((await login('482915')).status).toBe(409);
    expect((await setWithCode('730264')).status).toBe(204);
    expect((await login('730264')).json.step).toBe('done');
    // Signed in, the app can change it; long after signing in, it asks for the one it replaces.
    const fresh = (await login('730264')).json.tokens.accessToken as string;
    await h.schoolSql("update sessions set created_at = now() - interval '1 hour' where user_id = (select id from users where phone = $1)", [phone]);
    expect((await call(fresh, 'PUT', '/v1/f/me/pin', { pin: '135790' })).status).toBe(400);
    expect((await call(fresh, 'PUT', '/v1/f/me/pin', { pin: '135790', current: '730264' })).status).toBe(204);
    // A choice saved before each role had its own reads as that choice for every role.
    await h.setSettings({ 'app.signIn': 'pin' });
    expect(Object.values((await h.call('GET', '/v1/brand')).json.signIn).map((r) => (r as { secret: string }).secret)).toEqual(['pin', 'pin', 'pin', 'pin']);
    await h.setSettings({ 'app.signIn': {} });
    // The codes above signed this family out everywhere: the tests after this one sign in again.
    parent = await h.login(phone);
  });
});

describe('each role signs in to the app as the console sets', () => {
  const parentPhone = () => h.people.parentOfTwo.phone;
  const parentLogin = (identifier = parentPhone()) => h.call('POST', '/v1/auth/login', { body: { identifier, password: STAFF_PASSWORD, client: 'mobile' } });
  beforeAll(async () => { await h.login(parentPhone()); }, 60_000);
  afterAll(async () => { await h.setSettings({ 'app.signIn': {} }); });

  it('lets a right password straight in, with no code after it, unless the role asks for one', async () => {
    expect((await parentLogin()).json.step).toBe('done');
    // Staff in the app too, even where the admin on the web asks them for a code.
    await h.setSettings({ 'security.twoFactor': true });
    const t = await h.call('POST', '/v1/auth/login', { body: { identifier: h.people.classTeacher.email, password: STAFF_PASSWORD, client: 'mobile' } });
    expect(t.json.step).toBe('done');
    expect((await h.call('POST', '/v1/auth/login', { body: { identifier: h.people.classTeacher.email, password: STAFF_PASSWORD, client: 'web' } })).json.step).toBe('otp');
    await h.setSettings({ 'app.signIn': { parent: { codeAfter: true } } });
    const after = await parentLogin();
    expect(after.json.step).toBe('otp');
    const done = await h.call('POST', '/v1/auth/verify', { body: { challengeId: after.json.challenge.challengeId, code: await h.codeSentTo(parentPhone()), client: 'mobile' } });
    expect(done.status, done.text).toBe(200);
  });

  it('takes only the identifier the role signs in with, and says it is the email that is wrong', async () => {
    // A family with no email on its account still signs in with its phone where the role uses email: no one is locked out.
    await h.setSettings({ 'app.signIn': { parent: { with: 'email' } } });
    expect((await parentLogin()).json.step).toBe('done');
    const email = 'manoj.family@example.org';
    await h.schoolSql('update users set email = $2 where phone = $1', [parentPhone(), email]);
    await h.setSettings({ 'app.signIn': { parent: { with: 'phone' } } });
    const byPhone = await parentLogin();
    expect(byPhone.json.step, byPhone.text).toBe('done');
    const byEmail = await parentLogin(email);
    expect(byEmail.status).toBe(401);
    expect(Object.keys(byEmail.json.fields)).toEqual(['identifier']);
    await h.setSettings({ 'app.signIn': { parent: { with: 'email' } } });
    expect((await parentLogin()).status).toBe(401);
    const byEmail2 = await parentLogin(email);
    expect(byEmail2.json.step, byEmail2.text).toBe('done');
    await h.schoolSql('update users set email = null where phone = $1', [parentPhone()]);
  });

  it('finds a parent by the email the school has for them, though their login was made with the phone', async () => {
    await h.setSettings({ 'app.signIn': {} });
    const email = 'On.Record@example.org';
    const [was] = await h.schoolSql('select g.id, g.email from guardians g join users u on u.id = g.user_id where u.phone = $1', [parentPhone()]);
    const [other] = await h.schoolSql("select g.id, g.email from guardians g join users u on u.id = g.user_id where u.phone <> $1 and u.kind = 'guardian' limit 1", [parentPhone()]);
    try {
      await h.schoolSql('update guardians set email = $2 where id = $1', [was.id, email]);
      const r = await parentLogin(email.toLowerCase());
      expect(r.json.step, r.text).toBe('done');
      // "Forgot it?" sends its code to their phone, never to an address nobody has confirmed.
      const reset = (await h.call('POST', '/v1/auth/reset/start', { body: { identifier: email } })).json;
      expect(reset.channel).toBe('sms');
      await h.setSettings({ 'app.signIn': { parent: { with: 'phone' } } });
      expect((await parentLogin(email)).status, 'only where the role may use email').toBe(401);
      await h.setSettings({ 'app.signIn': {} });
      await h.schoolSql('update guardians set email = $2 where id = $1', [other.id, email]);
      expect((await parentLogin(email)).status, 'an email two parents share is nobody’s').toBe(401);
      await h.schoolSql('update guardians set email = $2 where id = $1', [was.id, h.people.classTeacher.email]);
      const own = (await parentLogin(h.people.classTeacher.email)).json.tokens.user.id;
      expect(own, 'a login’s own email stays its own').toBe(await h.userId(h.people.classTeacher.email));
    } finally {
      await h.schoolSql('update guardians set email = $2 where id = $1', [was.id, was.email]);
      await h.schoolSql('update guardians set email = $2 where id = $1', [other.id, other.email]);
    }
  });

  it('sends a code instead of the password only where the role may use one', async () => {
    await h.setSettings({ 'app.signIn': {} });
    const before = await h.lastMessage(parentPhone());
    const none = await h.call('POST', '/v1/auth/code', { body: { identifier: parentPhone() } });
    // The same answer as for a phone nobody has, and nothing sent.
    expect(none.status).toBe(200);
    expect(await h.lastMessage(parentPhone())).toEqual(before);
    await h.setSettings({ 'app.signIn': { parent: { codeInstead: true } } });
    const sent = (await h.call('POST', '/v1/auth/code', { body: { identifier: parentPhone() } })).json;
    const done = await h.call('POST', '/v1/auth/verify', { body: { challengeId: sent.challengeId, code: await h.codeSentTo(parentPhone()), client: 'mobile' } });
    expect(done.status, done.text).toBe(200);
  });
});

describe('the account', () => {
  it('names devices in plain words', () => {
    expect(deviceOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36')).toBe('Chrome, Windows');
    expect(deviceOf('Dart/3.5 (dart:io)')).toBe('Tangent app');
    expect(deviceOf('Dart/3.5 (dart:io)', 'Sunrise Valley')).toBe('Sunrise Valley');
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
  it('puts every kind of record the school keeps about them and their children in one workbook', async () => {
    const { unzip } = await import('@tangent/db');
    const admin = await h.login();
    expect((await call(parent, 'POST', '/v1/f/data-requests', { kind: 'access', note: 'Please send me a copy.' })).status).toBe(200);
    const req = (await call(admin, 'GET', '/v1/privacy/requests')).json.find((r: any) => r.fromApp && r.kind === 'access');
    expect((await call(teacher, 'GET', `/v1/privacy/requests/${req.id}/export`)).status).toBe(403);
    const res = await h.call('GET', `/v1/privacy/requests/${req.id}/export`, { token: admin });
    expect(res.status).toBe(200);
    const sheets = [...unzip(res.raw).get('xl/workbook.xml')!.toString('utf8').matchAll(/<sheet name="([^"]*)"/g)].map((m) => m[1]!.toLowerCase());
    expect(sheets).toEqual(expect.arrayContaining(['account', 'students', 'guardians', 'attendance', 'fees']));
    // Logged at the office (a name in words): answered by hand.
    const office = (await call(admin, 'POST', '/v1/privacy/requests', { kind: 'access', subjectName: 'Someone', requestedBy: 'At the desk', note: '' })).json;
    expect((await call(admin, 'GET', `/v1/privacy/requests/${office.id}/export`)).status).toBe(400);
  });
});
