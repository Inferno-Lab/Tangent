import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { addDays, schoolToday, type DailyChild, type DailyPage as PageData } from '@tangent/contracts';
import { AreaField, Checkbox, DateField, EmptyNote, EmptyState, NumberField, SelectField, TimeField, confirmFirst, t } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { AddBtn, Attach, stamp, useSetting } from '../../app/kit';
import { Card, Page, useToast } from '../../app/Page';
import { FileChips, FormDialog, ListRow, filesOnto, useClassFilter } from '../../app/parts';

type Values = Record<string, string>;
const written = (s: DailyChild) => Object.values(s.values).some(Boolean) || !!s.note || s.files.length > 0;
/** One child's day in a line: what is written, item by item, as the school named it. */
const summary = (items: PageData['items'], v: Values) => items.filter((i) => v[i.key]).map((i) => (i.kind === 'tick' ? i.name
  : t('admin.daily.item_is', { item: i.name, value: i.choices.find((c) => c.value === v[i.key])?.label ?? v[i.key]! })));

/** The daily report: each child's day in the school's own items, filled one by one or for everyone at once, then sent to families. */
export function DailyPage() { const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const writes = app.user.permissions.includes('daily.write');
  const { classId, picker, loading } = useClassFilter();
  const [date, setDate] = useState(schoolToday());
  const key = ['daily', classId, date];
  const q = useQuery({ queryKey: key, queryFn: () => app.api.daily.page(classId, date), enabled: !!classId });
  const [open, setOpen] = useState<DailyChild | 'all' | null>(null);
  const send = useMutation({ mutationFn: () => app.api.daily.send(classId, date), onSuccess: (r) => { void qc.invalidateQueries({ queryKey: ['daily'] }); say(t('admin.daily.sent_n', { n: r.sent })); }, onError: (e) => say(e.message, 'bad') });
  const d = q.data, filled = d?.students.filter(written) ?? [], unsent = filled.filter((s) => !s.sentAt);
  const done = (page: PageData) => { qc.setQueryData(key, page); setOpen(null); say(t('admin.kit.saved')); };
  const here = d?.students.filter((s) => s.present !== false) ?? [];
  return (
    <Page title={t('admin.daily.title')} sub={d?.sendAt ? t('admin.daily.sub_at', { time: d.sendAt }) : t('admin.daily.sub')} toast={toast} loading={loading || (q.isLoading && !!classId)}
      error={q.isError && !d ? { message: q.error.message, retry: () => void q.refetch() } : null}
      filters={<div className="fend">{picker}<DateField compact label={t('admin.kit.day')} value={date} max={schoolToday()} min={addDays(schoolToday(), -365)} onChange={(v) => v && setDate(v)} /></div>}
      actions={writes && here.length ? <>
        {unsent.length > 0 && <button className="btn" disabled={send.isPending} onClick={() => confirmFirst({ title: t('admin.daily.send_q', { n: unsent.length }), body: t('admin.daily.send_body'), yes: t('admin.kit.send') }, () => send.mutate())}>{t('admin.daily.send')}</button>}
        <AddBtn onClick={() => setOpen('all')}>{t('admin.daily.for_everyone')}</AddBtn></> : undefined}
      overlays={<>
        {open === 'all' && d && <EveryoneDialog page={d} here={here} onClose={() => setOpen(null)} onDone={done} />}
        {open && open !== 'all' && d && <ChildDialog page={d} child={open} onClose={() => setOpen(null)} onDone={done} />}
      </>}>
      {!d?.students.length || (!writes && !filled.length) ? <EmptyState scene="daily" /> : <Card style={{ padding: 0 }} title={d.className} chip={<span className="chip">{t('admin.daily.filled_of', { n: filled.length, of: here.length })}</span>}>
        <div className="lscroll">{d.students.map((s) => (
          <ListRow key={s.studentId} title={s.name} sub={summary(d.items, s.values)} note={s.note}>
            {s.alerts.map((a) => <span key={a} className="chip c">{a}</span>)}
            {s.files.length > 0 && <span className="chip">{t('admin.kit.n_photos', { n: s.files.length })}</span>}
            {s.present === false && <span className="chip a">{t('admin.daily.away')}</span>}
            {s.sentAt && <span className="chip g">{t('admin.daily.sent_at', { at: stamp(s.sentAt) })}</span>}
            {writes && <button className="btn sm" onClick={() => setOpen(s)}>{written(s) ? t('admin.kit.edit') : t('admin.daily.fill')}</button>}
          </ListRow>))}</div>
      </Card>}
    </Page>
  );
}

function ItemFields({ items, value, onChange, err }: { items: PageData['items']; value: Values; onChange: (v: Values) => void; err: Record<string, string | undefined> }) {
  const put = (k: string) => (v: string) => onChange({ ...value, [k]: v });
  const short = items.filter((i) => i.kind !== 'text' && i.kind !== 'tick');
  return <>
    {short.length > 0 && <div className="two">{short.map((i) => i.kind === 'choice'
      ? <SelectField key={i.key} label={i.name} value={value[i.key] ?? ''} error={err[i.key]} onChange={put(i.key)} options={[{ value: '', label: t('admin.kit.not_written') }, ...i.choices]} />
      : i.kind === 'time' ? <TimeField key={i.key} label={i.name} value={value[i.key] ?? ''} error={err[i.key]} onChange={put(i.key)} />
        : <NumberField key={i.key} label={i.name} value={value[i.key] ?? ''} error={err[i.key]} onChange={put(i.key)} min={0} max={999} />)}</div>}
    {items.filter((i) => i.kind === 'tick').map((i) => <Checkbox key={i.key} label={i.name} checked={value[i.key] === 'yes'} onChange={(on) => put(i.key)(on ? 'yes' : '')} />)}
    {items.filter((i) => i.kind === 'text').map((i) => <AreaField key={i.key} label={i.name} placeholder={t('admin.daily.text_example')} rows={2} maxLength={300} value={value[i.key] ?? ''} error={err[i.key]} onChange={put(i.key)} />)}
  </>;
}

function ChildDialog({ page, child, onClose, onDone }: { page: PageData; child: DailyChild; onClose: () => void; onDone: (p: PageData) => void }) { const app = useApp();
  const photos = useSetting('daily.photos', true);
  const [f, setF] = useState({ values: child.values, note: child.note, files: child.files, add: [] as File[] });
  return (
    <FormDialog title={child.name} tag={child.alerts.length ? { text: child.alerts.join(', '), tone: 'c' } : undefined} width={600} form={f} label={t('admin.kit.save')} onClose={onClose} onDone={onDone}
      run={async () => app.api.daily.save({ classId: page.classId, date: page.date, rows: [{ studentId: child.studentId, values: f.values, note: f.note, fileIds: await filesOnto(app, 'daily_photo', page.classId, f.files.map((x) => x.id), f.add) }] })}>
      {(err) => <>
        <ItemFields items={page.items} value={f.values} err={err} onChange={(values) => setF({ ...f, values })} />
        <AreaField label={t('admin.daily.note')} placeholder={t('admin.daily.note_example')} rows={2} maxLength={500} value={f.note} error={err.note} onChange={(note) => setF({ ...f, note })} />
        <FileChips files={f.files} onRemove={(id) => setF({ ...f, files: f.files.filter((x) => x.id !== id) })} />
        {photos && <Attach label={t('admin.kit.photos_optional')} images files={f.add} max={Math.max(0, 5 - f.files.length)} onChange={(add) => setF({ ...f, add })} />}
      </>}
    </FormDialog>
  );
}

/** The same for everyone who is here: only what a child has nothing written for yet is filled. */
function EveryoneDialog({ page, here, onClose, onDone }: { page: PageData; here: DailyChild[]; onClose: () => void; onDone: (p: PageData) => void }) { const app = useApp();
  const [values, setValues] = useState<Values>({});
  const given = Object.fromEntries(Object.entries(values).filter(([, v]) => v));
  return (
    <FormDialog title={t('admin.daily.for_everyone')} tag={{ text: page.className, tone: 'v' }} width={600} form={values} ready={Object.keys(given).length > 0} label={t('admin.daily.fill_n', { n: here.length })} onClose={onClose} onDone={onDone}
      run={() => app.api.daily.save({ classId: page.classId, date: page.date, rows: here.map((s) => ({ studentId: s.studentId, values: { ...given, ...Object.fromEntries(Object.entries(s.values).filter(([, v]) => v)) } })) })}>
      {(err) => <>
        <p className="help" style={{ margin: 0 }}>{t('admin.daily.for_everyone_help')}</p>
        {page.items.length ? <ItemFields items={page.items} value={values} err={err} onChange={setValues} /> : <EmptyNote icon="daily" title={t('admin.daily.no_items')} body={t('admin.daily.no_items_body')} />}
      </>}
    </FormDialog>
  );
}
