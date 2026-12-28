import { useState, type CSSProperties } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEFAULT_CENTRE_PAPERS, addDays, fmtDate, itemName, schoolToday, type CentrePaper, type CentrePaperType, type ConcernRow, type InspectionPage as PageData, type Permission } from '@tangent/contracts';
import { AreaField, Checkbox, DateField, Dialog, EmptyNote, EmptyState, Field, Icon, SelectField, busyFor, confirmFirst, saveFile, t, useMore } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { AddBtn, Attach, StudentPick, dateLabel, stamp, useSetting } from '../../app/kit';
import { Card, Page, useToast } from '../../app/Page';
import { FileChips, FormDialog, ListRow, filesOnto, useFind } from '../../app/parts';
import { usePageTabs } from '../../app/tabs';

type Say = (m: string, tone?: 'ok' | 'bad') => void;
const RATIO = { '--cols': 'minmax(0,1fr) 90px minmax(0,1fr) minmax(0,1fr)' } as CSSProperties;
const TONE = { ok: 'g', soon: 'a', over: 'c' } as const;

/** What an inspector asks to see: the school's papers and when they run out, grown-ups to each class, what is missing, and the registers in one file. */
export function InspectionPage() { const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const { tab, tabs } = usePageTabs('/inspection');
  const can = (p: Permission) => app.user.permissions.includes(p);
  const page = useQuery({ queryKey: ['inspection', 'page'], queryFn: app.api.inspection.page, enabled: tab === 'folder' });
  const concerns = useQuery({ queryKey: ['inspection', 'concerns'], queryFn: app.api.inspection.concerns, enabled: tab === 'concerns' });
  const [open, setOpen] = useState<CentrePaper | 'new' | 'concern' | null>(null);
  const [first, setFirst] = useState('');
  const registers = useMutation({ mutationFn: app.api.inspection.registers, onSuccess: (b) => saveFile(b, `${t('admin.inspection.registers')}.xlsx`), onError: (e) => say(e.message, 'bad') });
  const q = tab === 'concerns' ? concerns : page;
  const add = (type = '') => { setFirst(type); setOpen('new'); };
  const manages = can('inspection.manage');
  return (
    <Page title={t('admin.inspection.title')} sub={t('admin.inspection.sub')} toast={toast} tabs={tabs} loading={q.isLoading}
      error={q.isError && !q.data ? { message: q.error.message, retry: () => void q.refetch() } : null}
      actions={tab === 'concerns' ? !!concerns.data?.length && <AddBtn onClick={() => setOpen('concern')}>{t('admin.inspection.write_concern')}</AddBtn>
        : <><button className="btn" disabled={registers.isPending} onClick={() => registers.mutate()}><Icon name="download" />{t('admin.inspection.registers')}</button>{manages && !!page.data?.papers.length && <AddBtn onClick={() => add()}>{t('admin.inspection.add_paper')}</AddBtn>}</>}
      overlays={<>
        {open === 'concern' && <ConcernDialog onClose={() => setOpen(null)} onDone={(r) => { qc.setQueryData(['inspection', 'concerns'], r); setOpen(null); say(t('admin.kit.saved')); }} />}
        {open && open !== 'concern' && <PaperDialog paper={open === 'new' ? null : open} first={first} onClose={() => setOpen(null)} onDone={(r) => { qc.setQueryData(['inspection', 'page'], r); setOpen(null); say(t('admin.kit.saved')); }} />}
      </>}>
      {tab === 'concerns' ? <Concerns rows={concerns.data ?? []} onAdd={() => setOpen('concern')} /> : page.data && <Folder d={page.data} manages={manages} say={say} onAdd={add} onEdit={setOpen} />}
    </Page>
  );
}

function Folder({ d, manages, say, onAdd, onEdit }: { d: PageData; manages: boolean; say: Say; onAdd: (type?: string) => void; onEdit: (p: CentrePaper) => void }) { const app = useApp();
  const qc = useQueryClient();
  const remove = useMutation({ mutationFn: (id: string) => app.api.inspection.removePaper(id), onSuccess: () => { void qc.invalidateQueries({ queryKey: ['inspection'] }); say(t('admin.kit.removed')); }, onError: (e) => say(e.message, 'bad') });
  const [children, moreChildren] = useMore(d.children, 10), [staff, moreStaff] = useMore(d.staff, 10);
  const to = (n: number, need: number) => <span className={n < need ? 'chip c' : 'num'}>{need ? t('admin.inspection.of_needed', { n, need }) : n}</span>;
  return <>
    {!d.papers.length ? <EmptyState scene="inspection" onAction={manages ? () => onAdd() : undefined} /> : <Card style={{ padding: 0 }} title={t('admin.inspection.papers')}>
      {d.papers.map((p) => <ListRow key={p.id} title={p.typeName} sub={[p.number, p.issuedOn && t('admin.inspection.issued', { date: fmtDate(p.issuedOn, 'dayYear') })]} note={p.note}>
        <FileChips files={p.files} onError={(m) => say(m, 'bad')} />
        <span className={`chip ${TONE[p.state]}`}>{!p.expiresOn ? t('admin.inspection.no_end') : t(p.state === 'over' ? 'admin.inspection.ran_out' : 'admin.inspection.runs_out', { date: fmtDate(p.expiresOn, 'dayYear') })}</span>
        {manages && <><button className="btn sm" onClick={() => onEdit(p)}>{t('admin.kit.edit')}</button>
          <button className="btn sm" disabled={busyFor(remove, p.id)} onClick={() => confirmFirst({ title: t('admin.inspection.remove_q'), body: p.typeName, yes: t('admin.kit.remove') }, () => remove.mutate(p.id))}>{t('admin.kit.remove')}</button></>}
      </ListRow>)}</Card>}
    {d.missing.length > 0 && <Card title={t('admin.inspection.missing')}>{d.missing.map((m) => <div key={m.key} className="kv"><span>{m.name}</span><b>{manages ? <button className="btn sm" onClick={() => onAdd(m.key)}>{t('admin.inspection.add_paper')}</button> : <span className="chip c">{t('admin.inspection.not_there')}</span>}</b></div>)}</Card>}
    {d.ratio.length > 0 && <Card title={t('admin.inspection.grown_ups')}>
      <div className="tbl scroll-x"><div style={{ minWidth: 520 }}><div className="grd th" style={RATIO}><span>{t('admin.kit.class')}</span><span>{t('admin.inspection.children')}</span><span>{t('admin.inspection.teachers')}</span><span>{t('admin.inspection.helpers')}</span></div>
        {d.ratio.map((r) => <div key={r.classId} className="grd rw" style={RATIO}><b>{r.className}</b><span className="num">{r.children}</span><span>{to(r.teachers, r.needTeachers)}</span><span>{to(r.helpers, r.needHelpers)}</span></div>)}</div></div></Card>}
    {!!d.checkupsDue && <Card title={t('admin.inspection.checkups')}><p style={{ margin: 0 }}>{t('admin.inspection.checkups_due', { n: d.checkupsDue })}</p></Card>}
    {(d.children.length > 0 || d.staff.length > 0) && <div className="cards">
      {d.children.length > 0 && <Card title={t('admin.inspection.childrens_papers')} chip={<span className="chip a">{d.children.length}</span>}>{children.map((c) => <div key={c.studentId} className="kv"><span>{c.name}<small className="help" style={{ display: 'block', margin: 0 }}>{c.className}</small></span><b>{c.missing.join(', ')}</b></div>)}{moreChildren}</Card>}
      {d.staff.length > 0 && <Card title={t('admin.inspection.staff_papers')} chip={<span className="chip a">{d.staff.length}</span>}>{staff.map((c) => <div key={c.id} className="kv"><span>{c.name}</span><b>{c.missing.join(', ')}</b></div>)}{moreStaff}</Card>}
    </div>}
  </>;
}

function PaperDialog({ paper, first, onClose, onDone }: { paper: CentrePaper | null; first: string; onClose: () => void; onDone: (r: PageData) => void }) { const app = useApp();
  const types = useSetting<CentrePaperType[]>('inspection.papers', DEFAULT_CENTRE_PAPERS);
  const [f, setF] = useState({ type: paper?.type ?? (first || (types[0]?.key ?? '')), number: paper?.number ?? '', issuedOn: paper?.issuedOn ?? '', expiresOn: paper?.expiresOn ?? '', note: paper?.note ?? '', files: paper?.files ?? [], add: [] as File[] });
  const options = types.map((x) => ({ value: x.key, label: itemName(x) }));
  return <FormDialog title={paper ? paper.typeName : t('admin.inspection.add_paper')} form={f} ready={!!f.type} label={t('admin.kit.save')} onClose={onClose} onDone={onDone}
    run={async () => app.api.inspection.savePaper({ type: f.type, number: f.number, issuedOn: f.issuedOn || null, expiresOn: f.expiresOn || null, note: f.note, fileIds: await filesOnto(app, 'centre_paper', f.type, f.files.map((x) => x.id), f.add) }, paper?.id)}>
    {(err) => <><SelectField label={t('admin.inspection.paper')} value={f.type} error={err.type} onChange={(type) => setF({ ...f, type })} options={options.some((o) => o.value === f.type) || !f.type ? options : [...options, { value: f.type, label: paper?.typeName ?? f.type }]} />
      <Field label={t('admin.inspection.number')} placeholder={t('admin.inspection.number_example')} maxLength={80} value={f.number} error={err.number} onChange={(number) => setF({ ...f, number })} />
      <div className="two"><DateField label={t('admin.inspection.issued_on')} value={f.issuedOn} max={schoolToday()} error={err.issuedOn} onChange={(issuedOn) => setF({ ...f, issuedOn })} /><DateField label={t('admin.inspection.runs_out_on')} value={f.expiresOn} error={err.expiresOn} onChange={(expiresOn) => setF({ ...f, expiresOn })} /></div>
      <AreaField label={t('admin.kit.note_optional')} placeholder={t('admin.inspection.note_example')} rows={2} maxLength={300} value={f.note} error={err.note} onChange={(note) => setF({ ...f, note })} />
      <FileChips files={f.files} onRemove={(id) => setF({ ...f, files: f.files.filter((x) => x.id !== id) })} />
      <Attach files={f.add} max={Math.max(0, 5 - f.files.length)} onChange={(add) => setF({ ...f, add })} /></>}
  </FormDialog>;
}

function Concerns({ rows, onAdd }: { rows: ConcernRow[]; onAdd: () => void }) {
  const { found, box } = useFind(rows, (c) => [c.student, c.className, c.by]);
  const [shown, more] = useMore(found, 25);
  const [reading, setReading] = useState<ConcernRow | null>(null);
  if (!rows.length) return <EmptyState scene="concerns" onAction={onAdd} />;
  return <><Card style={{ padding: 0 }}>{box}{shown.map((c) => <ListRow key={c.id} title={c.student || t('admin.inspection.no_child')} sub={[c.className, dateLabel(c.at), c.by]}>
    <span className={`chip ${c.status === 'open' ? 'a' : 'g'}`}>{c.status === 'open' ? t('admin.inspection.open') : t('admin.inspection.closed')}</span>
    <button className="btn sm" onClick={() => setReading(c)}>{t('admin.inspection.read')}</button></ListRow>)}{more}</Card>
  {reading && <ReadDialog row={reading} onClose={() => setReading(null)} />}</>;
}

/** Reading one is itself written down, and everyone who read it is named here. */
function ReadDialog({ row, onClose }: { row: ConcernRow; onClose: () => void }) { const app = useApp();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['inspection', 'concern', row.id], queryFn: () => app.api.inspection.concern(row.id), staleTime: 60_000 });
  const [f, setF] = useState({ note: '', close: false });
  const d = q.data, title = row.student || t('admin.inspection.no_child');
  if (!d) return <Dialog title={title} width={600} onClose={onClose}>{q.isError ? <EmptyNote icon="warning" title={t('admin.inspection.did_not_load')} body={q.error.message} /> : <div className="skc" style={{ height: 200, borderRadius: 12 }} />}</Dialog>;
  return <FormDialog title={title} tag={{ text: dateLabel(d.at), tone: d.status === 'open' ? 'a' : 'g' }} width={600} form={f} ready={f.note.trim().length > 1} label={f.close ? t('admin.inspection.save_and_close') : t('admin.inspection.add_note')} onClose={onClose}
    run={() => app.api.inspection.noteConcern(row.id, f)} onDone={(r) => { qc.setQueryData(['inspection', 'concern', row.id], r); void qc.invalidateQueries({ queryKey: ['inspection', 'concerns'] }); setF({ note: '', close: false }); if (r.status === 'closed') onClose(); }}>
    {(err) => <><div><div className="lbl">{t('admin.inspection.what')}</div><p style={{ margin: '8px 0 0', whiteSpace: 'pre-wrap' }}>{d.what}</p></div>
      {d.done && <div><div className="lbl">{t('admin.inspection.done')}</div><p style={{ margin: '8px 0 0', whiteSpace: 'pre-wrap' }}>{d.done}</p></div>}
      {d.notes.length > 0 && <div><div className="lbl">{t('admin.inspection.since_then')}</div>{d.notes.map((n, i) => <div key={i} className="kv"><span>{stamp(n.at)}<small className="help" style={{ display: 'block', margin: 0 }}>{n.by}</small></span><b>{n.note}</b></div>)}</div>}
      <AreaField label={t('admin.inspection.next_note')} placeholder={t('admin.inspection.next_note_example')} rows={3} maxLength={2000} value={f.note} error={err.note} onChange={(note) => setF({ ...f, note })} />
      {d.status === 'open' && <Checkbox label={t('admin.inspection.close_it')} checked={f.close} onChange={(close) => setF({ ...f, close })} />}
      <p className="help" style={{ margin: 0 }}>{t('admin.inspection.read_by', { names: [...new Set(d.seen.map((s) => s.by))].join(', ') })}</p></>}
  </FormDialog>;
}

function ConcernDialog({ onClose, onDone }: { onClose: () => void; onDone: (r: ConcernRow[]) => void }) { const app = useApp();
  const [f, setF] = useState({ who: null as { id: string; name: string; className: string } | null, at: schoolToday(), what: '', done: '' });
  return <FormDialog title={t('admin.inspection.write_concern')} tag={{ text: t('admin.inspection.private'), tone: 'c' }} width={580} form={f} ready={f.what.trim().length > 2} label={t('admin.kit.save')} onClose={onClose} onDone={onDone} run={() => app.api.inspection.addConcern({ studentId: f.who?.id ?? null, at: f.at, what: f.what, done: f.done })}>
    {(err) => <><StudentPick label={t('admin.inspection.child_optional')} value={f.who} error={err.studentId} onChange={(who) => setF({ ...f, who })} />
      <DateField label={t('admin.kit.day')} value={f.at} max={schoolToday()} min={addDays(schoolToday(), -3650)} error={err.at} onChange={(at) => at && setF({ ...f, at })} />
      <AreaField label={t('admin.inspection.what')} placeholder={t('admin.inspection.what_example')} rows={5} maxLength={4000} value={f.what} error={err.what} onChange={(what) => setF({ ...f, what })} />
      <AreaField label={t('admin.inspection.done')} placeholder={t('admin.inspection.done_example')} rows={3} maxLength={2000} value={f.done} error={err.done} onChange={(done) => setF({ ...f, done })} /></>}
  </FormDialog>;
}
