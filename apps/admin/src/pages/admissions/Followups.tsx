import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { itemName, listOptions, schoolToday, type EnquiryRow, type FollowupRow, type FollowupsPage, type ListItem } from '@tangent/contracts';
import { AreaField, DateField, EmptyState, SelectField, TimeField, busyFor, confirmFirst, gradeLabel, t, useMore } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { dateLabel, useGrades, useSetting } from '../../app/kit';
import { Card, Page, useToast } from '../../app/Page';
import { FormDialog, ListRow } from '../../app/parts';

/** Who to call next: what is planned with each family, who has nothing planned, and why some said no. */
export function Followups({ tabs }: { tabs: ReactNode }) { const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const writes = app.user.permissions.includes('admissions.write');
  const q = useQuery({ queryKey: ['admissions', 'followups'], queryFn: app.api.followups.page });
  const grades = useGrades();
  const grade = (g: number) => grades.find((x) => x.value === String(g))?.label ?? gradeLabel(g);
  const [plan, setPlan] = useState<{ enquiryId: string; child: string } | null>(null);
  const [doing, setDoing] = useState<FollowupRow | null>(null);
  const put = (r: FollowupsPage, m: string) => { qc.setQueryData(['admissions', 'followups'], r); say(m); };
  const remove = useMutation({ mutationFn: (id: string) => app.api.followups.remove(id), onSuccess: () => { void qc.invalidateQueries({ queryKey: ['admissions', 'followups'] }); say(t('admin.kit.removed')); }, onError: (e) => say(e.message, 'bad') });
  const d = q.data, today = schoolToday();
  const [open, moreOpen] = useMore(d?.open ?? [], 20), [waiting, moreWaiting] = useMore(d?.waiting ?? [], 10), [done, moreDone] = useMore(d?.done ?? [], 10);
  const most = Math.max(1, ...(d?.reasons ?? []).map((r) => r.n));
  return (
    <Page title={t('admin.admissions_page.admissions')} sub={t('admin.followups.sub')} tabs={tabs} toast={toast} loading={q.isLoading} error={q.isError && !d ? { message: q.error.message, retry: () => void q.refetch() } : null}
      overlays={<>
        {plan && <PlanDialog enquiry={plan} onClose={() => setPlan(null)} onDone={(r) => { setPlan(null); put(r, t('admin.kit.saved')); }} />}
        {doing && <DoneDialog row={doing} onClose={() => setDoing(null)} onDone={(r) => { setDoing(null); put(r, t('admin.followups.done_saved')); if (writes) setPlan({ enquiryId: doing.enquiryId, child: doing.child }); }} />}
      </>}>
      {!d || (!d.open.length && !d.waiting.length && !d.done.length && !d.reasons.length) ? <EmptyState scene="followups" onAction={() => app.go('/admissions')} /> : <>
        {open.length > 0 && <Card style={{ padding: 0 }} title={t('admin.followups.next')} chip={<span className="chip">{d.open.length}</span>}>{open.map((f) => <ListRow key={f.id} title={`${f.child} · ${f.kindName}`} sub={[grade(f.grade), f.guardian, f.phone, f.assignedName]} note={f.note}>
          <span className={`chip ${f.late ? 'c' : f.on === today ? 'a' : ''}`}>{[f.on === today ? t('admin.followups.today') : dateLabel(f.on), f.at].filter(Boolean).join(', ')}</span>
          {writes && <><button className="btn sm" onClick={() => setDoing(f)}>{t('admin.followups.done')}</button>
            <button className="btn sm" disabled={busyFor(remove, f.id)} onClick={() => confirmFirst({ title: t('admin.followups.remove_q'), body: `${f.child} · ${f.kindName}`, yes: t('admin.kit.remove') }, () => remove.mutate(f.id))}>{t('admin.kit.remove')}</button></>}
        </ListRow>)}{moreOpen}</Card>}
        {waiting.length > 0 && <Card style={{ padding: 0 }} title={t('admin.followups.nothing_planned')} chip={<span className="chip a">{d.waiting.length}</span>}>{waiting.map((w) => <ListRow key={w.enquiryId} title={w.child} sub={[grade(w.grade), w.guardian, t('admin.followups.since', { date: dateLabel(w.since) })]}>
          {writes && <button className="btn sm" onClick={() => setPlan(w)}>{t('admin.followups.plan')}</button>}</ListRow>)}{moreWaiting}</Card>}
        {(done.length > 0 || d.reasons.length > 0) && <div className="cards">
          {done.length > 0 && <Card title={t('admin.followups.lately')}>{done.map((f) => <div key={f.id} className="kv"><span>{f.child}<small className="help" style={{ display: 'block', margin: 0 }}>{f.kindName} · {dateLabel(f.doneAt!)}</small></span><b>{f.outcome || t('admin.followups.done')}</b></div>)}{moreDone}</Card>}
          {d.reasons.length > 0 && <Card title={t('admin.followups.why_no')}>{d.reasons.map((r) => <div key={r.name} className="kv"><span>{r.name}<span className="bar" style={{ display: 'block', marginTop: 6 }}><i style={{ width: `${Math.round((r.n / most) * 100)}%` }} /></span></span><b className="num">{r.n}</b></div>)}</Card>}
        </div>}
      </>}
    </Page>
  );
}

function PlanDialog({ enquiry, onClose, onDone }: { enquiry: { enquiryId: string; child: string }; onClose: () => void; onDone: (r: FollowupsPage) => void }) { const app = useApp();
  const kinds = listOptions(useSetting<ListItem[]>('admissions.followupKinds', []));
  const staff = useQuery({ queryKey: ['staff'], queryFn: () => app.api.staff.list(), enabled: app.user.permissions.includes('staff.read') });
  const [f, setF] = useState({ kind: kinds[0]?.key ?? '', on: schoolToday(), at: '', note: '', assignedTo: '' });
  return <FormDialog title={t('admin.followups.plan')} tag={{ text: enquiry.child, tone: 'v' }} form={f} ready={!!f.kind} label={t('admin.kit.save')} onClose={onClose} onDone={onDone} run={() => app.api.followups.plan({ enquiryId: enquiry.enquiryId, kind: f.kind, on: f.on, at: f.at || null, note: f.note, assignedTo: f.assignedTo || null })}>
    {(err) => <><SelectField label={t('admin.followups.what')} value={f.kind} error={err.kind} onChange={(kind) => setF({ ...f, kind })} options={kinds.map((k) => ({ value: k.key, label: itemName(k) }))} />
      <div className="two"><DateField label={t('admin.kit.day')} value={f.on} min={schoolToday()} error={err.on} onChange={(on) => on && setF({ ...f, on })} /><TimeField label={t('admin.followups.time_optional')} value={f.at} error={err.at} onChange={(at) => setF({ ...f, at })} /></div>
      <SelectField label={t('admin.followups.who')} value={f.assignedTo} error={err.assignedTo} onChange={(assignedTo) => setF({ ...f, assignedTo })} options={[{ value: '', label: t('admin.followups.anyone') }, ...(staff.data ?? []).filter((s) => s.status === 'active').map((s) => ({ value: s.id, label: s.name }))]} />
      <AreaField label={t('admin.kit.note_optional')} placeholder={t('admin.followups.note_example')} rows={2} maxLength={300} value={f.note} error={err.note} onChange={(note) => setF({ ...f, note })} /></>}
  </FormDialog>;
}

function DoneDialog({ row, onClose, onDone }: { row: FollowupRow; onClose: () => void; onDone: (r: FollowupsPage) => void }) { const app = useApp();
  const [outcome, setOutcome] = useState('');
  return <FormDialog title={t('admin.followups.how_did_it_go')} tag={{ text: `${row.child} · ${row.kindName}`, tone: 'v' }} width={460} form={outcome} label={t('admin.followups.done')} onClose={onClose} onDone={onDone} run={() => app.api.followups.done(row.id, outcome)}>
    {(err) => <AreaField label={t('admin.followups.outcome')} placeholder={t('admin.followups.outcome_example')} rows={3} maxLength={300} value={outcome} error={err.outcome} onChange={setOutcome} />}
  </FormDialog>;
}

/** An enquiry that ends without a seat: why, from the school's own list, so the reasons can be counted. */
export function DeclineDialog({ child, reasons, run, onClose, onDone }: { child: string; reasons: string[]; run: (reason: string) => Promise<EnquiryRow>; onClose: () => void; onDone: (r: EnquiryRow) => void }) {
  const [reason, setReason] = useState('');
  return <FormDialog title={t('admin.followups.decline_q')} tag={{ text: child, tone: 'a' }} width={460} form={reason} label={t('admin.admissions_page.decline')} onClose={onClose} onDone={onDone} run={() => run(reason)}>
    {(err) => <SelectField label={t('admin.followups.why')} value={reason} error={err.declineReason} onChange={setReason} options={[{ value: '', label: t('admin.followups.not_said') }, ...reasons.map((r) => ({ value: r, label: itemName({ name: r }) }))]} />}
  </FormDialog>;
}
