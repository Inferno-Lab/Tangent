import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEFAULT_SYLLABUS_STATES, addDays, fmtDate, goalsFor, itemName, listOptions, schoolToday, type LearningGoal, type SyllabusCoverage, type SyllabusPage as PageData, type SyllabusState, type SyllabusTopicRow } from '@tangent/contracts';
import { uploadFile } from '@tangent/api-client';
import { AreaField, Checkbox, DateField, Dialog, EmptyCard, EmptyNote, EmptyState, Field, FormError, MonthField, Select, SelectField, busyFor, confirmFirst, t, useMore, useShake } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { Card, Page, useToast } from '../../app/Page';
import { AddBtn, Attach, DialogActions, dateLabel, problem, useOpenParam, useSetting, useTaughtSubjects } from '../../app/kit';
import { useHas } from '../../app/parts';
import { usePageTabs } from '../../app/tabs';

const monthEnd = (ym: string) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10); };
/** When a topic is planned, as the school plans: "July", "July to August", or the days of its weeks. */
const planned = (r: { from: string | null; to: string | null }, by: string): string => {
  if (!r.from && !r.to) return t('admin.syllabus.not_planned');
  const from = r.from ?? r.to!, to = r.to ?? from;
  if (by === 'month') { const a = fmtDate(from, 'month'), b = fmtDate(to, 'month'); return a === b ? a : t('admin.syllabus.range', { from: a, to: b }); }
  return from === to ? fmtDate(from) : t('admin.syllabus.range', { from: fmtDate(from), to: fmtDate(to) });
};
const tone = (means: SyllabusState['means'], late: boolean) => (means === 'done' ? 'g' : late ? 'c' : means === 'started' ? 'v' : '');

/** The syllabus: each class's plan for the year, subject by subject, and how far every class is. */
export function SyllabusPage() { const app = useApp();
  const { toast, say } = useToast();
  const { tab, tabs } = usePageTabs('/syllabus');
  const writes = app.user.permissions.includes('syllabus.write');
  const all = useQuery({ queryKey: ['classes'], queryFn: app.api.classes });
  const cover = useQuery({ queryKey: ['syllabus', 'coverage'], queryFn: app.api.syllabus.coverage });
  const [asked, open] = useOpenParam('class');
  const classes = all.data ?? [];
  const classId = asked && classes.some((c) => c.id === asked) ? asked : classes[0]?.id ?? '';
  const [dialog, setDialog] = useState<'add' | 'copy' | null>(null);
  const canCopy = writes && classes.length > 1 && (cover.data ?? []).length > 0;
  return (
    <Page title={t('admin.syllabus.syllabus')} sub={t('admin.syllabus.sub')} toast={toast} tabs={tabs} loading={all.isLoading || cover.isLoading}
      error={cover.isError && !cover.data ? { message: (cover.error as Error).message, retry: () => void cover.refetch() } : null}
      actions={writes && classId && tab !== 'tracker' ? <>{canCopy && <button className="btn" onClick={() => setDialog('copy')}>{t('admin.syllabus.copy')}</button>}<AddBtn onClick={() => setDialog('add')}>{t('admin.syllabus.add_topics')}</AddBtn></> : undefined}
      filters={tab !== 'tracker' && classes.length > 1 ? <Select compact aria-label={t('admin.syllabus.class')} value={classId} onChange={open} options={classes.map((c) => ({ value: c.id, label: c.name }))} /> : undefined}
      overlays={<>
        {dialog === 'add' && <AddDialog classId={classId} classes={classes} onClose={() => setDialog(null)} onDone={(m) => { setDialog(null); say(m); }} />}
        {dialog === 'copy' && <CopyDialog classId={classId} classes={classes} from={cover.data ?? []} onClose={() => setDialog(null)} onDone={(m) => { setDialog(null); say(m); }} />}
      </>}>
      {tab === 'tracker' ? <Tracker rows={cover.data ?? []} />
        : !cover.data?.length ? <EmptyState scene="syllabus" onAction={writes && classId ? () => setDialog('add') : undefined} />
          : classId ? <Plan key={classId} classId={classId} grade={classes.find((c) => c.id === classId)?.grade ?? null} writes={writes} say={say} onAdd={() => setDialog('add')} /> : null}
    </Page>
  );
}

function Plan({ classId, grade, writes, say, onAdd }: { classId: string; grade: number | null; writes: boolean; say: (m: string, tone?: 'ok' | 'bad') => void; onAdd: () => void }) { const app = useApp();
  const qc = useQueryClient();
  const by = useSetting<string>('syllabus.by', 'month'), approval = useSetting('syllabus.approval', false), goals = useSetting<LearningGoal[]>('syllabus.goals', []);
  const page = useQuery({ queryKey: ['syllabus', 'class', classId], queryFn: () => app.api.syllabus.page(classId) });
  const again = () => void qc.invalidateQueries({ queryKey: ['syllabus'] });
  const bad = (e: unknown) => say((e as Error).message, 'bad');
  const remove = useMutation({ mutationFn: (id: string) => app.api.syllabus.remove(id), onSuccess: () => { again(); say(t('admin.syllabus.removed')); }, onError: bad });
  const send = useMutation({ mutationFn: (subjectId: string) => app.api.syllabus.send({ classId, subjectId }), onSuccess: () => { again(); say(t('admin.syllabus.sent')); }, onError: bad });
  const [editing, setEditing] = useState<SyllabusTopicRow | null>(null);
  const [marking, setMarking] = useState<SyllabusTopicRow | null>(null);
  const marks = app.user.permissions.includes('syllabus.mark');
  const data: PageData = page.data ?? { topics: [], plans: [] };
  if (page.data && !data.topics.length) return <EmptyCard title={t('admin.syllabus.syllabus')} icon="syllabus" heading={t('admin.syllabus.nothing_here')} body={t('admin.syllabus.nothing_here_body')} actions={writes ? <button className="btn" onClick={onAdd}>{t('admin.syllabus.add_topics')}</button> : undefined} />;
  const subjects = [...new Map(data.topics.map((r) => [r.subjectId, r.subjectName]))];
  return <>
    {subjects.map(([id, name]) => {
      const rows = data.topics.filter((r) => r.subjectId === id), plan = data.plans.find((p) => p.subjectId === id), state = plan?.state ?? 'draft';
      return (
        <Card key={id} style={{ padding: 0 }} title={name} chip={<span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="chip">{t('admin.syllabus.done_of', { n: rows.filter((r) => r.means === 'done').length, of: rows.length })}</span>
          {approval && <span className={`chip ${state === 'approved' ? 'g' : state === 'pending' ? 'a' : ''}`}>{t(`admin.syllabus.plan_${state}`)}</span>}
          {approval && writes && state === 'draft' && <button className="btn sm" disabled={busyFor(send, id)} onClick={() => send.mutate(id)}>{t('admin.syllabus.send_for_approval')}</button>}
        </span>}>
          {approval && state === 'draft' && plan?.note && <p className="help" style={{ margin: 0, padding: '0 20px 12px' }}>{t('admin.syllabus.sent_back', { note: plan.note })}</p>}
          <div className="lscroll">
            {rows.map((r, i) => (
              <div key={r.id}>
                {r.unit && r.unit !== rows[i - 1]?.unit && <div className="lbl" style={{ padding: '14px 20px 4px' }}>{r.unit}</div>}
                <div className="rw" style={{ display: 'flex', gap: 10, alignItems: 'center', height: 'auto', minHeight: 56, padding: '10px 20px', flexWrap: 'wrap' }}>
                  <span style={{ flex: 1, minWidth: 220 }}>
                    <b style={{ font: '700 14px/1.3 var(--fb)' }}>{r.title}</b>
                    <small className="help" style={{ display: 'block', margin: 0 }}>{[planned(r, by), r.detail, r.doneOn && (r.markedBy ? t('admin.syllabus.done_on', { date: dateLabel(r.doneOn), name: r.markedBy }) : t('admin.syllabus.done_on_date', { date: dateLabel(r.doneOn) }))].filter(Boolean).join(' · ')}</small>
                    {!!r.goals.length && <small className="help" style={{ display: 'block', margin: 0 }}>{t('admin.syllabus.goals_line', { goals: r.goals.map((g) => goals.find((x) => x.key === g)).filter((g): g is LearningGoal => !!g).map((g) => itemName(g)).join('; ') })}</small>}
                    {r.note && <small className="help" style={{ display: 'block', margin: 0 }}>{r.note}</small>}
                  </span>
                  <span className={`chip ${tone(r.means, r.late)}`}>{r.late ? t('admin.syllabus.late_state', { state: r.stateName }) : r.stateName}</span>
                  {marks && (!approval || state === 'approved') && <button className="btn sm" onClick={() => setMarking(r)}>{t('admin.syllabus.mark')}</button>}
                  {writes && state !== 'pending' && <>
                    <button className="btn sm" onClick={() => setEditing(r)}>{t('admin.syllabus.edit')}</button>
                    <button className="btn sm" disabled={busyFor(remove, r.id)} onClick={() => confirmFirst({ title: t('admin.syllabus.remove_q'), body: r.title, yes: t('admin.syllabus.remove_yes') }, () => remove.mutate(r.id))}>{t('admin.syllabus.remove')}</button>
                  </>}
                </div>
              </div>
            ))}
          </div>
        </Card>
      );
    })}
    {editing && <EditDialog topic={editing} grade={grade} onClose={() => setEditing(null)} onDone={() => { setEditing(null); again(); say(t('admin.syllabus.saved')); }} />}
    {marking && <MarkDialog topic={marking} onClose={() => setMarking(null)} onDone={() => { setMarking(null); again(); say(t('admin.syllabus.marked')); }} />}
  </>;
}

/** Every class and subject: how much is done, how much should be, and what is late. */
function Tracker({ rows }: { rows: SyllabusCoverage[] }) {
  const [q, setQ] = useState('');
  const [shown, more] = useMore(rows.filter((r) => !q || r.subjectId === q), 25);
  if (!rows.length) return <EmptyState scene="tracker" />;
  const subjects = [...new Map(rows.map((r) => [r.subjectId, r.subjectName]))];
  return (
    <Card style={{ padding: 0 }} title={t('admin.syllabus.how_far')} chip={subjects.length > 1 ? <Select compact aria-label={t('admin.syllabus.subject')} value={q} onChange={setQ} options={[{ value: '', label: t('admin.syllabus.every_subject') }, ...subjects.map(([value, label]) => ({ value, label }))]} /> : undefined}>
      {shown.map((r) => {
        const pct = Math.round((r.done / r.topics) * 100);
        return (
          <div key={`${r.classId}|${r.subjectId}`} className="rw" style={{ display: 'flex', gap: 14, alignItems: 'center', height: 'auto', minHeight: 56, padding: '10px 20px', flexWrap: 'wrap' }}>
            <span style={{ flex: '1 1 180px' }}><b style={{ font: '700 14px/1.3 var(--fb)' }}>{r.className}</b><small className="help" style={{ display: 'block', margin: 0 }}>{r.subjectName}</small></span>
            <span style={{ flex: '2 1 200px' }}><span className="bar"><i style={{ width: `${pct}%` }} /></span><small className="help" style={{ display: 'block', margin: '4px 0 0' }}>{t('admin.syllabus.done_and_due', { n: r.done, of: r.topics, due: r.due })}</small></span>
            <span className={`chip ${r.late ? 'c' : 'g'}`}>{r.late ? t('admin.syllabus.n_late', { n: r.late }) : t('admin.syllabus.on_time')}</span>
          </div>
        );
      })}
      {more}
    </Card>
  );
}

type When = { from: string | null; to: string | null };
/** When it is planned: a month or months, or days, as the school plans (syllabus.by). */
function WhenFields({ v, put, err }: { v: When; put: (w: When) => void; err: Record<string, string> }) {
  const by = useSetting<string>('syllabus.by', 'month');
  if (by === 'month') return (
    <div className="two">
      <MonthField label={t('admin.syllabus.from_month')} value={v.from?.slice(0, 7) ?? ''} onChange={(m) => put({ from: m ? `${m}-01` : null, to: m && (!v.to || v.to < `${m}-01`) ? monthEnd(m) : v.to })} />
      <MonthField label={t('admin.syllabus.to_month')} value={v.to?.slice(0, 7) ?? ''} onChange={(m) => put({ ...v, to: m ? monthEnd(m) : null })} />
    </div>
  );
  return (
    <div className="two">
      <DateField label={t('admin.syllabus.from_day')} value={v.from ?? ''} error={err.from} onChange={(d) => put({ from: d || null, to: d && (!v.to || v.to < d) ? addDays(d, 6) : v.to })} />
      <DateField label={t('admin.syllabus.to_day')} value={v.to ?? ''} error={err.to} onChange={(d) => put({ ...v, to: d || null })} />
    </div>
  );
}

function Goals({ value, grade, onChange }: { value: string[]; grade: number | null; onChange: (g: string[]) => void }) { const has = useHas();
  const goals = goalsFor(useSetting<LearningGoal[]>('syllabus.goals', []), grade);
  if (!goals.length || !has('syllabus.goals')) return null;
  const groups = [...new Set(goals.map((g) => g.group))];
  return <div className="stack" style={{ gap: 6 }}><div className="lbl">{t('admin.syllabus.goals')}</div>
    <div className="lscroll" style={{ maxHeight: 220 }}>{groups.map((g) => <div key={g} style={{ display: 'grid', justifyItems: 'start', gap: 6, marginBottom: 12 }}>{g && <small className="help" style={{ margin: 0 }}>{itemName({ name: g })}</small>}
      {goals.filter((x) => x.group === g).map((x) => <Checkbox key={x.key} checked={value.includes(x.key)} onChange={(on) => onChange(on ? [...value, x.key] : value.filter((k) => k !== x.key))} label={itemName(x)} />)}</div>)}</div></div>;
}

type ClassRow = { id: string; name: string; grade: number };
function AddDialog({ classId, classes, onClose, onDone }: { classId: string; classes: ClassRow[]; onClose: () => void; onDone: (m: string) => void }) { const app = useApp();
  const qc = useQueryClient(), shake = useShake();
  const [f, setF] = useState({ classIds: [classId], subjectId: '', unit: '', titles: '', detail: '', goals: [] as string[], from: `${schoolToday().slice(0, 7)}-01` as string | null, to: monthEnd(schoolToday().slice(0, 7)) as string | null });
  const [err, setErr] = useState<Record<string, string>>({});
  const put = (p: Partial<typeof f>) => { setF({ ...f, ...p }); setErr({}); };
  const subjects = useTaughtSubjects([classId]);
  const grade = classes.find((c) => c.id === classId)?.grade ?? null;
  const same = classes.filter((c) => c.grade === grade);
  const titles = f.titles.split('\n').map((x) => x.trim()).filter(Boolean);
  const add = useMutation({ mutationFn: () => app.api.syllabus.add({ ...f, titles }), onSuccess: (r) => { void qc.invalidateQueries({ queryKey: ['syllabus'] }); onDone(t('admin.syllabus.added', { n: r.added })); }, onError: (e) => { setErr(problem(e)); shake.hit(); } });
  return (
    <Dialog title={t('admin.syllabus.add_topics')} tag={{ text: classes.find((c) => c.id === classId)?.name ?? '', tone: 'v' }} onClose={onClose} width={600} shake={shake.cls}><form onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
      <div className="stack">
        {same.length > 1 && <div className="stack" style={{ gap: 6 }}><div className="lbl">{t('admin.syllabus.for_classes')}</div><div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
          {same.map((c) => <Checkbox key={c.id} checked={f.classIds.includes(c.id)} disabled={c.id === classId} onChange={(on) => put({ classIds: on ? [...f.classIds, c.id] : f.classIds.filter((x) => x !== c.id) })} label={c.name} />)}</div></div>}
        <div className="two">
          <SelectField label={t('admin.syllabus.subject')} value={f.subjectId} error={err.subjectId} onChange={(v) => put({ subjectId: v })} options={[{ value: '', label: t('admin.syllabus.choose') }, ...subjects.map((s) => ({ value: s.id, label: s.name }))]} />
          <Field label={t('admin.syllabus.unit')} placeholder={t('admin.syllabus.unit_example')} value={f.unit} error={err.unit} onChange={(v) => put({ unit: v })} maxLength={80} />
        </div>
        <AreaField label={t('admin.syllabus.topics')} hint={t('admin.syllabus.topics_hint')} placeholder={t('admin.syllabus.topics_example')} value={f.titles} error={err.titles} onChange={(v) => put({ titles: v })} rows={5} />
        <WhenFields v={f} put={put} err={err} />
        <Goals value={f.goals} grade={grade} onChange={(goals) => put({ goals })} />
        <FormError err={err} />
      </div>
      <DialogActions onClose={onClose} busy={add.isPending} ready={!!f.subjectId && !!titles.length} label={t('admin.syllabus.add')} /></form>
    </Dialog>
  );
}

function EditDialog({ topic, grade, onClose, onDone }: { topic: SyllabusTopicRow; grade: number | null; onClose: () => void; onDone: () => void }) { const app = useApp();
  const shake = useShake();
  const [f, setF] = useState({ unit: topic.unit, title: topic.title, detail: topic.detail, goals: topic.goals, from: topic.from, to: topic.to });
  const [err, setErr] = useState<Record<string, string>>({});
  const put = (p: Partial<typeof f>) => { setF({ ...f, ...p }); setErr({}); };
  const save = useMutation({ mutationFn: () => app.api.syllabus.save(topic.id, f), onSuccess: onDone, onError: (e) => { setErr(problem(e)); shake.hit(); } });
  return (
    <Dialog title={t('admin.syllabus.edit_topic')} tag={{ text: `${topic.className} · ${topic.subjectName}`, tone: 'v' }} onClose={onClose} width={600} shake={shake.cls}><form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <div className="stack">
        <div className="two">
          <Field label={t('admin.syllabus.unit')} placeholder={t('admin.syllabus.unit_example')} value={f.unit} error={err.unit} onChange={(v) => put({ unit: v })} maxLength={80} />
          <Field label={t('admin.syllabus.topic')} placeholder={t('admin.syllabus.topic_example')} value={f.title} error={err.title} onChange={(v) => put({ title: v })} maxLength={160} />
        </div>
        <AreaField label={t('admin.syllabus.details')} placeholder={t('admin.syllabus.details_example')} value={f.detail} error={err.detail} onChange={(v) => put({ detail: v })} rows={2} maxLength={1000} />
        <WhenFields v={f} put={put} err={err} />
        <Goals value={f.goals} grade={grade} onChange={(goals) => put({ goals })} />
        <FormError err={err} />
      </div>
      <DialogActions onClose={onClose} busy={save.isPending} ready={!!f.title.trim()} label={t('admin.syllabus.save')} /></form>
    </Dialog>
  );
}

function CopyDialog({ classId, classes, from, onClose, onDone }: { classId: string; classes: ClassRow[]; from: SyllabusCoverage[]; onClose: () => void; onDone: (m: string) => void }) { const app = useApp();
  const qc = useQueryClient(), shake = useShake();
  const others = classes.filter((c) => c.id !== classId && from.some((r) => r.classId === c.id));
  const [f, setF] = useState({ fromClassId: others[0]?.id ?? '', subjectId: '' });
  const [err, setErr] = useState<Record<string, string>>({});
  const subjects = from.filter((r) => r.classId === f.fromClassId);
  const copy = useMutation({ mutationFn: () => app.api.syllabus.copy({ fromClassId: f.fromClassId, toClassId: classId, subjectId: f.subjectId || null }),
    onSuccess: (r) => { void qc.invalidateQueries({ queryKey: ['syllabus'] }); onDone(t('admin.syllabus.copied', { n: r.added })); }, onError: (e) => { setErr(problem(e)); shake.hit(); } });
  return (
    <Dialog title={t('admin.syllabus.copy_title', { className: classes.find((c) => c.id === classId)?.name ?? '' })} onClose={onClose} width={480} shake={shake.cls}><form onSubmit={(e) => { e.preventDefault(); copy.mutate(); }}>
      {!others.length ? <EmptyNote icon="syllabus" title={t('admin.syllabus.nothing_to_copy')} /> : <div className="stack">
        <p className="help" style={{ margin: 0 }}>{t('admin.syllabus.copy_help')}</p>
        <div className="two">
          <SelectField label={t('admin.syllabus.copy_from')} value={f.fromClassId} error={err.fromClassId} onChange={(v) => { setF({ fromClassId: v, subjectId: '' }); setErr({}); }} options={others.map((c) => ({ value: c.id, label: c.name }))} />
          <SelectField label={t('admin.syllabus.subject')} value={f.subjectId} error={err.subjectId} onChange={(v) => { setF({ ...f, subjectId: v }); setErr({}); }} options={[{ value: '', label: t('admin.syllabus.every_subject') }, ...subjects.map((r) => ({ value: r.subjectId, label: r.subjectName }))]} />
        </div>
        <FormError err={err} />
      </div>}
      <DialogActions onClose={onClose} busy={copy.isPending} ready={!!f.fromClassId} label={t('admin.syllabus.copy')} /></form>
    </Dialog>
  );
}

function MarkDialog({ topic, onClose, onDone }: { topic: SyllabusTopicRow; onClose: () => void; onDone: () => void }) { const app = useApp();
  const shake = useShake();
  const states = listOptions(useSetting<SyllabusState[]>('syllabus.states', DEFAULT_SYLLABUS_STATES), topic.state);
  const [f, setF] = useState({ state: topic.state, note: topic.note, fileIds: topic.files.map((x) => x.id) });
  const [files, setFiles] = useState<File[]>([]);
  const [err, setErr] = useState<Record<string, string>>({});
  const mark = useMutation({
    mutationFn: async () => { const fileIds = [...f.fileIds]; for (const file of files) fileIds.push((await uploadFile(app.api, 'syllabus_attachment', topic.classId, file)).id); return app.api.syllabus.mark(topic.id, { ...f, fileIds }); },
    onSuccess: onDone, onError: (e) => { setErr(problem(e)); shake.hit(); },
  });
  return (
    <Dialog title={topic.title} tag={{ text: `${topic.className} · ${topic.subjectName}`, tone: 'v' }} onClose={onClose} width={520} shake={shake.cls}><form onSubmit={(e) => { e.preventDefault(); mark.mutate(); }}>
      <div className="stack">
        <SelectField label={t('admin.syllabus.state')} value={f.state} error={err.state} onChange={(v) => { setF({ ...f, state: v }); setErr({}); }} options={states.map((s) => ({ value: s.key, label: itemName(s) }))} />
        <AreaField label={t('admin.syllabus.note')} placeholder={t('admin.syllabus.note_example')} value={f.note} error={err.note} onChange={(v) => { setF({ ...f, note: v }); setErr({}); }} rows={3} maxLength={500} />
        {topic.files.filter((x) => f.fileIds.includes(x.id)).map((x) => <div key={x.id} style={{ display: 'flex', gap: 10, alignItems: 'center' }}><span style={{ flex: 1 }}>{x.name}</span><button type="button" className="btn sm" onClick={() => setF({ ...f, fileIds: f.fileIds.filter((i) => i !== x.id) })}>{t('admin.syllabus.remove')}</button></div>)}
        <Attach files={files} onChange={setFiles} max={Math.max(0, 5 - f.fileIds.length)} />
        <FormError err={err} />
      </div>
      <DialogActions onClose={onClose} busy={mark.isPending} label={t('admin.syllabus.save')} /></form>
    </Dialog>
  );
}
