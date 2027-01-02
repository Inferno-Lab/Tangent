/**
 * A page has settled: it has drawn its heading and no loading skeleton is left. "No skeleton" alone is also true of a page that has
 * drawn nothing yet, so on a busy machine a blank one was read as a page with no heading.
 */
export const settled = (page, timeout = 20000) => page.waitForFunction(() => !document.querySelector('.skc') && [...document.querySelectorAll('h1,[role=heading][aria-level="1"]')].some((h) => h.getClientRects().length), null, { timeout }).catch(() => undefined);

/** Run before a page's own scripts: remembers every empty state taken away again, and every line that said there is none of something (“No invoice yet”, “0 families”), for `early` to read. */
export const watchEmpty = () => {
  if (self !== top) return;
  const EMPTY = '.es-host,article.es,.en', NONE = /^(no|none|nothing|not|never)\b|(^|[^\d.,:])0($|[^\d.,:])/i;
  const plain = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
  window.__gone = [];
  window.__said = [];
  const say = (t, near) => { if (NONE.test(plain(t))) window.__said.push([plain(t), plain(near).slice(0, 60)]); };
  new MutationObserver((changes) => {
    for (const { type, target, oldValue, removedNodes } of changes) {
      const on = (target.nodeType === 1 ? target : target.parentElement)?.closest('.mn,.mod,.drw');
      if (type === 'characterData') { if (on && plain(oldValue) !== plain(target.nodeValue)) say(oldValue, target.parentElement.parentElement?.textContent); continue; }
      for (const n of removedNodes) {
        if (n.nodeType === 3 && on) say(n.nodeValue, target.textContent);
        // A popup that closes takes its empty states with it, as it should.
        if (n.nodeType !== 1 || n.matches('.mod,.drw,.sheet,dialog,.popm')) continue;
        for (const e of [n, ...n.querySelectorAll(EMPTY)]) if (e.matches(EMPTY)) window.__gone.push(((e.shadowRoot ?? e).querySelector('h2,h3,b')?.textContent ?? '').trim());
        if (!on) continue;
        const texts = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
        for (let t = texts.nextNode(); t; t = texts.nextNode()) if (!t.parentElement.closest('script,style,svg')) say(t.nodeValue, n.textContent);
      }
    }
  }).observe(document, { childList: true, subtree: true, characterData: true, characterDataOldValue: true });
};
/**
 * What a page said while it was loading and then took back: “No students yet” before the students have come. Every run reads its
 * empty states; `all` also reads its lines and counts, which only --slow does: there each answer is known to come on its own.
 */
export const early = (page, all = false) => page.evaluate((all) => {
  const now = [...document.querySelectorAll('.es-host,article.es,.en')].map((e) => ((e.shadowRoot ?? e).querySelector('h2,h3,b')?.textContent ?? '').trim());
  const gone = [...new Set(window.__gone ?? [])].filter((t) => !now.includes(t)).map((t) => `“${t}” showed before the data had come, then went away: wait for the data (a skeleton) before saying it is empty`);
  if (all) {
    const here = new Set(), texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let t = texts.nextNode(); t; t = texts.nextNode()) here.add(t.nodeValue.replace(/\s+/g, ' ').trim());
    const said = new Map((window.__said ?? []).filter(([t]) => !here.has(t) && !gone.some((g) => g.startsWith(`“${t}”`))));
    for (const [t, near] of said) gone.push(`“${t}”${near && near !== t ? ` (in “${near}”)` : ''} was said before the data had come, then taken back: say it only from the data`);
  }
  window.__gone = [];
  window.__said = [];
  return gone;
}, all);

// Finds things that run past the window, or past a parent that clips them, so they cannot be reached or read.
export const auditPage = (page) => page.evaluate(() => {
    const out = [];
    const scrolls = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll') return true; } return false; };
    const name = (el) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}`;
    const hidden = (el) => { for (let p = el; p && p !== document.body; p = p.parentElement) { if (p.getAttribute('aria-hidden') === 'true' || p.classList.contains('orb') || getComputedStyle(p).opacity === '0') return true; } return false; };
    for (const el of document.querySelectorAll('body *')) {
      if (hidden(el)) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || el.closest('svg') && el.tagName !== 'svg') continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (scrolls(el)) continue;
      const clipper = (() => { for (let q = el.parentElement; q && q !== document.body; q = q.parentElement) { const o = getComputedStyle(q).overflowX; if (o === 'hidden' || o === 'clip') { const qr = q.getBoundingClientRect(); if (qr.left >= -1 && qr.right <= innerWidth + 1) return q; } } return null; })();
      if (clipper) { if (getComputedStyle(clipper).textOverflow !== 'ellipsis' && getComputedStyle(el.parentElement).textOverflow !== 'ellipsis') { const pr = clipper.getBoundingClientRect(); const g = document.createRange(); g.selectNodeContents(el); const tr = /^(TEXTAREA|INPUT|SELECT)$/.test(el.tagName) ? r : g.getBoundingClientRect(); /* the text itself, not only its box: a box that shrinks (min-width:0) lets nowrap text run out of it */ if ((Math.max(r.right, tr.right) > pr.right + 1 || Math.min(r.left, tr.left) < pr.left - 1) && (el.textContent || '').trim() && el.children.length === 0) out.push(`clipped by ${name(clipper)}: ${name(el)} "${(el.textContent || '').trim().slice(0, 30)}"`); } continue; }
      if (r.right > innerWidth + 1 || r.left < -1) { out.push(`outside window: ${name(el)} ${Math.round(r.left)}..${Math.round(r.right)} "${(el.textContent || '').trim().slice(0, 30)}"`); continue; }
    }
    // Text that runs out of the field, cell or card that holds it (a long label beside a tick, a word that does not wrap): measured
    // on each piece of text, inside scrolling dialogs too, since the checks above skip both.
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.parentElement;
      if (!el || !n.textContent.trim() || hidden(el) || el.closest('svg, script, style, [data-tip-pop], .tipb')) continue;
      const box = el.closest('.fld, td, th, .card, .dlg, .drw, .popm');
      if (!box || getComputedStyle(el).textOverflow === 'ellipsis') continue;
      const g = document.createRange(); g.selectNodeContents(n);
      const tr = g.getBoundingClientRect(), br = box.getBoundingClientRect();
      if (!tr.width || !br.width) continue;
      // A table or strip that scrolls sideways inside the box is meant to be wider than it.
      let side = false;
      for (let q = el; q && q !== box.parentElement; q = q.parentElement) { const o = getComputedStyle(q).overflowX; if ((o === 'auto' || o === 'scroll') && q.scrollWidth > q.clientWidth + 1) { side = true; break; } }
      if (side) continue;
      if (tr.right > br.right + 1 || tr.left < br.left - 1) out.push(`text runs out of its ${name(box)}: ${Math.round(tr.left)}..${Math.round(tr.right)} past ${Math.round(br.left)}..${Math.round(br.right)} "${n.textContent.trim().slice(0, 40)}"`);
    }
    // The dialog on top is not covered by anything (a drawer it was opened from): its corners and middle are its own.
    const top = [...document.querySelectorAll('.mod:not([data-leaving]) .dlg')].at(-1);
    if (top) {
      const r = top.getBoundingClientRect();
      const at = [[r.left + 12, r.top + 12], [r.right - 12, r.top + 12], [r.left + 12, r.bottom - 12], [r.right - 12, r.bottom - 12], [(r.left + r.right) / 2, (r.top + r.bottom) / 2]];
      const covered = at.filter(([x, y]) => x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight).map(([x, y]) => document.elementFromPoint(x, y)).filter((e) => e && !top.contains(e) && !e.closest('.popm, [data-tip-pop], .tipb, .toast'));
      if (covered.length) out.push(`dialog covered by ${name(covered[0])}`);
    }
    return out.slice(0, 12);
  });
