#!/usr/bin/env node
// Walks the admin as every member of staff of the test school (one person for each starting role, tools/dataset), the way
// they would use it (docs/roles-and-flows.md):
//   - every page and tab on their menu opens with no request refused or failing and no error in the page, and shows something;
//   - every page and tab not on their menu (its address typed in) shows them nothing of it: they are turned away or sent to the
//     page's first tab; a role the school keeps to the app is turned away at sign-in;
//   - on every page on their menu, the fields and what is beside them line up (the `fields` scan): a form only some roles can
//     edit (the accountant's fee heads) is checked as the person who sees it.
// A role that is asked to do what it may not, or sees what it should not, fails the run. Needs the server and the admin running
// (bash tools/dev-reset.sh); CI runs it against the built admin the server serves.
//   node tools/check-roles.mjs                  every role
//   node tools/check-roles.mjs office,teacher   only those people (manifest keys)
import { chromium } from '@playwright/test';
import { ADMIN_PAGES } from '../packages/config-engine/dist/index.js';
import { SCHOOL, adminKey, call, manifest, signInContext } from './dataset/session.mjs';
import { settled } from './lib/audit.mjs';
import { fields, level, looks } from './lib/scans.mjs';

const ADMIN = process.env.ADMIN ?? 'http://127.0.0.1:5173';
const only = process.argv[2]?.split(',');
const people = Object.entries(manifest().people).filter(([k, p]) => p.email && !p.children && !p.admissionNo && (!only || only.includes(k)));
const addresses = ADMIN_PAGES.flatMap((p) => { const base = p.path === '/' ? '' : p.path; return [base || '/', ...(p.tabs ?? []).slice(1).map((t) => `${base}/${t.key}`)]; });

const browser = await chromium.launch();
let failed = 0;
// A few people at a time: twelve browsers at once on a dev server measured pages before they had decided.
const queue = [...people];
const walk = async ([key, person]) => {
  let signed, shell;
  // A school may keep a role to the app (a preschool's teachers): the web must turn them away, and say where they work.
  // (At sign-in, or at the first request with a session kept from the app.)
  try {
    signed = await adminKey(SCHOOL, person);
    shell = await call('/v1/shell', { token: signed[2], school: SCHOOL });
  } catch (e) {
    if (!/works in the school’s app/.test(e.message)) throw e;
    console.log(`✓ ${key} (${person.name}): works in the app, turned away from the admin`);
    return;
  }
  const mine = [...new Set(shell.menu.flatMap((g) => g.pages.flatMap((p) => [p.href, ...(p.tabs ?? []).map((x) => x.href)])))];
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await signInContext(ctx, signed);
  const page = await ctx.newPage();
  let errors = [];
  page.on('pageerror', (e) => errors.push(`error in the page: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400 && r.url().includes('/v1/')) errors.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`); });
  const open = async (path) => {
    errors = [];
    await page.goto(`${ADMIN}/s/${SCHOOL}${path === '/' ? '' : path}`, { waitUntil: 'networkidle' }).catch((e) => errors.push(`goto ${e.message.slice(0, 80)}`));
    await settled(page);
    await page.waitForTimeout(250);
  };
  const out = [];
  for (const path of mine) {
    await open(path);
    // Something to read: a heading, a card or an empty state, never a blank page.
    const shows = await page.evaluate(() => !!document.querySelector('.mn h1, .mn .card, .mn .es, .mn .es-host'));
    for (const e of new Set(errors)) out.push(`${path}: ${e}`);
    if (!shows) out.push(`${path}: shows nothing`);
    for (const [name, scan] of Object.entries({ fields, level, looks })) for (const f of await page.evaluate(scan).catch((e) => [e.message])) out.push(`${path}: ${name}: ${f}`);
  }
  for (const path of addresses.filter((p) => !mine.includes(p === '/' ? '/' : p))) {
    await open(path);
    // The page decides once the person's menu is in: wait for it to turn them away, send them on, or draw itself.
    await page.waitForFunction((p) => !location.pathname.endsWith(p) || /Go to the dashboard|Ask Tangent to add it/.test(document.querySelector('.mn')?.textContent ?? '') || !!document.querySelector('.mn h1'),
      path, { timeout: 8000 }).catch(() => undefined);
    const at = new URL(page.url()).pathname.replace(`/s/${SCHOOL}`, '') || '/';
    // Turned away (the page says so), sent elsewhere (a tab they lack goes to the page's first), or a module the school lacks.
    const away = at !== path || (await page.evaluate(() => /Go to the dashboard|Ask Tangent to add it/.test(document.querySelector('.mn')?.textContent ?? '')));
    if (!away) out.push(`${path}: not on their menu, but it opens`);
    for (const e of new Set(errors).values()) if (!/^40[34] GET/.test(e)) out.push(`${path} (not theirs): ${e}`);
    // Leaving the closed page draws the next one, never the closed one in between (which would ask for what it may not see).
    const back = page.locator('.mn').getByText('Go to the dashboard', { exact: true });
    if (await back.count()) {
      errors = [];
      await back.first().click();
      await page.waitForLoadState('networkidle').catch(() => undefined);
      await page.waitForTimeout(250);
      for (const e of new Set(errors)) out.push(`${path} (not theirs), leaving it: ${e}`);
    }
  }
  await ctx.close();
  if (out.length) failed++;
  console.log(`${out.length ? '✗' : '✓'} ${key} (${person.name}): ${mine.length} pages and tabs on the menu${out.length ? `\n   ${out.join('\n   ')}` : ''}`);
};
await Promise.all(Array.from({ length: 3 }, async () => { while (queue.length) await walk(queue.shift()); }));
await browser.close();
console.log(failed ? `\n${failed} of ${people.length} roles have problems` : `\nEvery role (${people.length}) checked`);
process.exit(failed ? 1 : 0);
