import { MARK_PATH, MARK_VIEW_BOX } from './tangent-mark';

const SIZE = 64;
/** The school's logo stays for this long, then Tangent's mark for less: the tab is the school's. */
const SCHOOL_MS = 7000;
const TANGENT_MS = 1600;
const STEPS = 8;
const STEP_MS = 32;

type Face = CanvasImageSource;

/** Tangent's mark on its ink tile, as the tab icon of the console. */
function tangentFace(): Face {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const g = c.getContext('2d')!;
  g.beginPath();
  g.roundRect(0, 0, SIZE, SIZE, 14);
  g.fillStyle = '#111111';
  g.fill();
  const [x, y, w, h] = MARK_VIEW_BOX.split(' ').map(Number) as [number, number, number, number];
  const k = (SIZE * 0.78) / w;
  g.translate(SIZE / 2 - (x + w / 2) * k, SIZE / 2 - (y + h / 2) * k);
  g.scale(k, k);
  g.fillStyle = '#FFFFFF';
  g.fill(new Path2D(MARK_PATH), 'evenodd');
  return c;
}

/** One frame of a tile turning over: its width is the cosine of the turn, so it slows at its edges as a real one does. */
function frame(face: Face, turn: number): string {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const w = Math.max(2, SIZE * Math.cos((turn * Math.PI) / 2));
  c.getContext('2d')!.drawImage(face, (SIZE - w) / 2, 0, w, SIZE);
  return c.toDataURL('image/png');
}

/**
 * The tab wears the school's logo, which now and then turns over to Tangent's mark and back. Browsers do not play a GIF as a tab
 * icon (only Firefox does), so the frames are drawn once and swapped. A tab in the background, or under reduced motion, rests on
 * the school's logo. Whatever fails leaves the icon the page came with.
 */
export function schoolTab(icon: string): void {
  const link = document.querySelector<HTMLLinkElement>('link[rel=icon]');
  if (!link) return;
  const logo = new Image(SIZE, SIZE);
  logo.crossOrigin = 'anonymous';
  logo.onload = () => {
    link.href = icon;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let out: string[], back: string[];
    try {
      const turns = Array.from({ length: STEPS }, (_, i) => (i + 1) / STEPS);
      const mark = tangentFace();
      const school = [0, ...turns].map((t) => frame(logo, t));
      const ours = [0, ...turns].map((t) => frame(mark, t));
      out = [...school, ...ours.slice(0, -1).reverse()];
      back = [...ours, ...school.slice(0, -1).reverse()];
    } catch { return; }
    let timer = 0;
    const play = (frames: string[], i: number, then: () => void) => {
      if (i === frames.length) return then();
      link.href = frames[i]!;
      timer = window.setTimeout(() => play(frames, i + 1, then), STEP_MS);
    };
    const rest = () => { timer = window.setTimeout(() => play(out, 0, () => { timer = window.setTimeout(() => play(back, 0, rest), TANGENT_MS); }), SCHOOL_MS); };
    const watch = () => {
      clearTimeout(timer);
      link.href = back.at(-1)!;
      if (!document.hidden) rest();
    };
    document.addEventListener('visibilitychange', watch);
    watch();
  };
  logo.src = icon;
}
