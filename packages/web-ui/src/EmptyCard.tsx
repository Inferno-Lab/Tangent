import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import { Illustration, type Scene } from './illustrations/Illustration';
import './empty.css';
import { t } from './i18n';

export interface EmptyCardProps {
  /** The name of the thing that is empty, shown in the card's header. */
  title: string;
  chip?: { text: string; tone: 'v' | 'c' | 'a' | 'g' };
  /** The icon in the tile; an error shows the warning sign. */
  icon?: IconName;
  /** A spot illustration of its own, when the icon's picture is not the right one. */
  art?: Scene;
  heading: string;
  body: string;
  actions?: ReactNode;
  error?: boolean;
  /** The card is the whole page (a gate, a link that opened nothing): its title is the page's heading. */
  page?: boolean;
  children?: ReactNode;
}

/**
 * What is not a page with nothing in it yet (that is EmptyState): an error, a page someone may not open, a search or filter
 * with no match, an empty list inside a page that has data. A spot illustration (or an icon tile), one honest sentence and the next step.
 */
/** The Nest spot illustration for an empty card's icon: the picture is what makes an empty card feel looked after. */
const ART: Partial<Record<IconName, Scene>> = {
  warning: 'torn-page', lock: 'padlock', search: 'search-paper', people: 'register', mail: 'envelope', invoices: 'receipt',
  homework: 'notebooks', checkCircle: 'checklist', calendar: 'calendar',
};

export function EmptyCard({ title, chip, icon, art, heading, body, actions, error, page, children }: EmptyCardProps) {
  return (
    <article className={`es ${error ? 'es-err' : ''}`}>
      <div className="eh"><b {...(page ? { role: 'heading', 'aria-level': 1 } : {})}>{title}</b>{chip && <span className={`chip ${chip.tone}`}>{chip.text}</span>}</div>
      <div className="eb">
        {(() => {
          const name = error ? 'warning' : icon ?? 'info';
          const scene = error ? ART.warning : art ?? ART[name];
          return scene ? <div className="art"><Illustration scene={scene} /></div> : <span className="eic"><Icon name={name} size={24} /></span>;
        })()}
        <h3>{heading}</h3>
        <p>{body}</p>
        {children}
        {actions && <div className="es-act">{actions}</div>}
      </div>
    </article>
  );
}

/** A page that does not exist: the big 404 on the deep colour, and two ways on. */
export function NotFoundTile({ home, onHome, onSearch }: { home: string; onHome: () => void; onSearch: () => void }) {
  return (
    <article className="es-nf" aria-label={t('ui.empty_card.page_not_found')}>
      <div style={{ position: 'relative' }}>
        <div className="n">4<span>0</span>4</div>
        <h3 role="heading" aria-level={1}>{t('ui.empty_card.this_page_isn_t_here')}</h3>
        <p>{t('ui.empty_card.the_link_may_be_old')}</p>
        <div className="es-act">
          <a className="btn wht" href={home} onClick={(e) => { e.preventDefault(); onHome(); }}><Icon name="caretLeft" />{t('ui.empty_card.back_to_the_dashboard')}</a>
          <button className="btn ond" onClick={onSearch}>{t('ui.empty_card.search')}<span className="kbd">{t('ui.empty_card.ctrl_k')}</span></button>
        </div>
      </div>
      <div style={{ position: 'relative' }}><Illustration scene="torn-page" /></div>
    </article>
  );
}

/**
 * A page that failed while drawing (the routers' error screen): inside the shell, so the menu still works, with a way to try again.
 * The error is already reported to the console's error book; its words are shown small, for whoever reports it.
 */
export function PageCrash({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div style={{ padding: 24 }}>
      <EmptyCard error title={t('ui.empty_card.this_page')} chip={{ text: t('ui.empty_card.did_not_open'), tone: 'c' }} heading={t('ui.empty_card.something_went_wrong_on_this')}
        body={t('ui.empty_card.it_has_been_reported_try')} actions={<button className="btn pri" onClick={onRetry}>{t('ui.empty_card.try_again')}</button>}>
        {message && <p className="help" style={{ overflowWrap: 'anywhere' }}>{message}</p>}
      </EmptyCard>
    </div>
  );
}

/**
 * The empty state of a small piece inside a page that has data: a tab's list, a card's list, a search or filter with no
 * match. A dashed slot with an icon, what will appear here, and the next step when there is one. Never a bare grey line.
 */
export function EmptyNote({ icon = 'info', title, body, action }: { icon?: IconName; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="en" role="status">
      <span className="eni"><Icon name={icon} size={20} /></span>
      <span className="ent"><b>{title}</b>{body && <small>{body}</small>}</span>
      {action && <span className="ena">{action}</span>}
    </div>
  );
}
