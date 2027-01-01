import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { EventResults as Results, EventRow } from '@tangent/contracts';
import { Dialog, EmptyNote, Field, FormError, Icon, SelectField, t, useShake, NotYet } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { useShellChrome } from '../../app/Layout';
import { StudentPick, problem, useHouses } from '../../app/kit';

type Row = { studentId: string; name: string; className: string; house: string; item: string; place: number | null; certificateState: string | null; entryId: string | null };
const PLACE = () => [t('admin.event_results.first'), t('admin.event_results.second'), t('admin.event_results.third')];
const fromResults = (r: Results): Row[] => r.entries.map((e) => ({ studentId: e.studentId, name: e.name, className: e.className, house: e.house, item: e.item, place: e.place,
  certificateState: e.certificateState, entryId: e.id }));

/** Who took part in an event and who won (feature events.results): entries by item, each house's places, and certificates for them. */
export function EventResults({ event, canWrite, onClose, say }: { event: EventRow; canWrite: boolean; onClose: () => void; say: (m: string, tone?: 'ok' | 'bad') => void }) {
  const app = useApp();
  const qc = useQueryClient();
  const { shell } = useShellChrome();
  const q = useQuery({ queryKey: ['event-results', event.id], queryFn: () => app.api.events.results(event.id) });
  const [rows, setRows] = useState<Row[] | null>(null);
  const [pick, setPick] = useState<{ id: string; name: string; className: string } | null>(null);
  const [item, setItem] = useState('');
  const [type, setType] = useState('');
  const [err, setErr] = useState<Record<string, string>>({});
  const shake = useShake();
  const { name: houseName } = useHouses();
  const list = rows ?? (q.data ? fromResults(q.data) : []);
  const dirty = rows !== null;
  const canCertify = !!shell?.modules.includes('certificates') && app.user.permissions.includes('certificates.read');
  const types = useQuery({ queryKey: ['certificate-types'], queryFn: app.api.certificates.types, enabled: canCertify });
  const done = (r: Results) => { qc.setQueryData(['event-results', event.id], r); setRows(null); };
  const save = useMutation({
    mutationFn: () => app.api.events.putResults(event.id, { rows: list.map((r) => ({ studentId: r.studentId, item: r.item, place: r.place })) }),
    onSuccess: (r) => { done(r); setErr({}); say(t('admin.event_results.saved')); },
    onError: (e) => { setErr(problem(e)); shake.hit(); },
  });
  const waiting = list.filter((r) => r.entryId && !r.certificateState);
  const purpose = (r: Row) => (r.place ? t('admin.event_results.purpose_place', { place: PLACE()[r.place - 1]!, item: r.item || event.title, event: event.title })
    : r.item ? t('admin.event_results.purpose_item', { item: r.item, event: event.title }) : event.title);
  const certify = useMutation({
    mutationFn: () => app.api.events.certify(event.id, { type, rows: waiting.map((r) => ({ entryId: r.entryId!, purpose: purpose(r) })) }),
    onSuccess: (r) => { void q.refetch(); void qc.invalidateQueries({ queryKey: ['approvals'] });
      say(r.skipped.length ? t('admin.event_results.asked_some', { n: r.asked, skipped: r.skipped.map((s) => `${s.name}: ${s.why}`).join('; ') }) : t('admin.event_results.asked', { n: r.asked }), r.skipped.length ? 'bad' : 'ok'); },
    onError: (e) => { setErr(problem(e)); shake.hit(); },
  });
  const add = () => {
    if (!pick) return;
    if (list.some((r) => r.studentId === pick.id && r.item.toLowerCase() === item.trim().toLowerCase())) { setErr({ student: t('admin.event_results.already_in') }); shake.hit(); return; }
    setRows([...list, { studentId: pick.id, name: pick.name, className: pick.className, house: '', item: item.trim(), place: null, certificateState: null, entryId: null }]);
    setPick(null); setErr({});
  };
  const set = (i: number, p: Partial<Row>) => setRows(list.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const items = [...new Set(list.map((r) => r.item))];
  const places = [{ value: '', label: t('admin.event_results.no_place') }, ...PLACE().map((label, i) => ({ value: String(i + 1), label }))];
  const label = (r: Row) => [r.name, r.className, houseName(r.house), r.certificateState ? t('admin.event_results.certificate_asked') : ''].filter(Boolean).join(' · ');
  return (
    <Dialog title={t('admin.event_results.title', { title: event.title })} onClose={onClose} width={680} shake={shake.cls}>
      <div className="stack">
        {(q.data?.houses.length ?? 0) > 0 && !dirty && <div>
          <div className="lbl" style={{ marginBottom: 6 }}>{t('admin.event_results.house_places')}</div>
          {q.data!.houses.map((h) => <div key={h.house} className="kv"><span>{houseName(h.house)}</span><b>{t('admin.event_results.places', { first: h.places[0], second: h.places[1], third: h.places[2] })}</b></div>)}
        </div>}
        {!q.data ? <NotYet q={q} /> : !list.length ? <EmptyNote icon="star" title={t('admin.event_results.none_yet')} body={canWrite ? t('admin.event_results.none_yet_body') : undefined} />
          : <div className="lscroll" style={{ maxHeight: '46vh' }}><div className="stack">{items.map((it) => <div key={it} className="stack">
            <div className="lbl">{it || t('admin.event_results.the_event')}</div>
            {list.map((r, i) => (r.item !== it ? null : canWrite
              ? <div key={`${r.studentId}${r.item}`} className="fend">
                <div style={{ flex: 1, minWidth: 0 }}><SelectField label={label(r)} value={r.place ? String(r.place) : ''} onChange={(v) => set(i, { place: v ? Number(v) : null })} options={places} /></div>
                <button className="btn sm ico" aria-label={t('admin.event_results.remove', { name: r.name })} disabled={!!r.certificateState} onClick={() => setRows(list.filter((_, j) => j !== i))}><Icon name="close" /></button>
              </div>
              : <div key={`${r.studentId}${r.item}`} className="kv"><span>{label(r)}</span><b>{r.place ? PLACE()[r.place - 1] : t('admin.event_results.took_part')}</b></div>))}
          </div>)}</div></div>}
        {canWrite && <div className="fend">
          <div style={{ flex: '1 1 220px', minWidth: 0 }}><StudentPick label={t('admin.event_results.add_child')} value={pick} onChange={setPick} error={err.student} /></div>
          <div style={{ flex: '1 1 160px', minWidth: 0 }}><Field label={t('admin.event_results.item')} placeholder={t('admin.event_results.item_example')} value={item} maxLength={80} onChange={setItem} /></div>
          <button className="btn sm" disabled={!pick} onClick={add}>{t('admin.event_results.add')}</button>
        </div>}
        {canCertify && !dirty && waiting.length > 0 && <div className="fend">
          <div style={{ flex: 1, minWidth: 0 }}><SelectField label={t('admin.event_results.certificate_for', { n: waiting.length })} value={type} error={err.type} onChange={setType}
            options={[{ value: '', label: t('admin.event_results.choose_certificate') }, ...(types.data ?? []).filter((c) => c.active !== false && !c.leavers).map((c) => ({ value: c.key, label: c.name }))]} /></div>
          <button className="btn sm" disabled={!type || certify.isPending} onClick={() => certify.mutate()}>{t('admin.event_results.ask')}</button>
        </div>}
        <FormError err={err} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
        <button className="btn" onClick={onClose}>{canWrite ? t('admin.event_results.cancel') : t('admin.event_results.close')}</button>
        {canWrite && <button className="btn pri" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>{t('admin.event_results.save')}</button>}
      </div>
    </Dialog>
  );
}
