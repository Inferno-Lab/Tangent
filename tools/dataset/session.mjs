// Signs people of a running Tangent in the way they really do: the console with its password and its authenticator (on a
// developer's machine its fixed DEMO_CODE),
// staff with a password (and a code where asked) from the Test inbox, families as their role signs in to the app. Sessions are kept for a few
// minutes in .tangent-data/sessions.json, so the tools that run one after another (page checks, flows) stay under the
// school's limit of five codes a person in fifteen minutes.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { totp } from '../../packages/security/dist/index.js';

export const API = (process.env.API ?? 'http://localhost:4000').replace(/\/$/, '');
/** The password the dataset's staff are given once the school has moved in (tools/dataset/load.mjs). */
export const STAFF_PASSWORD = process.env.TEST_PASSWORD ?? 'sunrise-valley-26';
export const CONSOLE_LOGIN = { email: process.env.BOOTSTRAP_EMAIL ?? 'kaushal@tangent.uno', password: process.env.BOOTSTRAP_PASSWORD ?? 'nest2026', code: process.env.DEMO_CODE ?? '424242' };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const DATA = fileURLToPath(new URL('../../.tangent-data/', import.meta.url));
const CACHE = `${DATA}sessions.json`;
/** The school the tools work on: the dataset's, unless SCHOOL names another. */
export const SCHOOL = process.env.SCHOOL ?? 'sunrise-valley';
/** Access tokens last 15 minutes (ACCESS_SECONDS in both APIs): a session is used until it is 10 minutes old, then signed in anew. */
const RENEW_MS = 10 * 60_000;
/** When each session was signed in, so a long run (every page at four widths, every flow) renews it before it ends. */
const born = new WeakMap();
const stamp = (session, at = Date.now()) => { born.set(session, at); return session; };
const old = (session) => Date.now() - (born.get(session) ?? 0) > RENEW_MS;

export async function call(path, { method, body, token, school } = {}) {
  const res = await fetch(`${API}${path}`, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...(school ? { 'x-school': school } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method ?? (body ? 'POST' : 'GET')} ${path}: ${json.message ?? res.status}`);
  return json;
}

const cached = () => { try { return JSON.parse(readFileSync(CACHE, 'utf8')); } catch { return {}; } };
/** A session kept from an earlier run, while it is young and the server still takes it (a flow may have signed it out). */
async function remember(key, make, still) {
  const all = cached();
  const hit = all[key];
  if (hit && Date.now() - hit.at < RENEW_MS && (await still(hit.session).then(() => true, () => false))) return stamp(hit.session, hit.at);
  const session = stamp(await make());
  mkdirSync(DATA, { recursive: true });
  writeFileSync(CACHE, JSON.stringify({ ...cached(), [key]: { at: Date.now(), session } }));
  return session;
}

const KEYS = `${DATA}authenticators.json`;
const keys = () => { try { return JSON.parse(readFileSync(KEYS, 'utf8')); } catch { return {}; } };

/**
 * The second step the console asks for. On a developer's machine, the fixed DEMO_CODE. On a server: the authenticator. Its first
 * sign-in adds one, and the key is kept in .tangent-data for the next. An account already set up in a phone's authenticator
 * takes CONSOLE_TOTP_SECRET (the key shown when it was added) or CONSOLE_CODE (a code from the phone, typed now).
 */
export async function consoleCode(challenge) {
  if (challenge.channel !== 'app' && !challenge.enroll) return CONSOLE_LOGIN.code;
  if (!challenge.enroll && !process.env.CONSOLE_TOTP_SECRET && !keys()[`${API}|${CONSOLE_LOGIN.email}`] && process.env.CONSOLE_CODE) return process.env.CONSOLE_CODE;
  return authenticatorCode(`${API}|${CONSOLE_LOGIN.email}`, challenge, process.env.CONSOLE_TOTP_SECRET);
}

/** A sign-in that asks for an authenticator (staff who run a school, the console): no message comes to the Test inbox for it. */
export const fromApp = (r) => r?.step === 'otp' && (r.challenge?.channel === 'app' || !!r.challenge?.enroll);

const save = (patch) => { mkdirSync(DATA, { recursive: true }); writeFileSync(KEYS, JSON.stringify({ ...keys(), ...patch })); };

/**
 * The authenticator's code for `id` (`API|email`, or `API|school|email`): its first sign-in adds the key the server shows and
 * keeps it in .tangent-data, later ones read it (or `secret`). A code is taken once, so a sign-in waits for the next one when
 * another sign-in already used this one.
 */
export async function authenticatorCode(id, challenge, secret) {
  if (challenge.enroll) save({ [id]: challenge.enroll.secret });
  const key = challenge.enroll?.secret ?? secret ?? keys()[id];
  if (!key) throw new Error(`${id.split('|').pop()} signs in with an authenticator this machine has no key for: sign in once in the browser, or set its key.`);
  const used = keys()[`${id}|used`] ?? 0;
  const step = () => Math.floor(Date.now() / 30_000);
  if (used >= step()) await sleep((used + 1) * 30_000 - Date.now() + 300);
  save({ [`${id}|used`]: step() });
  return totp(key);
}

let consoleSession;
/** The console's session: `{ accessToken, user }`. */
export async function consoleSignIn() {
  const cur = consoleSession;
  if (cur && old(await cur) && consoleSession === cur) consoleSession = undefined;
  consoleSession ??= remember(`${API}|console|${CONSOLE_LOGIN.email}`, async () => {
    const step = await call('/console/v1/auth/login', { body: { identifier: CONSOLE_LOGIN.email, password: CONSOLE_LOGIN.password } });
    const done = await call('/console/v1/auth/verify', { body: { challengeId: step.challenge.challengeId, code: await consoleCode(step.challenge) } });
    return { accessToken: done.accessToken, user: done.user };
  }, (c) => call('/console/v1/cells', { token: c.accessToken }));
  return consoleSession;
}

const norm = (x) => x.toLowerCase().replace(/[\s-]/g, '');
/** Runs `send`, then waits for the new Test inbox message to any of `to` that matches, and returns it. */
export async function newMessage(slug, to, match, send, none = fromApp) {
  const { accessToken } = await consoleSignIn();
  const list = () => call(`/console/v1/sandbox?school=${encodeURIComponent(slug)}`, { token: accessToken });
  const seen = new Set((await list()).map((m) => m.id));
  const result = await send();
  // An authenticator's code is the person's own: nothing is sent.
  if (none(result)) return { message: null, result };
  const mine = new Set(to.filter(Boolean).map(norm));
  for (let i = 0; i < 40; i++) {
    const found = (await list()).find((m) => !seen.has(m.id) && mine.has(norm(m.to)) && match.test(m.body));
    if (found) return { message: found, result };
    await sleep(250);
  }
  throw new Error(`No message to ${to.join(' or ')} reached the Test inbox.`);
}
export const codeIn = (m) => /\b(\d{6})\b/.exec(m.body)[1];

/** A staff member's session: the password, then the code from the Test inbox. `person` is `{ email, phone }`; `fresh` signs in anew. */
export async function staffSignIn(slug, person, { password = STAFF_PASSWORD, client, fresh = false } = {}) {
  const make = async () => {
    const { message, result } = await newMessage(slug, [person.email, person.phone], /sign-in code/, () =>
      call('/v1/auth/login', { body: { identifier: person.email, password, ...(client ? { client } : {}) }, school: slug }), straightIn);
    if (result.step === 'done') return { accessToken: result.tokens.accessToken, user: result.tokens.user };
    const code = fromApp(result) ? await authenticatorCode(`${API}|${slug}|${person.email}`, result.challenge) : codeIn(message);
    const t = await call('/v1/auth/verify', { body: { challengeId: result.challenge.challengeId, code, ...(client ? { client } : {}) }, school: slug });
    return { accessToken: t.accessToken, user: t.user };
  };
  return fresh ? stamp(await make()) : remember(`${API}|${slug}|${person.email}|${client ?? 'web'}`, make, (x) => call('/v1/me', { token: x.accessToken, school: slug }));
}

/** The PIN the tools give a family whose role signs in to the app with one (app.signIn). */
export const FAMILY_PIN = '482915';
/** A sign-in that needs no message: straight in, or a code from the person's authenticator. */
const straightIn = (r) => r?.step === 'done' || fromApp(r);

/**
 * A parent's or student's session, as their role signs in to the app (app.signIn, from the school's brand): a code where the role
 * may use one instead; otherwise their password (or PIN), set first through "Forgot it?" with the code from the Test inbox, and a
 * code after it where the role asks for one.
 */
export async function familySignIn(slug, person, client = 'mobile', role = 'parent', { fresh = false } = {}) {
  const make = async () => {
    const rule = (await call('/v1/brand', { school: slug })).signIn?.[role] ?? {};
    const identifier = rule.with === 'email' ? person.email : person.phone ?? person.email;
    let sent;
    if (rule.codeInstead) {
      sent = await newMessage(slug, [person.email, person.phone], /sign-in code/, () => call('/v1/auth/code', { body: { identifier }, school: slug }));
    } else {
      const secret = rule.secret === 'pin' ? { pin: FAMILY_PIN } : { password: STAFF_PASSWORD };
      const reset = await newMessage(slug, [person.email, person.phone], /new password/, () => call('/v1/auth/reset/start', { body: { identifier }, school: slug }));
      await call('/v1/auth/reset/finish', { body: { challengeId: reset.result.challengeId, code: codeIn(reset.message), ...secret }, school: slug });
      sent = await newMessage(slug, [person.email, person.phone], /sign-in code/, () => call('/v1/auth/login', { body: { identifier, ...secret, client }, school: slug }), straightIn);
      if (sent.result.step === 'done') return { accessToken: sent.result.tokens.accessToken, user: sent.result.tokens.user };
    }
    const challengeId = sent.result.challengeId ?? sent.result.challenge?.challengeId;
    const t = await call('/v1/auth/verify', { body: { challengeId, code: codeIn(sent.message), client }, school: slug });
    return { accessToken: t.accessToken, user: t.user };
  };
  // `fresh` gives the whole 15 minutes: an app run on a cached session lost it partway (the app's tests get no refresh token).
  return fresh ? stamp(await make()) : remember(`${API}|${slug}|${person.phone ?? person.email}|${client}`, make, (x) => call('/v1/f/me', { token: x.accessToken, school: slug }));
}

/** Gives a staff member a password through "Forgot it?", with the code from the Test inbox. */
export async function setPassword(slug, person, password = STAFF_PASSWORD) {
  const { message, result } = await newMessage(slug, [person.email, person.phone], /new password/, () => call('/v1/auth/reset/start', { body: { identifier: person.email }, school: slug }));
  await call('/v1/auth/reset/finish', { body: { challengeId: result.challengeId, code: codeIn(message), password }, school: slug });
}

/** Sunrise Valley's is manifest.json; another test school's is named after it. */
const manifestAt = (slug) => `${DATA}manifest${slug === 'sunrise-valley' ? '' : `.${slug}`}.json`;
/** What tools/dataset/load.mjs moved in: the school, its people and its totals (written beside the local database). */
export function manifest(slug = SCHOOL) {
  try { return JSON.parse(readFileSync(manifestAt(slug), 'utf8')); } catch { throw new Error('No school has moved in here yet: run tools/dev-reset.sh (or node tools/dataset/load.mjs).'); }
}
export const saveManifest = (m) => { mkdirSync(DATA, { recursive: true }); writeFileSync(manifestAt(m.school.slug), JSON.stringify(m, null, 1)); };

/** The principal's admin session as the admin keeps it in the browser: [storage key, stored user, access token]. */
export async function adminKey(slug = SCHOOL, person = manifest(slug).people.principal) {
  let t = await staffSignIn(slug, person), next = null;
  const key = [`tangent.admin.${slug}`, JSON.stringify({ user: t.user }), t.accessToken];
  renewers.set(key, () => (old(t) ? (next ??= staffSignIn(slug, person, { fresh: true }).then((s) => (t = s)).finally(() => { next = null; })) : t));
  return key;
}
/** The console's session as the console keeps it, and the school's id there. */
export async function consoleKey(slug = SCHOOL) {
  const t = await consoleSignIn();
  const list = await call('/console/v1/schools', { token: t.accessToken });
  const key = ['tangent.console', JSON.stringify({ user: t.user }), t.accessToken];
  renewers.set(key, consoleSignIn);
  return { key, school: list.find((s) => s.slug === slug)?.id };
}

/** How each key from adminKey or consoleKey gets its session now (signed in anew once the one it has is old). */
const renewers = new WeakMap();
/** A key's token as it is now: a key held for a long run is signed in anew before its token ends. */
export async function liveToken(key) {
  const renew = renewers.get(key);
  if (renew) key[2] = (await renew()).accessToken;
  return key[2];
}
/**
 * Signs a browser context in with keys from adminKey and consoleKey: each session is in place before any page script runs,
 * and every token refresh is answered with the key's live token (the console's for a console address).
 */
export async function signInContext(ctx, ...keys) {
  // The street map's pictures are for people: OpenStreetMap does not serve robots, and a check never waits on another's server.
  await ctx.route('https://tile.openstreetmap.org/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
  await ctx.addInitScript((kv) => { try { for (const [k, v] of kv) localStorage.setItem(k, v); } catch {} }, keys.map(([k, v]) => [k, v]));
  const console_ = keys.find((k) => k[0] === 'tangent.console'), admin = keys.find((k) => k[0] !== 'tangent.console');
  await ctx.route(/\/auth\/refresh$/, async (r) => {
    const key = (r.request().url().includes('/console/') ? console_ : admin) ?? keys[0];
    await r.fulfill({ json: { accessToken: await liveToken(key), expiresInSeconds: 900 } });
  });
}
