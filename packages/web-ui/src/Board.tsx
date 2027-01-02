import { Component, useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent as Press, type ReactNode, type RefObject } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { EmptyNote } from './EmptyCard';
import { t } from './i18n';
import { Icon } from './Icon';
import { Menu } from './Menu';
import { useMore } from './More';
import { LEAVE_MS } from './Presence';

export interface BoardLane<K extends string> {
  key: K;
  label: string;
  /** What the page says about the stage, under its name and how many it holds. */
  head?: ReactNode;
  foot?: ReactNode;
}

export interface BoardProps<T extends { id: string }, K extends string> {
  lanes: readonly BoardLane<K>[];
  /** Every card, in the order a lane shows them. One whose lane is not on the board is left out. */
  items: readonly T[];
  laneOf: (x: T) => K;
  name: (x: T) => string;
  /** What a card says: text and icons only, as all of it is the button that opens it. */
  card: (x: T) => ReactNode;
  openLabel: (x: T) => string;
  onOpen: (x: T) => void;
  /** The card that is open. */
  on?: string;
  /** A card's own button, under what opens it. */
  extra?: (x: T) => ReactNode;
  /** Left out for someone who may only look: nothing on the board moves then. */
  onMove?: (x: T, to: K) => void;
  /** Why a card cannot go to a lane, in words; nothing where it can. */
  refuse?: (x: T, to: K) => string | undefined;
  /** A way off the board (declined, lost): a strip at the foot of the window while a card is held, and the last line of its menu. */
  out?: { key: K; label: string };
  className?: string;
}

/** How near an edge starts to pull, how fast it scrolls there (px a ms), and how long a finger rests on a card to lift it. */
const EDGE = 72, SPEED = 0.9, HOLD = 300;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** How hard the edges pull at a point between them: -1 at the first, 1 at the last, nothing away from both. */
export function pull(at: number, from: number, to: number): number {
  const near = Math.min(EDGE, (to - from) / 4);
  const first = near - (at - from), last = near - (to - at);
  return first > 0 ? -Math.min(1, first / near) : last > 0 ? Math.min(1, last / near) : 0;
}

/**
 * Where cards are while a move is asked about or saved. `put` draws a card in its new lane at once; `back` ends that when the
 * move is saved, refused or called off (a card moved on again meanwhile stays where it went last).
 */
export function useGoing<K extends string>() {
  const [going, set] = useState<Record<string, K>>({});
  const put = (id: string, to: K) => set((g) => ({ ...g, [id]: to }));
  const back = (id: string, to: K) => set((g) => (g[id] === to ? Object.fromEntries(Object.entries(g).filter(([k]) => k !== id)) as Record<string, K> : g));
  return { going, put, back };
}

interface Spot { x: number; y: number; lane: string }
/** Where each card stands on its board, wherever the page and the board are scrolled to. */
function spots(box: HTMLElement): Map<string, Spot> {
  const b = box.getBoundingClientRect();
  return new Map([...box.querySelectorAll<HTMLElement>('[data-card]')].map((el) => {
    const r = el.getBoundingClientRect();
    return [el.dataset.card!, { x: r.left - b.left + box.scrollLeft, y: r.top - b.top, lane: el.closest<HTMLElement>('[data-lane]')!.dataset.lane! }];
  }));
}

/** Cards glide to their new places when the board changes: one moved from its menu, the ones it makes room among, a filter. */
class Glide extends Component<{ box: RefObject<HTMLElement | null>; children: ReactNode }, object, Map<string, Spot> | null> {
  override getSnapshotBeforeUpdate() { return this.props.box.current && !still() ? spots(this.props.box.current) : null; }
  override componentDidUpdate(_p: unknown, _s: unknown, was: Map<string, Spot> | null) {
    const box = this.props.box.current;
    if (!box || !was) return;
    const cards = [...box.querySelectorAll<HTMLElement>('[data-card]')];
    for (const el of cards) for (const a of el.getAnimations()) if (a.id === 'glide') a.cancel();
    const css = getComputedStyle(box), is = spots(box);
    for (const el of cards) {
      const a = was.get(el.dataset.card!), b = is.get(el.dataset.card!)!;
      // The card in hand flies by itself (land).
      if (!a || el.hasAttribute('data-away') || Math.hypot(a.x - b.x, a.y - b.y) < 1) continue;
      const far = a.lane !== b.lane;
      const over = far ? { zIndex: 1, opacity: 1 } : {};
      el.animate([{ transform: `translate(${a.x - b.x}px,${a.y - b.y}px)`, ...over }, { transform: 'none', ...over }],
        { id: 'glide', duration: parseFloat(css.getPropertyValue(far ? '--t3' : '--t2')), easing: css.getPropertyValue('--e') });
    }
  }
  override render() { return this.props.children; }
}

/**
 * Cards in the stages they have reached, moved by hand: dragged with a mouse, lifted with a finger that rests on them, or from
 * each card's own menu, which is the way for a keyboard. The page decides what a move asks first and where a card is drawn
 * (`useGoing`); the board shows where it can go, says why it cannot, and carries it there.
 */
export function Board<T extends { id: string }, K extends string>(props: BoardProps<T, K>) {
  const { lanes, items, laneOf, name, card, openLabel, onOpen, on, extra, onMove, refuse, out, className } = props;
  const uid = useId();
  const box = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLElement | null>(null);
  const [held, setHeld] = useState<{ x: T; w: number; landing?: boolean } | null>(null);
  const [over, setOver] = useState('');
  const [menu, setMenu] = useState<{ x: T; open: boolean } | null>(null);
  // A press goes on with what the page shows now, not with what it showed when it began.
  const now = useRef(props);
  now.current = props;
  const press = useRef<{ lifted: boolean; off: () => void } | null>(null);
  const landing = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The click that ends a drag opens nothing. */
  const dragged = useRef(false);
  /** The card moved last: always among those its lane shows. */
  const last = useRef('');

  const places = [...lanes, ...(out ? [out] : [])];
  const can = (x: T, to: K) => to !== laneOf(x) && !refuse?.(x, to);
  const moves = (x: T) => !!onMove && places.some((l) => can(x, l.key));
  const go = (x: T, to: K) => { last.current = x.id; flushSync(() => now.current.onMove?.(x, to)); };

  useEffect(() => {
    const el = box.current!;
    // Listening from the start: Safari ignores a listener added once the finger is down, and scrolls.
    const keep = (e: TouchEvent) => { if (press.current?.lifted) e.preventDefault(); };
    el.addEventListener('touchmove', keep, { passive: false });
    return () => { el.removeEventListener('touchmove', keep); press.current?.off(); clearTimeout(landing.current); };
  }, []);

  /** From the hand to where the card now belongs: its new lane, or the one it came from. */
  const land = (id: string) => {
    setOver('');
    const g = ghost.current;
    if (!g || still()) { setHeld(null); return; }
    const to = box.current?.querySelector<HTMLElement>(`[data-card="${CSS.escape(id)}"]`)?.getBoundingClientRect();
    g.dataset.landing = to ? 'home' : 'gone';
    if (to) g.style.transform = `translate3d(${to.left}px,${to.top}px,0)`;
    setHeld((h) => h && { ...h, landing: true });
    landing.current = setTimeout(() => setHeld(null), LEAVE_MS);
  };

  const down = (e: Press) => {
    dragged.current = false;
    const el = (e.target as Element).closest('.kco')?.closest<HTMLElement>('[data-card]');
    const x = el && items.find((i) => i.id === el.dataset.card);
    if (!el || !x || e.button || !e.isPrimary || press.current || !moves(x)) return;
    const pointer = e.pointerId, finger = e.pointerType !== 'mouse';
    const from = { x: e.clientX, y: e.clientY }, at = { ...from }, grip = { x: 0, y: 0 };
    let lane = '', frame = 0, seen = 0;
    const me = { lifted: false, off: () => { const was = me.lifted; stop(); if (was) land(x.id); } };
    press.current = me;

    const place = () => {
      if (ghost.current) ghost.current.style.transform = `translate3d(${at.x - grip.x}px,${at.y - grip.y}px,0)`;
      const to = document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>('[data-lane]')?.dataset.lane ?? '';
      if (to !== lane) { lane = to; setOver(to); }
    };
    const follow = (time: number) => {
      const b = box.current, ms = Math.min(32, time - (seen || time)) * SPEED;
      seen = time;
      // Near an edge the page or the board comes along, but not under the strip at the foot of the window.
      if (b && lane !== now.current.out?.key) {
        const r = b.getBoundingClientRect();
        window.scrollBy({ top: pull(at.y, 0, innerHeight) * ms, behavior: 'instant' });
        b.scrollLeft += pull(at.x, Math.max(0, r.left), Math.min(innerWidth, r.right)) * ms;
        place();
      }
      frame = requestAnimationFrame(follow);
    };
    const lift = () => {
      const r = el.getBoundingClientRect();
      grip.x = from.x - r.left; grip.y = from.y - r.top;
      me.lifted = dragged.current = true;
      clearTimeout(landing.current);
      if (finger) navigator.vibrate?.(10);
      flushSync(() => { setMenu(null); setHeld({ x, w: r.width }); });
      place();
      frame = requestAnimationFrame(follow);
    };
    const wait = finger ? setTimeout(lift, HOLD) : undefined;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      at.x = ev.clientX; at.y = ev.clientY;
      const far = Math.hypot(at.x - from.x, at.y - from.y);
      if (me.lifted) place();
      // A finger that moves before the card is lifted scrolls the page.
      else if (finger ? far > 8 : far > 5) { if (finger) stop(); else lift(); }
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      const was = me.lifted, p = now.current, fresh = p.items.find((i) => i.id === x.id);
      stop();
      if (!was) return;
      if (fresh && lane && lane !== p.laneOf(fresh) && !p.refuse?.(fresh, lane as K)) go(fresh, lane as K);
      land(x.id);
    };
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape' && me.lifted) { ev.preventDefault(); ev.stopPropagation(); me.off(); } };
    const quiet = (ev: Event) => ev.preventDefault();
    const stop = () => {
      clearTimeout(wait);
      cancelAnimationFrame(frame);
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', me.off); removeEventListener('blur', me.off);
      removeEventListener('keydown', key, true); removeEventListener('contextmenu', quiet);
      press.current = null;
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', me.off); addEventListener('blur', me.off);
    addEventListener('keydown', key, true);
    // A long press opens the phone's own menu over the card.
    if (finger) addEventListener('contextmenu', quiet);
  };

  /** From the menu: focus goes with the card, which is drawn anew in its lane (a question the move asks takes it, and gives it back). */
  const choose = (x: T, to: K) => {
    const id = anchor.current!.id;
    anchor.current!.focus({ preventScroll: true });
    setMenu({ x, open: false });
    go(x, to);
    if (document.activeElement === document.body) document.getElementById(id)?.focus({ preventScroll: true });
  };

  const inHand = held && !held.landing ? held.x : null;
  const target = inHand && over !== laneOf(inHand) ? places.find((l) => l.key === over) : undefined;
  const no = target && inHand && refuse?.(inHand, target.key);
  const root = box.current?.closest('.nest');
  return (
    <>
      <Glide box={box}>
        <div ref={box} className={`board ${className ?? ''}`} style={{ '--cn': lanes.length } as CSSProperties} data-held={inHand ? '' : undefined}
          onPointerDown={onMove && down} onClickCapture={(e) => { if (dragged.current) { dragged.current = false; e.preventDefault(); e.stopPropagation(); } }}>
          {lanes.map((l) => {
            const mine = items.filter((x) => laneOf(x) === l.key);
            const to = inHand && l.key !== laneOf(inHand) ? (can(inHand, l.key) ? 'yes' : 'no') : undefined;
            return (
              <section key={l.key} className="kcol" aria-label={l.label} data-lane={l.key} data-to={to} data-over={to === 'yes' && over === l.key ? '' : undefined}>
                <div className="kh"><h2>{l.label}</h2><b className="num">{mine.length}</b>{l.head}</div>
                <div className="kb">
                  {mine.length === 0 ? <EmptyNote icon="columns" title={t('ui.board.empty')} body={onMove && t('ui.board.drop_here')} />
                    : <Cards items={mine} least={mine.findIndex((x) => x.id === last.current) + 1} draw={(x) => (
                      <li key={x.id} className="kc" data-card={x.id} data-away={held?.x.id === x.id ? '' : undefined} data-on={on === x.id ? '' : undefined}>
                        <button type="button" className="kco" id={`${uid}o${x.id}`} aria-label={openLabel(x)} aria-describedby={`${uid}d${x.id}`} onClick={() => onOpen(x)}><span id={`${uid}d${x.id}`}>{card(x)}</span></button>
                        {moves(x) && <button type="button" className="kcm" id={`${uid}m${x.id}`} aria-label={t('ui.board.move', { name: name(x) })} aria-haspopup="menu" aria-expanded={menu?.open === true && menu.x.id === x.id}
                          onClick={(e) => { anchor.current = e.currentTarget; setMenu({ x, open: !(menu?.open && menu.x.id === x.id) }); }}><Icon name="more" size={18} /></button>}
                        {extra?.(x)}
                      </li>
                    )} />}
                  {l.foot}
                </div>
              </section>
            );
          })}
        </div>
      </Glide>
      <Menu open={menu?.open === true} anchor={anchor} onClose={() => setMenu((m) => m && { ...m, open: false })} label={menu ? t('ui.board.move', { name: name(menu.x) }) : undefined} className="kmn">
        {menu && <p aria-hidden="true">{t('ui.board.move', { name: name(menu.x) })}</p>}
        {menu && lanes.filter((l) => l.key !== laneOf(menu.x)).map((l) => {
          const why = refuse?.(menu.x, l.key);
          return <button key={l.key} type="button" role="menuitem" tabIndex={-1} aria-disabled={why ? true : undefined} onClick={why ? undefined : () => choose(menu.x, l.key)}><span>{l.label}{why && <small>{why}</small>}</span></button>;
        })}
        {menu && out && can(menu.x, out.key) && <><hr /><button type="button" role="menuitem" tabIndex={-1} className="dng" onClick={() => choose(menu.x, out.key)}>{out.label}</button></>}
      </Menu>
      {held && root && createPortal(
        <div className="kgl hb" data-landing={held.landing ? '' : undefined} aria-hidden="true">
          {out && can(held.x, out.key) && <div className="kout" data-lane={out.key} data-over={over === out.key ? '' : undefined}>{out.label}</div>}
          <div ref={ghost} className="kgh" style={{ width: held.w }} inert>
            {target && <span className="kgt" data-no={no ? '' : undefined}>{no && <Icon name="lock" size={14} />}{no || (target === out ? out.label : t('ui.board.to', { lane: target.label }))}</span>}
            <div className="kc"><span className="kco"><span>{card(held.x)}</span></span>{extra?.(held.x)}</div>
          </div>
        </div>, root)}
    </>
  );
}

function Cards<T>({ items, least, draw }: { items: readonly T[]; least: number; draw: (x: T) => ReactNode }) {
  const [rows, more] = useMore(items, 8, least);
  return <><ul>{rows.map(draw)}</ul>{more}</>;
}

/** The stream's box: 44 tall, its line kept clear of the top edge and seen even at nothing. */
const TALL = 44, TOP = 2, FOOT = 42;
/**
 * One stage's piece of the stream that runs across the heads of a board: as tall as the share of everyone who got that far, and
 * joined to its neighbours halfway, so the pieces read as one shape that narrows from stage to stage.
 */
export function Stream({ shares, at }: { shares: readonly number[]; at: number }) {
  const y = (i: number) => TOP + (1 - (shares[Math.max(0, Math.min(i, shares.length - 1))] ?? 0)) * (FOOT - TOP);
  const r = (n: number) => Math.round(n * 100) / 100;
  const here = y(at), before = (y(at - 1) + here) / 2, after = (here + y(at + 1)) / 2;
  const line = `M0,${r(before)} C12.5,${r((before + here) / 2)} 25,${r(here)} 50,${r(here)} C75,${r(here)} 87.5,${r((here + after) / 2)} 100,${r(after)}`;
  return <svg className="strm" viewBox={`0 0 100 ${TALL}`} preserveAspectRatio="none" aria-hidden="true"><path d={`${line} V${TALL} H0 Z`} /><path className="ln" d={line} /></svg>;
}
