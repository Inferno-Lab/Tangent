import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { schoolToday, type ObservationRow, type ProgressChild, type ProgressPage as PageData, type Permission } from '@tangent/contracts';
import { AreaField, Checkbox, DateField, Dialog, EmptyNote, EmptyState, Icon, Select, SelectField, busyFor, confirmFirst, t, useMore } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { AddBtn, Attach, dateLabel, openPdf, stamp } from '../../app/kit';
import { Card, Page, useToast } from '../../app/Page';
import { FileChips, FormDialog, ListRow, filesOnto, useClassFilter } from '../../app/parts';
import { usePageTabs } from '../../app/tabs';

const rated = (p: PageData, s: ProgressChild) => p.skills.filter((k) => s.ratings[k.key]).length;

/** Progress cards: each child's skills at the school's own levels, the notes teachers keep through the term, and the card families get. */
export function ProgressPage() { const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const { tab, tabs } = usePageTabs('/progress');
  const can = (p: Permission) => app.user.permissions.includes(p);
  const { classId, picker, loading, error } = useClassFilter();
  const [term, setTerm] = useState('');
  const key = ['progress', 'page', classId, term];
  const q = useQuery({ queryKey: key, queryFn: () => app.api.progress.page(classId, term || undefined), enabled: !!classId });
  const notes = useQuery({ queryKey: ['progress', 'notes', classId], queryFn: () => app.api.progress.notes({ classId }), enabled: !!classId && tab === 'observations' });
  const [filling, setFilling] = useState<ProgressChild | null>(null);
  const [card, setCard] = useState<ProgressChild | null>(null);
  const [noting, setNoting] = useState(false);
  const bad = (e: Error) => say(e.message, 'bad');
  const again = () => void qc.invalidateQueries({ queryKey: ['progress'] });
  const send = useMutation({ mutationFn: () => app.api.progress.send({ classId, termId: q.data?.termId }), onSuccess: (r) => { again(); say(r.empty ? t('admin.progress.sent_some', { n: r.sent, empty: r.empty }) : t('admin.progress.sent_n', { n: r.sent })); }, onError: bad });
  const back = useMutation({ mutationFn: (studentId: string) => app.api.progress.takeBack({ classId, termId: q.data?.termId, studentId }), onSuccess: () => { again(); say(t('admin.progress.taken_back')); }, onError: bad });
  const print = useMutation({ mutationFn: (studentId?: string) => openPdf(app.api.progress.pdf({ classId: studentId ? undefined : classId, studentId, termId: q.data?.termId })), onError: bad });
  const d = q.data, due = d?.students.filter((s) => !s.sentAt && rated(d, s) > 0).length ?? 0, any = d?.students.some((s) => rated(d, s) > 0);
  return (
    <Page title={t('admin.progress.title')} sub={t('admin.progress.sub')} toast={toast} tabs={tabs} loading={loading || (q.isLoading && !!classId) || (tab === 'observations' && notes.isLoading && !!classId)}
      error={error ?? (q.isError && !d ? { message: q.error.message, retry: () => void q.refetch() } : notes.isError && !notes.data ? { message: notes.error.message, retry: () => void notes.refetch() } : null)}
      filters={<>{picker}{tab !== 'observations' && (d?.terms.length ?? 0) > 1 && <Select compact aria-label={t('admin.progress.term')} value={d!.termId} onChange={setTerm} options={d!.terms.map((x) => ({ value: x.id, label: x.name }))} />}</>}
      actions={tab === 'observations' ? can('progress.write') && d?.students.length ? <AddBtn onClick={() => setNoting(true)}>{t('admin.progress.write_note')}</AddBtn> : undefined
        : any ? <><button className="btn" disabled={busyFor(print, undefined)} onClick={() => print.mutate(undefined)}><Icon name="print" />{t('admin.progress.print_all')}</button>
          {can('progress.send') && due > 0 && <button className="btn pri" disabled={send.isPending} onClick={() => confirmFirst({ title: t('admin.progress.send_q', { n: due }), body: t('admin.progress.send_body'), yes: t('admin.kit.send'), danger: false }, () => send.mutate())}>{t('admin.progress.send')}</button>}</> : undefined}
      overlays={<>
        {filling && d && <FillDialog page={d} child={filling} onClose={() => setFilling(null)} onDone={(p) => { qc.setQueryData(key, p); setFilling(null); say(t('admin.kit.saved')); }} />}
        {card && d && <CardDialog child={card} termId={d.termId} onClose={() => setCard(null)} />}
        {noting && d && <NoteDialog page={d} onClose={() => setNoting(false)} onDone={() => { setNoting(false); again(); say(t('admin.kit.saved')); }} />}
      </>}>
      {tab === 'observations' ? <Notes rows={notes.data ?? []} writes={can('progress.write')} onAdd={d?.students.length ? () => setNoting(true) : undefined} say={say} />
        : !d?.students.length || (!any && !can('progress.write')) ? <EmptyState scene="progress" /> : <Card style={{ padding: 0 }} title={d.className}>
          {!d.skills.length && <div style={{ padding: 20 }}><EmptyNote icon="progress" title={t('admin.progress.no_skills')} body={t('admin.progress.no_skills_body')} /></div>}
          <div className="lscroll">{d.students.map((s) => { const n = rated(d, s);
            return <ListRow key={s.studentId} title={s.name} sub={[t('admin.progress.rated_of', { n, of: d.skills.length }), s.observations > 0 && t('admin.progress.n_notes', { n: s.observations })]} note={s.remark}>
              {s.sentAt && <span className="chip g">{t('admin.progress.sent_at', { at: stamp(s.sentAt) })}</span>}
              {n > 0 && <button className="btn sm" onClick={() => setCard(s)}>{t('admin.progress.see_card')}</button>}
              {n > 0 && <button className="btn sm" disabled={busyFor(print, s.studentId)} onClick={() => print.mutate(s.studentId)}>{t('admin.progress.print')}</button>}
              {s.sentAt ? can('progress.send') && <button className="btn sm" disabled={busyFor(back, s.studentId)} onClick={() => confirmFirst({ title: t('admin.progress.take_back_q'), body: t('admin.progress.take_back_body'), yes: t('admin.progress.take_back') }, () => back.mutate(s.studentId))}>{t('admin.progress.take_back')}</button>
                : can('progress.write') && d.skills.length > 0 && <button className="btn sm" onClick={() => setFilling(s)}>{n ? t('admin.kit.edit') : t('admin.progress.fill')}</button>}
            </ListRow>; })}</div>
        </Card>}
    </Page>
  );
}

function FillDialog({ page, child, onClose, onDone }: { page: PageData; child: ProgressChild; onClose: () => void; onDone: (p: PageData) => void }) { const app = useApp();
  const [f, setF] = useState({ ratings: child.ratings, remark: child.remark, child: child.child });
  const groups = [...new Set(page.skills.map((s) => s.group))];
  // A second press on the same level takes it off again; the server clears a level sent empty.
  const rate = (k: string, l: string) => setF({ ...f, ratings: { ...f.ratings, [k]: f.ratings[k] === l ? '' : l } });
  return (
    <FormDialog title={child.name} tag={{ text: page.className, tone: 'v' }} width={680} form={f} label={t('admin.kit.save')} onClose={onClose} onDone={onDone}
      run={() => app.api.progress.save({ classId: page.classId, termId: page.termId, rows: [{ studentId: child.studentId, ratings: f.ratings, remark: f.remark, ...(page.childAsks.length ? { child: f.child } : {}) }] })}>
      {(err) => <>
        {groups.map((g) => <div key={g} className="stack" style={{ gap: 0 }}>{g && <div className="lbl">{g}</div>}
          {page.skills.filter((s) => s.group === g).map((s) => <div key={s.key} className="kv" role="group" aria-label={s.name} style={{ flexWrap: 'wrap' }}><span>{s.name}</span>
            <b className="tgrow" style={{ gap: 6 }}>{page.levels.map((l) => <button key={l.key} type="button" className={`chip ${f.ratings[s.key] === l.key ? 'v' : ''}`} aria-pressed={f.ratings[s.key] === l.key} onClick={() => rate(s.key, l.key)}>{l.name}</button>)}</b></div>)}</div>)}
        {page.childAsks.length > 0 && <><div className="lbl">{t('admin.progress.childs_page')}</div>
          <div className="two">{page.childAsks.map((a) => <AreaField key={a.key} label={a.name} placeholder={t('admin.progress.child_example')} rows={2} maxLength={300} value={f.child[a.key] ?? ''} onChange={(v) => setF({ ...f, child: { ...f.child, [a.key]: v } })} />)}</div></>}
        <AreaField label={t('admin.progress.remark')} placeholder={t('admin.progress.remark_example')} rows={3} maxLength={1000} value={f.remark} error={err.remark} onChange={(remark) => setF({ ...f, remark })} />
      </>}
    </FormDialog>
  );
}

/** The card as the family sees it, with what they answered. */
function CardDialog({ child, termId, onClose }: { child: ProgressChild; termId: string; onClose: () => void }) { const app = useApp();
  const q = useQuery({ queryKey: ['progress', 'card', child.studentId, termId], queryFn: () => app.api.progress.card(child.studentId, termId) });
  const c = q.data;
  const part = (title: string, rows: { k: string; v: string }[]) => rows.length > 0 && <div><div className="lbl">{title}</div>{rows.map((r) => <div key={r.k} className="kv"><span>{r.k}</span><b>{r.v}</b></div>)}</div>;
  return (
    <Dialog title={child.name} tag={c ? { text: `${c.className} · ${c.term}`, tone: 'v' } : undefined} width={620} onClose={onClose}>
      {q.isError ? <EmptyNote icon="warning" title={t('admin.progress.card_did_not_load')} body={q.error.message} /> : !c ? <div className="skc" style={{ height: 240, borderRadius: 12 }} /> : <div className="stack">
        {part(t('admin.progress.about'), [...(c.attendance ? [{ k: t('admin.progress.attendance'), v: t('admin.progress.days_of', { n: c.attendance.present, of: c.attendance.days }) }] : []), ...c.measures.map((m) => ({ k: m.name, v: m.value }))])}
        {c.groups.map((g) => <div key={g.name}>{part(g.name || t('admin.progress.skills'), g.skills.map((s) => ({ k: s.name, v: s.level })))}</div>)}
        {part(t('admin.progress.notes'), c.observations.map((o) => ({ k: dateLabel(o.on), v: o.text })))}
        {part(t('admin.progress.childs_page'), c.child.map((a) => ({ k: a.ask, v: a.answer })))}
        {part(t('admin.progress.from_parents'), c.parent.map((a) => ({ k: a.ask, v: a.answer || t('admin.progress.no_answer') })))}
        {c.remark && <div><div className="lbl">{t('admin.progress.remark')}</div><p style={{ margin: '8px 0 0', whiteSpace: 'pre-wrap' }}>{c.remark}</p></div>}
      </div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 20 }}><button className="btn" onClick={onClose}>{t('admin.kit.close')}</button></div>
    </Dialog>
  );
}

function Notes({ rows, writes, onAdd, say }: { rows: ObservationRow[]; writes: boolean; onAdd?: () => void; say: (m: string, tone?: 'ok' | 'bad') => void }) { const app = useApp();
  const qc = useQueryClient();
  const [shown, more] = useMore(rows, 25);
  const remove = useMutation({ mutationFn: (id: string) => app.api.progress.removeNote(id), onSuccess: () => { void qc.invalidateQueries({ queryKey: ['progress'] }); say(t('admin.kit.removed')); }, onError: (e) => say(e.message, 'bad') });
  if (!rows.length) return <EmptyState scene="observations" onAction={writes ? onAdd : undefined} />;
  return <Card style={{ padding: 0 }}>
    {shown.map((r) => <ListRow key={r.id} title={r.studentName} sub={[dateLabel(r.on), r.skillName, r.by]} note={r.text}>
      <FileChips files={r.files} onError={(m) => say(m, 'bad')} />
      {!r.onCard && <span className="chip">{t('admin.progress.not_on_card')}</span>}
      {writes && <button className="btn sm" disabled={busyFor(remove, r.id)} onClick={() => confirmFirst({ title: t('admin.progress.remove_note_q'), body: r.text, yes: t('admin.kit.remove') }, () => remove.mutate(r.id))}>{t('admin.kit.remove')}</button>}
    </ListRow>)}{more}
  </Card>;
}

function NoteDialog({ page, onClose, onDone }: { page: PageData; onClose: () => void; onDone: () => void }) { const app = useApp();
  const [f, setF] = useState({ studentId: '', on: schoolToday(), skill: '', text: '', onCard: true, add: [] as File[] });
  return (
    <FormDialog title={t('admin.progress.write_note')} tag={{ text: page.className, tone: 'v' }} form={f} ready={!!f.studentId && f.text.trim().length > 2} label={t('admin.kit.save')} onClose={onClose} onDone={onDone}
      run={async () => { const { add, ...b } = f; return app.api.progress.addNote({ ...b, fileIds: await filesOnto(app, 'observation_photo', f.studentId, [], add) }); }}>
      {(err) => <>
        <div className="two">
          <SelectField label={t('admin.kit.child')} value={f.studentId} error={err.studentId} onChange={(studentId) => setF({ ...f, studentId })} options={[{ value: '', label: t('admin.kit.choose') }, ...page.students.map((s) => ({ value: s.studentId, label: s.name }))]} />
          <DateField label={t('admin.kit.day')} value={f.on} max={schoolToday()} error={err.on} onChange={(on) => setF({ ...f, on })} />
        </div>
        <AreaField label={t('admin.progress.what_you_saw')} placeholder={t('admin.progress.what_you_saw_example')} rows={3} maxLength={600} value={f.text} error={err.text} onChange={(text) => setF({ ...f, text })} />
        <SelectField label={t('admin.progress.skill_optional')} value={f.skill} error={err.skill} onChange={(skill) => setF({ ...f, skill })} options={[{ value: '', label: t('admin.progress.no_skill') }, ...page.skills.map((s) => ({ value: s.key, label: s.name }))]} />
        <Attach label={t('admin.kit.photos_optional')} images files={f.add} max={5} onChange={(add) => setF({ ...f, add })} />
        <Checkbox label={t('admin.progress.on_card')} checked={f.onCard} onChange={(onCard) => setF({ ...f, onCard })} />
      </>}
    </FormDialog>
  );
}
