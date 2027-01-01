import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SERVICE_KINDS, fmtDate, fmtMoney, itemName, schoolToday, type ListItem, type ServiceEntry, type ServiceEntryPut, type ServiceKind, type StaffDocType, type StaffRow } from '@tangent/contracts';
import { DateField, Dialog, EmptyNote, ErrorLine, Field, FormError, Icon, NumberField, SelectField, Skeleton, confirmFirst, t, useShake } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { AreaField, problem, useSetting } from '../../app/kit';

const KIND_WORDS: Record<ServiceKind, string> = {
  qualification: 'admin.service_book.qualification', confirmation: 'admin.service_book.confirmation', increment: 'admin.service_book.increment',
  promotion: 'admin.service_book.promotion', transfer: 'admin.service_book.transfer', document: 'admin.service_book.document', note: 'admin.service_book.note',
};
// What the title box asks for, by kind: an institution, the new designation, where to, the document's number.
const TITLE_WORDS: Partial<Record<ServiceKind, [label: string, example: string]>> = {
  qualification: ['admin.service_book.from_where', 'admin.service_book.from_where_example'],
  promotion: ['admin.service_book.new_designation', 'admin.service_book.new_designation_example'],
  transfer: ['admin.service_book.transferred_to', 'admin.service_book.transferred_to_example'],
  document: ['admin.service_book.number', 'admin.service_book.number_example'],
};
const pays = (k: ServiceKind) => k === 'increment' || k === 'promotion';
const typed = (k: ServiceKind) => k === 'qualification' || k === 'document';

/** A member of staff's service book: dated lines the office keeps, newest first; a document shows when it runs out. */
export function ServiceBook({ person, onClose }: { person: StaffRow; onClose: () => void }) {
  const app = useApp();
  const qc = useQueryClient();
  const key = ['staff', person.id, 'service'];
  const q = useQuery({ queryKey: key, queryFn: () => app.api.staff.service(person.id) });
  const quals = useSetting<ListItem[]>('staff.qualifications', []);
  const docs = useSetting<StaffDocType[]>('staff.documents', []);
  const [edit, setEdit] = useState<ServiceEntry | 'new' | null>(null);
  const [err, setErr] = useState('');
  const done = () => { void qc.invalidateQueries({ queryKey: key }); setEdit(null); setErr(''); };
  const drop = useMutation({ mutationFn: (id: string) => app.api.staff.removeService(person.id, id), onSuccess: done, onError: (e) => setErr((e as Error).message) });
  const rows = q.data ?? [];
  return (
    <Dialog title={t('admin.service_book.title', { name: person.name })} onClose={onClose} width={720}>
      <div className="stack">
        <p className="help" style={{ margin: 0 }}>{t('admin.service_book.help')}</p>
        {err && <ErrorLine>{err}</ErrorLine>}
        {q.isError ? <EmptyNote icon="warning" title={t('admin.service_book.did_not_load')} body={(q.error as Error).message} />
          : q.isLoading ? <Skeleton rows={3} />
          : !rows.length ? <EmptyNote icon="checkCircle" title={t('admin.service_book.empty')} body={t('admin.service_book.empty_body')} />
          : <div className="rows lscroll">{rows.map((e) => {
            const left = e.until ? Math.round((Date.parse(e.until) - Date.parse(schoolToday())) / 86_400_000) : null;
            return (
              <div key={e.id} className="row wrap" style={{ gap: 8 }}>
                <span className="grow">
                  <b>{[t(KIND_WORDS[e.kind]), e.typeName].filter(Boolean).join(' · ')}</b>
                  <small style={{ overflowWrap: 'anywhere' }}>{[e.on ? fmtDate(e.on, 'dayYear') : '', e.title, pays(e.kind) && e.amount !== null ? t('admin.service_book.pay_a_month', { pay: fmtMoney(e.amount) }) : ''].filter(Boolean).join(' · ')}</small>
                  {e.detail && <small style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{e.detail}</small>}
                </span>
                {left !== null && <span className={`chip ${left < 0 ? 'c' : left <= 30 ? 'a' : 'g'}`}>{left < 0 ? t('admin.service_book.ran_out', { date: fmtDate(e.until!, 'dayYear') }) : t('admin.service_book.runs_out', { date: fmtDate(e.until!, 'dayYear') })}</span>}
                <button type="button" className="btn sm" onClick={() => setEdit(e)}>{t('admin.service_book.edit')}</button>
                <button type="button" className="btn sm dng" disabled={drop.isPending}
                  onClick={() => confirmFirst({ title: t('admin.service_book.remove_q'), body: t('admin.service_book.remove_body'), yes: t('admin.service_book.remove'), danger: true }, () => drop.mutate(e.id))}>{t('admin.service_book.remove')}</button>
              </div>
            );
          })}</div>}
        <div className="tgrow" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn pri" onClick={() => setEdit('new')}><Icon name="plus" size={16} />{t('admin.service_book.add')}</button>
          <button type="button" className="btn" onClick={onClose}>{t('admin.service_book.close')}</button>
        </div>
      </div>
      {edit && <EntryEdit person={person} entry={edit === 'new' ? null : edit} quals={quals} docs={docs} onClose={() => setEdit(null)} onDone={done} />}
    </Dialog>
  );
}

function EntryEdit({ person, entry, quals, docs, onClose, onDone }: { person: StaffRow; entry: ServiceEntry | null; quals: ListItem[]; docs: StaffDocType[]; onClose: () => void; onDone: () => void }) {
  const app = useApp();
  const shake = useShake();
  const [f, setF] = useState({ kind: entry?.kind ?? 'qualification' as ServiceKind, type: entry?.type ?? '', on: entry?.on ?? schoolToday(), until: entry?.until ?? '',
    title: entry?.title ?? '', detail: entry?.detail ?? '', amount: entry?.amount === null || !entry ? '' : String(entry.amount) });
  const [err, setErr] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (v: string) => { setF((x) => ({ ...x, [k]: v, ...(k === 'kind' ? { type: '', until: '', amount: '' } : {}) })); setErr((e) => ({ ...e, [k]: '', _: '' })); };
  const types = f.kind === 'qualification' ? quals : f.kind === 'document' ? docs : [];
  const save = useMutation({
    mutationFn: () => {
      const b: ServiceEntryPut = { kind: f.kind, type: typed(f.kind) ? f.type : '', on: f.on || null, until: f.kind === 'document' ? f.until || null : null, title: f.title.trim(), detail: f.detail.trim(),
        amount: pays(f.kind) && f.amount !== '' ? Number(f.amount) : null };
      return entry ? app.api.staff.putService(person.id, entry.id, b) : app.api.staff.addService(person.id, b);
    },
    onSuccess: onDone, onError: (e) => { setErr(problem(e)); shake.hit(); },
  });
  const go = () => {
    const p: Record<string, string> = {};
    if (typed(f.kind) && !f.type) p.type = t('admin.service_book.choose_the_type');
    if (f.kind === 'document' && f.until && f.on && f.until < f.on) p.until = t('admin.service_book.ends_before_start');
    setErr(p);
    if (Object.keys(p).length) shake.hit(); else save.mutate();
  };
  const titleWords = TITLE_WORDS[f.kind];
  const on = <DateField label={f.kind === 'document' ? t('admin.service_book.issued_on') : t('admin.service_book.on')} value={f.on} onChange={set('on')} error={err.on} />;
  const title = titleWords ? <Field label={t(titleWords[0])} placeholder={t(titleWords[1])} value={f.title} onChange={set('title')} error={err.title} maxLength={120} /> : null;
  const pay = <NumberField label={t('admin.service_book.pay_after')} min={0} max={10_000_000} decimals value={f.amount} onChange={set('amount')} error={err.amount} hint={t('admin.service_book.pay_after_hint')} />;
  return (
    <Dialog title={entry ? t('admin.service_book.change') : t('admin.service_book.add')} onClose={onClose} width={560} shake={shake.cls}>
      <div className="stack">
        <div className="two">
          <SelectField label={t('admin.service_book.what')} value={f.kind} onChange={set('kind')} options={SERVICE_KINDS.map((k) => ({ value: k, label: t(KIND_WORDS[k]) }))} />
          {typed(f.kind) ? <SelectField label={t('admin.service_book.type')} value={f.type} onChange={set('type')} error={err.type}
            options={[{ value: '', label: types.length ? t('admin.service_book.choose') : t('admin.service_book.none_in_settings') }, ...types.map((x) => ({ value: x.key, label: itemName(x) }))]} />
            : on}
        </div>
        {/* Each row a pair where there is one: the date beside what follows it, the pay beside a new designation. */}
        {f.kind === 'document' ? <><div className="two">{on}<DateField label={t('admin.service_book.runs_out_on')} value={f.until} onChange={set('until')} error={err.until} min={f.on || undefined} hint={t('admin.service_book.runs_out_hint')} /></div>{title}</>
          : f.kind === 'qualification' ? <div className="two">{on}{title}</div>
          : f.kind === 'promotion' ? <div className="two">{title}{pay}</div>
          : <>{title}{pays(f.kind) && pay}</>}
        <AreaField label={t('admin.service_book.detail')} placeholder={t('admin.service_book.detail_example')} value={f.detail} onChange={set('detail')} maxLength={1000} rows={3} />
        <FormError err={err} />
        <div className="tgrow" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>{t('admin.service_book.cancel')}</button>
          <button type="button" className="btn pri" disabled={save.isPending} onClick={go}>{save.isPending ? t('admin.service_book.saving') : t('admin.service_book.save')}</button>
        </div>
      </div>
    </Dialog>
  );
}

