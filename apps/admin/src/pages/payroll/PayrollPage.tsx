import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fmtDate, fmtMoney, schoolToday, taxYearOf, taxYearSpan, type PayRun, type PayRunStatus, type StaffPay } from '@tangent/contracts';
import { Dialog, EmptyCard, EmptyNote, EmptyState, ErrorLine, FormError, MonthField, SelectField, confirmFirst, saveFile, t, useShake } from '@tangent/web-ui';
import { PayEdit } from './PayEdit';
import { useApp } from '../../app/context';
import { Card, Page, useToast } from '../../app/Page';
import { AddBtn, problem, useSetting } from '../../app/kit';
import { usePageTabs } from '../../app/tabs';

type Tab = 'runs' | 'pay';
type Say = (m: string, tone?: 'ok' | 'bad') => void;
const STATUS: Record<PayRunStatus, [word: string, tone: string]> = {
  draft: ['admin.payroll.draft', 'a'], waiting: ['admin.payroll.waiting', 'v'], approved: ['admin.payroll.approved', 'g'], paid: ['admin.payroll.paid', 'g'],
};
const monthName = (m: string) => fmtDate(`${m}-01`, 'month');
const thisMonth = () => schoolToday().slice(0, 7);

/** Payroll: each month's pay (worked out, approved by a second person, paid by a bank file) and each person's pay. */
export function PayrollPage() {
  const app = useApp();
  const { toast, say } = useToast();
  const { tab: at, tabs } = usePageTabs('/payroll');
  const tab = (at || 'runs') as Tab;
  const canManage = app.user.permissions.includes('payroll.manage');
  const [making, setMaking] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Page title={t('admin.payroll.title')} sub={t('admin.payroll.sub')} toast={toast} tabs={tabs}
      actions={canManage && tab === 'runs' ? <AddBtn onClick={() => setMaking(true)}>{t('admin.payroll.work_out')}</AddBtn> : undefined}
      overlays={<>
        {making && <MakeRun onClose={() => setMaking(false)} onDone={(id) => { setMaking(false); setOpen(id); }} />}
        {open && <RunView id={open} canManage={canManage} say={say} onClose={() => setOpen(null)} />}
      </>}>
      {tab === 'runs' && <Runs canManage={canManage} onMake={() => setMaking(true)} onOpen={setOpen} />}
      {tab === 'pay' && <Pays canManage={canManage} say={say} />}
    </Page>
  );
}

function Runs({ canManage, onMake, onOpen }: { canManage: boolean; onMake: () => void; onOpen: (id: string) => void }) {
  const app = useApp();
  const q = useQuery({ queryKey: ['payroll-runs'], queryFn: () => app.api.payroll.runs() });
  if (q.isLoading) return null;
  if (q.isError) return <EmptyCard error title={t('admin.payroll.title')} heading={t('admin.payroll.did_not_load')} body={(q.error as Error).message} actions={<button className="btn pri" onClick={() => void q.refetch()}>{t('admin.settings_view.try_again')}</button>} />;
  const runs = q.data ?? [];
  if (!runs.length) return <div><EmptyState scene="payroll" onAction={canManage ? onMake : undefined} /></div>;
  return (
    <Card style={{ padding: 0 }} title={t('admin.payroll.months')}>
      <div className="lscroll">{runs.map((r) => <RunRow key={r.id} r={r} onOpen={() => onOpen(r.id)} />)}</div>
    </Card>
  );
}

function RunRow({ r, onOpen }: { r: PayRun; onOpen: () => void }) {
  const [word, tone] = STATUS[r.status];
  return (
    <div className="rw" style={{ display: 'flex', gap: 10, alignItems: 'center', height: 'auto', minHeight: 56, padding: '8px 20px', flexWrap: 'wrap' }}>
      <span style={{ flex: '1 1 200px', minWidth: 0 }}>
        <b style={{ font: '700 14px/1.3 var(--fb)' }}>{monthName(r.month)}</b>
        <small className="help" style={{ display: 'block', margin: 0 }}>{t('admin.payroll.people_paid', { n: r.people, net: fmtMoney(r.net) })}</small>
      </span>
      <span className={`chip ${tone}`}>{t(word)}</span>
      <button type="button" className="btn sm" onClick={onOpen}>{t('admin.payroll.open')}</button>
    </div>
  );
}

function MakeRun({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const app = useApp();
  const qc = useQueryClient();
  const shake = useShake();
  const [month, setMonth] = useState(thisMonth());
  const [err, setErr] = useState<Record<string, string>>({});
  const make = useMutation({
    mutationFn: () => app.api.payroll.make(month),
    onSuccess: (r) => { void qc.invalidateQueries({ queryKey: ['payroll-runs'] }); onDone(r.id); },
    onError: (e) => { setErr(problem(e)); shake.hit(); },
  });
  return (
    <Dialog title={t('admin.payroll.work_out')} onClose={onClose} width={480} shake={shake.cls}>
      <div className="stack">
        <p className="help" style={{ margin: 0 }}>{t('admin.payroll.work_out_help')}</p>
        <MonthField label={t('admin.payroll.month')} value={month} onChange={setMonth} max={thisMonth()} />
        <FormError err={err} />
        <div className="tgrow" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>{t('admin.payroll.cancel')}</button>
          <button type="button" className="btn pri" disabled={make.isPending} onClick={() => make.mutate()}>{make.isPending ? t('admin.payroll.working') : t('admin.payroll.work_it_out')}</button>
        </div>
      </div>
    </Dialog>
  );
}

/** One month: its payslips, and what can be done with it by where it is (worked out, waiting, approved, paid). */
function RunView({ id, canManage, say, onClose }: { id: string; canManage: boolean; say: Say; onClose: () => void }) {
  const app = useApp();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['payroll-run', id], queryFn: () => app.api.payroll.run(id) });
  const [err, setErr] = useState('');
  const after = (m?: string) => { void qc.invalidateQueries({ queryKey: ['payroll-runs'] }); void qc.invalidateQueries({ queryKey: ['payroll-run', id] }); setErr(''); if (m) say(m); };
  const fail = (e: unknown) => setErr((e as Error).message);
  const again = useMutation({ mutationFn: () => app.api.payroll.make(q.data!.month), onSuccess: () => after(t('admin.payroll.worked_out_again')), onError: fail });
  const approve = useMutation({ mutationFn: () => app.api.payroll.approve(id), onSuccess: (r) => after(r.status === 'waiting' ? t('admin.payroll.sent_for_approval') : t('admin.payroll.approved_now')), onError: fail });
  const paid = useMutation({ mutationFn: () => app.api.payroll.paid(id), onSuccess: () => after(t('admin.payroll.marked_paid')), onError: fail });
  const remove = useMutation({ mutationFn: () => app.api.payroll.remove(id), onSuccess: () => { after(t('admin.payroll.removed')); onClose(); }, onError: fail });
  const file = async (get: () => Promise<Blob>, name: string) => { try { saveFile(await get(), name); } catch (e) { fail(e); } };
  const r = q.data;
  const busy = again.isPending || approve.isPending || paid.isPending || remove.isPending;
  return (
    <Dialog title={r ? t('admin.payroll.pay_for', { month: monthName(r.month) }) : t('admin.payroll.title')} onClose={onClose} width={860}>
      {q.isError ? <EmptyNote icon="warning" title={t('admin.payroll.did_not_load')} body={(q.error as Error).message} /> : !r ? null : (
        <div className="stack">
          <div className="tgrow" style={{ gap: 8 }}>
            <span className={`chip ${STATUS[r.status][1]}`}>{t(STATUS[r.status][0])}</span>
            <span className="chip">{t('admin.payroll.earned_n', { n: fmtMoney(r.gross) })}</span>
            <span className="chip">{t('admin.payroll.taken_off_n', { n: fmtMoney(r.deductions) })}</span>
            <span className="chip g">{r.status === 'paid' ? t('admin.payroll.paid_n', { n: fmtMoney(r.net) }) : t('admin.payroll.to_pay_n', { n: fmtMoney(r.net) })}</span>
            {r.employer > 0 && <span className="chip">{t('admin.payroll.school_adds_n', { n: fmtMoney(r.employer) })}</span>}
          </div>
          <p className="help" style={{ margin: 0 }}>
            {r.status === 'draft' ? (r.secondPerson ? t('admin.payroll.draft_help_second') : t('admin.payroll.draft_help'))
              : r.status === 'waiting' ? t('admin.payroll.waiting_help')
              : r.status === 'approved' ? t('admin.payroll.approved_help', { name: r.approvedBy ?? '' })
              : t('admin.payroll.paid_help', { date: fmtDate(r.paidOn!, 'dayYear') })}
          </p>
          {r.missing.length > 0 && r.status === 'draft' && <p className="help" style={{ margin: 0 }}>{t('admin.payroll.missing', { n: r.missing.length })}</p>}
          {err && <ErrorLine>{err}</ErrorLine>}
          {!r.slips.length ? <EmptyNote icon="staff" title={t('admin.payroll.no_slips')} body={t('admin.payroll.no_slips_body')} /> : (
            <div className="rows lscroll">{r.slips.map((s) => (
              <div key={s.id} className="row wrap" style={{ gap: 8 }}>
                <span className="grow">
                  <b>{s.name}</b>
                  <small>{[s.designation, t('admin.payroll.days_paid', { paid: s.days.paid, of: s.days.base })].filter(Boolean).join(' · ')}</small>
                  <small style={{ overflowWrap: 'anywhere' }}>{s.lines.filter((l) => l.kind !== 'earning').map((l) => `${l.name} ${fmtMoney(l.amount)}`).join(' · ')}</small>
                </span>
                {/* The amounts and the button wrap together, never the button alone. */}
                <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  <span className="chip">{t('admin.payroll.earned_n', { n: fmtMoney(s.gross) })}</span>
                  <span className="chip g">{r.status === 'paid' ? t('admin.payroll.paid_n', { n: fmtMoney(s.net) }) : t('admin.payroll.to_pay_n', { n: fmtMoney(s.net) })}</span>
                  <button type="button" className="btn sm" onClick={() => void file(() => app.api.payroll.slip(s.id), `payslip-${r.month}-${s.name}.pdf`)}>{t('admin.payroll.payslip')}</button>
                </span>
              </div>
            ))}</div>
          )}
          <div className="tgrow" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={() => void file(() => app.api.payroll.register(id), `pay-register-${r.month}.xlsx`)}>{t('admin.payroll.register')}</button>
            {canManage && (r.status === 'approved' || r.status === 'paid') && <button type="button" className="btn" onClick={() => void file(() => app.api.payroll.bankFile(id), `bank-file-${r.month}.xlsx`)}>{t('admin.payroll.bank_file')}</button>}
            {canManage && r.status === 'draft' && <>
              <button type="button" className="btn dng" disabled={busy} onClick={() => confirmFirst({ title: t('admin.payroll.remove_q'), body: t('admin.payroll.remove_body'), yes: t('admin.payroll.remove'), danger: true }, () => remove.mutate())}>{t('admin.payroll.remove')}</button>
              <button type="button" className="btn" disabled={busy} onClick={() => again.mutate()}>{t('admin.payroll.work_out_again')}</button>
              <button type="button" className="btn pri" disabled={busy || !r.slips.length} onClick={() => approve.mutate()}>{r.secondPerson ? t('admin.payroll.send_for_approval') : t('admin.payroll.approve')}</button>
            </>}
            {canManage && r.status === 'approved' && <button type="button" className="btn pri" disabled={busy}
              onClick={() => confirmFirst({ title: t('admin.payroll.paid_q'), body: t('admin.payroll.paid_body', { n: r.people }), yes: t('admin.payroll.mark_paid') }, () => paid.mutate())}>{t('admin.payroll.mark_paid')}</button>}
          </div>
        </div>
      )}
    </Dialog>
  );
}

function Pays({ canManage, say }: { canManage: boolean; say: Say }) {
  const app = useApp();
  const q = useQuery({ queryKey: ['payroll-pay'], queryFn: () => app.api.payroll.pays() });
  const starts = useSetting<string>('tax.yearStarts', '01-01');
  const now = taxYearOf(schoolToday(), starts);
  const [year, setYear] = useState(now);
  const [editing, setEditing] = useState<StaffPay | null>(null);
  const form = async (p: StaffPay) => { try { saveFile(await app.api.payroll.taxForm(p.userId, year), `${p.name} ${taxYearSpan(year, starts).label}.pdf`); } catch (e) { say((e as Error).message, 'bad'); } };
  if (q.isLoading) return null;
  if (q.isError) return <EmptyCard error title={t('admin.payroll.title')} heading={t('admin.payroll.did_not_load')} body={(q.error as Error).message} actions={<button className="btn pri" onClick={() => void q.refetch()}>{t('admin.settings_view.try_again')}</button>} />;
  const rows = q.data ?? [];
  if (!rows.length) return <div><EmptyState scene="staffpay" onAction={() => app.go('/staff')} /></div>;
  const unset = rows.filter((r) => !r.set).length;
  return <>
    <Card style={{ padding: 0 }} title={t('admin.payroll.staff_pay')} chip={<div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
      {unset > 0 && <span className="chip a">{t('admin.payroll.not_set_n', { n: unset })}</span>}
      <SelectField fit label={t('admin.payroll.tax_year')} value={String(year)} onChange={(v) => setYear(Number(v))}
        options={[now, now - 1, now - 2].map((y) => ({ value: String(y), label: taxYearSpan(y, starts).label }))} />
    </div>}>
      <div className="lscroll">{rows.map((r) => (
        <div key={r.userId} className="rw" style={{ display: 'flex', gap: 10, alignItems: 'center', height: 'auto', minHeight: 56, padding: '8px 20px', flexWrap: 'wrap' }}>
          <span style={{ flex: '1 1 200px', minWidth: 0 }}>
            <b style={{ font: '700 14px/1.3 var(--fb)' }}>{r.name}</b>
            <small className="help" style={{ display: 'block', margin: 0 }}>{[r.designation, r.account ? t('admin.payroll.account_ends', { last: r.account.slice(-4) }) : ''].filter(Boolean).join(' · ')}</small>
          </span>
          {r.set ? <span className="chip g">{t('admin.payroll.a_month', { n: fmtMoney(r.gross) })}</span> : <span className="chip a">{t('admin.payroll.not_set')}</span>}
          <button type="button" className="btn sm" disabled={!r.set} onClick={() => void form(r)}>{t('admin.payroll.tax_form')}</button>
          {canManage && <button type="button" className="btn sm" onClick={() => setEditing(r)}>{r.set ? t('admin.payroll.change_pay') : t('admin.payroll.set_pay')}</button>}
        </div>
      ))}</div>
    </Card>
    {editing && <PayEdit pay={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); say(t('admin.payroll.pay_saved', { name: editing.name })); }} />}
  </>;
}
