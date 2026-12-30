import { afterAll, beforeAll, expect, it } from 'vitest';
import { startHarness, type Harness } from './harness.js';

// A school opened by a second name (schools.web_address) is the same school: only the links it sends change.
let h: Harness;
let token: string;
const web = 'lanternhouse';

beforeAll(async () => {
  h = await startHarness();
  token = await h.login();
  // Seen under its slug first, as it always is before it is given a name: the change must still reach it.
  expect((await h.call('GET', '/v1/me', { token })).status).toBe(200);
  await h.registry.query('update schools set web_address = $2 where slug = $1', [h.slug, web]);
}, 240_000);
afterAll(async () => { await h?.close(); });

it('opens by its web address and by its first name, with the same sign-in', async () => {
  for (const school of [web, web.toUpperCase(), h.slug]) expect((await h.call('GET', '/v1/me', { token, school })).status, school).toBe(200);
  expect((await h.call('GET', '/v1/brand', { school: web })).json).toEqual((await h.call('GET', '/v1/brand')).json);
  expect((await h.call('GET', '/v1/brand', { school: 'nobodys-name' })).status).toBe(404);
});

it('writes its links with its web address', async () => {
  const made = await h.call('POST', '/v1/staff', { token, school: web, body: { name: 'Web Address', email: 'web.address@school.example', phone: '+91 98765 43219', designation: 'Principal', roleIds: ['role_principal'] } });
  expect(made.status, made.text).toBeLessThan(300);
  const { rows } = await h.registry.query("select mail->'action'->>'url' url from sandbox_messages where school_slug = $1 and to_addr = 'web.address@school.example'", [h.slug]);
  expect(rows.map((r: { url: string }) => new URL(r.url).pathname)).toEqual([`/s/${web}`]);
});

it('is found by that name in the shared app, which keeps the slug', async () => {
  expect((await h.call('GET', `/v1/finder?code=${web}`)).json.slug).toBe(h.slug);
});

it('has what breaks on its pages reported under its slug', async () => {
  expect((await h.call('POST', '/v1/errors', { school: web, body: { source: 'admin', message: 'web address test', url: '/x' } })).status).toBe(204);
  expect((await h.registry.query("select school_slug from error_reports where message = 'web address test'")).rows).toEqual([{ school_slug: h.slug }]);
});
