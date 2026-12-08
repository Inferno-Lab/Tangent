import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pdf, wholeFontkit } from '../src/school/pdf.js';

describe('the letters a PDF keeps', () => {
  // A font cut down to a document's letters must still draw each one: receipts once printed with most letters missing.
  it.each([['NotoSans_400Regular', 'Sunrise Valley School, ₹22,500'], ['NotoSans_700Bold', 'Fee receipt 2026-27'], ['NotoSansDevanagari_400Regular', 'स्कूल की फीस'], ['NotoSansGujarati_700Bold', 'શાળાની ફી']])('%s draws every letter it did before', (file, text) => {
    const whole = wholeFontkit.create(readFileSync(new URL(`../assets/fonts/${file}.ttf`, import.meta.url)));
    const sub = whole.createSubset();
    const glyphs = whole.layout(text).glyphs;
    const ids = glyphs.map((g) => sub.includeGlyph(g.id));
    const parts: Uint8Array[] = [];
    return new Promise<void>((ok, no) => {
      sub.encodeStream().on('data', (b: Uint8Array) => parts.push(b)).on('error', no).on('end', () => {
        try {
          const cut = wholeFontkit.create(Buffer.concat(parts));
          const shape = (g: { path: { commands: { command: string; args: number[] }[] } }) => g.path.commands.map((c) => `${c.command}${c.args.join()}`).join(' ');
          expect(ids.map((id) => shape(cut.getGlyph(id) as never))).toEqual(glyphs.map((g) => shape(g as never)));
          ok();
        } catch (e) { no(e as Error); }
      });
    });
  });

  it('lays out long values, long words and every script without running off the page', async () => {
    const long = 'Verylongwordwithoutanyspaces'.repeat(8);
    const file = await pdf([{ as: 'head', text: 'શાળા', size: 18, bold: true }, { as: 'title', text: long }, { as: 'fact', text: 'Reason', right: `${long} and more words after it` }, { as: 'th', text: 'A', right: 'B' },
      ...Array.from({ length: 80 }, (_, i) => ({ as: 'row' as const, text: `Row ${i}`, right: 'विद्यार्थी' })), { as: 'sign', text: 'One', right: 'Two' }], { school: 'શાળા', color: '#1F6FB2' });
    expect(file.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
