import { readXlsx } from '@tangent/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startHarness, type Harness } from './harness.js';

// Languages: a text is translated in the console, refused if it loses a {value}, and served to every app at once.
let h: Harness;
let t: string;

beforeAll(async () => {
  h = await startHarness();
  t = await h.signIn();
}, 240_000);
afterAll(async () => { await h?.close(); });

describe('languages', () => {
  it('shows every language’s progress, and lists what a language is missing beside its English', async () => {
    const all = (await h.c('GET', '/console/v1/languages', { token: t })).json;
    const fr = all.find((l: { code: string }) => l.code === 'fr');
    expect(fr.surfaces.admin.total).toBeGreaterThan(1000);
    expect(fr.surfaces.text.total).toBeGreaterThan(1000);
    const missing = (await h.c('GET', '/console/v1/languages/fr/text?filter=missing&q=no%20catalogue', { token: t })).json;
    expect(missing[0]).toMatchObject({ key: 'There is no catalogue for that.', english: 'There is no catalogue for that.', text: '', source: 'missing' });
    // A text only the console shows stays English for good, so no language is measured against it.
    const own = (await h.c('GET', '/console/v1/languages/fr/text?filter=all&q=private%20key', { token: t })).json as { key: string }[];
    expect(own.map((r) => r.key)).not.toContain('A certificate and its private key.');
    const hi = all.find((l: { code: string }) => l.code === 'hi');
    expect(hi.surfaces.text.translated).toBe(hi.surfaces.text.total);
  });

  it('refuses a translation that loses a value, and serves a good one to the apps and the server at once', async () => {
    const key = 'Same {columns} as line {line}.';
    const progressOf = async () => (await h.c('GET', '/console/v1/languages', { token: t })).json.find((l: { code: string }) => l.code === 'fr').surfaces.text;
    const before = await progressOf();
    const bad = await h.c('PUT', '/console/v1/languages/fr/text', { token: t, body: { key, text: 'Même colonnes que la ligne.', reviewed: true } });
    expect(bad.status).toBe(400);
    expect((await h.c('PUT', '/console/v1/languages/fr/text', { token: t, body: { key, text: 'Mêmes {columns} qu’à la ligne {line}.', reviewed: true } })).status).toBe(200);
    await h.c('PUT', '/console/v1/languages/fr/text', { token: t, body: { key: 'There is no catalogue for that.', text: 'Il n’y a pas de catalogue pour cela.', reviewed: false } });
    // The catalogue the admin loads, and the server's own words in the reader's language.
    expect((await h.s('GET', '/v1/i18n/text/fr')).json[key]).toBe('Mêmes {columns} qu’à la ligne {line}.');
    expect((await h.s('GET', '/v1/i18n/languages/text')).json).toEqual(expect.arrayContaining(['en', 'fr']));
    const res = await h.api.inject({ method: 'GET', url: '/v1/i18n/nope/fr', headers: { 'accept-language': 'fr-CA,fr;q=0.9' } });
    expect(res.statusCode).toBe(404);
    expect(JSON.parse(res.body).message).toBe('Il n’y a pas de catalogue pour cela.');
    // The shipped drafts count too; each saved text adds one, and only the reviewed one counts as reviewed.
    const progress = await progressOf();
    expect(progress.reviewed - before.reviewed).toBe(1);
    expect(progress.translated - before.translated).toBeLessThanOrEqual(2);
    expect(progress.translated).toBeGreaterThanOrEqual(2);
    // The console is English only: its errors stay English, its catalogue is not served, and it is no surface here.
    await h.c('PUT', '/console/v1/languages/fr/text', { token: t, body: { key: 'There is no such part of Tangent to translate.', text: 'Cette partie n’existe pas.', reviewed: false } });
    const asked = await h.console.inject({ method: 'GET', url: '/console/v1/languages/fr/nope', headers: { authorization: `Bearer ${t}`, 'accept-language': 'fr' } });
    expect(asked.statusCode).toBe(404);
    expect(JSON.parse(asked.body).message).toBe('There is no such part of Tangent to translate.');
    expect((await h.s('GET', '/v1/i18n/console/fr')).status).toBe(404);
    expect(Object.keys((await h.c('GET', '/console/v1/languages', { token: t })).json[0].surfaces)).not.toContain('console');
  });

  it('takes a translator’s sheet back, keeping only texts that keep their values', async () => {
    const sheet = await h.c('GET', '/console/v1/languages/es/text/export', { token: t });
    expect(readXlsx(sheet.raw)[0]).toEqual(['key', 'english', 'es', 'reviewed']);
    const csv = ['key,english,es,reviewed', '"Same {columns} as line {line}.",x,"Mismas {columns} que la línea {line}.",yes', '"{column} is empty.",x,"Está vacío.",'].join('\n');
    expect((await h.c('POST', '/console/v1/languages/es/text/import', { token: t, body: { csv } })).json).toEqual({ saved: 1, refused: ['{column} is empty.'] });
  });

  it('gives the app a script’s font, and nothing outside the fonts folder', async () => {
    const tamil = await h.api.inject({ method: 'GET', url: '/v1/i18n/fonts/NotoSansTamil_400Regular' });
    expect([tamil.statusCode, tamil.headers['content-type'], tamil.rawPayload.subarray(0, 4).toString('hex')]).toEqual([200, 'font/ttf', '00010000']);
    expect((await h.s('GET', '/v1/i18n/fonts/..%2F..%2Fpackage')).status).toBe(404);
  });

  it('asks for a translation provider before drafting', async () => {
    const r = await h.c('POST', '/console/v1/languages/fr/draft', { token: t, body: { surface: 'admin' } });
    expect(r.status).toBe(400);
    expect(r.json.message).toMatch(/Connect a translation provider/);
  });
});
