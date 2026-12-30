import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { schoolOfHost, schoolSite } from '@tangent/tenancy';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hostGate } from './host-gate.js';
import { schoolPages } from './static.js';

describe('the console on its own address', () => {
  const C = 'console.tangent.uno';
  it('serves everything everywhere without CONSOLE_HOST', () => {
    expect(hostGate('tangent.onrender.com', '/console/v1/fleet', undefined)).toEqual({ pass: true });
  });
  it('serves the console only on its address, and nothing else there', () => {
    expect(hostGate(C, '/console/v1/fleet', C)).toEqual({ pass: true });
    expect(hostGate('CONSOLE.tangent.uno:443', '/console/team', C)).toEqual({ pass: true });
    expect(hostGate(C, '/', C)).toEqual({ redirect: '/console/' });
    expect(hostGate(C, '/v1/brand', C)).toEqual({ missing: true });
    expect(hostGate(C, '/s/sunrise-valley', C)).toEqual({ missing: true });
  });
  it('moves console pages from any other address and refuses the console API there', () => {
    expect(hostGate('admin.tangent.uno', '/console/team?x=1', C)).toEqual({ redirect: `https://${C}/console/team?x=1` });
    expect(hostGate('admin.tangent.uno', '/console/v1/auth/refresh', C)).toEqual({ missing: true });
    expect(hostGate('admin.tangent.uno', '/v1/brand', C)).toEqual({ pass: true });
    expect(hostGate('admin.tangent.uno', '/consoleish', C)).toEqual({ pass: true });
  });
  it('lets the build workflow and health checks through on any address', () => {
    expect(hostGate('admin.tangent.uno', '/console/v1/builds/bld_1/kit', C)).toEqual({ pass: true });
    expect(hostGate(C, '/health', C)).toEqual({ pass: true });
  });
});

describe('each school on its own address', () => {
  const base = 'https://tangent.uno';
  const at = (host: string) => schoolOfHost(host, [base, 'https://tangent.onrender.com']);
  const rows: Record<string, { slug: string; webAddress: string; name: string; status: string; customDomain: string }> = {};
  const school = { slug: 'sunrise-valley', webAddress: 'sunrisevalley', name: 'Sunrise & "Valley"', status: 'live', customDomain: '' };
  for (const k of ['sunrise-valley', 'sunrisevalley', 'app.sunrise.example']) rows[k] = school;
  const pages = schoolPages({ school: async (k: string) => (rows[k] ?? null) as never }, base, at);
  const index = path.join(mkdtempSync(path.join(tmpdir(), 'tangent-')), 'index.html');
  writeFileSync(index, '<head><title>Tangent</title><link rel="icon" href="data:," /></head>');
  beforeEach(() => { process.env.SCHOOL_DOMAIN = 'tangent.uno'; });
  afterEach(() => { delete process.env.SCHOOL_DOMAIN; });

  it('writes a school’s links at its own domain, its name under ours, or the shared path', () => {
    expect(schoolSite(base, { webAddress: 'sunrisevalley' })).toBe('https://sunrisevalley.tangent.uno');
    expect(schoolSite(base, { webAddress: 'sunrisevalley', customDomain: 'app.sunrise.example' })).toBe('https://app.sunrise.example');
    expect(schoolSite(base, { webAddress: 'console' })).toBe('https://tangent.uno/s/console');
    delete process.env.SCHOOL_DOMAIN;
    expect(schoolSite(`${base}/`, { webAddress: 'sunrisevalley' })).toBe('https://tangent.uno/s/sunrisevalley');
  });
  it('knows a school’s host from the shared site and from names that are Tangent’s', () => {
    expect(at('SunriseValley.tangent.uno')).toEqual({ name: 'sunrisevalley', own: false });
    expect(at('app.sunrise.example')).toEqual({ name: 'app.sunrise.example', own: true });
    for (const h of ['tangent.uno', 'www.tangent.uno', 'console.tangent.uno', 'a.b.tangent.uno', 'tangent.onrender.com', 'localhost:4000', '127.0.0.1:4000', '10.0.0.4']) expect(at(h), h).toBeNull();
  });
  it('gives its page its name, its logo and which school it is', async () => {
    const own = await pages.page(index, 'sunrisevalley.tangent.uno', '/students');
    expect(own).toBe('<head><meta name="school" content="sunrise-valley" /><title>Sunrise &amp; &quot;Valley&quot;</title><link rel="icon" href="/v1/brand/icon/sunrise-valley" /></head>');
    expect(await pages.page(index, 'app.sunrise.example', '/')).toBe(own);
    // On the shared site the path says which school: only the tab is the school's.
    expect(await pages.page(index, 'tangent.uno', '/s/sunrise-valley/fees')).not.toContain('name="school"');
    expect(await pages.page(index, 'nobody.tangent.uno', '/')).toContain('<meta name="school" content="nobody" /><title>Tangent</title>');
    expect(await pages.page(index, 'tangent.uno', '/')).toBeNull();
  });
  it('moves the shared path to the school’s address, with what followed it', async () => {
    expect(await pages.moved('/s/sunrise-valley/fees?tab=due')).toBe('https://sunrisevalley.tangent.uno/fees?tab=due');
    expect(await pages.moved('/s/Sunrise-Valley')).toBe('https://sunrisevalley.tangent.uno/');
    expect(await pages.moved('/s/nobody')).toBeNull();
    delete process.env.SCHOOL_DOMAIN;
    expect(await pages.moved('/s/sunrise-valley')).toBeNull();
  });
  it('never serves the console on a school’s address', () => {
    expect(hostGate('sunrisevalley.tangent.uno', '/console/v1/fleet', undefined, true, `${base}/console`)).toEqual({ missing: true });
    expect(hostGate('sunrisevalley.tangent.uno', '/console/team', undefined, true, `${base}/console`)).toEqual({ redirect: 'https://tangent.uno/console/team' });
    expect(hostGate('sunrisevalley.tangent.uno', '/v1/brand', undefined, true)).toEqual({ pass: true });
  });
});
