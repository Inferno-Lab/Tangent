import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEFAULT_HEALTH_KINDS, addDays, fmtDate, itemName, schoolInstant, schoolNow, schoolToday, type AccidentRow, type CheckupPage, type HealthKind, type HealthNoteRow, type MedicineRow } from '@tangent/contracts';
import { AreaField, Checkbox, DateField, Dialog, EmptyNote, EmptyState, Field, NumberField, SelectField, TimeField, busyFor, confirmFirst, t, useMore } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { AddBtn, Attach, StudentPick, dateLabel, stamp, useSetting } from '../../app/kit';
import { Card, Page, useToast } from '../../app/Page';
import { FileChips, FormDialog, ListRow, filesOnto, useFind } from '../../app/parts';
import { usePageTabs } from '../../app/tabs';

type Pick = { id: string; name: string; className: string } | null;
type Say = (m: string, tone?: 'ok' | 'bad') => void;
type Open = { tab: 'conditions'; row: HealthNoteRow | null } | { tab: 'medicine' } | { tab: 'accidents' } | { tab: 'checkups'; classId: string; on: string };
const clock = () => schoolNow().toISOString().slice(11, 16);

/** Health and safety: what every grown-up with a child must know, medicine given with the family's yes, accidents, and check-ups. */
export function HealthPage() { const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const { tab, tabs } = usePageTabs('/health');
  const writes = app.user.permissions.includes('health.write');
  const on = (k: string) => tab === k;
  const notes = useQuery({ queryKey: ['health', 'notes'], queryFn: () => app.api.health.notes(), enabled: on('conditions') });
  const medicine = useQuery({ queryKey: ['health', 'medicine'], queryFn: () => app.api.health.medicines(), enabled: on('medicine') });
  const accidents = useQuery({ queryKey: ['health', 'accidents'], queryFn: () => app.api.health.accidents(), enabled: on('accidents') });
  const due = useQuery({ queryKey: ['health', 'due'], queryFn: () => app.api.health.due(), enabled: on('checkups') });
  const q = { conditions: notes, medicine, accidents, checkups: due }[tab] ?? notes;
  const [open, setOpen] = useState<Open | null>(null);
  const done = (m?: string) => { setOpen(null); void qc.invalidateQueries({ queryKey: ['health'] }); say(m ?? t('admin.kit.saved')); };
  const add = !writes ? undefined : { conditions: () => setOpen({ tab: 'conditions', row: null }), medicine: () => setOpen({ tab: 'medicine' }), accidents: () => setOpen({ tab: 'accidents' }) }[tab];
  return (
    <Page title={t('admin.health.title')} sub={t('admin.health.sub')} toast={toast} tabs={tabs} loading={q.isLoading}
      error={q.isError && !q.data ? { message: q.error.message, retry: () => void q.refetch() } : null}
      actions={add && !!q.data?.length ? <AddBtn onClick={add}>{t(`admin.health.add_${tab}`)}</AddBtn> : undefined}
      overlays={<>
        {open?.tab === 'conditions' && <NoteDialog row={open.row} onClose={() => setOpen(null)} onDone={() => done()} />}
        {open?.tab === 'medicine' && <MedicineDialog onClose={() => setOpen(null)} onDone={() => done()} />}
        {open?.tab === 'accidents' && <AccidentDialog onClose={() => setOpen(null)} onDone={() => done(t('admin.health.accident_saved'))} />}
        {open?.tab === 'checkups' && <CheckupDialog classId={open.classId} day={open.on} writes={writes} onClose={() => setOpen(null)} onDone={() => done()} />}
      </>}>
      {tab === 'medicine' ? <Medicine rows={medicine.data ?? []} writes={writes} say={say} onAdd={add} />
        : tab === 'accidents' ? <Accidents rows={accidents.data ?? []} say={say} onAdd={add} />
          : tab === 'checkups' ? <Checkups rows={due.data ?? []} writes={writes} open={(classId, day) => setOpen({ tab: 'checkups', classId, on: day })} />
            : <Conditions rows={notes.data ?? []} writes={writes} say={say} onAdd={add} onEdit={(row) => setOpen({ tab: 'conditions', row })} />}
    </Page>
  );
}

function Conditions({ rows, writes, say, onAdd, onEdit }: { rows: HealthNoteRow[]; writes: boolean; say: Say; onAdd?: () => void; onEdit: (r: HealthNoteRow) => void }) { const app = useApp();
  const qc = useQueryClient();
  const { found, box } = useFind(rows, (r) => [r.studentName, r.className, r.kindName, r.text]);
  const [shown, more] = useMore(found, 25);
  const remove = useMutation({ mutationFn: (id: string) => app.api.health.removeNote(id), onSuccess: () => { void qc.invalidateQueries({ queryKey: ['health'] }); say(t('admin.kit.removed')); }, onError: (e) => say(e.message, 'bad') });
  if (!rows.length) return <EmptyState scene="conditions" onAction={onAdd} />;
  return <Card style={{ padding: 0 }}>{box}{shown.map((r) => <ListRow key={r.id} title={r.studentName} sub={[r.className, r.by, dateLabel(r.at)]} note={[r.text, r.action].filter(Boolean).join('\n')}>
    <span className={`chip ${r.alert ? 'c' : ''}`}>{r.kindName}</span>
    {writes && <><button className="btn sm" onClick={() => onEdit(r)}>{t('admin.kit.edit')}</button>
      <button className="btn sm" disabled={busyFor(remove, r.id)} onClick={() => confirmFirst({ title: t('admin.health.remove_q'), body: `${r.studentName} · ${r.text}`, yes: t('admin.kit.remove') }, () => remove.mutate(r.id))}>{t('admin.kit.remove')}</button></>}
  </ListRow>)}{more}</Card>;
}

function NoteDialog({ row, onClose, onDone }: { row: HealthNoteRow | null; onClose: () => void; onDone: () => void }) { const app = useApp();
  const kinds = useSetting<HealthKind[]>('health.kinds', DEFAULT_HEALTH_KINDS);
  const [f, setF] = useState({ who: (row ? { id: row.studentId, name: row.studentName, className: row.className } : null) as Pick, kind: row?.kind ?? kinds[0]?.key ?? '', text: row?.text ?? '', action: row?.action ?? '' });
  const options = kinds.map((k) => ({ value: k.key, label: itemName(k) }));
  return (
    <FormDialog title={t('admin.health.add_conditions')} form={f} ready={!!f.who && f.text.trim().length > 1} label={t('admin.kit.save')} onClose={onClose} onDone={onDone}
      run={() => app.api.health.saveNote({ studentId: f.who!.id, kind: f.kind, text: f.text, action: f.action }, row?.id)}>
      {(err) => <>
        <StudentPick label={t('admin.kit.child')} value={f.who} error={err.studentId} onChange={(who) => setF({ ...f, who })} />
        <SelectField label={t('admin.health.kind')} value={f.kind} error={err.kind} onChange={(kind) => setF({ ...f, kind })} options={options.concat(options.some((o) => o.value === f.kind) ? [] : { value: f.kind, label: row?.kindName ?? f.kind })} />
        <Field label={t('admin.health.what')} placeholder={t('admin.health.what_example')} maxLength={200} value={f.text} error={err.text} onChange={(text) => setF({ ...f, text })} />
        <AreaField label={t('admin.health.what_to_do')} placeholder={t('admin.health.what_to_do_example')} rows={2} maxLength={500} value={f.action} error={err.action} onChange={(action) => setF({ ...f, action })} />
      </>}
    </FormDialog>
  );
}

const MED = { asked: 'a', waiting: 'a', agreed: 'g', declined: '', stopped: '' } as const;
function Medicine({ rows, writes, say, onAdd }: { rows: MedicineRow[]; writes: boolean; say: Say; onAdd?: () => void }) { const app = useApp();
  const qc = useQueryClient();
  const [saying, setSaying] = useState<MedicineRow | null>(null);
  const [giving, setGiving] = useState<{ row: MedicineRow; time: string | null } | null>(null);
  const { found, box } = useFind(rows, (r) => [r.studentName, r.className, r.name]);
  const [shown, more] = useMore(found, 25);
  const ok = (m: string) => { void qc.invalidateQueries({ queryKey: ['health'] }); say(m); };
  const bad = (e: Error) => say(e.message, 'bad');
  const agree = useMutation({ mutationFn: (id: string) => app.api.health.answerMedicine(id, { yes: true }), onSuccess: () => ok(t('admin.health.agreed_done')), onError: bad });
  const stop = useMutation({ mutationFn: (id: string) => app.api.health.stopMedicine(id), onSuccess: () => ok(t('admin.health.stopped_done')), onError: bad });
  if (!rows.length) return <EmptyState scene="medicine" onAction={onAdd} />;
  return <><Card style={{ padding: 0 }}>{box}{shown.map((r) => <ListRow key={r.id} title={`${r.studentName} · ${r.name}`}
    sub={[r.className, r.dose, r.times.join(', '), r.from === r.to ? dateLabel(r.from) : t('admin.kit.from_to', { from: dateLabel(r.from), to: dateLabel(r.to) }), r.askedBy]}
    note={[r.reason, r.note, r.given[0] && t('admin.health.last_given', { at: stamp(r.given[0].at), by: r.given[0].by })].filter(Boolean).join('\n')}>
    {/* Today's times first: what is given shows when, what is not can be given. */}
    {r.status === 'agreed' && r.today.map((d) => (d.givenAt ? <span key={d.time} className="chip g">{t('admin.health.given_at', { time: d.time, by: d.by })}</span>
      : writes && <button key={d.time} className="btn sm" onClick={() => setGiving({ row: r, time: d.time })}>{t('admin.health.give_at', { time: d.time })}</button>))}
    <span className={`chip ${MED[r.status]}`}>{t(`admin.health.med_${r.status}`)}</span>
    {writes && r.status === 'asked' && <><button className="btn sm" disabled={busyFor(agree, r.id)} onClick={() => agree.mutate(r.id)}>{t('admin.kit.agree')}</button><button className="btn sm" onClick={() => setSaying(r)}>{t('admin.kit.say_no')}</button></>}
    {writes && (r.status === 'agreed' || r.status === 'waiting') && r.to >= schoolToday() && <button className="btn sm" disabled={busyFor(stop, r.id)} onClick={() => confirmFirst({ title: t('admin.health.stop_q'), body: `${r.studentName} · ${r.name}`, yes: t('admin.health.stop') }, () => stop.mutate(r.id))}>{t('admin.health.stop')}</button>}
  </ListRow>)}{more}</Card>
  {saying && <NoDialog title={`${saying.studentName} · ${saying.name}`} run={(note) => app.api.health.answerMedicine(saying.id, { yes: false, note })} onClose={() => setSaying(null)} onDone={() => { setSaying(null); ok(t('admin.kit.said_no')); }} />}
  {giving && <GiveDialog row={giving.row} time={giving.time} onClose={() => setGiving(null)} onDone={() => { setGiving(null); ok(t('admin.health.given_done')); }} />}</>;
}

/** Saying no to a family: the reason goes to them. */
export function NoDialog({ title, run, onClose, onDone }: { title: string; run: (note: string) => Promise<unknown>; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('');
  return <FormDialog title={t('admin.kit.say_no')} tag={{ text: title, tone: 'a' }} width={460} form={note} ready={note.trim().length > 2} label={t('admin.kit.say_no')} danger onClose={onClose} onDone={onDone} run={() => run(note)}>
    {(err) => <AreaField label={t('admin.kit.why')} hint={t('admin.kit.why_hint')} placeholder={t('admin.kit.why_example')} rows={3} maxLength={300} value={note} error={err.note} onChange={setNote} />}
  </FormDialog>;
}

function GiveDialog({ row, time, onClose, onDone }: { row: MedicineRow; time: string | null; onClose: () => void; onDone: () => void }) { const app = useApp();
  const [note, setNote] = useState('');
  return <FormDialog title={t('admin.health.give_title', { name: row.studentName })} tag={{ text: `${row.name} · ${row.dose}`, tone: 'v' }} width={460} form={note} label={t('admin.health.given')} onClose={onClose} onDone={onDone} run={() => app.api.health.give(row.id, { time, note })}>
    {(err) => <><p className="help" style={{ margin: 0 }}>{t('admin.health.give_body')}</p>
      <AreaField label={t('admin.kit.note_optional')} placeholder={t('admin.health.give_example')} rows={2} maxLength={300} value={note} error={err.note} onChange={setNote} /></>}
  </FormDialog>;
}

function MedicineDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) { const app = useApp();
  const mustAgree = useSetting('health.medicineConsent', true);
  const [f, setF] = useState({ who: null as Pick, name: '', dose: '', times: ['12:00'], from: schoolToday(), to: schoolToday(), reason: '', consent: false });
  return (
    <FormDialog title={t('admin.health.add_medicine')} form={f} width={580} ready={!!f.who && f.name.trim().length > 1 && !!f.dose.trim() && f.times.some(Boolean)} label={t('admin.kit.save')} onClose={onClose} onDone={onDone}
      run={() => app.api.health.addMedicine({ studentId: f.who!.id, name: f.name, dose: f.dose, times: f.times.filter(Boolean), from: f.from, to: f.to, reason: f.reason, consent: f.consent })}>
      {(err) => <>
        <StudentPick label={t('admin.kit.child')} value={f.who} error={err.studentId} onChange={(who) => setF({ ...f, who })} />
        <div className="two">
          <Field label={t('admin.health.medicine')} placeholder={t('admin.health.medicine_example')} maxLength={120} value={f.name} error={err.name} onChange={(name) => setF({ ...f, name })} />
          <Field label={t('admin.health.dose')} placeholder={t('admin.health.dose_example')} maxLength={120} value={f.dose} error={err.dose} onChange={(dose) => setF({ ...f, dose })} />
        </div>
        <div className="two">
          <DateField label={t('admin.kit.from')} value={f.from} min={schoolToday()} error={err.from} onChange={(from) => setF({ ...f, from, to: f.to < from ? from : f.to })} />
          <DateField label={t('admin.kit.to')} value={f.to} min={f.from} error={err.to} onChange={(to) => setF({ ...f, to })} />
        </div>
        {f.times.map((x, i) => <div key={i} className="fend"><TimeField label={t('admin.health.time_n', { n: i + 1 })} value={x} error={i ? undefined : err.times} onChange={(v) => setF({ ...f, times: f.times.map((y, j) => (j === i ? v : y)) })} />
          {f.times.length > 1 && <button type="button" className="btn sm" onClick={() => setF({ ...f, times: f.times.filter((_, j) => j !== i) })}>{t('admin.kit.remove')}</button>}</div>)}
        {f.times.length < 6 && <button type="button" className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setF({ ...f, times: [...f.times, ''] })}>{t('admin.health.add_time')}</button>}
        <AreaField label={t('admin.health.reason')} placeholder={t('admin.health.reason_example')} rows={2} maxLength={300} value={f.reason} error={err.reason} onChange={(reason) => setF({ ...f, reason })} />
        {mustAgree && <><Checkbox label={t('admin.health.consent')} checked={f.consent} onChange={(consent) => setF({ ...f, consent })} />
          {!f.consent && <p className="help" style={{ margin: 0 }}>{t('admin.health.consent_help')}</p>}</>}
      </>}
    </FormDialog>
  );
}

function Accidents({ rows, say, onAdd }: { rows: AccidentRow[]; say: Say; onAdd?: () => void }) {
  const { found, box } = useFind(rows, (r) => [r.studentName, r.className, r.place, r.what]);
  const [shown, more] = useMore(found, 25);
  if (!rows.length) return <EmptyState scene="accidents" onAction={onAdd} />;
  return <Card style={{ padding: 0 }}>{box}{shown.map((r) => <ListRow key={r.id} title={r.studentName} sub={[r.className, stamp(r.at), r.place, r.by]} note={`${r.what}\n${t('admin.health.done_was', { done: r.done })}`}>
    <FileChips files={r.files} onError={(m) => say(m, 'bad')} />
    <span className={`chip ${r.readAt ? 'g' : 'a'}`}>{r.readAt ? t('admin.health.family_read', { at: stamp(r.readAt) }) : t('admin.health.family_not_read')}</span>
  </ListRow>)}{more}</Card>;
}

function AccidentDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) { const app = useApp();
  const [f, setF] = useState({ who: null as Pick, day: schoolToday(), time: clock(), place: '', what: '', done: '', add: [] as File[] });
  return (
    <FormDialog title={t('admin.health.add_accidents')} form={f} width={580} ready={!!f.who && !!f.time && f.what.trim().length > 2 && f.done.trim().length > 1} label={t('admin.health.save_and_tell')} onClose={onClose} onDone={onDone}
      run={async () => app.api.health.addAccident({ studentId: f.who!.id, at: schoolInstant(f.day, f.time).toISOString(), place: f.place, what: f.what, done: f.done, fileIds: await filesOnto(app, 'health_photo', f.who!.id, [], f.add) })}>
      {(err) => <>
        <StudentPick label={t('admin.kit.child')} value={f.who} error={err.studentId} onChange={(who) => setF({ ...f, who })} />
        <div className="two">
          <DateField label={t('admin.kit.day')} value={f.day} max={schoolToday()} min={addDays(schoolToday(), -60)} error={err.at} onChange={(day) => setF({ ...f, day })} />
          <TimeField label={t('admin.kit.time')} value={f.time} onChange={(time) => setF({ ...f, time })} />
        </div>
        <Field label={t('admin.health.place')} placeholder={t('admin.health.place_example')} maxLength={120} value={f.place} error={err.place} onChange={(place) => setF({ ...f, place })} />
        <AreaField label={t('admin.health.what_happened')} placeholder={t('admin.health.what_happened_example')} rows={3} maxLength={1000} value={f.what} error={err.what} onChange={(what) => setF({ ...f, what })} />
        <AreaField label={t('admin.health.what_was_done')} placeholder={t('admin.health.what_was_done_example')} rows={2} maxLength={1000} value={f.done} error={err.done} onChange={(done) => setF({ ...f, done })} />
        <Attach label={t('admin.kit.photos_optional')} images files={f.add} max={5} onChange={(add) => setF({ ...f, add })} />
      </>}
    </FormDialog>
  );
}

function Checkups({ rows, writes, open }: { rows: { classId: string; className: string; lastOn: string | null; dueOn: string | null; due: boolean }[]; writes: boolean; open: (classId: string, day: string) => void }) {
  if (!rows.length || (!writes && !rows.some((r) => r.lastOn))) return <EmptyState scene="checkups" />;
  return <Card style={{ padding: 0 }}>{rows.map((r) => <ListRow key={r.classId} title={r.className} sub={[r.lastOn ? t('admin.health.last_on', { date: fmtDate(r.lastOn, 'dayYear') }) : t('admin.health.never_checked'), r.dueOn && t('admin.health.due_on', { date: fmtDate(r.dueOn, 'dayYear') })]}>
    {r.due && <span className="chip a">{t('admin.health.due')}</span>}
    {r.lastOn && <button className="btn sm" onClick={() => open(r.classId, r.lastOn!)}>{t('admin.health.see_last')}</button>}
    {writes && <button className="btn sm" onClick={() => open(r.classId, schoolToday())}>{t('admin.health.record')}</button>}
  </ListRow>)}</Card>;
}

function CheckupDialog({ classId, day, writes, onClose, onDone }: { classId: string; day: string; writes: boolean; onClose: () => void; onDone: () => void }) { const app = useApp();
  const [on, setOn] = useState(day);
  const q = useQuery({ queryKey: ['health', 'checkup', classId, on], queryFn: () => app.api.health.checkups(classId, on) });
  if (!q.data) return <Dialog title={t('admin.health.checkup')} width={760} onClose={onClose}>{q.isError ? <EmptyNote icon="warning" title={t('admin.health.did_not_load')} body={q.error.message} /> : <div className="skc" style={{ height: 240, borderRadius: 12 }} />}</Dialog>;
  return <CheckupForm key={on} page={q.data} on={on} setOn={setOn} writes={writes} onClose={onClose} onDone={onDone} />;
}

function CheckupForm({ page, on, setOn, writes, onClose, onDone }: { page: CheckupPage; on: string; setOn: (d: string) => void; writes: boolean; onClose: () => void; onDone: () => void }) { const app = useApp();
  const [rows, setRows] = useState(() => Object.fromEntries(page.students.map((s) => [s.studentId, { values: s.values, note: s.note }])));
  const [touched, setTouched] = useState<string[]>([]);
  const put = (id: string, p: Partial<{ values: Record<string, string>; note: string }>) => { setRows({ ...rows, [id]: { ...rows[id]!, ...p } }); if (!touched.includes(id)) setTouched([...touched, id]); };
  const before = (s: CheckupPage['students'][number]) => s.beforeOn && page.items.filter((i) => s.before[i.key]).map((i) => [i.name, i.choices.find((c) => c.value === s.before[i.key])?.label ?? s.before[i.key], i.unit].filter(Boolean).join(' ')).join(', ');
  return (
    <FormDialog title={t('admin.health.checkup')} tag={{ text: page.className, tone: 'v' }} width={760} form={rows} ready={writes && touched.length > 0} label={t('admin.kit.save')} onClose={onClose} onDone={onDone}
      run={() => app.api.health.saveCheckups({ classId: page.classId, on, rows: touched.map((studentId) => ({ studentId, ...rows[studentId]! })) })}>
      {(err) => <>
        {/* Another day is another check-up: it is chosen before anything is typed. */}
        <DateField label={t('admin.kit.day')} value={on} max={schoolToday()} disabled={touched.length > 0} error={err.on} onChange={(d) => d && setOn(d)} />
        {!page.students.length ? <EmptyNote icon="health" title={t('admin.health.no_children')} /> : page.students.map((s) => <div key={s.studentId} className="stack" role="group" aria-label={s.name}>
          <div className="lbl">{s.name}</div>
          {before(s) && <p className="help" style={{ margin: 0 }}>{t('admin.health.before', { date: fmtDate(s.beforeOn!, 'dayYear'), values: before(s) || '' })}</p>}
          <div className="two">{page.items.map((i) => { const v = rows[s.studentId]?.values[i.key] ?? '', set = (x: string) => put(s.studentId, { values: { ...rows[s.studentId]!.values, [i.key]: x } }), label = i.unit ? t('admin.health.item_unit', { name: i.name, unit: i.unit }) : i.name;
            return i.kind === 'choice' ? <SelectField key={i.key} label={label} value={v} disabled={!writes} onChange={set} options={[{ value: '', label: t('admin.kit.not_written') }, ...i.choices]} />
              : i.kind === 'number' ? <NumberField key={i.key} label={label} value={v} disabled={!writes} onChange={set} decimals min={0} max={999} /> : <Field key={i.key} label={label} placeholder={t('admin.health.seen_example')} maxLength={120} value={v} disabled={!writes} onChange={set} />; })}
            </div>
          <AreaField label={t('admin.kit.note_optional')} placeholder={t('admin.health.seen_example')} rows={2} maxLength={300} value={rows[s.studentId]?.note ?? ''} disabled={!writes} onChange={(note) => put(s.studentId, { note })} />
        </div>)}
      </>}
    </FormDialog>
  );
}
