import type { ReactNode } from 'react';
import { fmtNumber, tx, type ImportBatchRow } from '@tangent/contracts';
import { Icon } from './Icon';
import { t } from './i18n';

/**
 * One import in a school's history (the console's Data tab, the admin's Moving in): what came in and from where, how many rows
 * were added, changed and left out, the file's own totals as label and value, and anything the import says to look at.
 */
export function ImportBatch({ b, kind, source, when, action }: { b: ImportBatchRow; kind: string; source: string; when: string; action?: ReactNode }) {
  const undone = !!b.undoneAt;
  return (
    <article className={`ibt ${undone ? 'off' : ''}`}>
      <header>
        <span>
          <b>{kind}{undone && <span className="chip">{t('ui.import_batch.undone')}</span>}</b>
          <small>{[b.fileName || t('ui.import_batch.typed'), source, b.byName, when].filter(Boolean).join(' · ')}</small>
        </span>
        {action}
      </header>
      <div className="ibt-s">
        <span className="g"><b className="num">{fmtNumber(b.created)}</b>{t('ui.import_batch.added')}</span>
        <span><b className="num">{fmtNumber(b.updated)}</b>{t('ui.import_batch.updated')}</span>
        {b.skipped > 0 && <span className="a"><b className="num">{fmtNumber(b.skipped)}</b>{t('ui.import_batch.left_out')}</span>}
      </div>
      {b.totals.length > 0 && (
        <dl className="ibt-d">{b.totals.map((x) => <div key={x.label}><dt>{tx(x.label)}</dt><dd className="num">{/^\d+$/.test(x.value) ? fmtNumber(Number(x.value)) : x.value}</dd></div>)}</dl>
      )}
      {b.notes.map((n) => <p key={n} className="ibt-w"><Icon name="warning" size={16} />{n}</p>)}
    </article>
  );
}
