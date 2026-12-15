import 'regenerator-runtime/runtime.js';
import { readFileSync } from 'node:fs';
import fontkit from '@pdf-lib/fontkit';
import qrcode from 'qrcode-generator';
import type { FastifyReply } from 'fastify';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { CONSOLE_HUE, hueOf, hueTokens } from '@tangent/contracts';
import { disposition } from '@tangent/nest-kit';

/**
 * PDFs of lines for everything the school prints: the school's card across the top in its colour, then the title, the facts and
 * the table, over as many pages as they take, with the school's name and the page number at the foot.
 * Every script prints in its own font (shaped by fontkit: Devanagari conjuncts, Arabic joining), so every family's name
 * and every currency print as written; a line that starts in Arabic or Hebrew is set from the right. The fonts are vendored in
 * assets/fonts (SIL Open Font License); only the ones a document uses are embedded.
 */
/**
 * What a line is, which is how it looks: the school's card at the top (`head`), the document's name (`title`), a fact (its label
 * and its value), a table's heading (`th`) and rows, or places to sign. Without one it is plain words.
 */
type PdfRole = 'head' | 'title' | 'fact' | 'th' | 'row' | 'sign';
/** A line of a document. `page` starts a new page first; `qr` draws a QR code of that text at the right, beside the lines after it. */
export interface PdfLine { as?: PdfRole; /** An empty box before the words, to tick by hand. */ tick?: boolean; text: string; right?: string; size?: number; bold?: boolean; gap?: number; rule?: boolean; page?: boolean; qr?: string; align?: 'start' | 'center' | 'end'; image?: Buffer;
  /** A sign line's signatures, printed above its left and right lines (the head's, where the school keeps one). */ signs?: [Buffer | null, Buffer | null] }
/** Page sizes in points (§3.6.2); Card is a bank card's (ID cards and badges). */
const PAGES = { A4: [595, 842], Letter: [612, 792], A5: [420, 595], Card: [243, 153] } as const;

const FONTS = new URL('../../assets/fonts/', import.meta.url);
/** Each script's letters and the font that has them (Latin, Cyrillic and Greek are in Noto Sans itself). */
const SCRIPTS: { key: string; file: string; re: RegExp; rtl?: true }[] = [
  { key: 'deva', file: 'Poppins', re: /[\u0900-\u097F\uA8E0-\uA8FF\u1CD0-\u1CFF]/ },
  { key: 'arabic', file: 'NotoSansArabic', re: /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/, rtl: true },
  { key: 'hebrew', file: 'NotoSansHebrew', re: /[\u0590-\u05FF\uFB1D-\uFB4F]/, rtl: true },
  { key: 'bengali', file: 'NotoSansBengali', re: /[\u0980-\u09FF]/ }, { key: 'gurmukhi', file: 'NotoSansGurmukhi', re: /[\u0A00-\u0A7F]/ },
  { key: 'gujarati', file: 'BalooBhai2', re: /[\u0A80-\u0AFF]/ }, { key: 'oriya', file: 'NotoSansOriya', re: /[\u0B00-\u0B7F]/ },
  { key: 'tamil', file: 'NotoSansTamil', re: /[\u0B80-\u0BFF]/ }, { key: 'telugu', file: 'NotoSansTelugu', re: /[\u0C00-\u0C7F]/ },
  { key: 'kannada', file: 'NotoSansKannada', re: /[\u0C80-\u0CFF]/ }, { key: 'malayalam', file: 'NotoSansMalayalam', re: /[\u0D00-\u0D7F]/ },
  { key: 'sinhala', file: 'NotoSansSinhala', re: /[\u0D80-\u0DFF]/ }, { key: 'thai', file: 'NotoSansThai', re: /[\u0E00-\u0E7F]/ },
  { key: 'lao', file: 'NotoSansLao', re: /[\u0E80-\u0EFF]/ }, { key: 'myanmar', file: 'NotoSansMyanmar', re: /[\u1000-\u109F]/ },
  { key: 'georgian', file: 'NotoSansGeorgian', re: /[\u10A0-\u10FF]/ }, { key: 'ethiopic', file: 'NotoSansEthiopic', re: /[\u1200-\u137F]/ },
  { key: 'khmer', file: 'NotoSansKhmer', re: /[\u1780-\u17FF]/ }, { key: 'armenian', file: 'NotoSansArmenian', re: /[\u0530-\u058F]/ },
];
/** Devanagari letters Poppins does not have (Sanskrit, Nepali, Kashmiri): a document with one prints its Devanagari in Noto, never as boxes. */
const RARE_DEVA = /[\u0900\u0904\u090E\u0912\u0929\u0934\u093A\u093B\u0946\u094A\u094E\u094F\u0951-\u0957\u095F\u0971\u0973-\u097F\uA8E0-\uA8FF\u1CD0-\u1CFF]/;
const RTL = new Set(SCRIPTS.filter((s) => s.rtl).map((s) => s.key));
const files = new Map<string, Buffer>();
const fileOf = (name: string) => files.get(name) ?? files.set(name, readFileSync(new URL(`${name}.ttf`, FONTS))).get(name)!;
const scriptOf = (ch: string) => SCRIPTS.find((s) => s.re.test(ch))?.key ?? 'latin';

/** Runs of text in one script (spaces, digits and punctuation stay with the run they are in), each to get the font with its letters. */
function runs(text: string): { text: string; script: string }[] {
  const out: { text: string; script: string }[] = [];
  for (const ch of text) {
    const script = scriptOf(ch);
    const last = out[out.length - 1];
    if (last && (last.script === script || /[\s\d.,:;()/'"-]/.test(ch))) last.text += ch;
    else out.push({ text: ch, script });
  }
  return out;
}

/**
 * fontkit, with the letters it keeps for a document padded to four bytes. It stores where each letter starts halved, so after
 * one of odd length every letter that followed was read from the wrong place: receipts printed with most letters missing.
 */
export const wholeFontkit: typeof fontkit = {
  ...fontkit,
  create: (...args: Parameters<typeof fontkit.create>) => {
    const font = fontkit.create(...args);
    // pdf-lib lays a text out each time it measures or draws it, and wrapping measures every line as it grows: once per text
    // is enough (Baloo Bhai 2's Gujarati took 25 ms a layout, a minute for a class's admit cards). pdf-lib only reads a run.
    if ('layout' in font) {
      const layout = font.layout.bind(font), done = new Map<string, ReturnType<typeof layout>>();
      font.layout = ((text: string, features?: unknown) => {
        const key = `${JSON.stringify(features ?? null)}\u0000${text}`;
        return done.get(key) ?? done.set(key, layout(text, features as never)).get(key)!;
      }) as typeof font.layout;
    }
    const make = font.createSubset.bind(font);
    font.createSubset = () => {
      const sub = make() as ReturnType<typeof make> & { _addGlyph?: (gid: number) => number; glyf: Uint8Array[]; offset: number };
      const add = sub._addGlyph;
      if (add) sub._addGlyph = function (this: typeof sub, gid) {
        const n = add.call(this, gid), glyph = this.glyf[n]!, pad = -glyph.length & 3;
        // fontkit writes only its own kind of buffer.
        const Own = glyph.constructor as typeof Buffer;
        if (pad) { this.glyf[n] = Own.concat([glyph, Own.alloc(pad)]); this.offset += pad; }
        return n;
      };
      return sub;
    };
    return font;
  },
};

const MARGIN = 50;

export async function pdf(lines: PdfLine[], opts: { logo?: Buffer | null; size?: keyof typeof PAGES; school?: string; color?: string } = {}): Promise<Buffer> {
  // Light tints and fine lines: the school's own colour, easy on its printer, and as clear in black and white.
  const tokens = hueTokens(opts.color && /^#[0-9a-f]{6}$/i.test(opts.color) ? hueOf(opts.color) : CONSOLE_HUE, 'light');
  const ink = (k: string) => { const n = parseInt(tokens[k]!.slice(1), 16); return rgb((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };
  const [WIDTH, HEIGHT] = PAGES[opts.size ?? 'A4'];
  // A card has narrow edges, its photo at the top right and its code at the bottom right; the words keep clear of both.
  const card = HEIGHT < 300;
  const M = card ? 12 : MARGIN;
  let side = card ? 60 : 0;
  const doc = await PDFDocument.create();
  doc.registerFontkit(wholeFontkit);
  // Only the scripts this document has are embedded (each subset to the letters it uses).
  const all = `${lines.map((l) => `${l.text} ${l.right ?? ''}`).join(' ')} ${opts.school ?? ''}`;
  const used = new Set(['latin', ...[...all].map(scriptOf)]);
  const f = new Map<string, PDFFont>();
  for (const key of used) {
    const base = key === 'latin' ? 'NotoSans' : key === 'deva' && RARE_DEVA.test(all) ? 'NotoSansDevanagari' : SCRIPTS.find((s) => s.key === key)!.file;
    f.set(key, await doc.embedFont(fileOf(`${base}_400Regular`), { subset: true }));
    f.set(`${key}.b`, await doc.embedFont(fileOf(`${base}_700Bold`), { subset: true }));
  }
  const font = (script: string, bold?: boolean): PDFFont => f.get(bold ? `${script}.b` : script)!;
  const width = (text: string, size: number, bold?: boolean) => runs(text).reduce((w, r) => w + font(r.script, bold).widthOfTextAtSize(r.text, size), 0);
  // A line whose first letter is Arabic or Hebrew reads right to left: its runs go from the right edge leftwards (fontkit already
  // orders the letters inside each run). ponytail: one level of direction; a full bidi pass if mixed lines ever print wrong.
  const draw = (page: PDFPage, text: string, x: number, y: number, size: number, bold?: boolean, color = 't1') => {
    const rs = runs(text);
    const first = rs.find((r) => /\p{L}/u.test(r.text));
    if (first && RTL.has(first.script)) {
      let at = x + width(text, size, bold);
      for (const r of rs) {
        at -= font(r.script, bold).widthOfTextAtSize(r.text, size);
        page.drawText(r.text, { x: at, y, size, font: font(r.script, bold), color: ink(color) });
      }
      return;
    }
    for (const r of rs) {
      page.drawText(r.text, { x, y, size, font: font(r.script, bold), color: ink(color) });
      x += font(r.script, bold).widthOfTextAtSize(r.text, size);
    }
  };
  // Words that do not fit beside the right-hand value wrap onto the next line; a word longer than the line breaks inside.
  const wrap = (text: string, size: number, room: number, bold?: boolean): string[] => {
    const out: string[] = [];
    let cur = '';
    for (let word of text.split(' ')) {
      const next = cur ? `${cur} ${word}` : word;
      if (width(next, size, bold) <= room) { cur = next; continue; }
      if (cur) out.push(cur);
      while (width(word, size, bold) > room && word.length > 1) {
        let n = 1;
        while (n < word.length && width(word.slice(0, n + 1), size, bold) <= room) n++;
        out.push(word.slice(0, n));
        word = word.slice(n);
      }
      cur = word;
    }
    return [...out, cur];
  };
  /** A filled card with rounded corners, its top left at x, top. */
  const box = (page: PDFPage, x: number, top: number, w: number, h: number, fill: string, r = 12) =>
    page.drawSvgPath(`M${r},0H${w - r}Q${w},0 ${w},${r}V${h - r}Q${w},${h} ${w - r},${h}H${r}Q0,${h} 0,${h - r}V${r}Q0,0 ${r},0Z`, { x, y: top, color: ink(fill) });
  const hair = (page: PDFPage, y: number, color = 'line', x = M, to = WIDTH - M - side) => page.drawLine({ start: { x, y }, end: { x: to, y }, thickness: 0.7, color: ink(color) });

  let page = doc.addPage([WIDTH, HEIGHT]);
  let y = HEIGHT - M;
  let top = y;
  let clear = y;
  let last: PdfLine['as'];
  const logo = opts.logo && !card ? await (opts.logo[0] === 0x89 ? doc.embedPng(opts.logo) : doc.embedJpg(opts.logo)).catch(() => null) : null;
  // The lines of the school's card, drawn together once its height is known.
  const head: PdfLine[] = [];
  const drawHead = () => {
    const PAD = 18, TILE = logo ? 52 : 0;
    const room = WIDTH - 2 * M - 2 * PAD - (TILE ? TILE + 16 : 0);
    const rows = head.splice(0).flatMap((l, i) => wrap(l.text, l.size ?? 10, room, l.bold).map((text) => ({ text, size: l.size ?? 10, bold: l.bold, first: i === 0 })));
    const h = Math.max(TILE, rows.reduce((a, r) => a + r.size * 1.45, 0)) + 2 * PAD - 4;
    box(page, M, y, WIDTH - 2 * M, h, 'brand-soft', 16);
    if (logo) {
      const k = (TILE - 8) / Math.max(logo.width, logo.height);
      box(page, WIDTH - M - PAD - TILE, y - (h - TILE) / 2, TILE, TILE, 's1', 12);
      page.drawImage(logo, { x: WIDTH - M - PAD - TILE / 2 - (logo.width * k) / 2, y: y - h / 2 - (logo.height * k) / 2, width: logo.width * k, height: logo.height * k });
    }
    let at = y - PAD + 2;
    for (const r of rows) { at -= r.size * 1.1; draw(page, r.text, M + PAD, at, r.size, r.bold, r.first ? 'brand-ink' : 't2'); at -= r.size * 0.35; }
    y -= h + 8;
  };
  const signed = new Map<Buffer, Awaited<ReturnType<typeof doc.embedPng>> | null>();
  for (const l of lines) {
    if (head.length && l.as !== 'head') drawHead();
    if (l.page && y < HEIGHT - M) { page = doc.addPage([WIDTH, HEIGHT]); y = clear = HEIGHT - M; }
    if (l.as === 'head' && !card) { head.push(l); continue; }
    if (l.image) {
      // A person's photo at the right margin from here down (a card's at its top right); a format PDF cannot carry is left out.
      const img = await (l.image[0] === 0x89 ? doc.embedPng(l.image) : doc.embedJpg(l.image)).catch(() => null);
      if (img) {
        const w = card ? 48 : 90;
        const h = Math.min(w * 1.3, (w * img.height) / img.width);
        // Under the last line's descenders and marks (y is that line's baseline).
        const from = card ? top : y - 8;
        page.drawImage(img, { x: WIDTH - M - w, y: from - h, width: w, height: h });
        clear = from - h;
      }
      continue;
    }
    if (l.qr) {
      // A QR code, 108 points wide, at the right margin from here down (a card's, smaller, at its bottom right).
      const code = qrcode(0, 'M');
      code.addData(l.qr);
      code.make();
      const n = code.getModuleCount();
      const size = card ? 44 : 108;
      const cell = size / n;
      const top = card ? M + size : y - 12;
      clear = top - size;
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
        if (code.isDark(r, c)) page.drawRectangle({ x: WIDTH - M - size + c * cell, y: top - (r + 1) * cell, width: cell, height: cell, color: rgb(0, 0, 0) });
      }
      continue;
    }
    // A table starts under a code or photo, so its header bar and its rows are one width.
    if (!card && l.as === 'th' && y > clear) y = clear;
    // Words keep clear of a code or photo at the right margin until they are past it.
    if (!card) side = y > clear ? 124 : 0;
    const size = l.size ?? 11;
    const row = l.as === 'fact' || l.as === 'row' || l.as === 'th';
    const wide = WIDTH - 2 * M - side - (l.as === 'th' ? 20 : l.tick ? 18 : 0);
    // A card's title is a band of the school's colour across its top, clear of nothing: the photo starts under it.
    if (card && l.as === 'title' && y === HEIGHT - M) {
      const rows = wrap(l.text, size, WIDTH - 2 * M, true);
      const h = rows.length * size * 1.35 + 11;
      page.drawRectangle({ x: 0, y: HEIGHT - h, width: WIDTH, height: h, color: ink('brand') });
      rows.forEach((p, i) => draw(page, p, l.align === 'center' ? (WIDTH - width(p, size, true)) / 2 : M, HEIGHT - 5 - size - i * size * 1.35, size, true, 'on-brand'));
      y = top = HEIGHT - h - 4;
      continue;
    }
    // A long value wraps too, against its own edge, and leaves its label some room.
    const values = l.right ? wrap(l.right, size, l.text ? wide * 0.62 : wide, l.bold || l.as === 'fact') : [];
    const valueWidth = Math.max(0, ...values.map((v) => width(v, size, l.bold || l.as === 'fact')));
    const parts = l.rule ? [''] : wrap(l.text, size, wide - (valueWidth ? valueWidth + 16 : 0), l.bold);
    const more = (Math.max(parts.length, values.length) - 1) * size * 1.35;
    const after = last === 'fact' || last === 'row';
    // A line under a table's header bar (an empty table's note) keeps a row's distance, clear of the bar.
    const table = row || last === 'th';
    last = l.as;
    const gap = table ? Math.round(size * (card ? 1.6 : 2.1)) + (l.as === 'th' ? 10 : 0) : (l.gap ?? Math.round(size * 1.5)) + (after && !card && !l.rule ? 10 : 0);
    if (y - gap - more < M) { page = doc.addPage([WIDTH, HEIGHT]); y = clear = HEIGHT - M; }
    y -= gap;
    if (l.rule) { if (!after) hair(page, y + size, 'brand-line'); continue; }
    if (l.as === 'th') box(page, M, y + size * 1.5, wide + 20, size * 2.1 + more, 'brand', 8);
    const x = M + (l.as === 'th' ? 10 : l.tick ? 18 : 0), end = x + wide;
    if (l.tick) page.drawRectangle({ x: M, y: y - 1, width: 9, height: 9, borderColor: ink('t2'), borderWidth: 0.8 });
    const tone = l.as === 'th' ? 'on-brand' : l.as === 'title' ? 'brand-ink' : l.as === 'fact' && !l.bold ? 't3' : 't1';
    // Two places to sign a row, each under its own line.
    if (l.as === 'sign') {
      hair(page, y + size * 1.4, 't3', M, M + 150);
      if (l.right) hair(page, y + size * 1.4, 't3', end - 150, end);
      // A signature sits on its line, within the room left to sign; a format PDF cannot carry is left out.
      for (const [i, bytes] of (l.signs ?? []).entries()) {
        // Embedded once however many pages carry it.
        if (bytes && !signed.has(bytes)) signed.set(bytes, await (bytes[0] === 0x89 ? doc.embedPng(bytes) : doc.embedJpg(bytes)).catch(() => null));
        const img = bytes ? signed.get(bytes) : null;
        if (!img) continue;
        const h = Math.min(44, (140 * img.height) / img.width), w = (h * img.width) / img.height;
        page.drawImage(img, { x: i ? end - 150 : M, y: y + size * 1.4 + 2, width: w, height: h });
      }
    }
    // Centred or at the end, each wrapped line on its own; the default is the start of the line.
    const at = (p: string) => (l.align === 'center' ? (WIDTH - side - width(p, size, l.bold)) / 2 : l.align === 'end' ? end - width(p, size, l.bold) : x);
    parts.forEach((p, i) => draw(page, p, at(p), y - i * size * 1.35, size, l.bold, tone));
    values.forEach((v, i) => draw(page, v, end - width(v, size, l.bold || l.as === 'fact'), y - i * size * 1.35, size, l.bold || l.as === 'fact', l.as === 'th' ? 'on-brand' : 't1'));
    y -= more;
    if (!card && (l.as === 'fact' || l.as === 'row')) hair(page, y - size * 0.75);
  }
  if (head.length) drawHead();
  const pages = doc.getPages();
  if (!card) {
    pages.forEach((p, i) => {
      if (opts.school) draw(p, opts.school, M, 24, 8, false, 't3');
      const n = `${i + 1} / ${pages.length}`;
      if (pages.length > 1) draw(p, n, WIDTH - M - width(n, 8), 24, 8, false, 't3');
    });
  }
  return Buffer.from(await doc.save());
}

/** Sends a document to the browser as a download with its own name. */
export const sendPdf = (reply: FastifyReply, doc: { name: string; data: Buffer }) => {
  void reply.type('application/pdf').header('content-disposition', disposition(doc.name, 'inline')).send(doc.data);
};
