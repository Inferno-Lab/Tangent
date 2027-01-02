import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEFAULT_TRIP_SESSIONS, RIDER_WAYS, addDays, itemName, type BusRouteRow, type ListItem, type RiderInput, type RiderRow, type StopInput, type TransportDocType, type TransportView, type TripSession } from '@tangent/contracts';
import { Checkbox, DateField, Dialog, Field, MonthField, NumberField, PhoneField, Select, SelectField, TimeField, useShake, EmptyState, EmptyNote, t as tr, busyFor, confirmFirst, FormError, ErrorLine } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { Card, Page, useToast } from '../../app/Page';
import { AddBtn, Ico, problem, stamp, useCountry, useSetting } from '../../app/kit';
import { useHas } from '../../app/parts';
import { usePageTabs } from '../../app/tabs';
import { useShellChrome } from '../../app/Layout';
import { BusMap } from './BusMap';
import { choices } from '../students/StudentRecord';
import { currencySymbol, fmtMoney, schoolToday } from '@tangent/contracts';

const UP = 'up';
const DOWN = 'down';
const X = 'close';
// A position older than ten minutes is "last seen", not live.
const isLive = (at: string) => Date.now() - Date.parse(at) < 10 * 60_000;

export function TransportPage() {
  const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const { tab: at, tabs } = usePageTabs('/transport');
  const tab = at || 'routes';
  const [edit, setEdit] = useState<BusRouteRow | 'new' | null>(null);
  const [billing, setBilling] = useState<BusRouteRow | null>(null);
  const [papers, setPapers] = useState<BusRouteRow | null>(null);
  const docTypes = useSetting<TransportDocType[]>('transport.documents', []);
  const needsAttendant = useSetting<boolean>('transport.needsAttendant', false);
  // Where the school asks for a woman (or a man) on every bus, a route whose attendant is not said to be one is shown.
  const attendantGender = useSetting<string>('transport.attendantGender', '');
  const { shell } = useShellChrome();
  const canBill = app.user.permissions.includes('fees.collect') && !!shell?.modules.includes('fees');
  // What a rider pays: the route's fee, or their stop's band; for a bill, or for each month ridden.
  const byStop = useSetting<string>('transport.feeBy', 'route') === 'stop' && !!shell?.modules.includes('fees');
  const monthly = useSetting<string>('transport.feePer', 'bill') === 'month';
  const slabs = useSetting<{ key: string; name: string }[]>('transport.slabs', []);
  const view = useQuery({ queryKey: ['transport'], queryFn: app.api.transport.view, refetchInterval: 30_000 });
  const has = useHas();
  // The buses move here as they drive; the reload every half minute stands in while the live line is down.
  const live = useSetting<boolean>('transport.officeLive', true) && has('transport.liveBus');
  useEffect(() => (live ? app.api.transport.live(({ type, data }) => {
    if (type !== 'bus.position' || !data) return void qc.invalidateQueries({ queryKey: ['transport'] });
    const { routeId, ...bus } = data as { routeId: string } & NonNullable<BusRouteRow['bus']>;
    qc.setQueryData<TransportView>(['transport'], (v) => v && { ...v, routes: v.routes.map((r) => (r.id === routeId ? { ...r, bus } : r)) });
  }) : undefined), [app.api, live, qc]);
  const canWrite = app.user.permissions.includes('transport.write');
  const canRoute = has('transport.routes') && canWrite;
  const v = view.data;
  const done = (m: string) => { setEdit(null); void qc.invalidateQueries({ queryKey: ['transport'] }); say(m); };
  return (
    <Page title={tr('admin.transport_page.transport')} sub={tr('admin.transport_page.routes_stops_and_times_who')} toast={toast} loading={view.isLoading && !v}
      error={view.isError && !v ? { message: (view.error as Error).message, retry: () => void view.refetch() } : null}
      tabs={tabs} actions={<>{canRoute && <AddBtn onClick={() => setEdit('new')}>{tr('admin.transport_page.add_a_route')}</AddBtn>}</>}
      overlays={<>
        {edit && <RouteDialog route={edit === 'new' ? null : edit} maps={!!view.data?.maps} onClose={() => setEdit(null)} onDone={done} />}
        {billing && <BillDialog route={billing} onClose={() => setBilling(null)} onDone={(m) => { setBilling(null); say(m); }} />}
        {papers && <DocsDialog route={papers} types={docTypes} onClose={() => setPapers(null)} onDone={(m) => { setPapers(null); void qc.invalidateQueries({ queryKey: ['transport'] }); say(m); }} />}
      </>}>
      {v && (!v.routes.length ? (
        tab === 'riders' || tab === 'live' ? <div><EmptyState scene={tab} onAction={canRoute ? () => setEdit('new') : undefined} /></div>
        : <div><EmptyState scene="transport" onAction={canRoute ? () => setEdit('new') : undefined} /></div>
      ) : <>
        <section className="grid">
          {[
            { label: tr('admin.transport_page.routes'), value: v.routes.length, note: tr('admin.transport_page.stops', { p0: v.routes.reduce((n, r) => n + r.stops.length, 0) }), tone: 'v' },
            { label: tr('admin.transport_page.riders'), value: v.riders.filter((r) => r.routeId).length, note: tr('admin.transport_page.of_students', { length: v.riders.length }), tone: 'a' },
            live && { label: tr('admin.transport_page.buses_live_now'), value: v.routes.filter((r) => r.bus && isLive(r.bus.at)).length, note: tr('admin.transport_page.sharing_their_position'), tone: 'g' },
          ].filter((t) => !!t).map((t, i) => (
            <div key={t.label} className={`tile t-${t.tone} ${live ? 's4' : 's6'} rise`} style={{ '--d': `${i * 0.05}s` } as React.CSSProperties}>
              <span className="lbl">{t.label}</span>
              <div className="fd" style={{ fontSize: 30, letterSpacing: '-.04em', marginTop: 8 }}>{t.value}</div>
              <div style={{ opacity: 0.75, font: '600 13px var(--fb)' }}>{t.note}</div>
            </div>
          ))}
        </section>
        {tab === 'routes' && (
          <section className="cards" data-even="">
            {v.routes.map((r) => (
              <Card key={r.id} title={r.name} chip={<>{r.bus ? <span className={`chip ${isLive(r.bus.at) ? 'g' : ''}`} data-tip={`${r.bus.lat.toFixed(4)}, ${r.bus.lng.toFixed(4)}`}>{isLive(r.bus.at) ? tr('admin.transport_page.live') : tr('admin.transport_page.seen', { stamp: stamp(r.bus.at) })}</span> : null}{canRoute && <button className="btn sm" onClick={() => setEdit(r)}>{tr('admin.transport_page.edit')}</button>}</>}>
                <div className="kv">{tr('admin.transport_page.bus')}<b>{r.vehicle || '–'}</b></div>
                <div className="kv">{tr('admin.transport_page.driver')}<b>{r.driverName ? `${r.driverName}${r.driverPhone ? ` · ${r.driverPhone}` : ''}` : '–'}</b></div>
                <div className="kv">{tr('admin.transport_page.attendant')}<b style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>{r.attendantName ? `${r.attendantName}${r.attendantPhone ? ` · ${r.attendantPhone}` : ''}` : needsAttendant ? <span className="chip c">{tr('admin.transport_page.no_attendant')}</span> : '–'}
                  {attendantGender && (r.attendantName || r.attendantUserId) && r.attendantGender !== attendantGender && <span className="chip c">{tr(attendantGender === 'female' ? 'admin.transport_page.needs_a_woman' : 'admin.transport_page.needs_a_man')}</span>}</b></div>
                {shell?.modules.includes('fees') && <div className="kv">{tr('admin.transport_page.route_fee')}<b style={{ display: 'flex', gap: 6, alignItems: 'center' }}>{r.fee ? tr(monthly ? 'admin.transport_page.a_month' : 'admin.transport_page.a_term', { amount: fmtMoney(r.fee) }) : byStop ? tr('admin.transport_page.by_band') : tr('admin.transport_page.none')}{canBill && (r.fee > 0 || byStop) && r.riders > 0 && <button className="btn sm" onClick={() => setBilling(r)}>{tr('admin.transport_page.bill_riders')}</button>}</b></div>}
                <div className="kv">{tr('admin.transport_page.riders')}<b>{r.riders}</b></div>
                {docTypes.length > 0 && <div className="kv">{tr('admin.transport_page.documents')}<b style={{ display: 'flex', gap: 6, alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap' }}><DocState route={r} types={docTypes} />{canRoute && <button className="btn sm" aria-label={tr('admin.transport_page.edit_documents', { name: r.name })} onClick={() => setPapers(r)}>{tr('admin.transport_page.edit')}</button>}</b></div>}
                <div className="lbl" style={{ margin: '16px 0 8px' }}>{tr('admin.transport_page.stops_2')}</div>
                <div className="lscroll" data-even-scroll="" style={{ maxHeight: 240 }}>
                  {!r.stops.length && <EmptyNote icon="route" title={tr('admin.transport_page.no_stops_yet')} body={tr('admin.transport_page.add_the_stops_in_the')} />}
                  {r.stops.map((s) => (
                    <div key={s.id} className="kv" style={{ alignItems: 'center' }}>
                      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }} data-tip={s.lat == null ? tr('admin.transport_page.not_on_the_map_no') : tr('admin.transport_page.on_the_map')}>{s.position}. {s.name}{byStop && s.slab && <small style={{ display: 'block' }}>{((b) => (b ? itemName(b) : ''))(slabs.find((b) => b.key === s.slab))}</small>}</span>
                      <b className="num">{s.pickup || '–'}{s.dropTime ? ` / ${s.dropTime}` : ''} · {s.riders}</b>
                    </div>
                  ))}
                </div>
              </Card>
            ))}
          </section>
        )}
        {tab === 'riders' && <Riders routes={v.routes} riders={v.riders} canWrite={canWrite} say={say} />}
        {tab === 'live' && <Live routes={v.routes} live={live} />}
      </>)}
    </Page>
  );
}

const COLS = 'minmax(0,1.2fr) minmax(0,1fr) minmax(0,1fr) minmax(0,.9fr) minmax(0,1.3fr)';

function Riders({ routes, riders, canWrite, say }: { routes: BusRouteRow[]; riders: RiderRow[]; canWrite: boolean; say: (m: string, tone?: 'bad') => void }) {
  const app = useApp();
  const qc = useQueryClient();
  const classes = useMemo(() => [...new Set(riders.map((r) => r.className))], [riders]);
  const [cls, setCls] = useState(classes[0] ?? '');
  const [q, setQ] = useState('');
  const set = useMutation({
    mutationFn: app.api.transport.rider,
    onSuccess: (_r, b) => { void qc.invalidateQueries({ queryKey: ['transport'] }); const who = riders.find((x) => x.studentId === b.studentId)?.student ?? tr('admin.transport_page.the_student'); say(b.routeId ? tr('admin.transport_page.saved', { who }) : tr('admin.transport_page.no_longer_rides_a_bus', { who })); },
    onError: (e) => say((e as Error).message, 'bad'),
  });
  // A name typed finds the student in any class; otherwise one class at a time.
  const term = q.trim().toLowerCase();
  const shown = term ? riders.filter((r) => r.student.toLowerCase().includes(term)).slice(0, 60) : riders.filter((r) => r.className === cls);
  return (
    <Card title={tr('admin.transport_page.who_rides_which_bus')} chip={<span className="fend"><Field label={tr('admin.transport_page.find_a_student')} value={q} onChange={setQ} placeholder={tr('admin.transport_page.name')} />{!term && <SelectField fit label={tr('admin.transport_page.class')} value={cls} onChange={setCls} options={classes.map((c) => ({ value: c, label: c }))} />}</span>} style={{ padding: 0 }}>
      <div className="tbl scroll-x"><div style={{ minWidth: 960 }} className="lscroll">
        <div className="grd th" style={{ '--cols': COLS } as React.CSSProperties}><span>{tr('admin.transport_page.student')}</span><span>{tr('admin.transport_page.route')}</span><span>{tr('admin.transport_page.stop')}</span><span>{tr('admin.transport_page.rides')}</span><span>{tr('admin.transport_page.drops_at')}</span></div>
        {shown.map((r) => {
          const route = routes.find((x) => x.id === r.routeId);
          const put = (p: Partial<RiderInput>) => set.mutate({ studentId: r.studentId, routeId: r.routeId, stopId: r.stopId, ways: r.ways, dropRouteId: r.dropRouteId, dropStopId: r.dropStopId, ...p });
          return (
            <div key={r.studentId} className="grd rw" style={{ '--cols': COLS, height: 'auto', minHeight: 56, paddingBlock: 8 } as React.CSSProperties}>
              <b style={{ font: '700 13px var(--fb)', minWidth: 0, overflowWrap: 'anywhere' }}>{r.student}{term && <small className="help" style={{ display: 'block', margin: 0 }}>{r.className}</small>}</b>
              <Select compact aria-label={tr('admin.transport_page.route_for', { student: r.student })} disabled={!canWrite} busy={busyFor(set, r.studentId)} value={r.routeId ?? ''} onChange={(x) => put({ routeId: x || null, stopId: null })}
                options={[{ value: '', label: tr('admin.transport_page.does_not_ride') }, ...routes.map((x) => ({ value: x.id, label: x.name }))]} />
              <Select compact aria-label={tr('admin.transport_page.stop_for', { student: r.student })} disabled={!canWrite || !route} busy={busyFor(set, r.studentId)} value={r.stopId ?? ''} onChange={(x) => put({ stopId: x || null })}
                options={[{ value: '', label: route ? tr('admin.transport_page.choose_a_stop') : '–' }, ...(route?.stops ?? []).map((s) => ({ value: s.id, label: `${s.name}${s.pickup ? ` · ${s.pickup}` : ''}` }))]} />
              <Select compact aria-label={tr('admin.transport_page.rides_for', { student: r.student })} disabled={!canWrite || !route} busy={busyFor(set, r.studentId)} value={r.ways} onChange={(x) => put({ ways: x as RiderInput['ways'] })}
                options={route ? RIDER_WAYS.map((w) => ({ value: w, label: tr(`admin.transport_page.ways_${w}`) })) : [{ value: r.ways, label: '–' }]} />
              {/* Dropped home at another stop, on this route or another: a grandparent's house, a day-care. */}
              <Select compact aria-label={tr('admin.transport_page.drops_for', { student: r.student })} disabled={!canWrite || !route || r.ways === 'to'} busy={busyFor(set, r.studentId)}
                value={r.ways === 'to' || (!r.dropRouteId && !r.dropStopId) ? '' : `${r.dropRouteId ?? r.routeId}|${r.dropStopId ?? ''}`}
                onChange={(x) => { const [dr, ds] = x.split('|'); put(x ? { dropRouteId: dr === r.routeId ? null : dr!, dropStopId: ds || null } : { dropRouteId: null, dropStopId: null }); }}
                options={[{ value: '', label: route && r.ways !== 'to' ? tr('admin.transport_page.same_stop') : '–' },
                  ...routes.flatMap((x) => x.stops.filter((s) => !(x.id === r.routeId && s.id === r.stopId)).map((s) => ({ value: `${x.id}|${s.id}`, label: `${x.name} · ${s.name}${s.dropTime ? ` · ${s.dropTime}` : ''}` })))]} />
            </div>
          );
        })}
      </div></div>
    </Card>
  );
}

type StopDraft = { id?: string; name: string; pickup: string; dropTime: string; lat: string; lng: string; slab: string };

function RouteDialog({ route, maps, onClose, onDone }: { route: BusRouteRow | null; maps: boolean; onClose: () => void; onDone: (m: string) => void }) {
  const app = useApp();
  const shake = useShake();
  const [f, setF] = useState({ name: route?.name ?? '', vehicle: route?.vehicle ?? '', driverUserId: route?.driverUserId ?? '', attendantName: route?.attendantName ?? '', attendantPhone: route?.attendantPhone ?? '', trackerId: route?.trackerId ?? '', fee: String(route?.fee ?? 0),
    attendantUserId: route?.attendantUserId ?? '', attendantGender: route?.attendantGender ?? '' });
  const genders = useSetting<ListItem[]>('lists.genders', []);
  const sessions = useSetting<TripSession[]>('transport.sessions', DEFAULT_TRIP_SESSIONS);
  const fees = useHas()('fees');
  const byStop = useSetting<string>('transport.feeBy', 'route') === 'stop' && fees;
  const monthly = useSetting<string>('transport.feePer', 'bill') === 'month';
  const slabs = useSetting<{ key: string; name: string; amount: number }[]>('transport.slabs', []);
  const country = useCountry();
  // The trips this route runs; none ticked: all of them.
  const [runs, setRuns] = useState<string[]>(route?.sessions ?? []);
  const staff = useQuery({ queryKey: ['staff'], queryFn: () => app.api.staff.list() });
  const [sure, setSure] = useState(false);
  const [stops, setStops] = useState<StopDraft[]>(() => (route?.stops ?? []).map((s) => ({ id: s.id, name: s.name, pickup: s.pickup, dropTime: s.dropTime, lat: s.lat == null ? '' : String(s.lat), lng: s.lng == null ? '' : String(s.lng), slab: s.slab })));
  const [err, setErr] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (x: string) => { setF((o) => ({ ...o, [k]: x })); setErr((e) => ({ ...e, [k]: '', _: '' })); };
  const setStop = (i: number, k: keyof StopDraft) => (x: string) => setStops((list) => list.map((s, j) => (j === i ? { ...s, [k]: x } : s)));
  const move = (i: number, by: -1 | 1) => setStops((list) => { const n = [...list]; [n[i + by], n[i]] = [n[i]!, n[i + by]!]; return n; });
  const [dropping, setDropping] = useState<number | null>(null);
  const ridersAt = (id?: string) => route?.stops.find((x) => x.id === id)?.riders ?? 0;
  const body = () => ({ ...f, name: f.name.trim(), driverUserId: f.driverUserId || null, attendantUserId: f.attendantUserId || null, sessions: runs, fee: Number(f.fee || 0), stops: stops.filter((s) => s.name.trim()).map((s): StopInput => ({ id: s.id, name: s.name.trim(), pickup: s.pickup, dropTime: s.dropTime, slab: s.slab, lat: s.lat ? Number(s.lat) : null, lng: s.lng ? Number(s.lng) : null })) });
  const save = useMutation({ mutationFn: () => (route ? app.api.transport.save(route.id, body()) : app.api.transport.add(body())), onSuccess: (r) => onDone(tr('admin.transport_page.was_saved_with_stops', { name: r.name, length: r.stops.length })), onError: (e) => { setErr(problem(e)); shake.hit(); } });
  const del = useMutation({ mutationFn: () => app.api.transport.remove(route!.id), onSuccess: () => onDone(tr('admin.transport_page.was_removed', { name: route!.name })), onError: (e) => { setErr(problem(e)); shake.hit(); } });
  return (
    <Dialog title={route ? tr('admin.transport_page.edit_2', { name: route.name }) : tr('admin.transport_page.add_a_route')} onClose={onClose} width={640} shake={shake.cls}>
      <div className="stack">
        <div className="two"><Field label={tr('admin.transport_page.route_name')} value={f.name} onChange={set('name')} error={err.name} placeholder={tr('admin.transport_page.route_4_baner')} /><Field label={tr('admin.transport_page.bus_number')} value={f.vehicle} onChange={set('vehicle')} placeholder={tr('admin.transport_page.mh12_ab_1234')} /></div>
        <div>
          <SelectField label={tr('admin.transport_page.driver')} value={f.driverUserId} onChange={set('driverUserId')} error={err.driverUserId}
            options={[{ value: '', label: tr('admin.transport_page.no_driver_yet') }, ...(staff.data ?? []).filter((p) => p.status === 'active').map((p) => ({ value: p.id, label: `${p.name}${p.designation ? ` · ${p.designation}` : ''}` }))]} />
          <div className="help" style={{ marginTop: 6 }}>{tr('admin.transport_page.the_driver_signs_in_to')}</div>
        </div>
        <div>
          <SelectField label={tr('admin.transport_page.attendant_on_the_app')} value={f.attendantUserId} onChange={set('attendantUserId')} error={err.attendantUserId}
            options={[{ value: '', label: tr('admin.transport_page.no_attendant_on_the_app') }, ...(staff.data ?? []).filter((p) => p.status === 'active' && p.id !== f.driverUserId).map((p) => ({ value: p.id, label: `${p.name}${p.designation ? ` · ${p.designation}` : ''}` }))]} />
          <div className="help" style={{ marginTop: 6 }}>{tr('admin.transport_page.an_attendant_on_the_app')}</div>
        </div>
        {sessions.length > 1 && (
          <div className="fld">
            <label>{tr('admin.transport_page.trips_this_route_runs')}</label>
            <div className="tgrow">{sessions.map((s) => <Checkbox key={s.key} label={s.name} checked={runs.includes(s.key)} onChange={(on) => setRuns(on ? [...runs, s.key] : runs.filter((x) => x !== s.key))} />)}</div>
            {err.sessions ? <div className="emsg" role="alert">{err.sessions}</div> : <div className="help">{tr('admin.transport_page.none_ticked_all_trips')}</div>}
          </div>
        )}
        <div className="two"><Field label={tr('admin.transport_page.attendant')} value={f.attendantName} onChange={set('attendantName')} placeholder={tr('admin.transport_page.meena_kale')} /><PhoneField country={country} label={tr('admin.transport_page.attendant_s_phone')} value={f.attendantPhone} onChange={set('attendantPhone')} hint={tr('admin.transport_page.families_call_the_attendant_or')} /></div>
        <SelectField fit label={tr('admin.transport_page.attendant_gender')} value={f.attendantGender} onChange={set('attendantGender')} error={err.attendantGender}
          options={[{ value: '', label: tr('admin.transport_page.not_said') }, ...choices(genders, f.attendantGender)]} />
        <Field placeholder={tr('admin.transport_page.gps_tracker_number_optional_example')} label={tr('admin.transport_page.gps_tracker_number_optional')} value={f.trackerId} onChange={set('trackerId')} hint={tr('admin.transport_page.if_the_bus_has_a')} />
        {fees && <NumberField placeholder="300" label={tr(monthly ? 'admin.transport_page.route_fee_a_month' : 'admin.transport_page.route_fee_for_a_term', { currencySymbol: currencySymbol() })} value={f.fee} onChange={set('fee')} min={0} decimals
          hint={byStop ? tr('admin.transport_page.band_fee_first') : undefined} />}
        <div>
          <div className="lbl" style={{ marginBottom: 8 }}>{tr('admin.transport_page.stops_in_order')}</div>
          {stops.map((s, i) => (
            <div key={s.id ?? `n${i}`} className="card" style={{ padding: 12, marginBottom: 8, boxShadow: 'none', background: 'var(--s2)' }}>
              <div className="fend">
                <div style={{ flex: '1 1 220px', minWidth: 0 }}><Field label={tr('admin.transport_page.stop_2', { p0: i + 1 })} value={s.name} onChange={setStop(i, 'name')} placeholder={tr('admin.transport_page.baner_gaon')} /></div>
                <button type="button" className="btn sm ico" aria-label={tr('admin.transport_page.move_up')} disabled={i === 0} onClick={() => move(i, -1)}><Ico d={UP} /></button>
                <button type="button" className="btn sm ico" aria-label={tr('admin.transport_page.move_down')} disabled={i === stops.length - 1} onClick={() => move(i, 1)}><Ico d={DOWN} /></button>
                <button type="button" className="btn sm ico" aria-label={tr('admin.transport_page.remove_stop')} onClick={() => (ridersAt(s.id) ? setDropping(i) : setStops((list) => list.filter((_, j) => j !== i)))}><Ico d={X} /></button>
              </div>
              {dropping === i && <div className="tgrow" style={{ marginTop: 8 }}><span className="help">{tr('admin.transport_page.this_stop_and_must_be', { n: ridersAt(s.id) })}</span><button type="button" className="btn sm dngf" onClick={() => { setStops((list) => list.filter((_, j) => j !== i)); setDropping(null); }}>{tr('admin.transport_page.remove_it')}</button><button type="button" className="btn sm" onClick={() => setDropping(null)}>{tr('admin.transport_page.keep')}</button></div>}
              <div className="two"><TimeField label={tr('admin.transport_page.pick_up')} value={s.pickup} onChange={setStop(i, 'pickup')} /><TimeField label={tr('admin.transport_page.drop')} value={s.dropTime} onChange={setStop(i, 'dropTime')} /></div>
              {byStop && <div style={{ marginTop: 12 }}><SelectField label={tr('admin.transport_page.band')} value={s.slab} onChange={setStop(i, 'slab')}
                options={[{ value: '', label: tr('admin.transport_page.no_band') }, ...slabs.map((b) => ({ value: b.key, label: `${itemName(b)} · ${fmtMoney(b.amount)}` }))]} /></div>}
              {maps && <PlaceFind placed={!!s.lat} onPick={(p) => setStops((list) => list.map((x, j) => (j === i ? { ...x, lat: String(p.lat), lng: String(p.lng) } : x)))} />}
            </div>
          ))}
          <button type="button" className="btn sm" onClick={() => setStops((l) => [...l, { name: '', pickup: '', dropTime: '', lat: '', lng: '', slab: '' }])}>{tr('admin.transport_page.add_a_stop')}</button>
          <div className="help" style={{ marginTop: 6 }}>{maps ? tr('admin.transport_page.with_a_stop_s_place') : tr('admin.transport_page.once_tangent_connects_maps_for')}</div>
        </div>
        <FormError err={err} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
        {route && (sure
          ? <button className="btn dng" style={{ marginInlineEnd: 'auto' }} disabled={del.isPending} onClick={() => confirmFirst({ title: tr('admin.transport_page.remove_q'), body: tr('admin.transport_page.remove_q_body'), yes: tr('admin.transport_page.remove_q_yes') }, () => del.mutate())}>{tr('admin.transport_page.remove_and_unassign', { name: route.name, n: route.riders })}</button>
          : <button className="btn" style={{ marginInlineEnd: 'auto' }} onClick={() => setSure(true)}>{tr('admin.transport_page.remove_route')}</button>)}
        <button className="btn" onClick={onClose}>{tr('admin.transport_page.cancel')}</button>
        <button className="btn pri" disabled={save.isPending || !f.name.trim()} onClick={() => save.mutate()}>{save.isPending ? tr('admin.transport_page.saving') : tr('admin.transport_page.save_route')}</button>
      </div>
    </Dialog>
  );
}


/** Today on every route: which trip runs, where the bus was last seen, who got on and off, and any delay the driver reported. */
function Live({ routes, live }: { routes: BusRouteRow[]; live: boolean }) {
  const marks = useSetting<boolean>('transport.crewMarks', true);
  return (
    <section className="cards" data-even="">
      {routes.map((r) => {
        const running = r.trips.find((t) => !t.endedAt);
        return (
          <Card key={r.id} title={r.name} chip={<span className={`chip ${running ? 'g' : ''}`}>{running ? tr('admin.transport_page.trip_running', { p0: running.name }) : r.trips.length ? tr('admin.transport_page.no_trip_running') : tr('admin.transport_page.not_out_today')}</span>}>
            <div className="kv">{tr('admin.transport_page.bus')}<b>{r.vehicle || '–'}</b></div>
            <div className="kv">{tr('admin.transport_page.driver')}<b>{r.driverName || tr('admin.transport_page.none_chosen')}</b></div>
            {live && <div className="kv">{tr('admin.transport_page.last_seen')}<b>{r.bus ? `${stamp(r.bus.at)}${isLive(r.bus.at) ? tr('admin.transport_page.live_2') : ''}` : tr('admin.transport_page.not_yet_today')}</b></div>}
            {r.bus && <div className="kv">{tr('admin.transport_page.where_it_is')}<b><a className="lnk" href={`https://www.google.com/maps/search/?api=1&query=${r.bus.lat},${r.bus.lng}`} target="_blank" rel="noreferrer">{tr('admin.transport_page.open_in_google_maps')}</a></b></div>}
            {live && <BusMap stops={r.stops} bus={r.bus && (running || isLive(r.bus.at)) ? r.bus : null} />}
            {!r.trips.length && <div style={{ marginTop: 8 }}><EmptyNote icon="route" title={tr('admin.transport_page.no_trips_today')} body={tr('admin.transport_page.the_driver_starts_each_trip')} /></div>}
            {r.trips.map((t) => (
              <div key={t.id} className="kv" style={{ alignItems: 'flex-start', gap: 12 }}>
                <span style={{ minWidth: 0 }}>{t.name}<small style={{ display: 'block', color: 'var(--ink3)' }}>{stamp(t.startedAt)}{t.endedAt ? tr('admin.transport_page.to', { stamp: stamp(t.endedAt) }) : tr('admin.transport_page.running')}{t.lateMinutes ? tr('admin.transport_page.min_late', { lateMinutes: t.lateMinutes, lateReason: t.lateReason }) : ''}</small></span>
                {marks && <b className="num">{t.boarded} {tr('admin.transport_page.on')}{' '}{t.dropped} {tr('admin.transport_page.off')}{t.absent ? tr('admin.transport_page.absent', { absent: t.absent }) : ''}</b>}
              </div>
            ))}
          </Card>
        );
      })}
    </section>
  );
}

/** Finds a stop's place through the school's maps connection: type the name or address, pick the right one. */
function PlaceFind({ placed, onPick }: { placed: boolean; onPick: (p: { lat: number; lng: number }) => void }) {
  const app = useApp();
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [chosen, setChosen] = useState('');
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 350); return () => clearTimeout(t); }, [q]);
  const found = useQuery({ queryKey: ['places', term], queryFn: () => app.api.transport.places(term), enabled: term.length >= 3 });
  return (
    <div style={{ marginTop: 8 }}>
      <Field label={placed ? tr('admin.transport_page.on_the_map_find_again') : tr('admin.transport_page.find_it_on_the_map')} value={q} onChange={(v) => { setQ(v); setChosen(''); }} placeholder={tr('admin.transport_page.stop_name_or_address')} hint={chosen || undefined} />
      {!chosen && (found.data?.length ?? 0) > 0 && (
        <div className="pks">{found.data!.map((p) => <button key={`${p.lat},${p.lng}`} type="button" className="pk" onClick={() => { onPick(p); setChosen(tr('admin.transport_page.placed_at', { label: p.label })); }}><span><b>{p.label}</b></span></button>)}</div>
      )}
      {found.isError && !found.data && <ErrorLine>{(found.error as Error).message}</ErrorLine>}
      {!chosen && term.length >= 3 && found.data?.length === 0 && <EmptyNote icon="map" title={tr('admin.transport_page.nothing_found')} body={tr('admin.transport_page.try_the_street_address_or')} />}
    </div>
  );
}

/** Bills every rider of a route its fee as a Transport fee; billing twice under the same name adds nothing. */
/** Where a route's papers stand: how many have run out, run out within their reminder days, or are not written yet. */
function DocState({ route, types }: { route: BusRouteRow; types: TransportDocType[] }) {
  const today = schoolToday();
  const of = (k: string) => route.documents.find((d) => d.type === k);
  const out = types.filter((t) => { const d = of(t.key)?.expiresOn; return !!d && d < today; }).length;
  const soon = types.filter((t) => { const d = of(t.key)?.expiresOn; return !!d && d >= today && d <= addDays(today, t.remindDays); }).length;
  const missing = types.filter((t) => !of(t.key)).length;
  if (!out && !soon && !missing) return <span className="chip g">{tr('admin.transport_page.docs_in_date')}</span>;
  return <>
    {out > 0 && <span className="chip c">{tr('admin.transport_page.docs_run_out', { n: out })}</span>}
    {soon > 0 && <span className="chip a">{tr('admin.transport_page.docs_soon', { n: soon })}</span>}
    {missing > 0 && <span className="chip">{tr('admin.transport_page.docs_missing', { n: missing })}</span>}
  </>;
}

/** A route's papers: each kind the school keeps, its number and when it runs out. */
function DocsDialog({ route, types, onClose, onDone }: { route: BusRouteRow; types: TransportDocType[]; onClose: () => void; onDone: (m: string) => void }) {
  const app = useApp();
  const shake = useShake();
  const [docs, setDocs] = useState(() => types.map((t) => { const d = route.documents.find((x) => x.type === t.key); return { type: t.key, number: d?.number ?? '', expiresOn: d?.expiresOn ?? '' }; }));
  const [err, setErr] = useState<Record<string, string>>({});
  const set = (i: number, k: 'number' | 'expiresOn', v: string) => { setDocs((l) => l.map((d, j) => (j === i ? { ...d, [k]: v } : d))); setErr({}); };
  const holder = { vehicle: tr('admin.transport_page.of_vehicle'), driver: tr('admin.transport_page.of_driver'), attendant: tr('admin.transport_page.of_attendant') };
  const save = useMutation({
    mutationFn: () => app.api.transport.documents(route.id, { docs: docs.map((d) => ({ type: d.type, number: d.number.trim(), expiresOn: d.expiresOn || null })) }),
    onSuccess: () => onDone(tr('admin.transport_page.docs_saved', { name: route.name })),
    onError: (e) => { setErr(problem(e)); shake.hit(); },
  });
  return (
    <Dialog title={tr('admin.transport_page.documents_of', { name: route.name })} onClose={onClose} width={640} shake={shake.cls}>
      <div className="stack">
        <p>{tr('admin.transport_page.documents_help')}</p>
        {types.map((t, i) => (
          <div key={t.key} className="two">
            <Field label={`${itemName(t)} · ${holder[t.of]}`} value={docs[i]!.number} onChange={(v) => set(i, 'number', v)} placeholder={tr('admin.transport_page.doc_number')} maxLength={60} />
            <DateField label={tr('admin.transport_page.runs_out_on')} value={docs[i]!.expiresOn} onChange={(v) => set(i, 'expiresOn', v)} />
          </div>
        ))}
        <FormError err={err} />
        <div className="tgrow" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={onClose}>{tr('admin.transport_page.cancel')}</button>
          <button className="btn pri" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? tr('admin.transport_page.saving') : tr('admin.transport_page.save')}</button>
        </div>
      </div>
    </Dialog>
  );
}

function BillDialog({ route, onClose, onDone }: { route: BusRouteRow; onClose: () => void; onDone: (m: string) => void }) {
  const app = useApp();
  const shake = useShake();
  const { shell } = useShellChrome();
  const [title, setTitle] = useState(`${route.name} · ${shell?.term.name || tr('admin.transport_page.this_term')}`);
  const [dueOn, setDueOn] = useState('');
  const byStop = useSetting<string>('transport.feeBy', 'route') === 'stop';
  const monthly = useSetting<string>('transport.feePer', 'bill') === 'month';
  // A fee by the month starts at this month; the office picks the last.
  const [from, setFrom] = useState(schoolToday().slice(0, 7));
  const [to, setTo] = useState(schoolToday().slice(0, 7));
  const [err, setErr] = useState<Record<string, string>>({});
  const bill = useMutation({
    mutationFn: () => app.api.transport.bill(route.id, { title: title.trim(), dueOn, ...(monthly ? { from, to } : {}) }),
    onSuccess: (r) => onDone(tr('admin.transport_page.billed_in_all', { created: r.created, amount: fmtMoney(r.total), p3: r.skipped ? tr('admin.transport_page.n_already_had_it', { n: r.skipped }) : '' })),
    onError: (e) => { setErr(problem(e)); shake.hit(); },
  });
  return (
    <Dialog title={tr('admin.transport_page.bill_the_riders_of', { name: route.name })} onClose={onClose} width={480} shake={shake.cls}>
      <div className="stack">
        <p>{byStop || monthly ? tr(byStop && monthly ? 'admin.transport_page.each_by_band_and_months' : byStop ? 'admin.transport_page.each_by_band' : 'admin.transport_page.each_by_months', { n: route.riders })
          : tr('admin.transport_page.get_a_transport_fee_of', { n: route.riders, fee: fmtMoney(route.fee) })}</p>
        <Field placeholder={tr('admin.transport_page.fee_name_example')} label={tr('admin.transport_page.fee_name')} value={title} onChange={(v) => { setTitle(v); setErr({}); }} error={err.title} maxLength={80} />
        {monthly && <div className="two"><MonthField label={tr('admin.transport_page.first_month')} value={from} onChange={(v) => { setFrom(v); setErr({}); }} /><MonthField label={tr('admin.transport_page.last_month')} value={to} onChange={(v) => { setTo(v); setErr({}); }} /></div>}
        <DateField label={tr('admin.transport_page.due_on')} value={dueOn} onChange={(v) => { setDueOn(v); setErr({}); }} error={err.dueOn} />
        <FormError err={err} />
        <div className="tgrow" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={onClose}>{tr('admin.transport_page.cancel')}</button>
          <button className="btn pri" disabled={bill.isPending || !dueOn || title.trim().length < 3 || (monthly && (!from || !to))} onClick={() => bill.mutate()}>{bill.isPending ? tr('admin.transport_page.billing') : tr('admin.transport_page.bill', { riders: route.riders })}</button>
        </div>
      </div>
    </Dialog>
  );
}
