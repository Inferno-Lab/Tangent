/** A cell: its words, and a smaller line under them. */
export type PrintCell = string | number | { text: string; sub?: string };
export interface PrintDoc {
  title: string;
  /** Whose paper it is: the school, or Tangent. */
  by: string;
  /** Lines under the title: what it covers, who it is for, its dates. */
  notes?: string[];
  /** Headline figures in a row of boxes. */
  figures?: { label: string; value: string; note?: string }[];
  head?: string[];
  /** A row of one string is a band across the table (a break between lessons). */
  rows: PrintCell[][];
  /** Columns of figures, set at the end of the cell. */
  ends?: number[];
  /** What it comes to, bold, at the foot of the table. */
  totals?: [string, string][];
  foot?: string[];
  /** Every column the same width: a week's grid. */
  grid?: boolean;
  landscape?: boolean;
}

const el = (tag: string, cls = '', ...kids: (Node | string)[]) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };

/**
 * Prints one document (a report, a week, an invoice) on paper of its own, the same for every page that prints: the school's
 * name, the title, the figures and the whole table with its heading again on each page. It is built beside the app in the
 * app's light colours and fonts and removed once the print window closes.
 */
export function printDoc(d: PrintDoc): void {
  const width = Math.max(d.head?.length ?? 0, ...d.rows.map((r) => r.length), 1);
  const end = (i: number) => (d.ends?.includes(i) ? 'end' : '');
  const cell = (tag: 'td' | 'th', c: PrintCell, i: number) => (typeof c === 'object' ? el(tag, end(i), el('b', '', c.text), ...(c.sub ? [el('small', '', c.sub)] : [])) : el(tag, end(i), String(c)));
  const row = (r: PrintCell[]) => {
    if (r.length > 1 || width === 1) return el('tr', '', ...r.map((c, i) => cell('td', c, i)));
    const band = cell('td', r[0]!, -1) as HTMLTableCellElement;
    band.colSpan = width;
    return el('tr', 'band', band);
  };
  const table = el('table', d.grid ? 'pgrid' : '', ...(d.head ? [el('thead', '', el('tr', '', ...d.head.map((h, i) => cell('th', h, i))))] : []), el('tbody', '', ...d.rows.map(row)));
  const paper = el('div', 'nest prt',
    el('header', '', el('span', '', d.by), el('h1', '', d.title), ...(d.notes ?? []).filter(Boolean).map((n) => el('p', '', n))),
    ...(d.figures?.length ? [el('div', 'figs', ...d.figures.map((f) => el('div', '', el('span', '', f.label), el('b', '', f.value), ...(f.note ? [el('small', '', f.note)] : []))))] : []),
    table,
    ...(d.totals?.length ? [el('dl', '', ...d.totals.flatMap(([k, v]) => [el('dt', '', k), el('dd', '', v)]))] : []),
    ...(d.foot ?? []).filter(Boolean).map((n) => el('p', 'foot', n)));
  const size = el('style', '', `@page{size:A4 ${d.landscape ? 'landscape' : 'portrait'};margin:12mm}`);
  paper.append(size);
  // A PDF saved from the print window takes the page's title as its name.
  const was = document.title;
  document.title = `${d.by} - ${d.title}`;
  document.querySelector('.prt')?.remove();
  document.body.append(paper);
  window.addEventListener('afterprint', () => { paper.remove(); document.title = was; }, { once: true });
  window.print();
}

/** A page printed from the browser's own menu prints in the light colours: a dark page's pale text would vanish on paper. */
if (typeof window !== 'undefined') {
  let dark: Element[] = [];
  window.addEventListener('beforeprint', () => { dark = [...document.querySelectorAll('.nest.dark')]; dark.forEach((e) => e.classList.remove('dark')); });
  window.addEventListener('afterprint', () => { dark.forEach((e) => e.classList.add('dark')); dark = []; });
}
