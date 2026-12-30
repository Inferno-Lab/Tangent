import { useEffect, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { CONSOLE_HUE, WEB_NEUTRALS, hueCss } from '@tangent/contracts';

export type Theme = 'light' | 'dark';
const KEY = 'tangent.theme';
const listeners = new Set<() => void>();
/** The phone browser's own bar, in the page's colour. */
const THEME_BAR = { light: WEB_NEUTRALS.light.bg!, dark: WEB_NEUTRALS.dark.bg! };

function read(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch { /* storage can be blocked */ }
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

let current: Theme = read();
if (typeof matchMedia !== 'undefined') {
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    try { if (localStorage.getItem(KEY)) return; } catch { /* ignore */ }
    current = read();
    show();
    listeners.forEach((l) => l());
  });
}

/** The page's own colours (the canvas behind everything, the phone browser's bar) follow the theme too. */
function show(): void {
  document.documentElement.dataset.theme = current;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', THEME_BAR[current]);
}

// Where the switch was pressed: the new theme opens from there. A key press has no place of its own, so the button's middle is it.
let from = { x: 0, y: 0 };
if (typeof addEventListener !== 'undefined') {
  addEventListener('click', (e) => {
    const r = e.detail ? null : (e.target as Element).getBoundingClientRect?.();
    from = r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: e.clientX, y: e.clientY };
  }, true);
}

/** Dark opens as a circle over the light page, and folds back into the switch when light returns. At once under reduced motion. */
export function setTheme(t: Theme | null): void {
  try { if (t) localStorage.setItem(KEY, t); else localStorage.removeItem(KEY); } catch { /* ignore */ }
  const was = current;
  current = read();
  // Everything swaps in the same frame: without this, each element fades its own colours and cards flash grey.
  const root = document.documentElement;
  const swap = () => {
    root.classList.add('theme-swap');
    show();
    flushSync(() => listeners.forEach((l) => l()));
  };
  const settle = () => { root.classList.remove('theme-swap'); delete root.dataset.to; };
  if (was === current || !document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    swap();
    requestAnimationFrame(() => requestAnimationFrame(settle));
    return;
  }
  root.dataset.to = current;
  const seen = document.startViewTransition(swap);
  const { x, y } = from;
  const edge = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const circle = [`circle(0px at ${x}px ${y}px)`, `circle(${edge}px at ${x}px ${y}px)`];
  const dark = current === 'dark';
  void seen.ready.then(() => root.animate({ clipPath: dark ? circle : circle.reverse() }, {
    duration: 560, easing: 'cubic-bezier(.45,0,.15,1)', fill: 'both', pseudoElement: `::view-transition-${dark ? 'new' : 'old'}(root)`,
  })).catch(() => undefined);
  void seen.finished.finally(settle);
}

/** Puts a seed's colours (Tangent Hue) on every `.nest` on the page, portals and sign-in pages included. hue.css holds the console's. */
export function useHue(hue: number | undefined): void {
  const css = hue === undefined || hue === CONSOLE_HUE ? '' : hueCss(hue, '.nest.nest');
  useEffect(() => {
    let tag = document.getElementById('tangent-theme');
    if (!css) { tag?.remove(); return; }
    if (!tag) { tag = document.createElement('style'); tag.id = 'tangent-theme'; document.head.append(tag); }
    tag.textContent = css;
  }, [css]);
}

/** The theme follows the device unless a person has chosen one. The `.nest` root gets the `dark` class from it. */
export function useTheme(): { theme: Theme; cls: string; toggle: () => void } {
  const theme = useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => current, () => 'light' as Theme);
  return { theme, cls: theme === 'dark' ? 'dark' : '', toggle: () => setTheme(theme === 'dark' ? 'light' : 'dark') };
}
