import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp, loadEnv as loadApiEnv } from '@tangent/api';
import { ensureDatabase, startDevPostgres, type DevPostgres } from '@tangent/db/dev';
import { pg } from '@tangent/db';
import { PoolManager, Registry } from '@tangent/tenancy';
import { totp } from '@tangent/security';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createConsoleApp } from '../src/app.js';
import { loadEnv } from '../src/env.js';

export interface Harness {
  console: NestFastifyApplication;
  api: NestFastifyApplication;
  server: DevPostgres;
  registry: pg.Pool;
  c: (method: string, url: string, opts?: { token?: string; body?: unknown }) => Promise<{ status: number; json: any; raw: Buffer }>;
  s: (method: string, url: string, opts?: { token?: string; body?: unknown; school: string }) => Promise<{ status: number; json: any; raw: Buffer }>;
  signIn: (email?: string, password?: string) => Promise<string>;
  /** Invites a team member and joins with the link, as the person would: they choose the password. */
  invite: (token: string, body: { name: string; email: string; roles: string[] }, password: string) => Promise<{ status: number; json: any }>;
  /** A school's first admin signs in as they would: the temporary password from the welcome email, then the code, both from the Test inbox. */
  schoolSignIn: (slug: string) => Promise<string>;
  /**
   * A school sign-in's second step: a new school's principal runs it, so it is their authenticator (set up at the first sign-in,
   * its key kept here); anyone else gets the texted code `texted` reads.
   */
  secondStep: (who: string, challenge: { channel: string; enroll?: { secret: string } }, texted: () => Promise<string>) => Promise<string>;
  close: () => Promise<void>;
}

export async function startHarness(extra: Record<string, string> = {}): Promise<Harness> {
  const server = await startDevPostgres({ dataDir: path.join(mkdtempSync(path.join(tmpdir(), 'tangent-console-')), 'data'), fresh: true, throwaway: true });
  const regUrl = await ensureDatabase(server.url, 'registry');
  const base = { NODE_ENV: 'test', REGISTRY_DATABASE_URL: regUrl, SECRETS_KEY: 'test-secret-key-for-sealing-0123456789', JWT_SECRET: 'jwt-secret-for-tests-0123456789abcd', PORT: '0' };
  const env = loadEnv({ ...base, DEMO_CODE: '424242', STEP_PAUSE_MS: '0', PROBE_SECONDS: '0', ADMIN_BASE_URL: 'http://localhost:5173', ...extra });
  const registry = new Registry({ url: regUrl, secret: env.SECRETS_KEY });
  const pools = new PoolManager();
  const console_ = await createConsoleApp(env, { registry, pools });
  await console_.init();
  await console_.getHttpAdapter().getInstance().ready();
  const api = await createApp(loadApiEnv(base), { registry, pools });
  await api.init();
  await api.getHttpAdapter().getInstance().ready();
  const pool = new pg.Pool({ connectionString: regUrl, max: 4 });

  const call = (app: NestFastifyApplication) => async (method: string, url: string, opts: { token?: string; body?: unknown; school?: string } = {}) => {
    const res = await app.inject({
      method: method as 'GET', url,
      headers: { ...(opts.school ? { 'x-school': opts.school } : {}), ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}), ...(opts.body ? { 'content-type': 'application/json' } : {}) },
      payload: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    let json: any = null;
    try { json = JSON.parse(res.body); } catch { json = res.body; }
    return { status: res.statusCode, json, raw: res.rawPayload };
  };
  const c = call(console_) as Harness['c'];
  const s = call(api) as Harness['s'];
  const signIn = async (email = 'kaushal@tangent.uno', password = 'nest2026') => {
    const a = await c('POST', '/console/v1/auth/login', { body: { identifier: email, password } });
    const b = await c('POST', '/console/v1/auth/verify', { body: { challengeId: a.json.challenge.challengeId, code: '424242' } });
    return b.json.accessToken as string;
  };
  const invite: Harness['invite'] = async (token, body, password) => {
    const r = await c('POST', '/console/v1/team', { token, body });
    if (r.status !== 200) return r;
    return c('POST', '/console/v1/auth/join', { body: { token: new URL(r.json.link).searchParams.get('token'), password } });
  };
  const inbox = async (slug: string, to: string, re: RegExp) => re.exec((await pool.query(
    'select body from sandbox_messages where school_slug = $1 and to_addr = $2 order by created_at desc limit 1', [slug, to])).rows[0]?.body ?? '')?.[1];
  // A code is taken once: a second sign-in answers with the next one, which the server takes for a clock running ahead.
  const keys = new Map<string, string>();
  const used = new Map<string, string>();
  const secondStep: Harness['secondStep'] = async (who, challenge, texted) => {
    if (challenge.channel !== 'app' && !challenge.enroll) return texted();
    if (challenge.enroll) keys.set(who, challenge.enroll.secret);
    const key = keys.get(who)!;
    const code = [0, 30_000].map((d) => totp(key, Date.now() + d)).find((c) => c !== used.get(who))!;
    used.set(who, code);
    return code;
  };
  const schoolSignIn: Harness['schoolSignIn'] = async (slug) => {
    const password = await inbox(slug, `asha@${slug}.test`, /temporary password (\S+)\./);
    const a = await s('POST', '/v1/auth/login', { school: slug, body: { identifier: `asha@${slug}.test`, password } });
    const code = await secondStep(`${slug}|asha`, a.json.challenge, async () => (await inbox(slug, '+919000022222', /(\d{6})/))!);
    return (await s('POST', '/v1/auth/verify', { school: slug, body: { challengeId: a.json.challenge.challengeId, code } })).json.accessToken as string;
  };
  return {
    secondStep,
    console: console_, api, server, registry: pool, c, s, signIn, invite, schoolSignIn,
    close: async () => { await pool.end(); await console_.close(); await api.close(); await registry.close(); await pools.closeAll(); await server.stop(); },
  };
}

export const wizardPayload = (slug: string, over: Record<string, unknown> = {}) => ({
  basics: { name: `${slug} School`, shortName: slug.slice(0, 8), slug, board: 'CBSE', address: '1 Main Road', city: 'Pune', contactName: 'Asha Rao', contactPhone: '+91 90000 11111', contactEmail: `office@${slug}.test`, taxNumber: '', language: 'en', country: 'IN', timezone: 'Asia/Kolkata', locale: 'en-IN', currency: 'INR' },
  plan: { plan: 'standard', modules: ['people', 'attendance', 'fees', 'notices', 'timetable'], addOns: [], locks: [], students: 300 },
  branding: { color: '#0EA5E9', logoText: slug.slice(0, 1).toUpperCase(), appName: `${slug} App`, tagline: 'Learning together' },
  placement: { target: 'local', cell: 'local-1', addressing: 'path', customDomain: '' },
  admin: { name: 'Asha Rao', email: `asha@${slug}.test`, phone: '+91 90000 22222', invite: 'both', roles: ['principal'] },
  data: { start: 'empty' },
  ...over,
});
