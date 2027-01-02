import { readFileSync } from 'node:fs';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { registerHttp, trustProxy } from '@tangent/nest-kit';

const ip = async (setting: string, xff: string) => {
  const app = Fastify({ trustProxy: trustProxy(setting) });
  app.get('/', (req) => req.ip);
  return (await app.inject({ url: '/', headers: xff ? { 'x-forwarded-for': xff } : {}, remoteAddress: '10.1.1.1' })).body;
};

describe('which address a request comes from', () => {
  it('behind one proxy, a value the client wrote further left changes nothing', async () => {
    expect(await ip('1', '203.0.113.7')).toBe('203.0.113.7');
    expect(await ip('1', '1.2.3.4, 203.0.113.7')).toBe('203.0.113.7');
  });
  it('behind two, it is the address the first one saw, whatever the client wrote', async () => {
    expect(await ip('2', '203.0.113.7, 172.68.1.1')).toBe('203.0.113.7');
    expect(await ip('2', '1.2.3.4, 203.0.113.7, 172.68.1.1')).toBe('203.0.113.7');
  });
  it('with no proxy, the header is not believed at all', async () => {
    expect(await ip('false', '1.2.3.4')).toBe('10.1.1.1');
  });
  it('a list of proxy addresses is trusted only for those', async () => {
    expect(await ip('10.0.0.0/8', '1.2.3.4, 203.0.113.7')).toBe('203.0.113.7');
  });
  // The live service is reached two ways with a different number of proxies, so a count is wrong on one of them (measured 2 January 2027).
  it('on the live service it is the visitor, by either address of the site and whatever they wrote', async () => {
    const live = /key: TRUST_PROXY\s+value: "([^"]+)"/.exec(readFileSync(new URL('../../../render.yaml', import.meta.url), 'utf8'))![1]!;
    for (const visitor of ['203.0.113.7', '2001:db8:1:2::1']) for (const wrote of ['', '1.2.3.4, ', '10.0.0.9, ', '1.2.3.4, 172.68.1.1, ']) {
      expect(await ip(live, `${wrote}${visitor}, 172.68.1.1, 10.2.3.4`), 'the Render address').toBe(visitor);
      expect(await ip(live, `${wrote}${visitor}, 172.68.1.1, 2a06:98c0::1, 10.2.3.4`), 'the site’s own domain').toBe(visitor);
    }
  });
  it('trusting every proxy is refused', () => {
    expect(() => trustProxy('true')).toThrow();
  });
});

describe('how many requests one address may make', () => {
  const server = async () => {
    const app = Fastify({ trustProxy: trustProxy('2') });
    await registerHttp({ getHttpAdapter: () => ({ getInstance: () => app }) } as never, { NODE_ENV: 'production', CORS_ORIGINS: '*' });
    for (const url of ['/v1/me', '/health', '/assets/app.js', '/s/a-school/fees']) app.get(url, (req) => req.ip);
    return (url: string, from: string) => app.inject({ url, headers: { 'x-forwarded-for': `${from}, 172.68.1.1` }, remoteAddress: '10.1.1.1' });
  };
  const left = (r: { headers: Record<string, unknown> }) => Number(r.headers['x-ratelimit-remaining']);

  it('counts each visitor apart, with room for a school’s whole staff behind one address', async () => {
    const get = await server();
    const first = left(await get('/v1/me', '203.0.113.7'));
    expect(first).toBeGreaterThan(2000);
    expect(left(await get('/v1/me', '203.0.113.7'))).toBe(first - 1);
    expect(left(await get('/v1/me', '203.0.113.8'))).toBe(first);
  });
  it('does not count the pages, their files or the check that the server is up', async () => {
    const get = await server();
    for (const url of ['/health', '/assets/app.js', '/s/a-school/fees']) expect((await get(url, '203.0.113.7')).headers['x-ratelimit-remaining'], url).toBeUndefined();
  });
  it('counts an IPv6 visitor by their network: a new address for every try is still one visitor', async () => {
    const get = await server();
    const first = await get('/v1/me', '2001:db8:1:2::1');
    expect((await get('/v1/me', '2001:db8:1:2:aaaa:bbbb:cccc:dddd')).body).toBe(first.body);
    expect(left(await get('/v1/me', '2001:db8:1:2:aaaa:bbbb:cccc:eeee'))).toBe(left(first) - 2);
    expect((await get('/v1/me', '2001:db8:1:3::1')).body).not.toBe(first.body);
    expect((await get('/v1/me', '::ffff:203.0.113.7')).body).toBe('203.0.113.7');
  });
});
