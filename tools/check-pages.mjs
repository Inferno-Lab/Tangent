#!/usr/bin/env node
// Opens admin and console pages in parallel and reports console errors, failed API calls, sideways scrolling and anything
// clipped or outside the window (tools/lib/audit.mjs); with --scans, the layout scans on the same load (tools/lib/scans.mjs).
// Each page loads once per size and theme; several pages load at a time.
//
//   node tools/check-pages.mjs                 every page at 390 and 1440, light          (before a push)
//   node tools/check-pages.mjs --changed       only pages whose files changed since origin/main
//   node tools/check-pages.mjs --full          360, 390, 768 and 1440, light and dark     (CI)
//   options: --only admin|console  --pages a,b  --sizes 1440x900,390x844  --dark|--light|--both  --rtl  --lang hi|gu  --workers 6
//            --scans gaps,holes,fit,cutoff,scroll,tight,align,long,empty…|all (reported; they fail the run only with --strict)  --shots dir
//            --lang: the admin in that language (its English left showing fails the page); --rtl is --lang ar
//            --popups: also opens each page's drawers and dialogs (its first row, its Add/New/Edit… buttons) and the editors that
//            open in the page (a setting's Change), and checks them; --deep opens every such button, not the first eight;
//            --as all|accountant,librarian: the admin as those people (manifest keys), each on their own menu: the forms only they
//            can open are opened by them; with --popups, a button an earlier person already opened is not opened again
//            --errors also presses Save on each new form while it is empty and checks it with its messages showing (changes data)
//            --slow: what a page says before it knows. Each page twice, its answers let in one at a time, the first asked first and then
//            the last: a page that says something is empty, “No …” or 0 and then takes it back fails (with --popups, its popups too)
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { auditPage, early, settled, watchEmpty } from './lib/audit.mjs';
import { adminPaths as pages, consolePaths } from './lib/pages.mjs';
import * as scans from './lib/scans.mjs';
import { SCHOOL, adminKey, call, consoleKey, manifest, signInContext } from './dataset/session.mjs';

const args = process.argv.slice(2);
const has = (n) => args.includes(n);
const val = (n) => (has(n) ? args[args.indexOf(n) + 1] : undefined);
const full = has('--full');
const slow = has('--slow');
// (those people are the school's: the console has its own)
const only = val('--as') ? 'admin' : val('--only');
const shots = val('--shots');
const lang = val('--lang') ?? (has('--rtl') ? 'ar' : undefined);
// In another language: the words back to English (a button's text tells what it opens), and the English that has a translation.
const WORDS = ['apps/admin/src/i18n', 'packages/web-ui/src/i18n', 'packages/contracts/i18n'].flatMap((d) => {
  const read = (l) => JSON.parse(readFileSync(new URL(`../${d}/${l}.json`, import.meta.url), 'utf8'));
  const en = read('en');
  return lang ? Object.entries(read(lang)).map(([k, v]) => [v, en[k]]) : [];
});
const toEnglish = new Map(WORDS);
// Names used as examples that the school's own records may hold too.
const RECORDS = ['Ira Rao', 'Ruth Okafor', 'Wings of Fire', 'Mid-term exams'];
const translated = WORDS.filter(([v, e]) => v !== e && !RECORDS.includes(e) && /[a-z] ?[^{}]* [a-z]{2,}/i.test(e ?? '') && !e.includes('{')).map(([, e]) => e);
if (shots) mkdirSync(shots, { recursive: true });
const API = process.env.API ?? 'http://localhost:4000';
const ADMIN = process.env.ADMIN ?? 'http://127.0.0.1:5173';
const CONSOLE = process.env.CONSOLE ?? 'http://127.0.0.1:5174';
const slug = SCHOOL;
const SIZES = val('--sizes') ? val('--sizes').split(',').map((x) => x.split('x').map(Number))
  : full ? [[360, 740], [390, 844], [768, 1024], [1440, 900]] : [[390, 844], [1440, 900]];
const THEMES = has('--dark') ? [true] : has('--light') ? [false] : full || has('--both') ? [false, true] : [false];
const WORKERS = Number(val('--workers') ?? Math.max(2, Math.min(6, cpus().length - 1)));
const SCANS = val('--scans') === 'all' ? Object.keys(scans) : (val('--scans') ?? '').split(',').filter(Boolean);
for (const s of SCANS) if (!scans[s]) { console.error(`No scan called ${s}: ${Object.keys(scans).join(', ')}`); process.exit(2); }

/**
 * --changed: the pages a change can reach. A page's own folder (apps/admin/src/pages/fees) reaches the pages under its
 * address (/fees…); anything shared (an app's frame, packages, styles) reaches every page of that app, or of both.
 */
function changedScope() {
  const git = (a) => { try { return execFileSync('git', a, { encoding: 'utf8' }).split('\n').filter(Boolean); } catch { return []; } };
  const files = [...new Set([...git(['diff', '--name-only', 'origin/main...HEAD']), ...git(['diff', '--name-only', 'HEAD']), ...git(['ls-files', '--others', '--exclude-standard'])])];
  const scope = { admin: new Set(), console: new Set(), allAdmin: false, allConsole: false };
  for (const f of files) {
    // A check that changed finds new things on every page, whoever opens it.
    if (/^packages\/(web-ui|contracts|config-engine|api-client)\//.test(f) || /^design\//.test(f) || /^tools\/(check-pages\.mjs|lib\/(audit|scans)\.mjs)$/.test(f)) { scope.allAdmin = scope.allConsole = true; continue; }
    const page = /^apps\/(admin|console)\/src\/pages\/([^/]+)\//.exec(f);
    if (page) { scope[page[1]].add(page[2]); continue; }
    if (/^apps\/admin\/src\//.test(f)) scope.allAdmin = true;
    if (/^apps\/console\/src\//.test(f)) scope.allConsole = true;
  }
  return scope;
}
// A page folder is matched by the first part of a page's address ("/fees/settings" → fees); a folder no address starts
// with (a shared part of pages) reaches every page of its app.
const reaches = (areas, all, path) => all || [...areas].some((a) => path.split('/')[1]?.startsWith(a.replace(/s$/, '')) || a.startsWith(path.split('/')[1] || '~'));

const jobs = [];
const sessions = [];
const scope = has('--changed') ? changedScope() : null;
if (only !== 'console') {
  const key = await adminKey();
  sessions.push(key);
  // No menu lists what a person sees before they are signed in.
  let paths = [...pages, '/login', '/apply', '/nope'];
  if (scope) {
    const known = new Set(paths.map((p) => p.split('/')[1]));
    const all = scope.allAdmin || [...scope.admin].some((a) => ![...known].some((k) => k && (k.startsWith(a.replace(/s$/, '')) || a.startsWith(k))));
    paths = paths.filter((p) => reaches(scope.admin, all, p));
  }
  for (const p of paths) jobs.push({ name: `admin${p || '/'}`, path: p, url: `${ADMIN}/s/${slug}${p}` });
}
if (only !== 'admin') {
  const c = await consoleKey();
  sessions.push(c.key);
  let paths = [...consolePaths(c.school), '/login', '/join?token=checked', '/join'];
  if (scope) {
    const known = new Set(paths.map((p) => p.split('/')[1]));
    const all = scope.allConsole || [...scope.console].some((a) => ![...known].some((k) => k && (k.startsWith(a.replace(/s$/, '')) || a.startsWith(k))));
    paths = paths.filter((p) => reaches(scope.console, all, p));
  }
  for (const p of paths) jobs.push({ name: `console${p}`, url: `${CONSOLE}${p}` });
}
// --pages fees,console/cells: only the pages whose name holds one of these (to look again at a few).
if (val('--pages')) { const want = val('--pages').split(','); jobs.splice(0, jobs.length, ...jobs.filter((j) => want.some((w) => j.name.includes(w)))); }
if (!jobs.length) { console.log('No admin or console page is reached by this change.'); process.exit(0); }

let items = [];
for (const dark of THEMES) for (const size of SIZES) for (const j of jobs) items.push({ ...j, size, dark });
const started = Date.now();
console.log(`${jobs.length} pages × ${SIZES.length} sizes × ${THEMES.length} themes = ${items.length} loads on ${WORKERS} workers${SCANS.length ? `, with ${SCANS.join(', ')}` : ''}`);

// Buttons that open a popup without changing anything; anything that sends, deletes or pays is never pressed.
const OPENS = /^(add|new|edit|record|invite|ask|collect|message|change|create|set up|plan|book|issue|mark|upload|import|filter|more|view|open|choose|assign|move|log|write|compose|schedule|request|apply|enter|details|declined|lost|ranked|test times)\b/i;
const NEVER = /delete|remove|send|publish|approve|reject|sign out|archive|undo|pay|refund|go live|run |export|print|download|erase|leave|reset|revoke|suspend|cancel|authenticator|switch o|done/i;
const POP = '.mod .dlg, .drw, .popm';
const opened = new Set();
/** The buttons in `root` that open something: its first clickable row, then every Add, New, Edit… A popup's main button is never pressed: it saves. */
const openersIn = (page, root) => page.evaluate(([sel, o, n, words]) => {
  const main = [...document.querySelectorAll(sel)].at(-1);
  if (!main) return [];
  const ok = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !el.disabled; };
  const pick = [];
  const rows = [...main.querySelectorAll('.rw, tr')];
  const row = rows.find((r) => ok(r) && getComputedStyle(r).cursor === 'pointer');
  if (row) pick.push({ row: rows.indexOf(row) });
  [...main.querySelectorAll('button')].forEach((b, i) => { const t = words[(b.textContent ?? '').trim()] ?? (b.textContent ?? '').trim(); if (ok(b) && !(b.matches('.pri') && b.closest('.dlg, .drw')) && new RegExp(o, 'i').test(t) && !new RegExp(n, 'i').test(t) && !(b.closest('.rw, tr') && pick.some((p) => p.t === t && p.inRow))) pick.push({ i, t, inRow: !!b.closest('.rw, tr') }); });
  return pick;
}, [root, OPENS.source, NEVER.source, Object.fromEntries(toEnglish)]).catch(() => []);
const press = async (page, root, op) => {
  const at = page.locator(root).last();
  await page.evaluate(() => { window.__gone = []; }).catch(() => undefined);
  await (op.row !== undefined ? at.locator('.rw, tr').nth(op.row) : at.locator('button').nth(op.i)).click({ timeout: 2000 }).catch(() => undefined);
  await page.waitForTimeout(450);
};
async function popups(page, url, deeper = false) {
  const out = [];
  const note = (where, name, found) => { for (const f of found) out.push(`${where}: ${name}${f}`); };
  /** Everything checked in the popup on top. */
  const look = async (label, op) => {
    // What it loads for itself (a student's drawer) is part of it.
    await settled(page, 8000);
    note(`popup from ${label}`, 'too early: ', await early(page, slow).catch(() => []));
    if (slow) return;
    note(`popup from ${label}`, '', await auditPage(page).catch(() => []));
    await page.evaluate((sel) => { window.__scanRoot = [...document.querySelectorAll(sel)].at(-1); }, POP);
    // The older popup scans read rolling counters and help lines as faults: they fail only with --strict.
    for (const s of [...(has('--strict') ? ['align', 'empty', 'cutoff'] : []), 'fields', 'holes', 'level', 'looks', 'pairs', 'numbers', 'twice', 'dots', 'pops', 'lines', 'ux']) note(`popup from ${label}`, `${s}: `, await page.evaluate(scans[s]).catch((e) => [`scan failed: ${e.message}`]));
    if (lang && url.startsWith(ADMIN)) note(`popup from ${label}`, 'english: ', await page.evaluate(scans.english, translated).catch(() => []));
    if (has('--errors') && /^(add|new|create|invite|record|book|issue|plan|log|request|ask)\b/i.test(op.t ?? '')) {
      await page.locator(POP).last().locator('.btn.pri:enabled').last().click({ timeout: 1500 }).catch(() => undefined);
      await page.waitForTimeout(500);
      if (await page.locator(POP).locator('.emsg').count()) for (const s of ['fields', 'level', 'lines']) note(`popup from ${label} with its messages`, `${s}: `, await page.evaluate(scans[s]).catch(() => []));
    }
    await page.evaluate(() => { delete window.__scanRoot; }).catch(() => undefined);
  };
  const fresh = () => page.goto(url, { waitUntil: 'networkidle' }).catch(() => undefined);
  // A record's own page (/students/…) is another page, though its address starts with the list's.
  const here = new URL(page.url()).pathname;
  const away = () => new URL(page.url()).pathname !== here;
  const nameOf = (op) => (op.t ? `“${op.t.slice(0, 24)}”` : 'its first row');
  const size = page.viewportSize().width;
  // Each button once, whoever has it: a later person opens only what the earlier ones could not.
  const first = (...labels) => { const k = [url, size, ...labels].join(' '); if (val('--as') && opened.has(k)) return false; opened.add(k); return true; };
  const all = await openersIn(page, '.mn');
  if (!has('--deep')) all.splice(8);
  for (const op of all) {
    const label = nameOf(op);
    // A row can hold other buttons for another person, so it is always opened.
    if (!first(label, op.t ? op.i : val('--as') ? Math.random() : 0)) continue;
    await press(page, '.mn', op);
    if (away()) {
      // A row that leads to a page of its own (a student's record): that page is checked too, with what it opens.
      const to = page.url();
      if (has('--deep') && op.row !== undefined && !deeper) {
        await page.waitForLoadState('networkidle').catch(() => undefined);
        await settled(page);
        for (const s of ['fields', 'holes', 'level', 'looks', 'pairs', 'numbers', 'twice', 'dots', 'pops', 'lines', 'ux']) note('the page its first row opens', `${s}: `, await page.evaluate(scans[s]).catch((e) => [`scan failed: ${e.message}`]));
        if (lang && url.startsWith(ADMIN)) note('the page its first row opens', 'english: ', await page.evaluate(scans.english, translated).catch(() => []));
        note('the page its first row opens', '', await popups(page, to, true));
      }
      await fresh();
      continue;
    }
    if (!(await page.locator(POP).count())) {
      // An editor that opened in the page itself (a setting's Change): the page is read again with it open, then loaded afresh.
      for (const s of ['fields', 'level', 'looks', 'pairs', 'numbers', 'twice', 'dots', 'lines']) note(`with ${label} open`, `${s}: `, await page.evaluate(scans[s]).catch(() => []));
      await fresh();
      continue;
    }
    await look(label, op);
    // What a menu or a drawer opens in its turn (Add → Add one student; a student's Edit), one level in.
    const inner = has('--deep') ? (await openersIn(page, POP)).filter((x) => x.t) : [];
    for (const [n, sub] of inner.entries()) {
      if (!first(label, sub.t)) continue;
      if (n) { await fresh(); await press(page, '.mn', op); }
      const before = await page.locator(POP).last().innerText().catch(() => '');
      await press(page, POP, sub);
      if (away()) { await fresh(); continue; }
      if ((await page.locator(POP).count()) && (await page.locator(POP).last().innerText().catch(() => '')) !== before) await look(`${label} → “${sub.t.slice(0, 24)}”`, sub);
    }
    if (inner.length) { await fresh(); continue; }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(350);
    if (await page.locator(POP).count()) await fresh();
  }
  return [...new Set(out)];
}

const browser = await chromium.launch();
/** A popup takes the page's scrollbar away: nothing under it may move. Read with real scrollbars, which every other load hides. */
async function steady(list) {
  const b = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
  const out = [];
  try {
    const ctx = await b.newContext({ viewport: { width: 1440, height: 700 }, reducedMotion: 'reduce' });
    await signInContext(ctx, ...sessions);
    const page = await ctx.newPage();
    for (const j of list) {
      await page.goto(j.url, { waitUntil: 'networkidle' }).catch(() => undefined);
      await page.evaluate(() => { document.body.style.minHeight = '300vh'; });
      const at = () => page.evaluate(() => ['.mn', '.sb', '.mebtn'].map((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r && `${s} ${r.left}+${r.width}`; }).join(', '));
      const before = await at();
      await page.keyboard.press('Control+k');
      await page.waitForSelector('.scrim', { timeout: 5000 }).catch(() => out.push(`${j.name}: search did not open`));
      const after = await at();
      if (before !== after) out.push(`${j.name}: the page moves when a popup opens (${before} → ${after})`);
    }
  } finally { await b.close(); }
  return out;
}
let problems = 0, scanned = 0, next = 0;
async function worker() {
  const ctx = await browser.newContext({ reducedMotion: 'reduce' });
  // Both apps' sign-ins are in place before any page script runs; a token refresh answers with a live token.
  await signInContext(ctx, ...sessions);
  if (lang) await ctx.addInitScript((l) => { try { if (!localStorage.getItem('tangent.language')) localStorage.setItem('tangent.language', JSON.stringify({ lang: l, chosen: true })); } catch {} }, lang);
  await ctx.addInitScript(watchEmpty);
  const page = await ctx.newPage();
  // A phone's or tablet's scrollbar floats over the page and takes no room; a computer's keeps its strip (nest.css, scrollbar-gutter).
  // Not an init script: those run in frames too, and an email's sandboxed preview (the Test inbox) refuses any script.
  page.on('domcontentloaded', () => page.evaluate(() => { if (innerWidth < 1024) document.documentElement.style.scrollbarGutter = 'auto'; }).catch(() => undefined));
  // A form saved empty on purpose (--errors) is refused, which is right; a server error never is.
  const refused = (e) => has('--errors') && (/^4\d\d (POST|PUT|PATCH) /.test(e) || /status of 4\d\d/.test(e));
  let errors = [];
  let current = '';
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  page.on('response', (r) => { if ((r.status() >= 400 && r.status() !== 404) || (r.status() === 404 && !/\/nope/.test(current))) errors.push(`${r.status()} ${r.request().method()} ${r.url().replace(API, '').replace(ADMIN, '').replace(CONSOLE, '')}`); });
  // --slow: every request is asked at once and its answer waits its turn, so a page meets its data in an order the server's speed does not choose.
  const turns = [];
  let letting = false, lastFirst = false;
  if (slow) await page.route((u) => u.pathname.includes('/v1/') && !u.pathname.includes('/auth/'), async (r) => {
    const answer = r.fetch().catch(() => null);
    turns.push(async () => { const a = await answer; await (a ? r.fulfill({ response: a }) : r.abort()).catch(() => undefined); });
    if (letting) return;
    letting = true;
    while (turns.length) { await new Promise((ok) => setTimeout(ok, 120)); await (lastFirst ? turns.pop() : turns.shift())?.(); }
    letting = false;
  });
  const report = (it, found, noted = []) => {
    const all = [...errors.filter((e) => !refused(e)).map((e) => `error: ${e.slice(0, 160)}`), ...found];
    if (all.length) problems++;
    if (noted.length) scanned++;
    if (all.length || noted.length) console.log(`${all.length ? '✗' : '·'} ${it.name} @${it.size[0]} ${it.dark ? 'dark' : 'light'}\n   ${[...all, ...noted].join('\n   ')}`);
  };
  while (next < items.length) {
    const it = items[next++];
    const [w, h] = it.size;
    errors = [];
    current = it.url;
    await page.setViewportSize({ width: w, height: h });
    await page.emulateMedia({ colorScheme: it.dark ? 'dark' : 'light', reducedMotion: 'reduce' });
    if (slow) {
      const found = [];
      for (lastFirst of [false, true]) {
        turns.length = 0;
        await page.goto(it.url, { waitUntil: 'networkidle' }).catch((e) => errors.push(`goto ${e.message}`));
        await settled(page);
        found.push(...await early(page, true).catch(() => []));
      }
      if (has('--popups')) found.push(...await popups(page, it.url));
      report(it, [...new Set(found)]);
      continue;
    }
    await page.goto(it.url, { waitUntil: 'networkidle' }).catch((e) => errors.push(`goto ${e.message}`));
    // Settled: no request in flight for half a second (networkidle), its heading drawn and no loading skeleton left (on a busy
    // machine the layout scan read a skeleton's blank boxes as holes), then a frame for late layout.
    await settled(page);
    // …then the fonts, and the page at one height for 150 ms: cards side by side are evened out after their data arrives.
    await page.evaluate(async () => {
      await document.fonts.ready;
      for (let last = '', same = 0, n = 0; same < 3 && n < 60; n++) {
        const now = [...document.querySelectorAll('.mn section,.mn .card')].map((e) => e.offsetHeight).join();
        same = now === last ? same + 1 : 0;
        last = now;
        await new Promise((r) => setTimeout(r, 50));
      }
    }).catch(() => undefined);
    const soon = await early(page).catch(() => []);
    const over = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })).catch(() => ({ sw: 0, cw: 0 }));
    const found = await auditPage(page).catch(() => []);
    for (const f of soon) found.push(`too early: ${f}`);
    if (over.sw > over.cw + 1) found.unshift(`page scrolls sideways: ${over.sw} > ${over.cw}`);
    const noted = [];
    for (const s of SCANS) for (const f of await page.evaluate(scans[s]).catch((e) => [`scan failed: ${e.message}`])) noted.push(`${s}: ${f}`);
    // Enforced on every run, CI's too: a row of cards left half empty, page columns ending apart, a blank card, a tooltip off its
    // element, a list squaring a card's rounded corner. Each was "fixed" page by page and came back on another; now any page that has one fails. (A short page that ends
    // above the window is still only a note.)
    if (!SCANS.includes('gaps')) for (const f of await page.evaluate(scans.gaps).catch((e) => [`scan failed: ${e.message}`])) if (!f.startsWith('hole under the last card')) found.push(`layout: ${f}`);
    if (SCANS.includes('gaps')) for (const f of noted.filter((x) => x.startsWith('gaps: ') && !x.startsWith('gaps: hole under the last card'))) found.push(`layout: ${f.slice(6)}`);
    // Before the tooltip scan, which leaves a tooltip over its last element; the review's findings (December 2026): a visible native file input, text one letter to a line, a control with no name or a hit under 24px, a page with no heading.
    if (!SCANS.includes('ux')) for (const f of await page.evaluate(scans.ux).catch((e) => [`scan failed: ${e.message}`])) found.push(`ux: ${f}`);
    else for (const f of noted.filter((x) => x.startsWith('ux: '))) found.push(f);
    for (const f of await page.evaluate(scans.tips).catch((e) => [`scan failed: ${e.message}`])) found.push(`tooltip: ${f}`);
    for (const f of await page.evaluate(scans.fields).catch((e) => [`scan failed: ${e.message}`])) found.push(`fields: ${f}`);
    // The owner's December list: controls off one line or of two heights, things that look like they do something and do not, and
    // dropdowns and calendars that run out of the window.
    for (const s of ['holes', 'level', 'looks', 'pairs', 'numbers', 'twice', 'dots', 'stages', 'pops']) for (const f of await page.evaluate(scans[s]).catch((e) => [`scan failed: ${e.message}`])) found.push(`${s}: ${f}`);
    if (lang && it.path !== undefined) for (const f of await page.evaluate(scans.english, translated).catch((e) => [`scan failed: ${e.message}`])) found.push(`english: ${f}`);
    for (const f of await page.evaluate(scans.corners).catch((e) => [`scan failed: ${e.message}`])) found.push(`corners: ${f}`);
    for (const f of await page.evaluate(scans.emptysize).catch((e) => [`scan failed: ${e.message}`])) found.push(`empty size: ${f}`);
    // The owner's line faults (December 2026): a column title off its values, text touching text, wrapped chips with no room
    // between their lines, a part floating mid-row, an action pushed below its list, a box wider than its one control.
    if (!SCANS.includes('lines')) for (const f of await page.evaluate(scans.lines).catch((e) => [`scan failed: ${e.message}`])) found.push(`lines: ${f}`);
    else for (const f of noted.filter((x) => x.startsWith('lines: '))) found.push(f);
    for (const f of await page.evaluate(scans.longdata).catch((e) => [`scan failed: ${e.message}`])) found.push(`long data: ${f}`);
    if (has('--popups')) for (const f of await popups(page, it.url)) found.push(f);
    if (shots) await page.screenshot({ fullPage: true, path: `${shots}/${it.name.replace(/[/?&=%:*"<>|]/g, '_')}-${w}-${it.dark ? 'dark' : 'light'}.png` });
    report(it, found, noted);
  }
  await ctx.close();
}
let loads = 0;
const round = async () => { next = 0; loads += items.length; await Promise.all(Array.from({ length: Math.min(WORKERS, items.length) }, worker)); };
if (val('--as')) {
  const want = val('--as').split(',');
  for (const [key, person] of Object.entries(manifest().people).filter(([k, p]) => p.email && !p.children && !p.admissionNo && (want[0] === 'all' || want.includes(k)))) {
    const signed = await adminKey(SCHOOL, person);
    sessions.splice(0, sessions.length, signed);
    const shell = await call('/v1/shell', { token: signed[2], school: SCHOOL });
    const mine = new Set(shell.menu.flatMap((g) => g.pages.flatMap((p) => [p.href, ...(p.tabs ?? []).map((x) => x.href)])).map((h) => (h === '/' ? '' : h)));
    items = THEMES.flatMap((dark) => SIZES.flatMap((size) => jobs.filter((j) => j.path !== undefined && mine.has(j.path)).map((j) => ({ ...j, name: `${key}: ${j.name}`, size, dark }))));
    if (items.length) await round();
  }
} else await round();
await browser.close();
const secs = Math.round((Date.now() - started) / 1000);
const signedIn = (app) => jobs.find((j) => j.name.startsWith(app) && !/apply|nope|login|join/.test(j.name));
for (const line of await steady([signedIn('admin'), signedIn('console')].filter(Boolean))) { console.log(`✗ ${line}`); problems++; }
console.log(`\n${problems ? `${problems} page views with problems` : 'All pages clean'}${SCANS.length ? `; ${scanned} with scan notes` : ''} (${loads} loads in ${secs}s)`);
process.exit(problems || (has('--strict') && scanned) ? 1 : 0);
