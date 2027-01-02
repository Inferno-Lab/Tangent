// The layout scans, each run inside a loaded page (page.evaluate): tools/check-pages.mjs runs any of them on the same
// load as the audit; the scan-*.mjs commands still run one on its own. Each returns a list of findings.

/** --scans gaps */
export const gaps = () => {
  const out = [];
  const nm = (el) => `${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}`;
  const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 60 && r.height > 24 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
  const boxed = (el) => {
    const cs = getComputedStyle(el);
    const bg = cs.backgroundColor;
    const hasBg = bg && !/rgba\(0, 0, 0, 0\)|transparent/.test(bg);
    const hasBorder = parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none';
    // A ring drawn with an inset shadow (the boards' outlined cards) is a box as much as a border is.
    const ring = /inset/.test(cs.boxShadow);
    return (hasBg || hasBorder || ring) && parseFloat(cs.borderTopLeftRadius) >= 12;
  };
  const main = document.querySelector('.mn');
  // A page without the app's frame (sign-in, the public form, not found) has no cards to arrange.
  if (!main) return [];
  const mr = main.getBoundingClientRect();
  const mcs = getComputedStyle(main);
  const padB = parseFloat(mcs.paddingBottom);
  const padR = parseFloat(mcs.paddingRight);
  let bottom = 0;
  const boxes = [...main.querySelectorAll('*')].filter((e) => vis(e) && boxed(e) && !e.closest('.popm,.sxp,.scrim,.mod,.drw,.toast,.save,.bulk'));
  for (const el of boxes) bottom = Math.max(bottom, el.getBoundingClientRect().bottom);
  const hole = Math.round(mr.bottom - padB - bottom);
  if (hole > 60) out.push(`hole under the last card: ${hole}px`);
  // side by side with unequal heights
  const parents = new Set([main, ...main.querySelectorAll('*')]);
  for (const p of parents) {
    // A navigation rail (a report list, settings sections) is a menu beside its page, not a column that should end with it.
    const kids = [...p.children].filter((k) => vis(k) && boxed(k) && k.tagName !== 'NAV' && getComputedStyle(k).position !== 'sticky');
    // a board's lanes are as long as the data in them
    if (kids.length < 2 || p.closest('.board')) continue;
    const rows = new Map();
    for (const k of kids) { const t = Math.round(k.getBoundingClientRect().top / 8); rows.set(t, [...(rows.get(t) ?? []), k]); }
    for (const row of rows.values()) {
      if (row.length < 2) continue;
      const hs = row.map((k) => Math.round(k.getBoundingClientRect().height));
      const lefts = new Set(row.map((k) => Math.round(k.getBoundingClientRect().left / 10)));
      if (lefts.size < 2) continue;
      const mx = Math.max(...hs), mn = Math.min(...hs);
      if (mx - mn > 90) out.push(`side by side, unequal: ${row.map((k, i) => `${nm(k)}=${hs[i]}`).join(' | ')}`);
    }
  }
  // columns side by side whose last cards end at different heights
  const bottomOf = (el) => {
    if (boxed(el)) return el.getBoundingClientRect().bottom;
    let b = null;
    for (const d of el.querySelectorAll('*')) {
      if (!vis(d) || !boxed(d)) continue;
      // a card inside a list that scrolls only reaches as far down as the list's own window
      let bottom = d.getBoundingClientRect().bottom;
      for (let a = d.parentElement; a && a !== el; a = a.parentElement) if (/auto|scroll|hidden/.test(getComputedStyle(a).overflowY)) bottom = Math.min(bottom, a.getBoundingClientRect().bottom);
      b = Math.max(b ?? 0, bottom);
    }
    return b;
  };
  for (const p of [main, ...main.querySelectorAll('*')]) {
    const cs = getComputedStyle(p);
    if (!(cs.display.includes('grid') || (cs.display.includes('flex') && !cs.flexDirection.startsWith('column')))) continue;
    // Columns inside one card (a ticket's two halves) are that card's own design, not page columns ending apart.
    if (boxes.includes(p) || boxes.some((b) => b.contains(p))) continue;
    // boards (admissions, exams) are lanes of cards, whose lengths are the data
    if (p.closest('header,.hd,.popm,.sxp,.mod,.drw,.ch,.tgrow,.board')) continue;
    // a navigation rail (settings sections, wizard steps) is a menu, not a column of content
    const kids = [...p.children].filter((k) => vis(k) && k.getBoundingClientRect().height > 60 && k.tagName !== 'NAV' && getComputedStyle(k).position !== 'sticky');
    const rows = new Map();
    for (const k of kids) { const t = Math.round(k.getBoundingClientRect().top / 12); rows.set(t, [...(rows.get(t) ?? []), k]); }
    for (const row of rows.values()) {
      const cols = row.map((k) => [k, bottomOf(k)]).filter(([, b]) => b != null);
      if (cols.length < 2 || new Set(cols.map(([k]) => Math.round(k.getBoundingClientRect().left / 10))).size < 2) continue;
      const bs = cols.map(([, b]) => b);
      const d = Math.round(Math.max(...bs) - Math.min(...bs));
      if (d > 16) out.push(`columns end unevenly by ${d}px: ${cols.map(([k, b]) => `${nm(k)}@${Math.round(b)}`).join(' | ')}`);
    }
  }
  // blank inside a card
  for (const el of boxes) {
    const r = el.getBoundingClientRect();
    if (r.height < 260 || r.width < 240 || el.matches('iframe')) continue;
    const cs = getComputedStyle(el);
    let content = r.top + parseFloat(cs.paddingTop);
    for (const d of el.querySelectorAll('*')) {
      if (!vis(d) && !(d.getBoundingClientRect().height > 0)) continue;
      const dcs = getComputedStyle(d);
      if (dcs.display === 'none' || dcs.position === 'absolute' || dcs.position === 'fixed') continue;
      const b = d.getBoundingClientRect().bottom;
      if (b <= r.bottom + 1) content = Math.max(content, b);
    }
    // text set straight in the box (a stack trace in a pre) fills it too
    const g = document.createRange(); g.selectNodeContents(el);
    for (const t of g.getClientRects()) if (t.height && t.bottom <= r.bottom + 1) content = Math.max(content, t.bottom);
    const blank = Math.round(r.bottom - parseFloat(cs.paddingBottom) - content);
    if (blank > 150) out.push(`blank inside ${nm(el)} (${Math.round(r.width)}x${Math.round(r.height)}): ${blank}px`);
  }
  // stops short of the right edge
  const right = mr.right - padR;
  for (const k of [...main.children].filter((e) => vis(e))) {
    const r = k.getBoundingClientRect();
    if (r.width > 300 && right - r.right > 120 && k.tagName !== 'HEADER' && !k.matches('.seg')) out.push(`stops short of the right edge: ${nm(k)} by ${Math.round(right - r.right)}px`);
  }
  return [...new Set(out)];
};

/** --scans holes: a row of a grid that cards leave half empty (one card of two, two of three), on a page or in the popup on top: the space beside it is a hole */
export const holes = () => {
  const root = window.__scanRoot ?? document.querySelector('.mn');
  if (!root) return [];
  const out = [];
  const nm = (el) => `${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}`;
  const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 60 && r.height > 24 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
  const boxed = (el) => {
    const cs = getComputedStyle(el);
    const fill = cs.backgroundColor && !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor);
    return (fill || (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none') || /inset/.test(cs.boxShadow)) && parseFloat(cs.borderTopLeftRadius) >= 12;
  };
  for (const p of root.querySelectorAll('*')) {
    const cs = getComputedStyle(p);
    if (!cs.display.includes('grid') || cs.gridTemplateColumns.split(' ').length < 2) continue;
    if (p.closest('header,.hd,.popm,.sxp,.ch,.tgrow,.board') || (!window.__scanRoot && p.closest('.mod,.drw'))) continue;
    // A calendar's last week stops where the month does; today's ring makes its day a box, on the days it falls in that week.
    if (p.closest('[role=grid]')) continue;
    const kids = [...p.children].filter((k) => vis(k) && boxed(k) && k.getBoundingClientRect().height > 60);
    if (!kids.length) continue;
    const pr = p.getBoundingClientRect();
    const rows = new Map();
    for (const k of kids) { const t = Math.round(k.getBoundingClientRect().top / 12); rows.set(t, [...(rows.get(t) ?? []), k]); }
    for (const row of rows.values()) {
      // How far across the row its cards reach: a hole is space left at the row's end, not between cards.
      // A column beside the cards that holds cards of its own (a side panel) fills the row too.
      const top = Math.round(row[0].getBoundingClientRect().top / 12);
      const beside = [...p.children].filter((k) => vis(k) && k.getBoundingClientRect().height > 60 && Math.round(k.getBoundingClientRect().top / 12) === top);
      const reach = Math.max(...[...row, ...beside].map((k) => k.getBoundingClientRect().right)) - pr.left;
      if (reach < pr.width * 0.7) out.push(`row half empty: ${row.map(nm).join(' | ')} reach ${Math.round((reach / pr.width) * 100)}% of ${nm(p)}`);
    }
  }
  return [...new Set(out)];
};

/** --scans fit */
export const fit = () => {
  const out = [];
  const nm = (el) => `${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''} "${(el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 28)}"`;
  const shown = (el) => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
  const lineHeight = (cs) => (cs.lineHeight === 'normal' ? parseFloat(cs.fontSize) * 1.25 : parseFloat(cs.lineHeight));
  // 1. a short control whose text wraps
  const sel = 'button,a.btn,.fp,.chip,.st,.tr,.wkp span,.sx,.mini,.ibtn,.kbd,.av,.lbl,.cb,[role=tab],.lgd span,.hws';
  for (const el of document.querySelectorAll(sel)) {
    if (!shown(el) || el.closest('.dock')) continue;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (r.height > 64 || el.matches('.rlb,.nv')) continue;
    if (el.closest('.morph:not(.open)')) continue;
    // any single piece of text inside the control that breaks onto a second line
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let wrapped = null;
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      if (!t.textContent.trim()) continue;
      const rg = document.createRange();
      rg.selectNodeContents(t);
      const rs = [...rg.getClientRects()].filter((x) => x.width > 1);
      const lines = new Set(rs.map((x) => Math.round(x.top / 5))).size;
      if (lines > 1 && getComputedStyle(t.parentElement).whiteSpace !== 'pre-wrap' && r.height <= 64 && parseFloat(cs.borderTopLeftRadius) >= 16) wrapped = t;
      for (const x of rs) {
        if (x.right > r.right + 2 || x.left < r.left - 2 || x.bottom > r.bottom + 2 || x.top < r.top - 2) { out.push(`contents outside the box: ${nm(el)} (${Math.round(r.width)}x${Math.round(r.height)})`); break; }
      }
    }
    if (wrapped) out.push(`text wraps inside a short control: ${nm(el)} (${Math.round(r.width)}x${Math.round(r.height)})`);
  }
  // 3. a segmented control's knob must sit exactly on the chosen tab
  for (const seg of document.querySelectorAll('.seg')) {
    if (!shown(seg)) continue;
    const kn = seg.querySelector('.kn');
    const on = seg.querySelector('button.on,button[aria-selected=true]');
    if (!kn || !on) continue;
    const k = kn.getBoundingClientRect(), b = on.getBoundingClientRect();
    if (Math.abs(k.left - b.left) > 2 || Math.abs(k.width - b.width) > 2) out.push(`knob off the tab: ${nm(seg)} knob ${Math.round(k.left)}+${Math.round(k.width)} tab ${Math.round(b.left)}+${Math.round(b.width)}`);
    const s = seg.getBoundingClientRect();
    if (seg.scrollWidth > seg.clientWidth + 2 && getComputedStyle(seg).overflowX === 'visible') out.push(`tabs wider than their track: ${nm(seg)}`);
    for (const t of seg.querySelectorAll('button')) { const r = t.getBoundingClientRect(); if (r.right > s.right + 1 && getComputedStyle(seg).overflowX === 'visible') { out.push(`tab outside its track: ${nm(t)}`); break; } }
  }
  // 4. words that only appear when a value is missing
  const tw = document.createTreeWalker((window.__scanRoot ?? document.querySelector('.mn') ?? document.body), NodeFilter.SHOW_TEXT);
  // The Languages page shows catalogue texts as written, and some start with a separator; Health lists errors as they came.
  for (let t = /\/(languages|health)$/.test(location.pathname) ? null : tw.nextNode(); t; t = tw.nextNode()) {
    const s = t.parentElement.textContent.trim();
    if (/\bundefined\b|\bNaN\b|\[object |\bnull\b/.test(s) || /^·\s/.test(s)) out.push(`a missing value shows as text: "${s.slice(0, 40)}" in ${nm(t.parentElement)}`);
  }
  return [...new Set(out)].slice(0, 30);
};

/** --scans cutoff */
export const cutoff = () => {
  const out = [];
  const name = (el) => `${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}`;
  for (const el of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || el.closest('svg') && el.tagName !== 'svg') continue;
    // a rolling number hides its digit strips on purpose (its readable copy is checked like any text), and a sign-in picture runs past its frame
    if (el.closest('.roll, .la')) continue;
    const txt = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    if (cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) out.push(`text cut: ${name(el)} "${txt}"`);
    else if ((cs.overflowX === 'hidden' || cs.overflowX === 'clip') && el.scrollWidth > el.clientWidth + 2 && el.children.length && cs.textOverflow !== 'ellipsis') out.push(`hides sideways: ${name(el)} ${el.scrollWidth}>${el.clientWidth} "${txt}"`);
    if ((cs.overflowY === 'hidden' || cs.overflowY === 'clip') && el.scrollHeight > el.clientHeight + 2 && r.height > 20) out.push(`hides below: ${name(el)} ${el.scrollHeight}>${el.clientHeight} "${txt}"`);
    if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 2 && r.height > 60) {
      const hiddenBar = cs.scrollbarWidth === 'none' || getComputedStyle(el, '::-webkit-scrollbar').display === 'none';
      if (hiddenBar) out.push(`scrolls with no bar: ${name(el)}`);
    }
    // An empty field's example must show whole; a typed value longer than its box scrolls inside it, as every input does.
    if (el.matches('input,textarea') && el.placeholder && !el.value && cs.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 1) out.push(`input text cut: ${name(el)} "${el.placeholder}"`);
  }
  return [...new Set(out)].slice(0, 25);
};

/** --scans scroll */
export const scroll = async () => {
  const out = [];
  const nm = (el) => `${el.tagName.toLowerCase()}.${String(el.className).trim().split(/\s+/).slice(0, 2).join('.')}`;
  const boxes = [...document.querySelectorAll('.mn *')].filter((e) => { const cs = getComputedStyle(e); return /auto|scroll/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 20 && e.clientHeight > 80; });
  for (const box of boxes) {
    const times = [];
    let last = performance.now();
    const steps = 40;
    for (let i = 1; i <= steps; i++) {
      box.scrollTop = ((box.scrollHeight - box.clientHeight) * i) / steps;
      await new Promise((r) => requestAnimationFrame(r));
      const now = performance.now(); times.push(now - last); last = now;
    }
    times.sort((x, y) => x - y);
    const p90 = times[Math.floor(times.length * 0.9)], worst = times[times.length - 1];
    if (p90 > 25 || worst > 60) out.push(`slow scroll in ${nm(box)}: p90 ${p90.toFixed(0)} ms, worst ${worst.toFixed(0)} ms`);
    const th = box.querySelector('.grd.th');
    if (th && th.offsetParent) {
      const b = box.getBoundingClientRect(), r = th.getBoundingClientRect();
      if (r.top < b.top - 1 || r.bottom > b.bottom + 1) out.push(`column titles scroll away in ${nm(box)}`);
    }
    box.scrollTop = 0;
  }
  return out;
};

/** --scans tight */
export const tight = () => {
  const out = [];
  const nm = (el) => `${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}`;
  const shown = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.height > 0 && r.width > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && cs.position !== 'absolute' && cs.position !== 'fixed'; };
  const boxed = (el) => {
    if (el.matches('table,.tbl,.fld,.inp,input,textarea,.sel,.ch')) return true;
    const cs = getComputedStyle(el);
    const bg = cs.backgroundColor;
    return (!!bg && !/rgba\(0, 0, 0, 0\)|transparent/.test(bg)) || (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none' && parseFloat(cs.borderTopLeftRadius) >= 8);
  };
  const texty = (el) => !boxed(el) && !el.querySelector('input,textarea,table,button,.fld,.inp') && (el.textContent ?? '').trim().length > 2 && /^(H[1-6]|P|SMALL|LABEL|SPAN|B|DIV)$/.test(el.tagName);
  const main = (window.__scanRoot ?? document.querySelector('.mn') ?? document.body);
  for (const p of [main, ...main.querySelectorAll('*')]) {
    const cs = getComputedStyle(p);
    const column = cs.display === 'block' || (cs.display.includes('flex') && cs.flexDirection.startsWith('column')) || cs.display.includes('grid');
    if (!column || p.closest('.popm,.sxp,.toast,.rw,button,a,.chip,label')) continue;
    const kids = [...p.children].filter(shown);
    for (let i = 1; i < kids.length; i++) {
      const a = kids[i - 1], b = kids[i];
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      // one below the other, overlapping sideways
      if (rb.top < ra.bottom - 2 || rb.left >= ra.right || rb.right <= ra.left) continue;
      const gap = Math.round(rb.top - ra.bottom);
      if (gap >= 6) continue;
      if ((texty(a) && boxed(b)) || (boxed(a) && texty(b))) out.push(`${gap}px between ${nm(a)} “${(a.textContent ?? '').trim().slice(0, 30)}” and ${nm(b)}`);
    }
  }
  return [...new Set(out)];
};

/** Rows that repeat (the same parts in each, one under the other) whose parts do not start on the same line across rows. */
export const align = () => {
  const out = [];
  const nm = (el) => `${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}`;
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).display !== 'none'; };
  const sig = (el) => [...el.children].filter(shown).map(nm).join('|');
  const main = (window.__scanRoot ?? document.querySelector('.mn') ?? document.body);
  for (const p of [main, ...main.querySelectorAll('*')]) {
    if (p.closest('.popm,.sxp,.toast,.tgrow,svg')) continue;
    const rows = [...p.children].filter((k) => shown(k) && getComputedStyle(k).display.includes('flex') && !getComputedStyle(k).flexDirection.startsWith('column') && getComputedStyle(k).flexWrap !== 'wrap-reverse');
    const groups = new Map();
    for (const r of rows) { const s = sig(r); if (s.split('|').length >= 2) groups.set(s, [...(groups.get(s) ?? []), r]); }
    for (const [s, g] of groups) {
      if (g.length < 2) continue;
      // Only rows stacked one under the other, the same width, and laid out on one line each.
      const w = Math.round(g[0].getBoundingClientRect().width);
      const x0 = Math.round(g[0].getBoundingClientRect().left);
      const same = g.filter((r) => Math.abs(r.getBoundingClientRect().width - w) < 2 && Math.abs(r.getBoundingClientRect().left - x0) < 2 && new Set([...r.children].filter(shown).map((c) => Math.round(c.getBoundingClientRect().top / 6))).size === 1);
      if (same.length < 2) continue;
      // A part lines up when its left edges, right edges or centres do (a value set to the end of a row lines up on the right).
      const boxes = same.map((r) => [...r.children].filter(shown).map((c) => c.getBoundingClientRect()));
      for (let i = 1; i < boxes[0].length; i++) {
        const sp = (f) => { const xs = boxes.map((b) => f(b[i])); return Math.max(...xs) - Math.min(...xs); };
        const spread = Math.min(sp((b) => b.left), sp((b) => b.right), sp((b) => b.left + b.width / 2));
        if (spread > 3) { out.push(`${nm(p)}: part ${i + 1} of ${same.length} rows (${s.split('|')[i]}) starts ${Math.round(spread)}px apart`); break; }
      }
    }
  }
  return [...new Set(out)];
};

/** A list that runs on: more than 25 rows straight down the page, not inside a box that scrolls and with no pages. */
export const long = () => {
  const out = [];
  const nm = (el) => `${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}`;
  const main = (window.__scanRoot ?? document.querySelector('.mn') ?? document.body);
  const scrolls = (el) => { for (let a = el; a && a !== main; a = a.parentElement) { const cs = getComputedStyle(a); if (/auto|scroll/.test(cs.overflowY) && a.scrollHeight > a.clientHeight + 4) return true; } return false; };
  for (const p of [main, ...main.querySelectorAll('*')]) {
    if (p.closest('.popm,.sxp,.toast,svg,select')) continue;
    const kids = [...p.children].filter((k) => k.getBoundingClientRect().height > 0);
    if (kids.length <= 25) continue;
    const byTag = new Map();
    for (const k of kids) byTag.set(nm(k), (byTag.get(nm(k)) ?? 0) + 1);
    const [tag, count] = [...byTag].sort((a, b) => b[1] - a[1])[0];
    if (count <= 25) continue;
    // rows one under the other (a wrapping grid of chips or tiles is a different thing)
    const tops = new Set(kids.map((k) => Math.round(k.getBoundingClientRect().top)));
    if (tops.size <= 25) continue;
    if (p.getBoundingClientRect().height < 900 || scrolls(p)) continue;
    out.push(`${count} × ${tag} in ${nm(p)}, ${Math.round(p.getBoundingClientRect().height)}px tall, no scroll or pages`);
  }
  return out;
};

/** A bare line that says a list is empty, outside the empty-state parts. */
export const empty = () => {
  const out = [];
  const main = (window.__scanRoot ?? document.querySelector('.mn') ?? document.body);
  const parts = '.es-host,.en,.es,[data-empty]';
  for (const el of main.querySelectorAll('p,div,small,span,td,li')) {
    if (el.children.length || el.closest(parts) || el.closest('.popm,.sxp,.toast,option,button,label')) continue;
    const t = (el.textContent ?? '').trim();
    if (t.length < 4 || t.length > 160) continue;
    if (/^(no|nothing|nobody|none|there (are|is) no|not any)\b/i.test(t) && el.getBoundingClientRect().height > 0) out.push(`“${t.slice(0, 70)}”`);
  }
  return [...new Set(out)];
};

/**
 * Always run, failing: every empty state that stands for a page, a tab or a card of its own (a scene, an EmptyCard) is one size,
 * at least `--es-min` tall, so an empty page never looks bigger or smaller than the next (the owner, 12 December 2026). Notes
 * inside a card (`.en`) and empty states inside a popup are smaller by design.
 */
export const emptysize = () => {
  const out = [];
  const nest = document.querySelector('.nest') ?? document.documentElement;
  const min = parseFloat(getComputedStyle(nest).getPropertyValue('--es-min'));
  const cards = [...document.querySelectorAll('.es-host, article.es')]
    .filter((e) => !e.closest('.mod, .drw, .sheet, dialog, [role=dialog], .popm') && !e.parentElement?.closest('.es-host'))
    .map((e) => (e.matches('.es-host') ? e.shadowRoot?.querySelector('.es') ?? e : e))
    .filter((e) => e.getBoundingClientRect().height > 0);
  // A page or tab whose only card holds nothing but a small note is an empty page drawn at a card's size: EmptyState or EmptyCard.
  const shown = [...document.querySelectorAll('.card, .cc, .es-host, article.es')].filter((e) => !e.closest('.mod, .drw, .sheet, dialog, [role=dialog], .popm') && !e.parentElement?.closest('.card, .cc, .es-host') && e.getBoundingClientRect().height > 0);
  const note = shown.length === 1 && shown[0].matches('.card') && shown[0].querySelectorAll('.en').length === 1 ? shown[0].querySelector('.en') : null;
  const rest = note ? [...shown[0].children].filter((e) => !e.matches('.ch')).map((e) => e.innerText).join('').replace(note.innerText, '').trim() : 'x';
  if (note && !rest) out.push(`“${note.querySelector('b')?.textContent}” is all this page has, in a small card: draw it as EmptyState or EmptyCard`);
  if (cards.length && !(min > 0)) return ['--es-min is not set: empty states have no shared size (packages/web-ui/src/empty.css)'];
  for (const e of cards) {
    const h = e.getBoundingClientRect().height;
    const title = (e.querySelector('h2, h3') ?? e.querySelector('b'))?.textContent?.trim().slice(0, 50) ?? '';
    if (h < min - 1) out.push(`“${title}” is ${Math.round(h)}px tall, under the ${min}px every empty page and tab has`);
  }
  return out;
};

/**
 * --scans tips (always run, failing): hovers the page's tooltip targets and checks each bubble sits on what it is about: its middle
 * within the element's visible width (a chart column's bar, number and day, not its empty cell), or beside it for a side tip,
 * and inside the window. A tip that landed over the next column read as that column's.
 */
export const tips = async () => {
  const out = [];
  const main = document.querySelector('.mn') ?? document.body;
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(el).visibility !== 'hidden'; };
  // As the tooltip measures it: the element's content, words included, within its own box.
  const ink = (el) => {
    const own = el.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(el);
    const c = range.getBoundingClientRect();
    if (c.width < 1 || c.height < 1) return own;
    return { left: Math.max(own.left, c.left), right: Math.min(own.right, c.right) };
  };
  const els = [...main.querySelectorAll('[data-tip]')].filter((e) => seen(e) && e.dataset.tip !== e.textContent?.trim()).slice(0, 30);
  for (const el of els) {
    // The last tip closes first, so a bubble is never blamed on the next element.
    document.body.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    // Brought into view first, as a person scrolls a wide table or the page to what they point at.
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    await frame();
    // ...and until it has stopped moving: a scroller still gliding put the tip where the element had been a frame ago.
    for (let i = 0, last = ''; i < 30; i++) { const q = el.getBoundingClientRect(), now = `${Math.round(q.left)},${Math.round(q.top)}`; if (now === last) break; last = now; await frame(); }
    // Pointed at until its own tip shows: a tooltip ignores the pointer for a moment after a scroll, and on a busy machine it
    // draws a frame or two late, so one try measured nothing (skipped) or the last element's tip.
    const first = String(el.dataset.tip).split('\n')[0].trim();
    let tip = null;
    for (let i = 0; i < 40 && !tip; i++) {
      el.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
      await frame();
      tip = [...document.querySelectorAll('.tipx')].find((t) => t.textContent?.includes(first)) ?? null;
    }
    if (!tip) { out.push(`tip never showed: ${el.tagName.toLowerCase()} “${first.slice(0, 40)}”`); continue; }
    // Its fit to the window is a second pass, and it scales in: measured once it has stopped moving.
    for (let i = 0, last = ''; i < 30; i++) { const q = tip.getBoundingClientRect(), now = `${Math.round(q.left)},${Math.round(q.top)},${Math.round(q.width)}`; if (now === last) break; last = now; await frame(); }
    let t = tip.getBoundingClientRect();
    let k = ink(el);
    const side = el.dataset.tipSide === 'right';
    let mid = (t.left + t.right) / 2;
    // A tip that looks off its element is asked for once more from rest: a scroller that settled after the first one drew it
    // left the tip where the element had been.
    if (!side && (mid < k.left - 2 || mid > k.right + 2)) {
      document.body.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
      for (let i = 0; i < 6; i++) await frame();
      el.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
      for (let i = 0, last = ''; i < 30; i++) { const q = tip.getBoundingClientRect(), now = `${Math.round(q.left)},${Math.round(q.top)},${Math.round(q.width)}`; if (now === last && i > 3) break; last = now; await frame(); }
      tip = [...document.querySelectorAll('.tipx')].find((x) => x.textContent?.includes(first)) ?? tip;
      t = tip.getBoundingClientRect(); k = ink(el); mid = (t.left + t.right) / 2;
    }
    const name = `${el.tagName.toLowerCase()} “${String(el.dataset.tip).split('\n')[0].slice(0, 40)}”`;
    // A tip the window's edge pushed in (Tip keeps 8px clear; the tip is still scaling in when measured, so a share of its width more) sits off-centre on purpose; a pixel spare for sub-pixel layout.
    if (!side && (mid < k.left - 2 || mid > k.right + 2) && t.left > 8 + t.width * 0.06 && t.right < innerWidth - 8 - t.width * 0.06) out.push(`tip off its element: ${name} centred at ${Math.round(mid)}, element ${Math.round(k.left)}–${Math.round(k.right)}`);
    if (side && Math.abs(t.left - k.right) > 24) out.push(`side tip away from its element: ${name}`);
    if (t.left < 0 || t.right > innerWidth || t.top < 0 || t.bottom > innerHeight) out.push(`tip outside the window: ${name}`);
  }
  document.body.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
  scrollTo(0, 0);
  return out;
};

/**
 * Fields side by side (always run, failing): the boxes of fields that share a row start and end on one line, and a button
 * beside them lines up with them. A label that wraps to two lines, or a field with no label beside one with a label, pushed
 * one box lower than its neighbour (seen in dialogs and on settings pages). A label starts where its box starts. And a pair takes
 * the room its fields take (an empty line kept for a message set the next row 6px further off than after a single field).
 * An empty field's hint shows whole: an example cut off mid-word explains nothing. A popup's title keeps off its first field.
 * A note among the fields (.help) is one size whatever its tag, and keeps the gap its stack gives every part of it.
 */
export const fields = () => {
  const out = [];
  const root = window.__scanRoot ?? document.querySelector('.mn') ?? document.body;
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  const box = (f) => [...f.querySelectorAll('.inp, .sel, [role="combobox"], .seg, input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select, textarea')].find(shown);
  const name = (f) => `“${(f.querySelector('label')?.textContent ?? f.textContent ?? '').trim().slice(0, 28)}”`;
  const seen = new Set();
  // A control beside a field: a button, a tick, or a row number, also inside a group of its own (a span of buttons).
  const CONTROL = 'button.btn, button.cb, [role="checkbox"], .rn';
  for (const f of root.querySelectorAll('.fld')) {
    // A label over its box never starts right of the box (a stacked row on a phone once pushed it to the right edge); a box
    // indented under its label (a list of rows) is fine.
    const lab = [...f.children].find((x) => x.tagName === 'LABEL' && shown(x)), b0 = box(f);
    if (lab && b0 && !lab.contains(b0) && getComputedStyle(f).direction !== 'rtl') {
      const rg = document.createRange(); rg.selectNodeContents(lab);
      const t = rg.getBoundingClientRect(), q = b0.getBoundingClientRect();
      if (t.width && t.bottom <= q.top + 2 && t.left - q.left > 2) out.push(`label ${name(f)} starts ${Math.round(t.left - q.left)}px off its box`);
    }
    // A field in a wrapper of its own (a div that only sizes it) is lined up with the wrapper's neighbours.
    let unit = f;
    while (unit.parentElement && unit.parentElement !== root && [...unit.parentElement.children].filter(shown).length === 1) unit = unit.parentElement;
    const p = unit.parentElement;
    if (!p || seen.has(p) || p.closest('.popm,.toast')) continue;
    seen.add(p);
    const kids = [...p.children].filter(shown).flatMap((k) => {
      const fld = k.matches('.fld') ? k : k.querySelectorAll('.fld').length === 1 && [...k.querySelectorAll('*')].every((x) => !x.matches(CONTROL) || x.closest('.fld')) ? k.querySelector('.fld') : null;
      // (a tick that is a field of its own has no box: it stands level with its neighbour's)
      if (fld) return [box(fld) ? fld : fld.querySelector('[role="checkbox"]') ?? fld];
      if (k.querySelector('.fld')) return [];
      // (a table row's own buttons are never beside a field: a search field with no Scan button beside it climbed to the page and read them)
      return k.matches(CONTROL) ? [k] : [...k.querySelectorAll(CONTROL)].filter((x) => shown(x) && !x.parentElement.closest(CONTROL) && !x.closest('.rw,.grd,.trow,tr'));
    });
    if (kids.filter((k) => k.matches('.fld')).length < 1 || kids.length < 2) continue;
    // Rows: things whose boxes overlap from top to bottom and sit apart from left to right.
    const rows = [];
    for (const k of kids) {
      const r = k.getBoundingClientRect();
      const row = rows.find((g) => g.some((o) => { const q = o.getBoundingClientRect(); return r.top < q.bottom - 4 && q.top < r.bottom - 4 && Math.abs(r.left - q.left) > 8; }));
      if (row) row.push(k); else rows.push([k]);
    }
    for (const row of rows) {
      if (row.length < 2) continue;
      const parts = row.map((k) => ({ k, b: k.matches('.fld') ? box(k) : k })).filter((x) => x.b);
      const singles = parts.filter((x) => x.b.tagName !== 'TEXTAREA' && !x.b.querySelector?.('textarea'));
      const spread = (xs) => Math.max(...xs) - Math.min(...xs);
      const fieldsOnly = parts.filter((x) => x.k.matches('.fld'));
      const boxes = singles.filter((x) => x.k.matches('.fld'));
      const mid = (el) => { const r = el.getBoundingClientRect(); return (r.top + r.bottom) / 2; };
      // A control is level with the field's box (its middle on the box's middle), whatever its own height: a 34px button or a
      // tick beside a 42px box, not with the label and box together.
      const off = boxes.length ? singles.filter((x) => !x.k.matches('.fld') && Math.abs(mid(x.b) - mid(boxes[0].b)) > 3) : [];
      if (fieldsOnly.length >= 2 && spread(fieldsOnly.map((x) => x.b.getBoundingClientRect().top)) > 2) {
        out.push(`fields side by side start ${Math.round(spread(fieldsOnly.map((x) => x.b.getBoundingClientRect().top)))}px apart: ${fieldsOnly.map((x) => name(x.k)).join(' | ')}`);
      } else if (boxes.length >= 2 && spread(boxes.map((x) => x.b.getBoundingClientRect().bottom)) > 2) {
        out.push(`fields side by side end ${Math.round(spread(boxes.map((x) => x.b.getBoundingClientRect().bottom)))}px apart: ${boxes.map((x) => name(x.k)).join(' | ')}`);
      } else if (off.length) {
        out.push(`${off.map((x) => `“${(x.k.getAttribute('aria-label') ?? (x.k.closest('label')?.textContent || x.k.textContent) ?? '').trim().slice(0, 24)}”`).join(', ')} beside ${name(boxes[0].k)} ${off.length === 1 ? 'is' : 'are'} not level with its box (${Math.round(Math.max(...off.map((x) => Math.abs(mid(x.b) - mid(boxes[0].b)))))}px)`);
      }
    }
  }
  for (const h of root.querySelectorAll('.dlg>h3')) {
    const f = h.parentElement.querySelector('.fld'), gap = f && shown(f) ? f.getBoundingClientRect().top - h.getBoundingClientRect().bottom : 99;
    if (gap < 12) out.push(`the title “${h.textContent.trim().slice(0, 28)}” stands ${Math.round(gap)}px over its first field`);
  }
  const pen = document.createElement('canvas').getContext('2d');
  for (const el of root.querySelectorAll('input[placeholder]')) {
    // A translation's hint repeats the school's own words, which stand whole in their own field above it.
    if (el.value || !shown(el) || [...root.querySelectorAll('input,textarea')].some((x) => x.value === el.placeholder)) continue;
    // The hint's own box: a search field's clear button takes its room from it, seen or not.
    const cs = getComputedStyle(el, '::placeholder');
    pen.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; pen.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
    const over = pen.measureText(el.placeholder).width - parseFloat(cs.width);
    if (over > 0.5) out.push(`the hint “${el.placeholder}” is cut: ${Math.ceil(over)}px more than its field`);
  }
  for (const two of root.querySelectorAll('.two')) {
    const parts = [...two.querySelectorAll('.fld>*')].filter(shown).map((x) => x.getBoundingClientRect());
    if (!shown(two) || !parts.length || [...two.children].some((k) => shown(k) && !k.querySelector('.fld') && !k.matches('.fld'))) continue;
    // The room to the next line that a negative margin takes back is none of its own.
    const r = two.getBoundingClientRect(), over = Math.min(...parts.map((q) => q.top)) - r.top, under = r.bottom + Math.min(0, parseFloat(getComputedStyle(two).marginBottom)) - Math.max(...parts.map((q) => q.bottom));
    for (const [gap, side] of [[over, 'above'], [under, 'under']]) if (gap > 2) out.push(`an empty line of ${Math.round(gap)}px ${side} the fields ${name(two)}`);
    // And its lines stand evenly: what starts below everything before it starts a line.
    const lines = [];
    for (const q of parts.sort((a, b) => a.top - b.top)) { const at = lines.at(-1); if (at && q.top < at.end + 12) at.end = Math.max(at.end, q.bottom); else lines.push({ top: q.top, end: q.bottom }); }
    const between = lines.slice(1).map((l, i) => l.top - lines[i].end);
    if (between.length > 1 && Math.max(...between) - Math.min(...between) > 2) out.push(`the lines of fields ${name(two)} stand ${between.map((x) => Math.round(x)).join(', ')}px apart`);
  }
  for (const n of root.querySelectorAll('.help')) {
    if (!shown(n)) continue;
    const s = getComputedStyle(n), says = `note “${n.textContent.trim().slice(0, 28)}”`;
    if (n.closest('.dlg') && parseFloat(s.fontSize) > 13) out.push(`${says} is ${s.fontSize}, not a note's 13px`);
    const up = n.previousElementSibling, gap = up && shown(up) ? n.getBoundingClientRect().top - up.getBoundingClientRect().bottom : 0;
    if (n.parentElement.matches('.stack') && up && s.marginTop === '0px') out.push(`${says} stands right under what is above it`);
    // (a hint further from its own field than its fields are from one another reads as the next one's)
    if (n.parentElement.matches('.fld') && gap > 12) out.push(`${says} stands ${Math.round(gap)}px under its field`);
  }
  return [...new Set(out)];
};

/**
 * Corners: something inside a card that paints (a list, a table, a banner) and reaches one of the card's rounded corners
 * without rounding there too, so a square of it covers the card's curve, border and shadow. A part inside a rounded ancestor
 * that clips (overflow) is covered by that ancestor.
 */
export const corners = () => {
  const out = [];
  const root = window.__scanRoot ?? document.querySelector('.mn') ?? document.body;
  const paints = (s) => { const m = s.backgroundColor.match(/[\d.]+/g); return (m && (m.length < 4 || Number(m[3]) > 0)) || s.backgroundImage !== 'none'; };
  const px = (v) => parseFloat(v) || 0;
  for (const card of root.querySelectorAll('.card')) {
    const cs = getComputedStyle(card);
    if (cs.overflow !== 'visible') continue;
    const c = card.getBoundingClientRect();
    if (!c.width || !c.height) continue;
    const corner = { tl: px(cs.borderTopLeftRadius), tr: px(cs.borderTopRightRadius), bl: px(cs.borderBottomLeftRadius), br: px(cs.borderBottomRightRadius) };
    for (const el of card.querySelectorAll('*')) {
      const s = getComputedStyle(el);
      if (!paints(s) || s.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      // The radius that shapes this corner: its own, or a clipping ancestor's below the card.
      const shape = (key) => {
        for (let a = el; a && a !== card; a = a.parentElement) {
          const as = getComputedStyle(a);
          if (a === el || as.overflow !== 'visible') { const v = px(as[key]); if (v) return v; }
        }
        return 0;
      };
      const at = (edgeX, edgeY) => Math.abs(edgeX) <= 2 && Math.abs(edgeY) <= 2;
      const checks = [
        ['top left', at(r.left - c.left, r.top - c.top), corner.tl, 'borderTopLeftRadius'],
        ['top right', at(c.right - r.right, r.top - c.top), corner.tr, 'borderTopRightRadius'],
        ['bottom left', at(r.left - c.left, c.bottom - r.bottom), corner.bl, 'borderBottomLeftRadius'],
        ['bottom right', at(c.right - r.right, c.bottom - r.bottom), corner.br, 'borderBottomRightRadius'],
      ];
      for (const [where, touches, want, key] of checks) {
        if (touches && want > 4 && shape(key) < want - 4) {
          out.push(`${(card.querySelector('h2,h3')?.textContent ?? 'a card').trim().slice(0, 30)}: ${el.className || el.tagName.toLowerCase()} squares its ${where} corner`);
          break;
        }
      }
    }
  }
  return [...new Set(out)];
};

/**
 * Long data: an email address or a web link is as long as whoever typed it, and the test school's may be short. Every one shown
 * in a card is stretched to a long one for a moment; text that then runs out of its card (which clips it) fails. So is the label of
 * every row with a button at its end (a backup, by whom): the button stays in the card however long the label is. And a list that
 * scrolls is given less room than it needs: its rows keep their height (a column that flexes pressed them onto one another).
 */
export const longdata = () => {
  const out = [];
  const main = window.__scanRoot ?? document.querySelector('.mn') ?? document.body;
  const DATA = /[^\s@]+@[^\s@]+\.[^\s@]+|https?:\/\/\S+/;
  const LONG = 'venkataraghavan.subramaniam.2011batch@students.greenfieldinternational.school.example';
  const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
  const hits = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement, card = el?.closest('.card');
    if (!card || !DATA.test(n.nodeValue) || el.closest('.popm,.toast,textarea,option,svg') || !el.getClientRects().length) continue;
    let scrolls = false;
    for (let a = el; a && a !== card; a = a.parentElement) if (/auto|scroll/.test(getComputedStyle(a).overflowX)) scrolls = true;
    if (!scrolls) hits.push({ n, el, card, was: n.nodeValue });
  }
  for (const h of hits) h.n.nodeValue = h.was.replace(DATA, LONG);
  for (const h of hits) {
    const range = document.createRange(); range.selectNodeContents(h.n);
    const t = range.getBoundingClientRect(), c = h.card.getBoundingClientRect();
    const over = Math.max(t.right - c.right, c.left - t.left);
    if (over > 1) out.push(`${h.el.tagName.toLowerCase()} “${h.was.trim().slice(0, 40)}” runs ${Math.round(over)}px out of its card when the address is long`);
  }
  for (const h of hits) h.n.nodeValue = h.was;
  for (const row of main.querySelectorAll('.card .kv')) {
    const label = row.firstElementChild, btns = [...row.querySelectorAll(':scope>:not(:first-child) .btn')], n = label && document.createTreeWalker(label, NodeFilter.SHOW_TEXT).nextNode();
    if (!n || !btns.length || !row.getClientRects().length) continue;
    const was = n.nodeValue, right = row.closest('.card').getBoundingClientRect().right;
    n.nodeValue = `${was} · by Venkataraghavan Subramaniam, on the evening of the annual day`;
    const over = Math.max(...btns.map((b) => b.getBoundingClientRect().right)) - right;
    n.nodeValue = was;
    if (over > 1) out.push(`button “${btns.at(-1).textContent.trim().slice(0, 40)}” runs ${Math.round(over)}px out of its card when the row's label is long`);
  }
  for (const list of main.querySelectorAll('.lscroll')) {
    const cs = getComputedStyle(list), was = list.style.cssText;
    if (!cs.display.endsWith('flex') || cs.flexDirection !== 'column' || !list.getClientRects().length) continue;
    const tall = (room) => { list.style.cssText = `${was};flex:none!important;min-height:0!important;max-height:none!important;height:${room}!important`; return [...list.children].map((r) => r.getBoundingClientRect().height); };
    const all = tall('auto'), few = tall('40px');
    list.style.cssText = was;
    const at = all.findIndex((h, i) => few[i] < h - 1);
    if (at >= 0) out.push(`row “${list.children[at].textContent.trim().slice(0, 30)}” is squeezed from ${Math.round(all[at])}px to ${Math.round(few[at])}px when its list has more than fits`);
  }
  return out.slice(0, 6);
};

/**
 * Lines: the small layout faults the owner kept finding one page at a time. A column title set apart from its values; two
 * pieces of text touching ("Varun KumarDriver"); wrapped lines of chips with no room between them; a part floating in the
 * middle of a row with space on both sides; an action pushed below the list it belongs to; a box wider than the one control
 * in it, leaving a hole between filters.
 */
export const lines = () => {
  const out = [];
  const root = window.__scanRoot ?? document.querySelector('.mn') ?? document.body;
  const nm = (el) => `${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}`;
  const txt = (el) => (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30);
  const seen = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && !el.closest('[aria-hidden="true"],.roll,svg'); };
  const textBox = (el) => { const g = document.createRange(); g.selectNodeContents(el); const rs = [...g.getClientRects()].filter((r) => r.width > 0); if (!rs.length) return null; return { left: Math.min(...rs.map((r) => r.left)), right: Math.max(...rs.map((r) => r.right)) }; };
  const paints = (el) => { const s = getComputedStyle(el); const m = s.backgroundColor.match(/[\d.]+/g); return (m && (m.length < 4 || Number(m[3]) > 0)) || (parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== 'none'); };
  // 1. column titles: each lines up with its column's values (left over left, right over right)
  const heads = [...root.querySelectorAll('.th')].map((h) => [h, [...(h.parentElement?.children ?? [])].filter((r) => r !== h && r.classList.contains('rw') && r.children.length === h.children.length).slice(0, 6)]);
  for (const t of root.querySelectorAll('table')) { const h = t.querySelector('thead tr'); if (h) heads.push([h, [...t.querySelectorAll('tbody tr')].filter((r) => r.children.length === h.children.length).slice(0, 6)]); }
  // What a cell shows: a chip or a button by its box, plain text by its letters.
  const shows = (c) => { if (paints(c) && c.getBoundingClientRect().width) { const r = c.getBoundingClientRect(); return { left: r.left, right: r.right }; } return textBox(c); };
  for (const [h, rows] of heads) {
    if (rows.length < 2 || !seen(h)) continue;
    [...h.children].forEach((hc, j) => {
      const hb = shows(hc); if (!hb || !txt(hc)) return;
      const vs = rows.map((r) => r.children[j] && txt(r.children[j]) ? shows(r.children[j]) : null).filter(Boolean);
      if (vs.length < 2) return;
      const spread = (k) => Math.max(...vs.map((v) => v[k])) - Math.min(...vs.map((v) => v[k]));
      // the edge the values share is the one their column title should share
      const sides = [spread('left') <= 2 && ['start', hb.left - vs[0].left], spread('right') <= 2 && ['end', vs[0].right - hb.right]].filter(Boolean);
      if (!sides.length) return;
      // values all as wide as each other line up on both edges: the title may sit on either
      const [side, off] = sides.sort((a, b) => Math.abs(a[1]) - Math.abs(b[1]))[0];
      if (Math.abs(off) > 3) out.push(`column title “${txt(hc)}” is ${Math.round(off)}px off its values' ${side} in ${nm(h)}`);
    });
  }
  // 1b. a person shown by their email in a column that is not about email (Classes listed every class teacher's address):
  // the page knows the name, and a list of addresses reads as data, not people
  const mail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/, whole = (el) => (el?.textContent || '').trim();
  for (const h of [...root.querySelectorAll('.th'), ...root.querySelectorAll('thead tr')]) {
    if (!seen(h)) continue;
    const rows = [...(h.closest('table')?.querySelectorAll('tbody tr') ?? h.parentElement?.querySelectorAll(':scope > .rw, :scope > * > .rw') ?? [])].filter((r) => r.children.length === h.children.length);
    [...h.children].forEach((hc, j) => {
      if (!txt(hc) || /mail|login|user ?name|sign/i.test(txt(hc))) return;
      const hit = rows.find((r) => mail.test(whole(r.children[j])));
      if (hit) out.push(`column “${txt(hc)}” shows an email (${whole(hit.children[j])}) where a name belongs in ${nm(h)}`);
    });
  }
  // 2. text touching text: the last letter of one piece and the first of the next on one line with no space between
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let prev = null;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || !n.nodeValue.trim() || !seen(el) || el.closest('input,textarea,select,option,code,pre,.popm,.toast')) { if (n.nodeValue.trim()) prev = null; continue; }
    const s = n.nodeValue, i0 = s.search(/\S/);
    if (prev && prev.el !== el && !(/\d/.test(prev.ch) && /\d/.test(s[i0])) && /[\p{L}\p{N})]/u.test(prev.ch) && /[\p{L}\p{N}(₹$€£]/u.test(s[i0]) && !/\s/.test(prev.tail) && !/^\s/.test(s)) {
      const a = document.createRange(); a.setStart(prev.n, prev.i); a.setEnd(prev.n, prev.i + 1);
      const b = document.createRange(); b.setStart(n, i0); b.setEnd(n, i0 + 1);
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      const sameLine = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top) > Math.min(ra.height, rb.height) / 2;
      const gap = getComputedStyle(el).direction === 'rtl' ? ra.left - rb.right : rb.left - ra.right;
      if (sameLine && gap < 2.5 && gap > -2) out.push(`text touches text: “${prev.n.nodeValue.trim().slice(-20)}” and “${s.trim().slice(0, 20)}” (${nm(el)})`);
    }
    const last = s.trimEnd().length - 1;
    prev = { el, n, i: last, ch: s[last], tail: s.slice(last + 1) };
  }
  for (const el of root.querySelectorAll('*')) {
    if (!seen(el)) continue;
    const cs = getComputedStyle(el);
    // every box takes room in the row, a decorative one too (a legend's swatches)
    const kids = [...el.children].filter((k) => { const r = k.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(k).visibility !== 'hidden' && getComputedStyle(k).position !== 'absolute'; });
    if (cs.display.includes('flex') && cs.flexDirection.startsWith('row') && kids.length > 1) {
      const lines = [];
      for (const k of kids) { const r = k.getBoundingClientRect(); const l = lines.find((x) => r.top < x.bottom - 2 && r.bottom > x.top + 2); if (l) { l.top = Math.min(l.top, r.top); l.bottom = Math.max(l.bottom, r.bottom); l.kids.push(k); } else lines.push({ top: r.top, bottom: r.bottom, kids: [k] }); }
      lines.sort((a, b) => a.top - b.top);
      // 3. wrapped lines of chips or buttons need room between them
      if (cs.flexWrap === 'wrap' && lines.length > 1 && kids.some(paints)) for (let i = 1; i < lines.length; i++) { const g = lines[i].top - lines[i - 1].bottom; if (g < 4) { out.push(`wrapped lines ${Math.round(g)}px apart in ${nm(el)} “${txt(el)}”`); break; } }
      // 4. a part floating mid-row: wide empty space on both sides of it, inside one line
      for (const l of lines) {
        if (l.kids.length < 3) continue;
        l.kids.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
        for (let i = 1; i < l.kids.length - 1; i++) {
          const k = l.kids[i]; if (k.classList.contains('grow') || !txt(k)) continue;
          const r = k.getBoundingClientRect(), before = r.left - l.kids[i - 1].getBoundingClientRect().right, after = l.kids[i + 1].getBoundingClientRect().left - r.right;
          if (before > 48 && after > 48) out.push(`${nm(k)} “${txt(k)}” floats mid-row (${Math.round(before)}px | ${Math.round(after)}px) in ${nm(el)}`);
        }
      }
      // 5. an action that wrapped below the list of chips it ends
      // (on a phone a row of filters goes under its tabs by design; on a wide screen an action that wraps has lost its place)
      const last = kids[kids.length - 1];
      if (innerWidth >= 1000 && lines.length > 1 && (kids.filter((k) => k.classList.contains('chip')).length >= 2 || kids.some((k) => k.matches('.seg') || k.querySelector('.seg'))) && last.matches('button:not(.chip),.btn,.sel,[role="combobox"]') && !lines[0].kids.includes(last))
        out.push(`action ${nm(last)} “${txt(last)}” wrapped below its list in ${nm(el)}`);
    }
    // 6. a box set wider than the one control in it leaves a hole beside it
    // (boxes of one width stacked in a column line up what follows them, and are meant)
    const column = () => [...root.querySelectorAll('[style*="width"]')].filter((o) => o !== el && o.style.width === el.style.width && Math.abs(o.getBoundingClientRect().left - el.getBoundingClientRect().left) < 2).length > 0;
    if (el.style.width.endsWith('px') && kids.length === 1 && getComputedStyle(el.parentElement).display.includes('flex') && !column()) {
      const w = el.getBoundingClientRect().width, cw = kids[0].getBoundingClientRect().width;
      if (w - cw > 16) out.push(`${nm(el)} is ${Math.round(w - cw)}px wider than the ${nm(kids[0])} in it`);
    }
  }
  return [...new Set(out)].slice(0, 30);
};

/**
 * Ux: what the December 2026 review found by eye, now found by the build. A native file input showing beside our button; text
 * set one letter to a line; a control with no name for a screen reader; a control with a hit area under 24px (WCAG 2.5.8; ours
 * are 42px, and a switch or tick grows its area with padding, never its glyph); a page with no heading.
 */
export const ux = async () => {
  const out = [];
  const scoped = window.__scanRoot;
  const root = scoped ?? document.body;
  const nm = (el) => `${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}`;
  const txt = (el) => (el.textContent || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 24);
  const seen = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !el.closest('[aria-hidden="true"],[inert],svg'); };
  // 1. native widgets
  for (const el of root.querySelectorAll('input[type=file]')) if (seen(el)) out.push(`native file input shows (${nm(el.parentElement)}): the page's own button opens it; keep the input hidden`);
  // 2. one letter to a line
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement, s = n.nodeValue.trim();
    if (!el || s.length < 5 || !/\p{L}{3}/u.test(s) || !seen(el) || el.closest('.roll,.dg,textarea,input,select,option,script,style')) continue;
    const g = document.createRange(); g.selectNodeContents(n);
    const rs = [...g.getClientRects()].filter((r) => r.width > 0);
    if (!rs.length) continue;
    const lines = new Set(rs.map((r) => Math.round(r.top / 4))).size;
    if (lines >= 4 && s.replace(/\s/g, '').length / lines <= 2.5) out.push(`text set one letter to a line: “${s.slice(0, 24)}” (${lines} lines, ${nm(el)})`);
  }
  // 2b. a column of words squeezed beside a button or badge: a block of 60+ characters under 130px wide that runs to 6 lines
  for (const el of root.querySelectorAll('div,li,p,section')) {
    if (el.closest('.roll,.dg,table,textarea,[data-even-scroll]') || !seen(el) || (el.textContent || '').trim().length < 60) continue;
    const r = el.getBoundingClientRect(), lh = parseFloat(getComputedStyle(el).lineHeight) || 16;
    if (r.width >= 40 && r.width < 130 && r.height / lh >= 6) out.push(`text squeezed into a column ${Math.round(r.width)}px wide (${Math.round(r.height / lh)} lines): ${nm(el)} “${txt(el)}”`);
  }
  // 2c. a word broken in the middle ("Environme/ntal", "Kausha/l"): its column is too narrow for it, so widen the column, the
  // table's min-width or the cell; an email, address or id may break anywhere (it has no other place to)
  const w2 = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w2.nextNode(); n; n = w2.nextNode()) {
    const el = n.parentElement;
    if (!el || n.nodeValue.trim().length < 6 || !seen(el) || el.closest('.roll,.dg,textarea,input,select,option,script,style,code,pre')) continue;
    const s = n.nodeValue; const re = /\p{L}{6,}/gu; let m;
    while ((m = re.exec(s))) {
      if (/[@./:_\d-]/.test(s[m.index - 1] ?? ' ') || /[@./:_\d-]/.test(s[m.index + m[0].length] ?? ' ')) continue;
      const g = document.createRange(); g.setStart(n, m.index); g.setEnd(n, m.index + m[0].length);
      const rs = [...g.getClientRects()].filter((q) => q.width > 0);
      if (rs.length > 1 && new Set(rs.map((q) => Math.round(q.top / 6))).size > 1) { out.push(`word broken mid-word: “${m[0]}” (${nm(el)} ${Math.round(el.getBoundingClientRect().width)}px wide): give its column room`); break; }
    }
  }
  // 3 and 4. controls: a name, and a hit area
  const CONTROLS = 'button,a[href],input:not([type=hidden]),select,textarea,[role=button],[role=switch],[role=checkbox],[role=tab],[role=menuitem]';
  for (const el of root.querySelectorAll(CONTROLS)) {
    if (!seen(el) || el.disabled && el.tagName === 'BUTTON' && false) continue;
    const named = (el.getAttribute('aria-label') || '').trim() || (el.getAttribute('aria-labelledby') || '') || (el.getAttribute('title') || '').trim() || (el.textContent || '').trim() || (el.labels?.length && [...el.labels].some((l) => (l.textContent || '').trim())) || (el.placeholder || '').trim() || (el.type === 'file') || el.querySelector('img[alt]:not([alt=""]),svg title');
    if (!named) out.push(`control with no name: ${nm(el)}`);
    // text links inside a sentence are exempt (WCAG's inline exception); so is a native input whose label is its hit area
    if (el.tagName === 'A' && el.closest('p,li,.help,.note,.sub') && getComputedStyle(el).display === 'inline') continue;
    // a text box, select or area is the 42px box its part draws around it
    if (el.type === 'file' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(checkbox|radio|range|button|submit)$/.test(el.type))) continue;
    // elementFromPoint sees only the window: bring a control below the fold into it
    const owns = (p) => { const t = document.elementFromPoint(p[0], p[1]); return !!t && (t === el || el.contains(t) || (el.labels && [...el.labels].some((l) => l.contains(t)))); };
    // ...and a control inside a card that scrolls (a long settings list) is out of sight until its own scroller brings it up
    { const q = el.getBoundingClientRect(); if (q.bottom > innerHeight - 120 || q.top < 100 || !owns([q.left + q.width / 2, q.top + q.height / 2])) el.scrollIntoView({ block: 'center', inline: 'nearest' }); }
    const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const reach = (dx, dy) => { let d = 0; while (d < 30 && cx + dx * (r.width / 2 + d + 1) >= 0 && cy + dy * (r.height / 2 + d + 1) >= 0 && owns([cx + dx * (r.width / 2 + d + 1), cy + dy * (r.height / 2 + d + 1)])) d += 2; return d; };
    // a tick inside its label: pressing the label's words presses it, so the label's box is its hit area too
    const lab = el.closest('label')?.getBoundingClientRect();
    const w = Math.max(r.width + reach(-1, 0) + reach(1, 0), lab?.width ?? 0), h = Math.max(r.height + reach(0, -1) + reach(0, 1), lab?.height ?? 0);
    if (w < 24 || h < 24) out.push(`hit area ${Math.round(w)}×${Math.round(h)}px (under 24): ${nm(el)} “${txt(el)}” in ${nm(el.parentElement)}`);
  }
  if (!scoped) scrollTo(0, 0);
  // 5. a heading: a page names itself (not checked inside a popup)
  // (A busy machine can still be drawing the page: wait up to 3 s for it before calling it missing.)
  const head = () => [...document.querySelectorAll('h1,[role=heading][aria-level="1"]')].some(seen);
  for (let i = 0; i < 180 && !scoped && !head(); i++) await new Promise((r) => requestAnimationFrame(r));
  if (!scoped && !head()) out.push('the page has no visible heading (h1)');
  return [...new Set(out)].slice(0, 20);
};

/**
 * Level: every control on a page or popup, labelled field or not (filters in a card's head, a date beside a Save button, a
 * select in a list row). Two controls next to each other sit on one line, and boxes of one kind of job (fields, selects,
 * date boxes, buttons with words) are one height: the owner kept finding rows the `fields` scan, which reads labelled fields,
 * never saw.
 */
export const level = () => {
  const out = [];
  const root = window.__scanRoot ?? document.querySelector('.mn') ?? document.body;
  const CTL = '.inp, .srch, .sx, .hws, .seg, .btn, .fp, .sw, .swr, .cb, .mini, .cpk-btn, input:not([type=hidden]):not([type=file]), textarea, select';
  const ctl = [...root.querySelectorAll(CTL)].filter((el) => {
    if (el.parentElement?.closest(CTL) || el.closest('.sxp, .pvr, .toast, .tipx, [aria-hidden=true], .orb')) return false;
    const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    // A row scrolled out of its list is not beside what stands under the list.
    const list = el.closest('.lscroll')?.getBoundingClientRect();
    if (list && (r.bottom > list.bottom + 1 || r.top < list.top - 1)) return false;
    return r.width > 4 && r.height > 4 && s.visibility !== 'hidden' && s.opacity !== '0' && s.position !== 'absolute' && s.position !== 'fixed';
  }).map((el) => ({ el, r: el.getBoundingClientRect(), area: el.matches('textarea') || !!el.querySelector('textarea') }));
  const said = (c) => `“${(c.el.getAttribute('aria-label') || c.el.querySelector('[aria-label]')?.getAttribute('aria-label') || c.el.closest('.fld')?.querySelector('label')?.textContent || c.el.textContent || c.el.className || '').trim().slice(0, 26)}”`;
  const field = (c) => c.el.matches('.inp, .srch, .sx, .hws, input, select');
  const boxed = (c) => field(c) || c.el.matches('.seg, .btn, .cpk-btn');
  const card = (c) => c.el.closest('.save, .bulk, .pane-foot, .card, .cell, .row, .mod, .drw, li, .rw, .tile') ?? root;
  for (const a of ctl) {
    // The nearest control to its right on the same line, in the same card or row.
    const b = ctl.filter((o) => o !== a && o.r.left >= a.r.right - 1 && Math.min(a.r.bottom, o.r.bottom) - Math.max(a.r.top, o.r.top) > Math.min(a.r.height, o.r.height) * 0.4)
      .sort((x, y) => x.r.left - y.r.left)[0];
    if (!b || b.r.left - a.r.right > 48 || card(a) !== card(b) || a.area || b.area) continue;
    const mid = Math.abs((a.r.top + a.r.bottom) / 2 - (b.r.top + b.r.bottom) / 2);
    // A choice that wraps onto a second line makes its select taller; the top edge is what lines up then.
    if (mid > 1.6 && Math.abs(a.r.top - b.r.top) > 1.6) out.push(`${said(a)} and ${said(b)} are ${Math.round(Math.max(mid, 2))}px off one line`);
    else if (boxed(a) && boxed(b) && (field(a) || field(b)) && Math.abs(a.r.height - b.r.height) > 1.6) out.push(`${said(a)} is ${Math.round(a.r.height)}px tall beside ${said(b)} at ${Math.round(b.r.height)}px`);
  }
  return [...new Set(out)];
};

/**
 * Looks: nothing looks like it does something it does not. An arrow on a select nobody here can open, a switch or a field icon
 * that is off, a hand cursor on something with no action; and nothing shows a state it is not in (an unticked box with a tick).
 */
export const looks = () => {
  const out = [];
  const root = window.__scanRoot ?? document.querySelector('.mn') ?? document.body;
  const seen = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.opacity !== '0'; };
  const text = (el) => `“${(el.getAttribute('aria-label') || el.textContent || el.className || '').trim().slice(0, 30)}”`;
  for (const c of root.querySelectorAll('.sxc, .cv')) if (seen(c) && c.closest(':disabled')) out.push(`${text(c.closest(':disabled'))} cannot be opened here but shows an arrow`);
  for (const c of root.querySelectorAll('.sw:disabled')) if (seen(c)) out.push(`${text(c)} is a switch nobody here can turn`);
  for (const c of root.querySelectorAll('.inp')) if (c.querySelector(':is(input,textarea):disabled') && [...c.querySelectorAll('button')].some(seen)) out.push(`${text(c.closest('.fld') ?? c)} cannot be changed here but has a button in it`);
  for (const c of root.querySelectorAll('.cb, [role=checkbox], [role=radio], .rd')) {
    const on = c.getAttribute('aria-checked') === 'true' || c.matches('.on') || !!c.closest('.on, [aria-checked=true], [aria-pressed=true]');
    if (!on && [...c.querySelectorAll('svg')].some(seen)) out.push(`${text(c)} is not ticked but shows a tick`);
  }
  // React keeps an element's handlers on it: a hand cursor with no click handler on it or around it, and no link or button, does nothing.
  const acts = (el) => { for (let p = el; p && p !== document.body; p = p.parentElement) {
    if (p.matches('a[href], button, label, input, select, textarea, summary, [role=button], [draggable=true]')) return true;
    const k = Object.keys(p).find((x) => x.startsWith('__reactProps$')); const props = k ? p[k] : {};
    if (props.onClick || props.onPointerDown || props.onMouseDown) return true; } return false; };
  for (const el of root.querySelectorAll('*')) {
    if (getComputedStyle(el).cursor !== 'pointer' || (el.parentElement && getComputedStyle(el.parentElement).cursor === 'pointer') || !seen(el)) continue;
    if (!acts(el) || el.matches(':disabled')) out.push(`${text(el)} (${el.className || el.tagName.toLowerCase()}) has a hand cursor but does nothing`);
  }
  return [...new Set(out)].slice(0, 12);
};

/**
 * Pops: opens every dropdown, calendar, time list, colour picker and menu on the page or popup and checks that all of it is
 * inside the window, on top, and not cut across. (One of each kind of button per place: a list's hundred selects open alike.)
 */
export const pops = async () => {
  const out = [];
  const root = window.__scanRoot ?? document.querySelector('.mn') ?? document.body;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const OPEN = '.sxp:not([data-leaving]), .pvr:not([data-leaving]), .popm:not([data-leaving])';
  const all = [...root.querySelectorAll('[role=combobox], [aria-haspopup]')].filter((b) => !b.disabled && b.getBoundingClientRect().width > 0 && b.getAttribute('aria-expanded') === 'false');
  const kinds = new Map();
  for (const b of all) { const k = `${b.className}|${b.closest('.rw, .cell, .row, li') ? 'row' : Math.round(b.getBoundingClientRect().left / 120)}`; (kinds.get(k) ?? kinds.set(k, []).get(k)).push(b); }
  const test = [...new Set([...kinds.values()].flatMap((l) => [l[0], l.at(-1)]))].slice(0, 24);
  for (const b of test) {
    if (!b.isConnected) continue;
    b.scrollIntoView({ block: 'center', behavior: 'instant' });
    b.click();
    await wait(90);
    const p = [...document.querySelectorAll(OPEN)].at(-1);
    const name = `“${(b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 28)}”`;
    if (p) {
      const r = p.getBoundingClientRect();
      if (r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) out.push(`what ${name} opens runs out of the window (${Math.round(r.left)},${Math.round(r.top)} to ${Math.round(r.right)},${Math.round(r.bottom)} in ${innerWidth}×${innerHeight})`);
      if (p.scrollWidth > p.clientWidth + 1) out.push(`what ${name} opens is cut across (${p.scrollWidth} in ${p.clientWidth}px)`);
      if (p.matches('.pvr') && p.scrollHeight > p.clientHeight + 2 && p.scrollHeight < innerHeight - 24) out.push(`what ${name} opens is cut at the bottom (${p.scrollHeight} in ${p.clientHeight}px)`);
      for (const [x, y] of [[r.left + 12, r.top + 12], [r.right - 12, r.top + 12], [r.left + 12, r.bottom - 12], [r.right - 12, r.bottom - 12]]) {
        const at = document.elementFromPoint(x, y);
        if (at && !p.contains(at) && x > 0 && y > 0 && x < innerWidth && y < innerHeight) { out.push(`what ${name} opens is covered by ${at.className || at.tagName}`); break; }
      }
      (document.activeElement && p.contains(document.activeElement) ? document.activeElement : p).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await wait(60);
      if (b.getAttribute('aria-expanded') === 'true') b.click();
      await wait(60);
    }
  }
  return [...new Set(out)];
};

/** English left showing in an admin read in another language (check-pages --lang): `texts` are the English lines that have a translation. */
export const english = (texts = []) => {
  const known = new Set(texts);
  const out = new Set();
  const root = window.__scanRoot ?? document.body;
  // An empty state draws its scene in a shadow root of its own, which a walk of the page does not enter.
  for (const r of [root, ...[...root.querySelectorAll('*')].filter((e) => e.shadowRoot).map((e) => e.shadowRoot)]) {
    const walk = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
    // A scene's picture (.sc) is the board's drawn example, labelled so and hidden from screen readers: its words are not the page's.
    for (let n = walk.nextNode(); n; n = walk.nextNode()) { const t = n.data.trim(); if (known.has(t) && n.parentElement?.getClientRects().length && !n.parentElement.closest('.sc')) out.add(`“${t.slice(0, 80)}”`); }
  }
  for (const el of root.querySelectorAll('[placeholder],[aria-label],[data-tip]')) for (const a of ['placeholder', 'aria-label', 'data-tip']) { const t = el.getAttribute(a); if (known.has(t)) out.add(`${a} “${t.slice(0, 80)}”`); }
  return [...out];
};

/** A "·" with nothing before or after it: a value the school does not have (a house, a roll number) was left out and its dot was not. */
export const dots = () => {
  const root = window.__scanRoot ?? document.body;
  const out = new Set();
  const seen = new Set();
  for (const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); w.nextNode();) {
    if (!w.currentNode.data.includes('·')) continue;
    let el = w.currentNode.parentElement;
    while (el && getComputedStyle(el).display.startsWith('inline') && !/^(inline-flex|inline-grid)$/.test(getComputedStyle(el.parentElement ?? el).display) && el !== root) el = el.parentElement;
    if (!el || seen.has(el) || !el.getClientRects().length) continue;
    seen.add(el);
    const text = el.innerText.replace(/\s+/g, ' ').trim();
    // Its neighbour on the same line may hold the other half ("12 ·" then a chip).
    const next = el.nextElementSibling && el.nextElementSibling.getBoundingClientRect().top < el.getBoundingClientRect().bottom - 4;
    if (/· ?·/.test(text) || (/·$/.test(text) && !next) || (/^·/.test(text) && !el.previousElementSibling)) out.add(`a dot with nothing beside it: “${text.slice(-60)}”`);
  }
  return [...out].slice(0, 5);
};

/** Twice: one outline around a thing. A border with an inset ring on it read as a thick border on fields, cards and buttons (the owner, December 2026). */
export const twice = () => {
  const out = new Set();
  for (const el of (window.__scanRoot ?? document.querySelector('.nest') ?? document.body).querySelectorAll('*')) {
    if (el.offsetWidth < 24 || el.offsetHeight < 20) continue;
    const cs = getComputedStyle(el);
    const ring = cs.boxShadow.split(/,(?![^(]*\))/).some((s) => /inset/.test(s) && /\b0px 0px 0px [1-9.]+/.test(s) && !/\/ 0\)|rgba\([^)]*, 0\)/.test(s));
    if (ring && parseFloat(cs.borderTopWidth) >= 1 && !/\/ 0\)|rgba\([^)]*, 0\)/.test(cs.borderTopColor)) out.add(`its outline is drawn twice, a border and a ring inside it (.${String(el.className.baseVal ?? el.className).trim().split(/\s+/).join('.')})`);
  }
  return [...out].slice(0, 12);
};

/**
 * Numbers: an amount, a count or a date in figures reads whole, on one line. A money value beside a long label broke into
 * "₹5,0" over "00" (a leaver's credit, December 2026).
 */
export const numbers = () => {
  const out = new Set();
  const root = window.__scanRoot ?? document.querySelector('.nest') ?? document.body;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const text = n.data.trim();
    if (!/^[^\p{L}\d]{0,3}\d[\d,.\u00a0 ]*\d[^\p{L}\d]{0,3}$/u.test(text) || text.length < 3) continue;
    const el = n.parentElement;
    if (!el || !el.offsetWidth) continue;
    // Only the figures: a lead such as "· " may wrap on its own.
    const g = document.createRange();
    g.setStart(n, n.data.search(/\d/));
    g.setEnd(n, n.data.length - [...n.data].reverse().join('').search(/\d/));
    const tops = new Set([...g.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)));
    if (tops.size > 1) out.add(`“${text}” breaks across ${tops.size} lines (.${String(el.className).split(' ')[0] || el.tagName.toLowerCase()})`);
  }
  return [...out].slice(0, 12);
};

/**
 * Pairs: rows of one list answer alike. In some rows the value sat beside its label and in others it had dropped under it (the
 * owner's "What reaches this school's families"), and rows side by side started their labels at different heights. Figures one
 * under another start on one line (on a phone all but the first stood 12px in).
 */
export const pairs = () => {
  const out = [];
  const root = window.__scanRoot ?? document.querySelector('.mn') ?? document.body;
  const txt = (el) => (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30);
  // the first thing in a row may be bare text, which has no element of its own
  const boxes = (el) => [...el.childNodes].map((n) => { if (n.nodeType === 1) return n.getBoundingClientRect(); if (!n.data?.trim()) return null; const g = document.createRange(); g.selectNode(n); return g.getBoundingClientRect(); }).filter((r) => r && r.width > 0 && r.height > 0);
  for (const list of [root, ...root.querySelectorAll('*')]) {
    const groups = new Map();
    for (const el of list.children) {
      const cs = getComputedStyle(el);
      if (!/flex|grid/.test(cs.display) || typeof el.className !== 'string' || !el.className || el.matches('.fx,.btn,.chip,.fld,.two,.grid,.flow,.cards')) continue;
      const k = el.className.replace(/\s*\b(on|rise|sel|act)\b/g, '');
      const b = boxes(el);
      if (b.length < 2) continue;
      (groups.get(k) ?? groups.set(k, []).get(k)).push({ el, r: el.getBoundingClientRect(), first: b[0], dropped: b.at(-1).top >= b[0].bottom - 1, n: b.length });
    }
    for (const rows of groups.values()) {
      for (const n of new Set(rows.map((x) => x.n))) {
        const same = rows.filter((x) => x.n === n);
        const under = same.filter((x) => x.dropped);
        if (under.length && under.length < same.length) out.push(`${under.length} of ${same.length} rows drop their value under the label, the others keep it beside (.${same[0].el.className.split(' ')[0]}): “${txt(under[0].el)}”`);
      }
      const figs = rows.filter((x) => x.el.matches('.kpi'));
      figs.slice(1).forEach((x, i) => { const in_ = x.first.left - figs[i].first.left; if (x.r.top >= figs[i].r.bottom - 1 && Math.abs(in_) > 1) out.push(`figure “${txt(x.el)}” starts ${Math.round(in_)}px off the one above it`); });
      const side = rows.filter((x) => x.el.matches('.kv'));
      for (const a of side) for (const b of side) if (a.r.left < b.r.left && Math.abs(a.r.top - b.r.top) < 12) {
        const mid = (x) => (x.first.top + x.first.bottom) / 2;
        if (Math.abs(a.r.height - b.r.height) > 1 || Math.abs(mid(a) - mid(b)) > 2) out.push(`rows side by side are not level: “${txt(a.el)}” and “${txt(b.el)}”`);
      }
    }
  }
  return [...new Set(out)].slice(0, 12);
};

/**
 * Stages: every column of a board says which stage it is in the biggest words on the board, and still says it once its cards
 * have scrolled; and its cards are not small print (the owner, January 2027: the names read as part of a chart across the heads).
 */
export const stages = async () => {
  const out = new Set();
  const size = (el) => parseFloat(getComputedStyle(el).fontSize);
  const drawn = () => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
  for (const b of document.querySelectorAll('.board')) {
    const cols = [...b.querySelectorAll('.kcol')].map((c) => ({ name: c.getAttribute('aria-label'), h: c.querySelector('.kh h2') }));
    const words = [...b.querySelectorAll('.kco *')].filter((el) => !el.closest('.av') && [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()));
    const most = Math.max(0, ...words.map(size));
    for (const { name, h } of cols) {
      if (!h?.offsetHeight || h.innerText.trim() !== name) out.add(`a column does not say it is “${name}”`);
      else if (size(h) < most * 1.1) out.add(`“${name}” (${size(h)}px) hardly stands out from the words on a card (${most}px)`);
    }
    const tiny = words.find((el) => size(el) < (el.matches('b') ? 16 : 13));
    if (tiny) out.add(`a card says “${tiny.textContent.trim().slice(0, 30)}” in small print (${size(tiny)}px)`);
    const from = scrollY, r = b.getBoundingClientRect();
    if (r.height > innerHeight) {
      scrollTo({ top: from + r.bottom - innerHeight * 0.7, behavior: 'instant' });
      await drawn();
      for (const { name, h } of cols) { const at = h?.getBoundingClientRect(); if (at && (at.top < 0 || at.bottom > innerHeight)) out.add(`“${name}” goes out of sight when its cards scroll`); }
      scrollTo({ top: from, behavior: 'instant' });
      await drawn();
    }
  }
  return [...out].slice(0, 12);
};
