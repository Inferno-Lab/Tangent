import { useEffect, useRef, type CSSProperties } from 'react';
import { Icon } from '../Icon';
import { t } from '../i18n';

/** What the sign-in panel shows: a school's day, a preschool's building blocks, or (the console) one line that runs every school. */
export type LoginScene = 'day' | 'blocks' | 'fleet';

const em = (n: number) => `${+n.toFixed(2)}em`;

/** The moves a scene makes itself, which the browser runs off the page's own thread. Someone who asked for less motion keeps its first picture. */
function useMoves(moves: (box: HTMLElement) => Animation[]) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const running = moves(box.current!);
    return () => running.forEach((m) => m.cancel());
  }, []);
  return box;
}

/* The school: its timetable flows past "now"; a lesson lights up as it begins and is ticked as it ends, down the classes. */

const PERIOD = 15, BREAK = 5.2, GAP = 0.8, SECONDS = 7;
type Cell = [subject: string, periods?: number];
// A day is three stretches with a break between them; every class has the same bells and its own lessons.
const DAY: Cell[][][] = [
  [[['maths'], ['science', 2]], [['history'], ['english']], [['sport', 2]]],
  [[['english', 2], ['art']], [['maths'], ['science']], [['music'], ['history']]],
  [[['science'], ['maths'], ['english']], [['computers', 2]], [['geography'], ['maths']]],
  [[['geography'], ['english'], ['maths']], [['sport'], ['history']], [['science', 2]]],
  [[['art', 2], ['history']], [['english'], ['maths']], [['computers'], ['music']]],
  [[['maths'], ['music'], ['science']], [['geography'], ['english']], [['art', 2]]],
];
const width = (periods: number) => periods * (PERIOD + GAP);
const STRETCH = [3, 2, 2];
const starts = STRETCH.map((_, i) => STRETCH.slice(0, i).reduce((x, n) => x + width(n) + BREAK + GAP, 0));
const LENGTH = starts[2]! + width(2) + BREAK + GAP;
const LOOP = (LENGTH / width(1)) * SECONDS;

function Lessons({ lit = false, at = 0 }: { lit?: boolean; at?: number }) {
  const ends = (x: number, row: number) => (at ? undefined : { '--at': `${((x / LENGTH) * LOOP + row * 0.07).toFixed(2)}s` }) as CSSProperties | undefined;
  return (
    <div className="la-copy" style={{ insetInlineStart: em(at * LENGTH) }}>
      {DAY.map((row, r) => row.map((cells, s) => {
        let x = starts[s]!;
        return cells.map(([subject, n = 1], c) => {
          const left = x;
          x += width(n);
          return (
            <span key={`${s}${c}`} className={`la-c k${(r + c + s) % 3} ${r > 2 ? 'low' : ''}`} style={{ insetInlineStart: em(left), top: `${(r * 100) / 6}%`, width: em(width(n) - GAP) }}>
              <b>{t(`ui.login_art.${subject}`)}</b>{lit && <i className={at ? 'on' : ''} style={ends(x, r)}><Icon name="check" size={14} /></i>}
            </span>
          );
        });
      }))}
      {STRETCH.map((n, s) => <span key={s} className="la-b" style={{ insetInlineStart: em(starts[s]! + width(n)), width: em(BREAK) }}><b>{t(s === 0 ? 'ui.login_art.break' : s === 1 ? 'ui.login_art.lunch' : 'ui.login_art.home')}</b></span>)}
    </div>
  );
}

function Day() {
  const loop = { '--loop': `${LOOP.toFixed(2)}s`, '--len': em(-LENGTH) } as CSSProperties;
  return (
    <div className="la-day" style={loop}>
      <div className="la-run"><Lessons /><Lessons at={1} /></div>
      <div className="la-past"><div className="la-run"><Lessons lit at={-1} /><Lessons lit /></div></div>
      <i className="la-now" />
    </div>
  );
}

/* The preschool: one set of blocks that is a house with its tree, then a boat, then a rocket. */

// Width and height; then the middle of the block in each picture, from the middle of the table's edge, and its turn.
type Place = [x: number, y: number, turn?: number];
const BLOCKS: { k: string; sp?: string; w: number; h: number; at: [Place, Place, Place] }[] = [
  { k: 'sq', w: 16, h: 16, at: [[-4, -8], [23, -8], [-2, -23]] },
  { k: 'disc sun', w: 8, h: 8, at: [[20, -37], [-21, -36], [-2, -24]] },
  { k: 'roof', sp: 'sp-indigo', w: 19, h: 10, at: [[-4, -21], [23, -21], [-2, -36]] },
  { k: 'arch sun', w: 7, h: 9.5, at: [[-4, -4.75], [23, -4.75], [-2, -10.25, 180]] },
  { k: 'beam', sp: 'sp-rose', w: 3.6, h: 15, at: [[-24, -7.5], [-5, -19.5], [24, -7.5]] },
  { k: 'half', sp: 'sp-teal', w: 20, h: 10, at: [[-24, -19.8, 180], [-5, -5, 180], [-24, -5]] },
  { k: 'quarter', sp: 'sp-green', w: 10, h: 10, at: [[-29, -29.8], [-12, -22], [-15, -20]] },
  { k: 'quarter', sp: 'sp-teal', w: 10, h: 10, at: [[-19, -29.8, 90], [2, -22, 90], [11, -20, 90]] },
  { k: 'beam', sp: 'sp-indigo', w: 17, h: 3.6, at: [[19, -6.8], [-5, -11.9], [24, -16.8]] },
  { k: 'cube', w: 5, h: 5, at: [[13.5, -2.5], [-24, -2.5], [19, -21.1]] },
  { k: 'cube', sp: 'sp-rose', w: 5, h: 5, at: [[24.5, -2.5], [-30, -2.5, 90], [29, -21.1]] },
];
const HOLD = 4200, MOVE = 1500, LAG = 45;
const place = ([x, y, turn = 0]: Place) => `translate(${x}em,${y}em) rotate(${turn}deg)`;

function Blocks() {
  const box = useMoves((el) => [...el.children].map((block, i) => {
    const loop = (HOLD + MOVE) * 3, at = BLOCKS[i]!.at;
    return block.animate([...at, at[0]].flatMap((p, n) => [
      { transform: place(p), offset: ((HOLD + MOVE) * n) / loop },
      ...(n < 3 ? [{ transform: place(p), offset: ((HOLD + MOVE) * n + HOLD) / loop, easing: 'cubic-bezier(.7,0,.15,1)' }] : []),
    ]), { duration: loop, iterations: Infinity, delay: i * LAG });
  }));
  return (
    <div className="la-blocks">
      <i className="la-table" />
      <div className="la-set" ref={box}>
        {BLOCKS.map((b, i) => (
          <span key={i} className={`la-k ${b.k} ${b.sp ?? ''}`} style={{ width: em(b.w), height: em(b.h), margin: `${em(-b.h / 2)} 0 0 ${em(-b.w / 2)}`, transform: place(b.at[0]), '--i': BLOCKS.length - i } as CSSProperties}>
            {b.k === 'roof' && <svg viewBox="0 0 19 10"><path d="M8.2.7a2 2 0 0 1 2.6 0l7.6 7.1A1.25 1.25 0 0 1 17.6 10H1.4a1.25 1.25 0 0 1-.8-2.2z" /></svg>}
            {b.k === 'arch sun' && <svg viewBox="0 0 7 9.5"><path d="M0 3.5a3.5 3.5 0 0 1 7 0v5.4a.6.6 0 0 1-.6.6H5.5V4.2a2 2 0 0 0-4 0v5.3H.6a.6.6 0 0 1-.6-.6z" /></svg>}
          </span>
        ))}
      </div>
    </div>
  );
}

/* The console: one line runs round every school's wheel and turns them all. What goes out along it reaches each school in turn. */

// The line is tangent to every wheel; `at` is how far along it a wheel's middle is, `r` the line's own radius there.
const LINE = 'M-120 62L-28.09 16.72A7 7 0 0 1 -18.07 23.97L-20.91 44.25A9 9 0 1 0 -3.18 43.73L-6.28 28.26A11.5 11.5 0 1 1 16.36 27.77L13.27 47.61A5.8 5.8 0 1 0 24.76 47.81L22.25 26.81A6.8 6.8 0 0 1 31.93 19.87L120 62';
const LINE_LENGTH = 398.56, SPEED = 7, BEADS = 7, DRAW = 2.1;
const WHEELS = [
  { sp: 'sp-orange', x: -25, y: 23, r: 7, at: 110.04, n: 12, d: 'M0 0L-1.6 -5.4L0 -8.4L1.6 -5.4z' },
  { sp: 'sp-teal', x: -12, y: 45.5, r: 9, at: 153.76, back: true, n: 4, d: 'M0 0A4.3 4.3 0 0 1 0 -8.6z' },
  { sp: 'sp-indigo', x: 5, y: 26, r: 11.5, at: 205.29, n: 8, d: 'M0 0Q3.5 -4.6 0 -8.7Q-3.5 -4.6 0 0z' },
  { sp: 'sp-rose', x: 19, y: 48.5, r: 5.8, at: 255.35, back: true, n: 1, d: 'M-4 -5.8H4A1.8 1.8 0 0 1 5.8 -4V4A1.8 1.8 0 0 1 4 5.8H-4A1.8 1.8 0 0 1 -5.8 4V-4A1.8 1.8 0 0 1 -4 -5.8zM0 -3.7L3.7 0L0 3.7L-3.7 0z' },
  { sp: 'sp-blue', x: 29, y: 26, r: 6.8, at: 293.68, n: 1, d: 'M-4.8 -6.1H4.8a1.3 1.3 0 0 1 0 2.6H-4.8a1.3 1.3 0 0 1 0 -2.6zM-6.4 -1.3H6.4a1.3 1.3 0 0 1 0 2.6H-6.4a1.3 1.3 0 0 1 0 -2.6zM-4.8 3.5H4.8a1.3 1.3 0 0 1 0 2.6H-4.8a1.3 1.3 0 0 1 0 -2.6z' },
];

function Fleet() {
  const loop = LINE_LENGTH / SPEED, every = loop / BEADS;
  const box = useMoves((el) => {
    const line = el.querySelector('path')!;
    const way = Array.from({ length: 321 }, (_, i) => { const p = line.getPointAtLength((LINE_LENGTH * i) / 320); return { transform: `translate(${p.x.toFixed(2)}em,${p.y.toFixed(2)}em)` }; });
    return [...el.querySelectorAll('.la-bead')].map((bead, i) => bead.animate(way, { duration: loop * 1000, iterations: Infinity, delay: -i * every * 1000 }));
  });
  return (
    <div className="la-fleet dark" ref={box}>
      <svg className="la-line" viewBox="-120 0 240 80"><path pathLength={1} d={LINE} /></svg>
      {WHEELS.map((w) => (
        <span key={w.sp} className={`la-w ${w.sp}`} style={{ insetInlineStart: em(w.x - w.r + 0.9), top: em(w.y - w.r + 0.9), width: em((w.r - 0.9) * 2), height: em((w.r - 0.9) * 2),
          '--in': `${((w.at / LINE_LENGTH) * DRAW - 0.1).toFixed(2)}s`, '--at': `${((w.at / SPEED) % every).toFixed(2)}s`, '--every': `${every.toFixed(3)}s` } as CSSProperties}>
          <svg viewBox="-10 -10 20 20" style={{ animationDuration: `${((2 * Math.PI * w.r) / SPEED).toFixed(2)}s`, animationDirection: w.back ? 'reverse' : undefined }}>
            <circle r="10" />
            {Array.from({ length: w.n }, (_, i) => <path key={i} className={i % 2 ? 'd' : ''} fillRule="evenodd" transform={`rotate(${(i * 360) / w.n})`} d={w.d} />)}
          </svg>
        </span>
      ))}
      <div className="la-beads">{Array.from({ length: BEADS }, (_, i) => <i key={i} className="la-bead" />)}</div>
    </div>
  );
}

export function LoginArt({ scene }: { scene: LoginScene }) {
  return <div className="la" aria-hidden="true" dir="ltr">{scene === 'day' ? <Day /> : scene === 'blocks' ? <Blocks /> : <Fleet />}</div>;
}
