import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';
import { CONSOLE_HUE, currencySymbol, hueOf, hueTokens, schoolCurrency, schoolLocale } from '@tangent/contracts';

/** A problem with what was sent, in words for the person who sent it (the APIs answer it as a 400, not a crash). */
export class ImportError extends Error { override name = 'ImportError'; }

/**
 * Reads CSV as Excel and other systems write it: quoted fields, doubled quotes, separators and line breaks inside quotes, a BOM,
 * and the semicolon some Excel settings use instead of a comma (whichever the header line has more of).
 */
export function parseCsv(text: string): string[][] {
  const s = text.replace(/^\uFEFF/, '');
  const end = s.search(/\r?\n/);
  const first = end < 0 ? s : s.slice(0, end);
  const sep = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row.map((c) => c.trim()));
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row.map((c) => c.trim()));
  return rows;
}

/** Writes CSV that Excel opens correctly (BOM for UTF-8, quotes where needed, CRLF). */
export function toCsv(rows: string[][]): string {
  // A cell starting with = + - @ (or a tab or return) is a formula to Excel and Sheets: what a family typed in a form could run
  // on the office's computer. A leading apostrophe keeps it as the text it is; a plain negative number stays a number.
  const safe = (v: string) => (/^[=+\-@\t\r]/.test(v) && !/^-\d+([.,]\d+)?$/.test(v) ? `'${v}` : v);
  const q = (raw: string) => { const v = safe(raw); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
  return `﻿${rows.map((r) => r.map(q).join(',')).join('\r\n')}\r\n`;
}

const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const colName = (i: number) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

export interface XlsxSheet {
  name: string;
  /** A number is a number in the sheet (sums, sorts); text stays exactly as typed, so "8 A", 2019/0412 and phone numbers do too. */
  rows: (string | number)[][];
  /** Dropdowns: column index -> the values it takes (rows 2 to 2000). */
  lists?: Record<number, readonly string[]>;
  widths?: number[];
  /** What the sheet is, over the table. With it the days (2026-10-14) and shares (82%) in the cells are real dates and percentages. */
  title?: string;
  /** Lines under the title: what it covers, when it was made. */
  notes?: string[];
  /** Columns whose numbers are money. */
  money?: readonly number[];
}

/** Whose file it is: its name under the title and on every printed page, its colour on the heading. Tangent's own without it. */
export interface XlsxLook { school?: string; color?: string }

const DAY = /^(19|20)\d\d-\d\d-\d\d$/;
const SHARE = /^\d+(\.\d+)?%$/;
// Cell styles by place in <cellXfs> below. BAND is a column's own style, for what is typed under the table.
const HEAD = 1, HEAD_END = 13, TEXT = 2, WHOLE = 3, DECIMAL = 4, CASH = 5, CASH2 = 6, DATE = 7, PCT = 8, PCT2 = 9, TITLE = 10, NOTE = 11, BAND = 12;

/**
 * An .xlsx Excel and Sheets open, in the school's colour: a title and what it covers, a filled heading row that stays in view,
 * filters and prints again on every page, light bands, columns as wide as what is in them, and pages that fit their width.
 * Without a title the heading is the first row (a template to fill in). Built by hand on `zip`, like the importer reads one.
 */
export function xlsx(sheets: XlsxSheet[], look: XlsxLook = {}): Buffer {
  const c = hueTokens(look.color && /^#[0-9a-f]{6}$/i.test(look.color) ? hueOf(look.color) : CONSOLE_HUE, 'light');
  const argb = (k: string) => `FF${c[k]!.slice(1)}`;
  // Sheet names: at most 31 characters, none of []:*?/\
  const name = (n: string) => n.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31);
  const above = (s: XlsxSheet) => (s.title ? [s.title, ...(look.school ? [look.school] : []), ...(s.notes ?? []).filter(Boolean)] : []);
  const headAt = (s: XlsxSheet) => (s.title ? above(s).length + 2 : 1);
  const widest = (s: XlsxSheet, j: number) => Math.min(48, Math.max(10, ...s.rows.slice(0, 2000).map((r, i) => Math.max(...String(r[j] ?? '').split('\n').map((l) => l.length)) * (i ? 1.05 : 1.2) + (i ? 3 : 5) + (s.money?.includes(j) ? 3 : 0))));
  const sheetXml = (s: XlsxSheet) => {
    const cols = s.rows.reduce((n, r) => Math.max(n, r.length), 1), head = headAt(s), last = head + Math.max(1, s.rows.length - 1);
    const widths = Array.from({ length: cols }, (_, j) => s.widths?.[j] ?? Math.round(widest(s, j)));
    const text = (ref: string, style: number, v: string) => `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
    // A column of numbers has its heading over them, at the end of the cell.
    const ends = Array.from({ length: cols }, (_, j) => s.rows.length > 1 && s.rows.slice(1, 50).every((r) => typeof r[j] === 'number' || r[j] === undefined || r[j] === '' || r[j] === '–' || (!!s.title && SHARE.test(String(r[j])))) && s.rows.slice(1, 50).some((r) => r[j] !== '' && r[j] !== undefined));
    const num = (ref: string, style: number, v: number) => `<c r="${ref}" s="${style}"><v>${v}</v></c>`;
    const cell = (v: string | number, ref: string, j: number) => {
      if (typeof v === 'number') { const whole = Number.isInteger(v); return num(ref, s.money?.includes(j) ? (whole ? CASH : CASH2) : whole ? WHOLE : DECIMAL, v); }
      if (v === '') return `<c r="${ref}" s="${TEXT}"/>`;
      if (s.title && DAY.test(v) && !Number.isNaN(Date.parse(v))) return num(ref, DATE, Math.round((Date.parse(v) - Date.UTC(1899, 11, 30)) / 86_400_000));
      if (s.title && SHARE.test(v)) return num(ref, v.includes('.') ? PCT2 : PCT, Number((Number(v.slice(0, -1)) / 100).toFixed(6)));
      return text(ref, TEXT, v);
    };
    const data = [
      ...above(s).map((v, i) => `<row r="${i + 1}" ht="${i ? 17 : 30}" customHeight="1">${text(`A${i + 1}`, i ? NOTE : TITLE, v)}</row>`),
      ...s.rows.map((r, i) => `<row r="${head + i}"${i ? '' : ' ht="28" customHeight="1"'}>${Array.from({ length: cols }, (_, j) => (i ? cell(r[j] ?? '', `${colName(j)}${head + i}`, j) : text(`${colName(j)}${head}`, ends[j] ? HEAD_END : HEAD, String(r[j] ?? '')))).join('')}</row>`),
    ].join('');
    const lists = Object.entries(s.lists ?? {});
    const dv = lists.length ? `<dataValidations count="${lists.length}">${lists.map(([j, values]) => `<dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="Not on the list" error="Choose one of: ${esc(values.join(', '))}" sqref="${colName(Number(j))}2:${colName(Number(j))}2000"><formula1>&quot;${esc(values.join(','))}&quot;</formula1></dataValidation>`).join('')}</dataValidations>` : '';
    const end = colName(cols - 1);
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="${MAIN}"><sheetPr><tabColor rgb="${argb('brand')}"/><pageSetUpPr fitToPage="1"/></sheetPr>`
      + `<sheetViews><sheetView showGridLines="${s.title ? 0 : 1}"${/^(ar|he|fa|ur)\b/.test(schoolLocale()) ? ' rightToLeft="1"' : ''} workbookViewId="0"><pane ySplit="${head}" topLeftCell="A${head + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      + `<sheetFormatPr defaultRowHeight="18" customHeight="0"/><cols>${widths.map((w, j) => `<col min="${j + 1}" max="${j + 1}" width="${w}" style="${BAND}" customWidth="1"/>`).join('')}</cols><sheetData>${data}</sheetData>`
      + (s.title && s.rows.length > 1 ? `<autoFilter ref="A${head}:${end}${last}"/><conditionalFormatting sqref="A${head + 1}:${end}${last}"><cfRule type="expression" dxfId="0" priority="1"><formula>MOD(ROW()-${head},2)=0</formula></cfRule></conditionalFormatting>` : '')
      + `${dv}<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${widths.reduce((a, w) => a + w, 0) > 95 ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>`
      + `<headerFooter><oddFooter>${esc(`&L&8${(look.school ?? 'Tangent').replace(/&/g, '&&')}&R&8&P / &N`)}</oddFooter></headerFooter></worksheet>`;
  };
  // Money in the school's currency; rupees are grouped the Indian way (1,20,000), which Excel only does by size.
  const inr = schoolCurrency() === 'INR', sign = `"${currencySymbol().replace(/"/g, '')}"`;
  const lakh = (dec: string) => `[>=10000000]${sign}##\\,##\\,##\\,##0${dec};[>=100000]${sign}##\\,##\\,##0${dec};${sign}#,##0${dec}`;
  const cash = (dec: string) => (inr ? lakh(dec) : `${sign}#,##0${dec}`);
  const font = (size: number, color: string, bold = false) => `<font>${bold ? '<b/>' : ''}<sz val="${size}"/><color rgb="${argb(color)}"/><name val="Calibri"/></font>`;
  const solid = (color: string, dxf = false) => `<fill><patternFill patternType="solid">${dxf ? '' : `<fgColor rgb="${argb(color)}"/>`}<bgColor rgb="${argb(color)}"/></patternFill></fill>`;
  const xf = (fmt: number, o: { font?: number; fill?: number; border?: number; h?: string; wrap?: boolean } = {}) =>
    `<xf numFmtId="${fmt}" fontId="${o.font ?? 0}" fillId="${o.fill ?? 0}" borderId="${o.border ?? 0}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment${o.h ? ` horizontal="${o.h}"` : ''} vertical="center"${o.h || o.wrap ? ' indent="1"' : ''}${o.wrap ? ' wrapText="1"' : ''}/></xf>`;
  const styles = [xf(0), xf(49, { font: 1, fill: 2, h: 'left', wrap: true }), xf(49, { border: 1, h: 'left', wrap: true }), ...[164, 165, 166, 167].map((f) => xf(f, { border: 1, h: 'right' })), xf(168, { border: 1, h: 'left' }),
    xf(9, { border: 1, h: 'right' }), xf(169, { border: 1, h: 'right' }), xf(49, { font: 2, h: 'left' }), xf(49, { font: 3, h: 'left' }), xf(49), xf(49, { font: 1, fill: 2, h: 'right', wrap: true })];
  const formats: [number, string][] = [[164, '#,##0'], [165, '#,##0.0#'], [166, cash('')], [167, cash('.00')], [168, 'd mmm yyyy'], [169, '0.0#%']];
  const files = [
    { name: '[Content_Types].xml', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
    { name: '_rels/.rels', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    // Print titles repeat the heading on every page.
    { name: 'xl/workbook.xml', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${sheets.map((s, i) => `<sheet name="${esc(name(s.name))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><definedNames>${sheets.map((s, i) => `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${esc(name(s.name).replace(/'/g, "''"))}'!$${headAt(s)}:$${headAt(s)}</definedName>`).join('')}</definedNames></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="${MAIN}"><numFmts count="${formats.length}">${formats.map(([id, code]) => `<numFmt numFmtId="${id}" formatCode="${esc(code)}"/>`).join('')}</numFmts>`
      + `<fonts count="4">${font(11, 't1')}${font(11, 'on-brand', true)}${font(18, 'brand-ink', true)}${font(10, 't3')}</fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${solid('brand')}</fills>`
      + `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="${argb('line')}"/></bottom><diagonal/></border></borders>`
      + `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${styles.length}">${styles.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="1"><dxf>${solid('s2', true)}</dxf></dxfs></styleSheet>` },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, content: sheetXml(s) })),
  ];
  return zip(files, true);
}

/** A file's name with nothing in it a computer or a download header trips on; letters of every script stay. */
export const fileName = (...parts: string[]) => parts.filter(Boolean).join(' - ').replace(/[^\p{L}\p{M}\p{N} ,._()-]+/gu, ' ').replace(/ {2,}/g, ' ').trim();

/** A ZIP of files, stored as they are (what goes in is usually packed already) or, with `pack`, deflated. */
export function zip(files: { name: string; content: string | Buffer }[], pack = false): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const full = Buffer.isBuffer(f.content) ? f.content : Buffer.from(f.content, 'utf8');
    const data = pack ? deflateRawSync(full) : full;
    const sum = crc32(full), method = pack ? 8 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(method, 8);
    local.writeUInt32LE(0, 10); local.writeUInt32LE(sum, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(full.length, 22);
    local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(20, 6); head.writeUInt16LE(0x0800, 8); head.writeUInt16LE(method, 10);
    head.writeUInt32LE(0, 12); head.writeUInt32LE(sum, 16); head.writeUInt32LE(data.length, 20); head.writeUInt32LE(full.length, 24);
    head.writeUInt16LE(name.length, 28); head.writeUInt32LE(offset, 42);
    parts.push(local, name, data);
    central.push(head, name);
    offset += local.length + name.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

const MB = 1024 * 1024;
/** How much a ZIP may unpack to: a few kilobytes can be made to unpack to gigabytes, and the server would stop for every school. */
export interface ZipLimits { entry?: number; total?: number; entries?: number }
const tooBig = () => new ImportError('This file is too large once unpacked. Split it, or save it again from Excel or Sheets.');

/** The files inside a ZIP (an .xlsx is one), by name. Stored and deflated entries, which is all Excel and Sheets write. */
export function unzip(buf: Buffer, limits: ZipLimits = {}): Map<string, Buffer> {
  const entries = zipEntries(buf, limits);
  // Everything is unpacked here, so the whole has a ceiling too, counted on what each entry really unpacked to.
  let total = 0;
  return new Map(entries.map((e) => { const data = e.read(); total += data.length; if (total > (limits.total ?? 200 * MB)) throw tooBig(); return [e.name, data]; }));
}

/**
 * The entries of a ZIP, each read only when asked: a photo zip may be 300 MB, and inflating every photo at once held it twice
 * over in memory. `size` is the entry's size once read. An entry says how large it unpacks to, and is never let past that or
 * `limits.entry`: reading one that would is refused (ImportError) before or while it unpacks.
 */
export function zipEntries(buf: Buffer, limits: ZipLimits = {}): { name: string; size: number; read: () => Buffer }[] {
  const entry = limits.entry ?? 100 * MB;
  const out: { name: string; size: number; read: () => Buffer }[] = [];
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new ImportError('This file is not a spreadsheet Tangent can read. Save it as .xlsx or .csv.');
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = buf.readUInt16LE(eocd + 10); i > 0; i--) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), full = buf.readUInt32LE(p + 24), n = buf.readUInt16LE(p + 28), off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + n);
    const start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
    const data = buf.subarray(start, start + size);
    if (out.length >= (limits.entries ?? 20_000)) throw tooBig();
    out.push({ name, size: full, read: () => {
      if (full > entry || data.length > entry) throw tooBig();
      // A stored entry is exactly its declared size; one that is not lies about it.
      if (method !== 8) { if (data.length !== full) throw tooBig(); return data; }
      try { return inflateRawSync(data, { maxOutputLength: Math.max(1, full) }); } catch { throw tooBig(); }
    } });
    p += 46 + n + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return out;
}

const unxml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d))).replace(/&amp;/g, '&');
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

/**
 * The first sheet of an .xlsx as rows of text, the way the sheet shows it: dates as 2012-04-18, times as 08:00 and shares as 10%
 * (Excel stores all three as numbers and only the cell's format says which), shared and inline strings, empty cells kept in place.
 */
export function readXlsx(buf: Buffer): string[][] {
  const files = unzip(buf);
  const text = (n: string) => files.get(n)?.toString('utf8') ?? '';
  const shared = [...text('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => unxml([...m[1]!.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')));
  // Which formats are dates or times: Excel's built-in ids, and the school's own formats by their codes.
  const styles = text('xl/styles.xml');
  const custom = new Map([...styles.matchAll(/<numFmt\s[^>]*>/g)].map((m) => [Number(attr(m[0], 'numFmtId')), unxml(attr(m[0], 'formatCode') ?? '')]));
  const kindOf = (id: number) => {
    const code = (custom.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]/g, '').toLowerCase();
    if (id === 9 || id === 10 || code.includes('%')) return 'share';
    if ((id >= 14 && id <= 17) || id === 22 || /[dy]/.test(code)) return 'date';
    if ((id >= 18 && id <= 21) || (id >= 45 && id <= 47) || /h/.test(code)) return 'time';
    return '';
  };
  const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? '';
  const cellKind = [...xfs.matchAll(/<xf\s[^>]*>/g)].map((m) => kindOf(Number(attr(m[0], 'numFmtId') ?? 0)));
  // The first sheet in the workbook's order, through its relationship id.
  const rid = attr(/<sheet\s[^>]*>/.exec(text('xl/workbook.xml'))?.[0] ?? '', 'r:id');
  const rel = [...text('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\s[^>]*>/g)].map((m) => m[0]).find((r) => attr(r, 'Id') === rid);
  const target = (attr(rel ?? '', 'Target') ?? 'worksheets/sheet1.xml').replace(/^\/?(xl\/)?/, '');
  const sheet = text(`xl/${target}`);
  const rows: string[][] = [];
  for (const r of sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>|<row\b[^>]*\/>/g)) {
    const row: string[] = [];
    for (const c of (r[1] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attr(c[0], 'r') ?? '';
      const col = ref ? [...ref.replace(/\d+/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : row.length;
      const t = attr(c[0], 't');
      const v = unxml(/<v>([\s\S]*?)<\/v>/.exec(c[2] ?? '')?.[1] ?? '');
      let value = t === 's' ? shared[Number(v)] ?? '' : t === 'inlineStr' ? unxml([...(c[2] ?? '').matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join('')) : t === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : v;
      const k = !t || t === 'n' ? cellKind[Number(attr(c[0], 's') ?? 0)] : '';
      if (k === 'share' && value && !Number.isNaN(Number(value))) value = `${Number((Number(value) * 100).toFixed(6))}%`;
      else if (k && value && !Number.isNaN(Number(value))) {
        const at = new Date(Date.UTC(1899, 11, 30) + Math.round(Number(value) * 86_400_000));
        value = k === 'date' ? at.toISOString().slice(0, 10) : at.toISOString().slice(11, 16);
      }
      while (row.length < col) row.push('');
      row[col] = value.trim();
    }
    if (row.some((x) => x !== '')) rows.push(row);
  }
  return rows;
}

const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/**
 * An aSc Timetables XML export (File → Export → aSc Timetables 2012 XML) as timetable rows. Each card is one lesson in one
 * period on the days its `days` mask marks (Monday first); a lesson names its classes, subject, teachers and room by id. The
 * period goes as its start time, since aSc numbers lessons only and the school's bell numbers its breaks too.
 */
export function ascTimetable(xml: string): string[][] {
  const tags = (name: string) => [...xml.matchAll(new RegExp(`<${name}\\s[^>]*>`, 'g'))].map((m) => m[0]);
  const byId = (name: string, value: (t: string) => string) => new Map(tags(name).map((t) => [attr(t, 'id') ?? '', value(t)]));
  const name = (t: string) => unxml(attr(t, 'name') ?? '');
  const classes = byId('class', name);
  const subjects = byId('subject', name);
  const teachers = byId('teacher', (t) => unxml(attr(t, 'email') || attr(t, 'name') || ''));
  const rooms = byId('classroom', name);
  const starts = new Map(tags('period').map((t) => [attr(t, 'period') ?? '', attr(t, 'starttime') ?? '']));
  const lessons = byId('lesson', (t) => t);
  const ids = (v: string | undefined) => (v ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const rows = [['class', 'day', 'period', 'subject', 'teacher', 'room']];
  for (const card of tags('card')) {
    const lesson = lessons.get(attr(card, 'lessonid') ?? '');
    if (!lesson) continue;
    const period = attr(card, 'period') ?? '';
    const room = rooms.get(ids(attr(card, 'classroomids'))[0] ?? ids(attr(lesson, 'classroomids'))[0] ?? '') ?? '';
    const teacher = teachers.get(ids(attr(lesson, 'teacherids'))[0] ?? '') ?? '';
    const days = [...(attr(card, 'days') ?? '')].flatMap((bit, i) => (bit === '1' && WEEK[i] ? [WEEK[i]!] : []));
    for (const c of ids(attr(lesson, 'classids'))) for (const day of days) rows.push([classes.get(c) ?? c, day, starts.get(period) || period, subjects.get(attr(lesson, 'subjectid') ?? '') ?? '', teacher, room]);
  }
  if (rows.length === 1) throw new ImportError('This aSc file has no lessons placed in periods (cards). Export it again once the timetable is generated.');
  return rows;
}

/** Library item types as Koha codes them. */
const KOHA_TYPES: Record<string, string> = { BK: 'Book', REF: 'Reference', MAG: 'Magazine', PER: 'Magazine', DVD: 'DVD', CD: 'CD', MAP: 'Map' };

/**
 * A MARC 21 file (ISO 2709, as Koha's Export catalog data writes it) as library catalogue rows: title and author from 245
 * and 100, ISBN from 020, category from 650, publisher, edition and year from 260 (or 264) and 250, the class number from 082,
 * and one copy per 952 holding with its call number, barcode (each copy's, in order), item type and cost.
 * Lengths in MARC count bytes, so the record is read as bytes.
 */
export function marcCatalogue(buf: Buffer): string[][] {
  const rows = [['title', 'author', 'isbn', 'category', 'shelf', 'copies', 'item_type', 'barcode', 'publisher', 'edition', 'year', 'class_no', 'price']];
  const clean = (v: string) => v.replace(/[\s/:;,.=]+$/, '').trim();
  for (let at = 0; at + 24 < buf.length;) {
    const len = Number(buf.subarray(at, at + 5).toString('latin1'));
    if (!Number.isInteger(len) || len < 25) break;
    const rec = buf.subarray(at, at + len);
    at += len;
    const base = Number(rec.subarray(12, 17).toString('latin1'));
    const fields: [string, string[]][] = [];
    for (let d = 24; d + 12 <= base - 1; d += 12) {
      const entry = rec.subarray(d, d + 12).toString('latin1');
      const data = rec.subarray(base + Number(entry.slice(7, 12)), base + Number(entry.slice(7, 12)) + Number(entry.slice(3, 7)) - 1).toString('utf8');
      fields.push([entry.slice(0, 3), data.split('\x1f').slice(1)]);
    }
    const sub = (tag: string, code: string) => fields.filter(([t]) => t === tag).map(([, subs]) => subs.find((x) => x[0] === code)?.slice(1) ?? '').filter(Boolean);
    const title = [sub('245', 'a')[0], sub('245', 'b')[0]].filter(Boolean).map((x) => clean(x!)).join(': ');
    if (!title) continue;
    const items = fields.filter(([t]) => t === '952');
    rows.push([title, clean(sub('100', 'a')[0] ?? ''), (sub('020', 'a')[0] ?? '').split(' ')[0]!, clean(sub('650', 'a')[0] ?? ''), sub('952', 'o')[0] ?? sub('082', 'a')[0] ?? '',
      String(Math.max(1, items.length)), KOHA_TYPES[(sub('952', 'y')[0] ?? '').toUpperCase()] ?? '', sub('952', 'p').join(', '),
      clean(sub('260', 'b')[0] ?? sub('264', 'b')[0] ?? ''), clean(sub('250', 'a')[0] ?? ''), /\d{4}/.exec(sub('260', 'c')[0] ?? sub('264', 'c')[0] ?? '')?.[0] ?? '',
      clean(sub('082', 'a')[0] ?? ''), sub('952', 'g')[0] ?? '']);
  }
  if (rows.length === 1) throw new ImportError('This MARC file has no records with a title (field 245).');
  return rows;
}

/** A MARC record starts with its length and a leader, and ends with the record terminator. */
const isMarc = (buf: Buffer) => /^\d{5}[a-z ]{5}/.test(buf.subarray(0, 10).toString('latin1')) && buf.includes(0x1d);
const isAsc = (text: string) => /^\s*(<\?xml[^>]*>\s*)?<timetable[\s>]/.test(text);

/** What a school sent: CSV text, or a file as a data URL (an .xlsx, an aSc timetable, a MARC catalogue, or a CSV). */
export function readTable(content: string): string[][] {
  const m = /^data:[^,]*;base64,/.exec(content);
  if (!m) return isAsc(content) ? ascTimetable(content) : parseCsv(content);
  const buf = Buffer.from(content.slice(m[0].length), 'base64');
  if (isMarc(buf)) return marcCatalogue(buf);
  if (buf.subarray(0, 2).toString('latin1') !== 'PK') return isAsc(buf.toString('utf8')) ? ascTimetable(buf.toString('utf8')) : parseCsv(buf.toString('utf8'));
  try { return readXlsx(buf); } catch { throw new ImportError('This file is not a spreadsheet Tangent can read. Save it as .xlsx or .csv.'); }
}
