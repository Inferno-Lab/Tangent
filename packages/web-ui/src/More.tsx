import { useState, type ReactNode } from 'react';
import { t } from './i18n';

/**
 * A long list the page already holds shows a page of it at a time: the rows to draw, and the "Show more" button that goes
 * under them (null once everything is shown). Lists the server pages use Previous and Next instead. `least` are always shown.
 */
export function useMore<T>(items: readonly T[], step = 20, least = 0): [T[], ReactNode] {
  const [asked, setN] = useState(step);
  const n = Math.max(asked, least);
  const left = items.length - n;
  const more = left > 0
    ? <button type="button" className="more" onClick={() => setN(n + step)}>{t('ui.more.show_more', { n: Math.min(step, left) })}<small>{t('ui.more.n_not_shown', { n: left })}</small></button>
    : null;
  return [items.slice(0, n), more];
}
