import type { IconName } from './Icon';
import { Icon } from './Icon';
import { useEffect, useRef, useState } from 'react';
import { leavingProps, useLeaving, useReturnFocus } from './Presence';
import './palette.css';
import { t } from './i18n';

export interface PaletteHit {
  group: string;
  title: string;
  hint: string;
  href: string;
  keys?: string;
}

const ICON: Record<string, IconName> = {
  People: 'person',
  'Go to': 'timetable',
  Actions: 'bolt',
  Schools: 'grid',
};
/** A group's heading in the reader's language (the server sends its English as the key). */
const GROUP: Record<string, () => string> = {
  People: () => t('ui.palette.people'), 'Go to': () => t('ui.palette.go_to'), Actions: () => t('ui.palette.actions'), Schools: () => t('ui.palette.schools'),
};

export interface PaletteProps {
  hits: PaletteHit[];
  query: string;
  onQuery: (q: string) => void;
  onPick: (hit: PaletteHit) => void;
  onClose: () => void;
  placeholder?: string;
  empty?: string;
}

/** Search and commands in one box. Arrow keys move, Enter opens, Escape closes. */
export function Palette({ hits, query, onQuery, onPick, onClose, placeholder = t('ui.palette.search_people_money_notices_settings'), empty }: PaletteProps) {
  const [at, setAt] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  useEffect(() => setAt(0), [hits]);
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown') { e.preventDefault(); setAt((i) => Math.min(hits.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter' && hits[at]) onPick(hits[at]!);
  };
  return (
    <div className="pal" role="dialog" aria-modal="true" aria-label={t('ui.palette.search_and_commands')} onKeyDown={key}>
      <div className="pin">
        <Icon name="search" />
        <input ref={ref} value={query} onChange={(e) => onQuery(e.target.value)} placeholder={placeholder} aria-label={t('ui.palette.search')} />
        <span className="kbd">{t('ui.palette.esc')}</span>
      </div>
      {hits.map((p, i) => (
        <div key={`${p.group}-${p.href}-${i}`} style={{ display: 'contents' }}>
          {(i === 0 || hits[i - 1]!.group !== p.group) && <div className="pg">{GROUP[p.group]?.() ?? p.group}</div>}
          <button className={`po ${i === at ? 'act' : ''}`} onMouseEnter={() => setAt(i)} onClick={() => onPick(p)}>
            <span className="pic"><Icon name={ICON[p.group] ?? ICON.Actions} /></span>
            {p.title}
            <small>{p.keys ?? p.hint}</small>
          </button>
        </div>
      ))}
      {hits.length === 0 && <div className="none">{empty ?? t('ui.palette.no_matches_for', { query })}</div>}
      <div className="pf"><span>{t('ui.palette.move')}</span><span>{t('ui.palette.enter_opens')}</span><span style={{ marginInlineStart: 'auto' }}>{t('ui.palette.ctrl_k_anywhere')}</span></div>
    </div>
  );
}

/**
 * The search box over the page: Ctrl K, / or the search field open it. It sits 18% from the top in a layer that does not
 * move it, so it opens in place. Render it inside `<Presence>` so it fades out too.
 */
export function SearchDialog(props: PaletteProps) {
  const leaving = useLeaving();
  useReturnFocus(leaving);
  return (
    <>
      <div className="scrim now" onClick={leaving ? undefined : props.onClose} {...leavingProps(leaving)}></div>
      <div className="mod top" {...leavingProps(leaving)}>
        <div style={{ width: 'min(560px, 100%)' }}><Palette {...props} /></div>
      </div>
    </>
  );
}
