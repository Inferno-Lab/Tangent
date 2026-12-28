import { useQuery } from '@tanstack/react-query';
import { fmtMoney, fmtNumber, type BranchRow } from '@tangent/contracts';
import { EmptyNote, EmptyState, t } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { Card, Page } from '../../app/Page';

/** An owner's schools side by side: each gives only the figures it shares. */
export function BranchesPage() { const app = useApp();
  const q = useQuery({ queryKey: ['branches'], queryFn: app.api.branches });
  const rows = q.data?.rows ?? [];
  const lines = (r: BranchRow): [string, string, string][] => [
    ['students', t('admin.branches.students'), fmtNumber(r.students)],
    ['attendance', t('admin.branches.present'), r.present === null ? t('admin.branches.not_marked') : t('admin.branches.present_of', { n: r.present, of: r.marked })],
    ['fees', t('admin.branches.collected'), fmtMoney(r.collected, r.currency)], ['fees', t('admin.branches.due'), fmtMoney(r.due, r.currency)], ['fees', t('admin.branches.overdue'), fmtMoney(r.overdue, r.currency)],
    ['admissions', t('admin.branches.enquiries'), fmtNumber(r.enquiries)], ['staff', t('admin.branches.staff'), fmtNumber(r.staff)]];
  return (
    <Page title={t('admin.branches.title')} sub={q.data?.group || t('admin.branches.sub')} loading={q.isLoading} error={q.isError && !q.data ? { message: q.error.message, retry: () => void q.refetch() } : null}>
      {rows.length < 2 ? <EmptyState scene="branches" /> : <div className="cards">{rows.map((r) => { const shown = lines(r).filter(([k]) => r.shares.includes(k));
        return <Card key={r.slug} title={r.name} chip={r.here ? <span className="chip v">{t('admin.branches.this_school')}</span> : undefined}>
          {!r.reachable ? <EmptyNote icon="campus" title={t('admin.branches.not_shared')} /> : !shown.length ? <EmptyNote icon="campus" title={t('admin.branches.shares_nothing')} />
            : shown.map(([, k, v]) => <div key={k} className="kv"><span>{k}</span><b>{v}</b></div>)}
        </Card>; })}</div>}
    </Page>
  );
}
