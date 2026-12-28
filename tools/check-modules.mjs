#!/usr/bin/env node
// Every school has its own modules, so the admin must open whatever is off: this takes one module after another away from the
// test school, then each feature (one of every module in a round, so none hides behind another of its own module), then every
// feature, then every module at once, and opens each page and tab still on the principal's menu. A page
// that asks the server for what the school does not have (423), throws, or shows nothing fails the run. The school's own modules
// come back at the end, however the run ends. The app's half of this check is test/modules_off_test.dart.
//   node tools/check-modules.mjs                   every module
//   node tools/check-modules.mjs exams,timetable   only those (`round1`… are the features in turn, `features` and `all` the last two runs)
//   node tools/check-modules.mjs 1/3               the first third of them (CI runs the thirds side by side)
import { createRequire } from 'node:module';
import { chromium } from '@playwright/test';
import { CORE_MODULES, MODULES, closeModules } from '../packages/config-engine/dist/index.js';
import { TENANT_CACHE_MS } from '../packages/tenancy/dist/index.js';
import { SCHOOL, adminKey, call, manifest, signInContext } from './dataset/session.mjs';
import { settled } from './lib/audit.mjs';

const pg = createRequire(new URL('../packages/db/package.json', import.meta.url))('pg');
const ADMIN = process.env.ADMIN ?? 'http://127.0.0.1:5173';
const WORKERS = Number(process.env.WORKERS ?? 5);
const [part, parts] = /^\d+\/\d+$/.test(process.argv[2] ?? '') ? process.argv[2].split('/').map(Number) : [1, 1];
const only = process.argv[2]?.includes('/') ? undefined : process.argv[2]?.split(',');
// The registry itself, not the console's request: taking a module away there waits for a second person, once per module.
const db = new pg.Client({ connectionString: process.env.REGISTRY_DATABASE_URL ?? 'postgres://tangent:tangent@127.0.0.1:54329/registry' });
await db.connect();
const was = (await db.query('select entitlement from schools where slug = $1 and deleted_at is null', [SCHOOL])).rows[0].entitlement;
const give = async (ent) => {
  await db.query('update schools set entitlement = $2, config_version = config_version + 1 where slug = $1 and deleted_at is null', [SCHOOL, JSON.stringify(ent)]);
  await new Promise((ok) => setTimeout(ok, TENANT_CACHE_MS + 500));
};

const live = MODULES.filter((m) => m.state === 'live' && !CORE_MODULES.includes(m.key));
const features = Object.fromEntries(MODULES.flatMap((m) => m.features.map((f) => [f.key, false])));
const built = MODULES.map((m) => m.features.filter((f) => f.state !== 'planned').map((f) => f.key));
const runs = [
  ...live.map((m) => [m.key, { ...was, modules: closeModules(was.modules.filter((k) => k !== m.key)) }]),
  ...Array.from({ length: Math.max(...built.map((fs) => fs.length)) }, (_, i) => [`round${i + 1}`, { ...was, features: { ...was.features, ...Object.fromEntries(built.flatMap((fs) => (fs[i] ? [[fs[i], false]] : []))) } }]),
  ['features', { ...was, features }],
  ['all', { ...was, modules: closeModules([]) }],
].filter(([name], i) => (!only || only.includes(name)) && i % parts === part - 1);

const browser = await chromium.launch();
let failed = 0;
try {
  for (const [name, ent] of runs) {
    const t0 = Date.now();
    await give(ent);
    const signed = await adminKey(SCHOOL, manifest().people.principal);
    const shell = await call('/v1/shell', { token: signed[2], school: SCHOOL });
    const queue = [...new Set(shell.menu.flatMap((g) => g.pages.flatMap((p) => [p.href, ...(p.tabs ?? []).map((x) => x.href)])))];
    const count = queue.length;
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    await signInContext(ctx, signed);
    const out = [];
    await Promise.all(Array.from({ length: WORKERS }, async () => {
      const page = await ctx.newPage();
      let errors = [];
      page.on('pageerror', (e) => errors.push(`error in the page: ${e.message}`));
      page.on('response', (r) => { if (r.status() >= 400 && r.url().includes('/v1/')) errors.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`); });
      while (queue.length) {
        const path = queue.shift();
        errors = [];
        await page.goto(`${ADMIN}/s/${SCHOOL}${path === '/' ? '' : path}`, { waitUntil: 'networkidle' }).catch((e) => errors.push(`goto ${e.message.slice(0, 80)}`));
        await settled(page);
        if (!(await page.evaluate(() => !!document.querySelector('.mn h1, .mn .card, .mn .es, .mn .es-host')))) errors.push('shows nothing');
        for (const e of new Set(errors)) out.push(`${path}: ${e}`);
      }
      await page.close();
    }));
    await ctx.close();
    if (out.length) failed++;
    const what = name.startsWith('round') ? built.map((fs) => fs[Number(name.slice(5)) - 1]).filter(Boolean).join(', ') : name;
    console.log(`${out.length ? '✗' : '✓'} without ${what}: ${count} pages and tabs, ${Math.round((Date.now() - t0) / 1000)} s${out.length ? `\n   ${out.join('\n   ')}` : ''}`);
  }
} finally {
  await give(was);
  await browser.close();
  await db.end();
}
console.log(failed ? `\n${failed} of ${runs.length} have problems` : `\nEvery page opens without any one of ${runs.length}`);
process.exit(failed ? 1 : 0);
