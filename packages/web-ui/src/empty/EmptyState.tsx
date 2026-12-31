import { useEffect, useLayoutEffect, useRef } from 'react';
import { SPECTRUM_COLOURS } from '@tangent/contracts';
import { SCENE_CSS, SCENES, SCENE_WORDS } from './scenes';
import { t } from '../i18n';

export type EmptyScene = keyof typeof SCENES;

// Inside the scene the kit's text colours are the page's ink (on the web --t1..--t3 are motion timings): set on .hue, never on
// :host, where they replaced the host's own timings and its entrance never played.
// The page's spectrum classes cannot reach into the shadow root, so the scene carries its own (else every block is the brand
// colour). The boards' grey panels behind the words are dropped: the words sit on the card itself.
// They read the page's own spectrum variables (hue.css), which the shadow root inherits: the scene follows a theme switch and
// prints light like the rest of the page.
const SPECTRUM = SPECTRUM_COLOURS.map((c) => `.sp-${c}{--c:var(--sp-${c}-c);--cs:var(--sp-${c}-cs);--ci:var(--sp-${c}-ci)}`).join('');
// The scene card in the Nest look: a hairline and the old 28px corners; it rises and lifts from the host (empty.css). Every scene
// is the one empty-page size (--es-min, empty.css), its composition in the middle, whatever its board drew.
// A board's own min-height (380 to 460px) gives way to it; a split-panel scene (a side list beside the words) stretches to it.
const CARD = '.es{border-radius:28px;box-shadow:inset 0 0 0 1px var(--line);min-height:var(--es-min)!important;display:flex;flex-direction:column;justify-content:center}.es>.lay[style*="padding:0"]{flex:1}.es>.lay[style*="padding:0"]>.sc:first-child{padding-top:36px!important}';
// The picture says nothing in words: a name or a figure in it read as the school's own records. Each piece of text is drawn as a soft
// bar as wide as the word, in the word's own colour, and a counting figure as a short one.
const BARS =
  '.wd,.sc .ct{display:inline-block;vertical-align:middle;max-width:100%;height:min(.62em,20px);line-height:1;border-radius:1em;overflow:hidden;white-space:nowrap;background:currentColor;-webkit-text-fill-color:transparent;opacity:.16}.sc .ct{width:2ch}.sc .ct::after{content:none}.av .wd{display:none}.sc .kv{align-items:center}.sc .c{min-width:0}.sc .c>small{max-width:100%}.sc .per,.sc>.hd{min-width:0}.sc .bub{max-width:85%}';
const HOST = SPECTRUM + CARD + BARS + '[style*="background:var(--s2)"]:not(.ring){background:none!important}' + ':host{display:block;--fade:var(--t1) var(--es)}.hue{--t1:var(--ink);--t2:var(--ink2);--t3:var(--ink3);--shadow:var(--sh2);background:none;font-family:var(--fb)}.nolink .lk,.noact .acts .btn{display:none!important}' +
  // On a phone the picture stacks over the words and shrinks to the card (the boards drew only the wide layout; a four-column picture
  // ran out of the card's right edge on Flags, Billing, Requests and Certificates).
  '.lay,.lay>*{min-width:0}@media (max-width:760px){.lay{grid-template-columns:minmax(0,1fr)!important;padding:28px 20px!important;gap:24px!important}.sc{max-width:100%;overflow:hidden}.sc [style*="repeat(4,"]{grid-template-columns:repeat(2,minmax(0,1fr))!important}.sc [style*="repeat(6,"]{grid-template-columns:repeat(3,minmax(0,1fr))!important}.sc .c b{overflow-wrap:anywhere}}' +
  // The close button sits on the words' own box (the popup when the scene floats one), never out on the far card corner.
  '.float{position:relative}.x{position:absolute;top:10px;inset-inline-end:10px;z-index:2;width:34px;height:34px;border-radius:999px;border:0;display:grid;place-items:center;cursor:pointer;background:var(--s2);color:var(--ink2);transition:background var(--fade),color var(--fade)}.x:hover{background:var(--line);color:var(--ink)}.x:focus-visible{outline:2px solid var(--brand);outline-offset:2px}.float:has(.x) .ew{padding-inline-end:28px}';

/**
 * A page with nothing in it yet (Tangent Hue, design/hue/EMPTY-STATES.md): the approved composition for that page, its words
 * and one main button, with the scene moving in a 10 s loop (still under reduced motion). Show it only when the data is truly
 * empty: loading, errors and a filter with no match keep their own states. Without `onAction` (no permission) the button is
 * left out; `label` renames it where this product's next step differs from the board's.
 */
export function EmptyState({ scene, onAction, onLink, label, onClose }: { scene: EmptyScene; onAction?: () => void; onLink?: () => void; label?: string; onClose?: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const act = useRef({ onAction, onLink, onClose });
  act.current = { onAction, onLink, onClose };
  useLayoutEffect(() => {
    const el = host.current!;
    const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${SCENE_CSS}${HOST}</style><div class="hue${onLink ? '' : ' nolink'}${onAction ? '' : ' noact'}">${SCENES[scene]}</div>`;
    root.querySelector('.sc')?.setAttribute('aria-hidden', 'true');
    const text = document.createTreeWalker(root.querySelector('.es')!, NodeFilter.SHOW_TEXT), drawn: Text[] = [];
    while (text.nextNode()) {
      const n = text.currentNode as Text;
      if (n.data.trim() && !n.parentElement!.closest('.ew,.acts,.ct')) drawn.push(n);
    }
    for (const n of drawn) {
      const bar = document.createElement('span');
      bar.className = 'wd';
      n.replaceWith(bar);
      bar.append(n.data.trim());
    }
    // The board's words, in the reader's language (a line break in the heading stays one).
    const spot = { h: '.ew h2', p: '.ew p', b: '.acts .btn', l: '.acts .lk' } as const;
    for (const part of SCENE_WORDS[scene] ?? []) {
      const el = root.querySelector(spot[part]);
      if (el) el.replaceChildren(...t(`ui.scene.${scene}.${part}`).split('\n').flatMap((line, i) => (i ? [document.createElement('br'), line] : [line])));
    }
    const btn = root.querySelector('.acts .btn');
    if (label && btn) btn.textContent = label;
    if (onClose) {
      const x = document.createElement('button');
      x.className = 'x';
      x.setAttribute('aria-label', t('ui.empty_state.hide'));
      x.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
      (root.querySelector('.float') ?? root.querySelector('.es'))?.append(x);
    }
  }, [scene, !onLink, !onAction, !onClose, label]);
  useEffect(() => {
    const root = host.current!.shadowRoot!;
    const click = (e: Event) => {
      const t = (e.target as Element).closest('.btn, .lk, .x');
      if (!t) return;
      e.preventDefault();
      if (t.classList.contains('x')) act.current.onClose?.();
      else if (t.classList.contains('lk')) act.current.onLink?.(); else act.current.onAction?.();
    };
    root.addEventListener('click', click);
    return () => root.removeEventListener('click', click);
  }, []);
  // A welcome that can be put away (`onClose`): the caller remembers it, so it does not come back on every visit.
  return <div ref={host} className="es-host" />;
}
