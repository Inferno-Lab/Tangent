import { useEffect, useRef } from 'react';

/**
 * The routers' scroll rule (`scrollRestoration`): a new page starts at the top, and Back returns to where it was; a change of
 * the address's query only (a filter, an open drawer, a settings group) leaves the page where it is. Without it the router
 * treats every query change as a new page and jumps to the top.
 */
export function keepScrollWithinPage(): (o: { location: { pathname: string } }) => boolean {
  let last: string | null = null;
  return ({ location }) => {
    const moved = location.pathname !== last;
    last = location.pathname;
    return moved;
  };
}

/**
 * A section picked from a side list (a settings group, a report) starts at its top: its own scroller goes back to the start, and
 * when the page has been scrolled past its top (a stacked layout on a phone, a long report) the page moves just enough to show
 * it. The page is never sent to the very top.
 */
export function useStartsAtTop(ref: { current: HTMLElement | null }, key: unknown): void {
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const el = ref.current;
    if (!el) return;
    el.scrollTop = 0;
    if (el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start' });
  }, [key, ref]);
}
