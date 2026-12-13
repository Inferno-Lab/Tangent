import { describe, expect, it } from 'vitest';
import { inflateSync } from 'node:zlib';
import { PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { pdf } from '../src/school/pdf.js';

// Documents print every family's name in its own script, embedding only the fonts a document uses.
describe('PDFs in any script', () => {
  it('prints Hindi, Arabic, Tamil, Thai and English names on one receipt', async () => {
    const out = await pdf([
      { text: 'Receipt', size: 18, bold: true },
      { text: 'आरव शर्मा', right: '₹1,200' }, { text: 'ليلى حداد', right: 'AED 450.00' }, { text: 'கவிதா', right: '£12.50' }, { text: 'สมชาย', right: '฿900' },
    ]);
    const doc = await PDFDocument.load(out);
    const fonts = doc.context.enumerateIndirectObjects().map(([, o]) => o).filter((o): o is PDFDict => o instanceof PDFDict && String(o.get(PDFName.of('Type'))) === '/Font')
      .map((o) => String(o.get(PDFName.of('BaseFont'))).replace(/^\/[A-Z]{6}\+/, '')).join(' ');
    for (const f of ['NotoSans-Regular', 'NotoSans-Bold', 'Poppins-Regular', 'NotoSansArabic-Regular', 'NotoSansTamil-Regular', 'NotoSansThai-Regular']) expect(fonts).toContain(f);
    expect(fonts).not.toContain('Bengali');
  });
  it('prints a Devanagari letter Poppins does not have in Noto, never as a box', async () => {
    const raw = (await PDFDocument.load(await pdf([{ text: 'ऩ' }]))).context.enumerateIndirectObjects().map(([, o]) => String(o)).join(' ');
    expect(raw).toContain('NotoSansDevanagari');
    expect(raw).not.toContain('Poppins');
  });
});

describe('PDF layout', () => {
  it('keeps a line under a table’s header bar clear of the bar (an empty table’s note)', async () => {
    const doc = await PDFDocument.load(await pdf([{ as: 'th', text: 'Fee', right: 'Amount', bold: true }, { text: 'Nothing was paid in this year.', size: 11 }]));
    const ops = doc.context.enumerateIndirectObjects().map(([, o]) => o).filter((o): o is PDFRawStream => o instanceof PDFRawStream)
      .map((o) => { try { return inflateSync(o.contents).toString('latin1'); } catch { return ''; } }).find((s) => s.includes(' Tm'))!;
    // The bar is drawn from its top (cm) down by its height (the largest l); text lines are placed by Tm at their baseline.
    const top = Number(/1 0 0 1 [\d.]+ ([\d.]+) cm/.exec(ops)![1]);
    const bottom = top - Math.max(...[...ops.matchAll(/[\d.]+ ([\d.]+) l\n/g)].map((m) => Number(m[1])));
    const below = [...ops.matchAll(/1 0 0 1 [\d.]+ ([\d.]+) Tm/g)].map((m) => Number(m[1])).filter((y) => y < bottom);
    expect(below.length).toBe(1);
    // A baseline 11pt letters sit on reach about 8pt above it: they stay at least 4pt under the bar.
    expect(bottom - (below[0]! + 11 * 0.75)).toBeGreaterThanOrEqual(4);
  });
});
