// Runs browser flows one after another (tools/e2e-flows.mjs, tools/e2e-preschool.mjs): each in its own window, failing on the
// first thing that does not behave, on a page error and on a console error. ONLY="text" runs the flows with it in their name.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { signInContext } from '../dataset/session.mjs';

export async function flows(out) {
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const errors = [];
  let passed = 0;
  async function flow(name, ctxOpts, fn) {
    if (process.env.ONLY && !name.includes(process.env.ONLY)) return;
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', ...ctxOpts.context });
    if (ctxOpts.storage) await signInContext(ctx, ctxOpts.storage);
    const page = await ctx.newPage();
    const seen = [];
    page.on('pageerror', (e) => seen.push(`pageerror ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/40[01] \(|Failed to load resource/.test(m.text())) seen.push(`console ${m.text().slice(0, 140)}`); });
    try {
      await fn(page);
      if (seen.length) throw new Error(seen.join(' | '));
      passed++;
      console.log(`✓ ${name}`);
    } catch (e) {
      // A timeout's first line names no element: the call log's "waiting for" line says which one never came.
      const why = [e.message.split('\n')[0], e.message.match(/waiting for (.+)/)?.[1]].filter(Boolean).join(' · waiting for ').replace(/\x1b\[[0-9;]*m|\[\d+m/g, '');
      errors.push(`${name}: ${why}`);
      console.log(`✗ ${name}: ${why}`);
      await page.screenshot({ path: `${out}/FAIL-${name.replace(/\W+/g, '_')}.png` }).catch(() => undefined);
    }
    await ctx.close();
  }
  /** Says how many passed and which failed, and ends the run with that. */
  async function done() {
    await browser.close();
    console.log(`\n${passed} flows passed${errors.length ? `, ${errors.length} failed:\n - ${errors.join('\n - ')}` : ''}`);
    process.exit(errors.length ? 1 : 0);
  }
  return { flow, done };
}

/** Opens one of the page's dropdowns and picks an option by its words (or by its place in the list). */
export const pick = async (page, scope, label, option) => {
  await scope.getByLabel(label).click();
  const o = typeof option === 'number' ? page.getByRole('option').nth(option) : page.getByRole('option', { name: option, exact: true });
  await o.click();
};
export const expectVisible = async (loc, what, timeout = 8000) => { await loc.first().waitFor({ state: 'visible', timeout }).catch(() => { throw new Error(`expected to see ${what}`); }); };
/** Drags a card by hand onto [to]: pressed, moved in steps the way a hand does, then let go (or still held, with `hold`). */
export const drag = async (page, card, to, { hold = false } = {}) => {
  await card.scrollIntoViewIfNeeded();
  const a = await card.boundingBox();
  await page.mouse.move(a.x + 30, a.y + 16);
  await page.mouse.down();
  await page.mouse.move(a.x + 44, a.y + 24, { steps: 4 });
  // Where it goes is read once the drag is on: a place that only shows while a card is held has no box before.
  const b = await to.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + Math.min(b.height / 2, 160), { steps: 10 });
  if (!hold) await page.mouse.up();
};
/** A one-pixel photo, for a form that asks for one. */
export const PHOTO = { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') };
