import { useQuery } from '@tanstack/react-query';
import { t, NotYet } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { useHas } from '../../app/parts';

/** What every grown-up with this child must know (an allergy, a condition), on the child's record too. Written on the Health page. */
export function StudentHealth({ id }: { id: string }) {
  const app = useApp();
  const sees = useHas()('health') && app.user.permissions.includes('health.read');
  const q = useQuery({ queryKey: ['health', 'notes', id], queryFn: () => app.api.health.notes({ studentId: id }), enabled: sees });
  // Nothing written is nothing to know: the Health page holds the empty list and where to add. Notes that did not load are said.
  if (!q.data?.length && !(q.error && !q.data)) return null;
  return (
    <div>
      <h3>{t('admin.health.title')}</h3>
      {!q.data ? <NotYet q={q} /> : q.data.map((n) => (
        <div key={n.id} className="kv" style={{ alignItems: 'center' }}>
          <span style={{ overflowWrap: 'anywhere' }}>{n.text}{n.action && <small style={{ display: 'block', color: 'var(--ink3)', whiteSpace: 'pre-wrap' }}>{n.action}</small>}</span>
          <b><span className={`chip ${n.alert ? 'c' : ''}`}>{n.kindName}</span></b>
        </div>
      ))}
    </div>
  );
}
