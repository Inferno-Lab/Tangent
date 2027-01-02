import type { ReactNode } from 'react';
import { EmptyCard, PageScope, Presence, ToastSlot, type ToastProps, t, Skeleton } from '@tangent/web-ui';
import { useSettingsPending } from './kit';
import './pages.css';

interface PageProps {
  title: string;
  sub?: ReactNode;
  /** The page's verbs (Add, Export…), top right. */
  actions?: ReactNode;
  /** The page's tabs, in the bar under the title. */
  tabs?: ReactNode;
  /** What narrows the page (a class, a day, a period), in the same bar: after the tabs, or on its own. */
  filters?: ReactNode;
  children: ReactNode;
  overlays?: ReactNode;
  toast?: ToastProps | null;
  /** A query that failed: shows the error card instead of the page. */
  error?: { message: string; retry: () => void } | null;
  loading?: boolean;
}

/** The frame every admin page without its own board shares: title row, error and loading states, its dialogs and toast. */
export function Page({ title, sub, actions, tabs, filters, children, overlays, toast, error, loading: own }: PageProps) {
  const pending = useSettingsPending(), loading = own || pending;
  return (
    <PageScope page="p" overlays={<><Presence>{!pending && overlays}</Presence><ToastSlot toast={toast} /></>}>
      <main className="mn" aria-busy={loading || undefined}>
        <header className="hd rise">
          <div className="ht"><h1>{title}</h1>{sub != null && <p>{sub}</p>}</div>
          {actions && <div className="ha">{actions}</div>}
        </header>
        {(tabs || filters) && <div className="pbar rise">{tabs}{tabs && filters && <span className="grow"></span>}{filters}</div>}
        {error ? (
          <div style={{ maxWidth: 520 }}>
            <EmptyCard error title={title} chip={{ text: t('admin.page.couldn_t_load'), tone: 'c' }} icon="warning" heading={t('admin.page.that_didn_t_load')} body={error.message} actions={<button className="btn pri" onClick={error.retry}>{t('admin.page.try_again')}</button>} />
          </div>
        ) : loading ? <Skeleton kind="rows" rows={6} /> : children}
      </main>
    </PageScope>
  );
}

/** A white card with a title row. */
export function Card({ title, chip, children, span, style, id }: { title?: string; chip?: ReactNode; children: ReactNode; span?: string; style?: React.CSSProperties; id?: string }) {
  return (
    <div className={`card ${span ?? ''} rise`} style={style}>
      {/* A card with no padding (a list that runs to its edges) still keeps its heading off the edge. */}
      {title && <div className="ch" style={style?.padding === 0 ? { padding: '20px 20px 0' } : undefined}><h2 id={id}>{title}</h2>{chip}</div>}
      <div style={{ marginTop: title ? 12 : 0 }}>{children}</div>
    </div>
  );
}

/** Messages that vanish after a few seconds, for the result of a button press. */
export { useToast } from '@tangent/web-ui';
