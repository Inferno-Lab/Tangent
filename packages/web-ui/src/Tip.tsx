import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** The words for an element: its own data-tip, or for a usage bar (a label, a number and a bar) what that row says. */
function tipText(el: HTMLElement): string | null {
  if (el.dataset.tip) return el.dataset.tip;
  if (!el.matches('.us')) return null;
  const r = el.querySelector('.r');
  const label = r?.firstChild?.textContent?.trim();
  const value = r?.querySelector('b')?.textContent?.trim();
  if (label && value) return `${label}\n${value}`;
  return el.textContent?.trim().replace(/\s+/g, ' ') || null;
}

interface Shown { text: string; x: number; y: number; below: boolean; side: boolean; root: HTMLElement; top: number; foot: number }

/**
 * What can be seen of an element: a chart column is a tall, wide cell around a short bar, so its tip goes over what it draws
 * (the number, the bar, the day), never over the empty cell, where it read as the next column's.
 */
function ink(el: HTMLElement): DOMRect {
  const own = el.getBoundingClientRect();
  // Everything inside it, words included (a button's label is text, not an element), kept within the element's own box.
  const range = document.createRange();
  range.selectNodeContents(el);
  const c = range.getBoundingClientRect();
  if (c.width < 1 || c.height < 1) return own;
  const l = Math.max(own.left, c.left), t = Math.max(own.top, c.top), r = Math.min(own.right, c.right), b = Math.min(own.bottom, c.bottom);
  return r > l && b > t ? new DOMRect(l, t, r - l, b - t) : own;
}

/** Where a tip may go: inside its card and under the card's heading (a tip over the title read as part of it), else the window. */
function bounds(el: HTMLElement): { top: number; foot: number } {
  const card = el.closest<HTMLElement>('.card, .tile, section');
  if (!card) return { top: 8, foot: window.innerHeight - 8 };
  // Something in the heading itself keeps the window as its bounds.
  const head = card.querySelector<HTMLElement>(':scope > .ch, :scope > header');
  if (head?.contains(el)) return { top: 8, foot: window.innerHeight - 8 };
  const c = card.getBoundingClientRect();
  return { top: Math.max(8, head ? head.getBoundingClientRect().bottom + 4 : c.top + 4), foot: Math.min(window.innerHeight - 8, c.bottom - 4) };
}

/**
 * One tooltip for the whole page. Anything with `data-tip="First line\nmore"` shows it on hover or keyboard focus,
 * above the element (or `data-tip-side="right"` beside it). Charts, bars and the collapsed menu use it, so a number
 * never has to be read off an axis.
 */
export function Tooltips() {
  const [shown, setShown] = useState<Shown | null>(null);
  const cur = useRef<HTMLElement | null>(null);
  const [fit, setFit] = useState<{ dx: number; dy: number } | null>(null);
  const tip = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let wait = 0;
    let lastShown = 0;
    let visible = false;
    // A tip waits a moment before the first one shows (a mouse sweeping across a table would flash one on every cell), and
    // follows at once from one element to the next. A tip that only repeats the element's own words is for text cut off by its
    // cell: none when it all shows. Keyboard focus never waits.
    const show = (el: HTMLElement, instant = false) => {
      const text = tipText(el);
      const root = el.closest<HTMLElement>('.nest');
      if (!text || !root) return;
      clearTimeout(wait);
      wait = 0;
      if (text === el.textContent?.trim() && el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1) return;
      if (!instant && !visible && performance.now() - lastShown > 300) {
        cur.current = el;
        wait = window.setTimeout(() => { wait = 0; if (cur.current === el) place(el, text, root); }, 350);
        return;
      }
      place(el, text, root);
    };
    const place = (el: HTMLElement, text: string, root: HTMLElement) => {
      cur.current = el;
      visible = true;
      const r = ink(el);
      const { top, foot } = bounds(el);
      setFit(null);
      if (el.dataset.tipSide === 'right') setShown({ text, x: r.right + 10, y: r.top + r.height / 2, below: false, side: true, root, top, foot });
      else setShown({ text, x: r.left + r.width / 2, y: r.top < 80 ? r.bottom : r.top, below: r.top < 80, side: false, root, top, foot });
    };
    const hide = () => {
      clearTimeout(wait);
      wait = 0;
      if (visible) lastShown = performance.now();
      visible = false;
      if (cur.current) { cur.current = null; setShown(null); setFit(null); }
    };
    // Rows sliding under a still mouse while a list scrolls would open and close a tooltip on every frame; wait until scrolling stops.
    let still = 0;
    const scrolled = () => { still = performance.now() + 160; hide(); };
    const over = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || performance.now() < still) return;
      const el = (e.target as Element).closest?.<HTMLElement>('[data-tip], .us') ?? null;
      if (el === cur.current) return;
      if (el) show(el); else hide();
    };
    const focus = (e: FocusEvent) => { const el = (e.target as Element).closest?.<HTMLElement>('[data-tip], .us'); if (el) show(el, true); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') hide(); };
    document.addEventListener('pointerover', over);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', hide);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', scrolled, { capture: true, passive: true });
    return () => {
      document.removeEventListener('pointerover', over);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('keydown', key);
      window.removeEventListener('scroll', scrolled, true);
    };
  }, []);

  // Keep the bubble inside the window sideways, and inside its card under the heading up and down.
  useEffect(() => {
    if (!shown || !tip.current) return;
    const r = tip.current.getBoundingClientRect();
    const dx = r.left < 8 ? 8 - r.left : r.right > window.innerWidth - 8 ? window.innerWidth - 8 - r.right : 0;
    // Kept inside its card, and never pushed out of the window doing so.
    const want = r.top < shown.top ? shown.top - r.top : r.bottom > shown.foot && r.top - (r.bottom - shown.foot) >= shown.top ? shown.foot - r.bottom : 0;
    const dy = Math.max(8 - r.top, Math.min(want, window.innerHeight - 8 - r.bottom));
    if (dx || dy) setFit({ dx, dy });
  }, [shown]);

  if (!shown) return null;
  const [head, ...rest] = shown.text.split('\n');
  return createPortal(
    <div ref={tip} className={`tipx ${shown.side ? 'rt' : shown.below ? 'bl' : ''}`} role="tooltip" style={{ left: shown.x + (fit?.dx ?? 0), top: shown.y + (fit?.dy ?? 0) }}>
      <b>{head}</b>
      {rest.length > 0 && <span>{rest.join('\n')}</span>}
    </div>,
    shown.root,
  );
}
