import { Fragment, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CAPABILITIES, CAPABILITY_LABELS, DELIVERY_STATUSES, INTEGRATION_PROVIDERS, providerDef, type Capability, type ConnectionRow, type DeliveryRow, type HookEventRow, type IntegrationsView, type RouteRow, type SchoolRow, type TemplateRow } from '@tangent/contracts';
import { Field, Select, Icon, type IconName, EmptyState, EmptyNote, t as tr, busyFor, Skeleton } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { ago, count } from '../../app/format';
import { CAP_ICON, CopyButton, MESSAGE_KEYS, STATE_TAG, capOf, type Say } from './IntegrationsDialogs';

const css = (o: Record<string, string | number>) => o as React.CSSProperties;
/** A tag that wraps a long school or connection name onto a second line instead of running out of its column. */
const WRAP = css({ whiteSpace: 'normal', height: 'auto', minHeight: 26, paddingBlock: 4, overflowWrap: 'anywhere' });
/** Messages, the work whose failures families notice: each should have a fallback. */
const FALLBACK_EXPECTED: Capability[] = ['sms', 'whatsapp', 'email'];
/** What sandbox keeps back in the Test inbox when nothing is routed. */
const MESSAGE_CAPS: Capability[] = ['sms', 'whatsapp', 'email', 'push'];

/** Routing (design/hue/src/RvRouting.html): how a message finds its way out, then which connection serves each kind of work. */
export function Routing({ v, schools, write, onEdit }: { v: IntegrationsView; schools: SchoolRow[]; write: boolean; onEdit: (cap: Capability, schoolId: string | null, route?: RouteRow) => void }) {
  const conn = (id: string | null) => (id ? v.connections.find((c) => c.id === id) : undefined);
  const name = (id: string | null) => conn(id)?.name ?? tr('console.integrations_page.deleted');
  const caps = CAPABILITIES.filter((k) => INTEGRATION_PROVIDERS.some((p) => p.key !== 'sandbox' && p.capabilities.includes(k)));
  const [school, setSchool] = useState('');
  const [open, setOpen] = useState<Capability | ''>('');
  return (
    <>
      <section className="card deep" style={{ padding: '24px 28px', gap: 16 }}>
        <span className="lbl">{tr('console.integrations_hb.how_a_message_finds')}</span>
        <div className="steps" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 12 }}>
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="ystep" style={{ boxShadow: 'inset 0 0 0 1px var(--deep3)' }}>
              <span className="n" style={{ background: 'var(--deep3)', color: 'var(--on-deep)' }}>{n}</span>
              <b style={{ color: 'var(--on-deep)' }}>{tr(`console.integrations_hb.route_step_${n}`)}</b>
              <p style={{ color: 'var(--on-deep2)' }}>{tr(`console.integrations_hb.route_step_${n}_body`)}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="card flush">
        <div className="ch" style={{ padding: '20px 24px 12px', flexWrap: 'wrap', gap: 10 }}>
          <h2>{tr('console.integrations_page.which_connection_serves_what')}</h2><span className="sp"></span>
          {write && <Select style={{ width: 300, maxWidth: '100%' }} aria-label={tr('console.integrations_page.give_a_school_its_own')} value={school} onChange={setSchool}
            options={[{ value: '', label: tr('console.integrations_hb.give_a_school_its_own') }, ...schools.map((s) => ({ value: s.id, label: s.name }))]} />}
        </div>
        <div className="tscroll"><div style={css({ '--cols': '220px minmax(0,1.5fr) minmax(0,1.3fr)', minWidth: 820 })}>
          <div className="trow h"><span>{tr('console.integrations_hb.work')}</span><span>{tr('console.integrations_hb.default_then_fallback')}</span><span>{tr('console.integrations_page.schools_with_their_own')}</span></div>
          {caps.map((k, i) => {
            const def = v.routes.find((r) => r.capability === k && !r.schoolId);
            const own = v.routes.filter((r) => r.capability === k && r.schoolId);
            // An attendance machine is a connection of its school; nothing routes to it.
            const machines = k === 'clocks' ? v.connections.filter((c) => capOf(c) === 'clocks' && c.schoolId) : [];
            const noFallback = !!def && !def.fallbackId && FALLBACK_EXPECTED.includes(k);
            const first = conn(def?.connectionId ?? null);
            const shownOwn = open === k ? own : own.slice(0, 3);
            return (
              <div key={k} className="trow" role="group" aria-label={CAPABILITY_LABELS[k]} style={css({ ...(noFallback ? { background: 'color-mix(in srgb,var(--warn) 7%,transparent)' } : {}), ...(i === caps.length - 1 ? { borderRadius: '0 0 24px 24px' } : {}) })}>
                <span className="fx" style={{ gap: 12 }}><span className="ht" aria-hidden="true"><Icon name={CAP_ICON[k]} /></span><b>{CAPABILITY_LABELS[k]}</b></span>
                <span className="fx" style={{ gap: 8, flexWrap: 'wrap' }}>
                  {def ? <>
                    <span className={`tag ${first?.health.ok === false ? 'bad' : 'br'}`} style={WRAP}>{first?.health.ok === false ? tr('console.integrations_hb.name_failing', { name: name(def.connectionId) }) : name(def.connectionId)}</span>
                    {def.fallbackId ? <><Icon name="next" /><span className="tag" style={WRAP}>{tr('console.integrations_hb.if_it_fails', { name: name(def.fallbackId) })}</span></>
                      : noFallback ? <><Icon name="next" /><span className="tag warn">{tr('console.integrations_hb.no_fallback')}</span></> : null}
                  </> : <span className="note-c">{k === 'payments' ? tr('console.integrations_hb.payments_own') : k === 'clocks' ? tr('console.integrations_hb.clocks_own') : MESSAGE_CAPS.includes(k) ? tr('console.integrations_hb.nothing_set_waits') : tr('console.integrations_hb.nothing_set')}</span>}
                  <span className="sp"></span>
                  {write && k !== 'clocks' && <button className="btn sm" onClick={() => onEdit(k, null, def)}>{def ? tr('console.integrations_page.change') : tr('console.integrations_page.set')}</button>}
                </span>
                <span className="fx" style={{ gap: 6, flexWrap: 'wrap' }}>
                  {shownOwn.map((r) => <button key={r.id} type="button" className="tag" style={WRAP} disabled={!write} onClick={() => onEdit(k, r.schoolId, r)}
                    data-tip={r.fallbackId ? tr('console.integrations_hb.if_it_fails', { name: name(r.fallbackId) }) : undefined}>{tr('console.integrations_hb.school_route', { school: r.schoolName ?? '', name: name(r.connectionId) })}</button>)}
                  {own.length > shownOwn.length && <button type="button" className="tag" onClick={() => setOpen(k)}>{tr('console.integrations_hb.plus_n', { n: own.length - shownOwn.length })}</button>}
                  {machines.map((c) => <span key={c.id} className="tag" style={WRAP}>{tr('console.integrations_hb.school_route', { school: c.schoolName ?? '', name: c.name })}</span>)}
                  {write && school && k !== 'clocks' && !own.some((r) => r.schoolId === school) && <button className="btn sm" onClick={() => onEdit(k, school)}>{tr('console.integrations_page.set_for')}{' '}{schools.find((s) => s.id === school)?.name}</button>}
                  {!own.length && !machines.length && !(write && school && k !== 'clocks') && <span className="note-c">{tr('console.integrations_page.none')}</span>}
                </span>
              </div>
            );
          })}
        </div></div>
      </section>
    </>
  );
}

/** The wording as DLT wants it: every {placeholder} becomes {#var#}. */
const forDlt = (text: string) => text.replace(/\{[\w.]+\}/g, '{#var#}');
// WhatsApp providers whose templates can be listed and imported (their adapters implement templates()).
const IMPORTABLE = new Set(['meta-cloud', 'gupshup-wa']);
/** How many messages show before "Show all": the board's first few, the ones still to map first. */
const FIRST = 6;

/** A ring that fills as a connection's messages are mapped. */
function Ring({ part, whole }: { part: number; whole: number }) {
  const full = 88;
  const len = whole ? Math.round((part / whole) * full) : 0;
  return (
    <span className="ring" aria-hidden="true"><svg viewBox="0 0 34 34"><circle cx="17" cy="17" r="14" fill="none" stroke="var(--s3)" strokeWidth="4"></circle>
      {len > 0 && <circle cx="17" cy="17" r="14" fill="none" stroke={part === whole ? 'var(--ok)' : 'var(--warn)'} strokeWidth="4" strokeDasharray={`${len} ${full}`} strokeLinecap="round"></circle>}</svg></span>
  );
}

/** Templates (design/hue/src/RvTemplates.html): each text and WhatsApp connection with how much of it is mapped, and the open one's messages. */
export function Templates({ v, write, say, onEdit }: { v: IntegrationsView; write: boolean; say: Say; onEdit: (connectionId: string, messageKey: string, t?: TemplateRow) => void }) {
  const app = useApp();
  const qc = useQueryClient();
  const imp = useMutation({
    mutationFn: (id: string) => app.api.integrations.importTemplates(id),
    onSuccess: (r) => { void qc.invalidateQueries({ queryKey: ['integrations'] }); say(r.found ? tr('console.integrations_page.found_approved_templates_matched_a', { found: r.found, imported: r.imported }) : tr('console.integrations_page.the_provider_has_no_approved')); },
    onError: (e) => say((e as Error).message, 'bad'),
  });
  const conns = v.connections.filter((c) => providerDef(c.provider)?.capabilities.some((k) => k === 'sms' || k === 'whatsapp'));
  const [pick, setPick] = useState('');
  const [order, setOrder] = useState<'unmapped' | 'list'>('unmapped');
  const [all, setAll] = useState(false);
  if (!conns.length) return <div><EmptyState scene="templates" onAction={write ? () => app.go('/integrations') : undefined} /></div>;
  const total = MESSAGE_KEYS.length;
  const mappedOf = (c: ConnectionRow) => v.templates.filter((t) => t.connectionId === c.id);
  const c = conns.find((x) => x.id === pick) ?? conns[0]!;
  const mapped = mappedOf(c);
  const rows = MESSAGE_KEYS.map((m) => ({ m, t: mapped.find((x) => x.messageKey === m.key) }));
  const ordered = order === 'unmapped' ? [...rows.filter((r) => !r.t), ...rows.filter((r) => r.t)] : rows;
  const unmapped = rows.filter((r) => !r.t).length;
  const shown = all ? ordered : ordered.slice(0, FIRST);
  const rest = ordered.slice(shown.length);
  const folded = rest.length;
  const restUnmapped = rest.filter((r) => !r.t).length;
  const who = (to: string) => tr(`console.integrations_hb.to_${to}`);
  return (
    <div className="split" style={css({ '--sc': '340px minmax(0,1fr)' })}>
      <nav className="card" style={{ gap: 6, padding: 16 }} aria-label={tr('console.integrations_hb.texts_and_whatsapp')}>
        <div className="gh">{tr('console.integrations_hb.texts_and_whatsapp')}</div>
        {conns.map((x) => {
          const n = mappedOf(x).length;
          return (
            <button key={x.id} type="button" className={`li ${x.id === c.id ? 'on' : ''}`} aria-pressed={x.id === c.id} onClick={() => { setPick(x.id); setAll(false); }} style={{ textAlign: 'start', width: '100%' }}>
              <Ring part={n} whole={total} />
              <span className="grow"><b>{x.name}</b><small>{n === total ? tr('console.integrations_hb.every_message_mapped') : tr('console.integrations_hb.n_of_m_mapped', { n, m: total })}</small></span>
              {n === total ? <span className="tag xs ok" aria-label={tr('console.integrations_hb.every_message_mapped')}><Icon name="check" /></span> : <span className="tag xs warn">{total - n}</span>}
            </button>
          );
        })}
        <div className="note-c" style={{ padding: '14px 12px 4px', borderTop: '1px solid var(--line)', marginTop: 8 }}>{tr('console.integrations_hb.dlt_note')}</div>
      </nav>

      <section className="card flush">
        <div className="ch" style={{ padding: '20px 24px 4px', flexWrap: 'wrap', gap: 10 }}>
          <h2>{c.name}</h2>{unmapped > 0 ? <span className="tag xs warn">{tr('console.integrations_hb.n_to_map', { n: unmapped })}</span> : <span className="tag xs ok">{tr('console.integrations_hb.every_message_mapped')}</span>}
          <span className="sp"></span>
          {write && IMPORTABLE.has(c.provider) && <button className="btn sm" disabled={busyFor(imp, c.id)} onClick={() => imp.mutate(c.id)}>{imp.isPending ? tr('console.integrations_page.importing') : tr('console.integrations_page.import_from_provider')}</button>}
          <Select style={{ width: 200 }} aria-label={tr('console.integrations_hb.order')} value={order} onChange={(x) => setOrder(x as 'unmapped' | 'list')}
            options={[{ value: 'unmapped', label: tr('console.integrations_hb.not_mapped_first') }, { value: 'list', label: tr('console.integrations_hb.in_order') }]} />
        </div>
        <p className="note-c" style={{ padding: '0 24px 12px', margin: 0 }}>{tr('console.integrations_hb.copy_then_map', { dlt: '{#var#}' })}</p>
        <div className="tscroll"><div style={css({ '--cols': 'minmax(0,0.9fr) minmax(0,1.6fr) 190px', minWidth: 720 })} className={shown.length > 25 ? 'lscroll' : undefined}>
          <div className="trow h"><span>{tr('console.integrations_page.message')}</span><span>{tr('console.integrations_page.approved_template')}</span><span></span></div>
          {shown.map(({ m, t }, i) => (
            <div key={m.key} className="trow" style={css({ paddingBlock: 12, ...(!t ? { background: 'color-mix(in srgb,var(--warn) 7%,transparent)' } : {}), ...(i === shown.length - 1 && !folded ? { borderRadius: '0 0 24px 24px' } : {}) })}>
              <span><b>{m.label}</b><small>{who(m.to)} · {m.area}</small></span>
              {t ? (
                <span className="vc" style={{ gap: 6 }}>
                  <span className="fx" style={{ gap: 6, flexWrap: 'wrap' }}><span className="tag xs" style={WRAP}>{t.providerTemplateId}</span>{t.dltTemplateId && <span className="tag xs" style={WRAP}>{tr('console.integrations_hb.dlt_id', { id: t.dltTemplateId })}</span>}</span>
                  <span className="note-c" style={{ overflowWrap: 'anywhere' }}>{t.approvedText}</span>
                </span>
              ) : <span className="note-c" style={{ overflowWrap: 'anywhere' }}>{tr('console.integrations_hb.not_mapped')} <span className="mono" style={{ color: 'var(--t1)' }}>{forDlt(m.text)}</span></span>}
              <span className="fx r" style={{ gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                {!t && <CopyButton text={forDlt(m.text)} label={tr('console.integrations_page.copy_for_dlt')} />}
                {write && <button className={`btn sm ${t ? '' : 'pri'}`} onClick={() => onEdit(c.id, m.key, t)}>{t ? tr('console.integrations_page.change') : tr('console.integrations_page.map')}</button>}
              </span>
            </div>
          ))}
          {folded > 0 && (
            <div className="trow" style={{ minHeight: 52, borderRadius: '0 0 24px 24px' }}>
              <span className="note-c" style={{ gridColumn: '1/3' }}>{restUnmapped === 0 ? tr('console.integrations_hb.n_more_mapped', { n: folded }) : restUnmapped === folded ? tr('console.integrations_hb.n_more_to_map', { n: folded }) : tr('console.integrations_hb.n_more_mixed', { n: folded, u: restUnmapped })}</span>
              <span className="r"><button type="button" className="lnk" onClick={() => { setAll(true); }}>{tr('console.integrations_hb.show_all_n', { n: total })}</button></span>
            </div>
          )}
        </div></div>
      </section>
    </div>
  );
}

/** What became of a message, as its tag. */
const FATE: Record<DeliveryRow['status'], { tone: string; key: string }> = {
  delivered: { tone: 'ok', key: 'delivered' }, read: { tone: 'ok', key: 'read' }, sent: { tone: 'info', key: 'sent' }, queued: { tone: '', key: 'waiting' },
  held: { tone: '', key: 'held' }, failed: { tone: 'bad', key: 'failed' }, refused: { tone: 'warn', key: 'refused' },
};
/** Today's bar: each part, its colour on the deep card, and the statuses it counts. */
const TODAY: { key: string; c: string; of: DeliveryRow['status'][] }[] = [
  { key: 'delivered', c: 'var(--ok-d)', of: ['delivered'] }, { key: 'read', c: 'color-mix(in srgb,var(--ok-d) 55%,var(--deep3))', of: ['read'] },
  { key: 'sent', c: 'var(--bright)', of: ['sent'] }, { key: 'waiting', c: 'var(--deep3)', of: ['queued', 'held'] },
  { key: 'failed', c: 'var(--bad-d)', of: ['failed'] }, { key: 'refused', c: 'var(--warn-d)', of: ['refused'] },
];
/** Messages shown before Show all; all of them scroll inside the card. */
const SHOWN = 10;
/**
 * A webhook call on two lines, as the board draws it: what was done with it first (the handler adds it after ' · '), then
 * what the provider sent; a refused signature says what usually causes it.
 */
function callLines(e: HookEventRow): { title: string; detail: string } {
  const [head = '', ...rest] = e.summary.split(' · ');
  if (rest.length) return { title: rest.join(' · '), detail: head };
  return { title: head, detail: !e.ok && /signature/i.test(head) ? tr('console.integrations_hb.signature_note') : '' };
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** Activity (design/hue/src/RvActivity.html): every message today and what became of it, then each message, filtered. */
export function Activity({ schools, write, say }: { schools: SchoolRow[]; write: boolean; say: Say }) {
  const app = useApp();
  const qc = useQueryClient();
  const [find, setFind] = useState('');
  const [school, setSchool] = useState('');
  const [channel, setChannel] = useState('');
  const [status, setStatus] = useState('');
  const [all, setAll] = useState(false);
  const q = useQuery({ queryKey: ['activity', school, channel, status], queryFn: () => app.api.integrations.activity({ school: school || undefined, channel: channel || undefined, status: (status || undefined) as never }), refetchInterval: 15_000 });
  const retry = useMutation({ mutationFn: app.api.integrations.retry, onSuccess: () => { void qc.invalidateQueries({ queryKey: ['activity'] }); say(tr('console.integrations_page.sent_again')); }, onError: (e) => say((e as Error).message, 'bad') });
  const words = find.trim().toLowerCase();
  const rows = (q.data?.rows ?? []).filter((m) => !words || [m.to, m.body, m.subject ?? '', m.error ?? ''].some((x) => x.toLowerCase().includes(words)));
  const shown = all ? rows : rows.slice(0, SHOWN);
  const today = q.data?.today ?? {};
  const sum = (of: DeliveryRow['status'][]) => of.reduce((n, s) => n + (today[s] ?? 0), 0);
  const total = TODAY.reduce((n, p) => n + sum(p.of), 0);
  const schoolName = (slug: string) => schools.find((s) => s.slug === slug)?.name ?? slug;
  const filtered = !!(words || school || channel || status);
  return (
    <>
      <section className="card deep" style={{ padding: '24px 28px', gap: 18 }}>
        <div className="fx" style={{ gap: 12, flexWrap: 'wrap' }}><span className="lbl">{tr('console.integrations_hb.every_message_today')}</span><span className="sp"></span><span className="note">{tr('console.integrations_hb.updates_as_providers')}</span></div>
        <div className="bar" style={{ height: 14 }}>{total > 0 && TODAY.filter((p) => sum(p.of) > 0).map((p) => <i key={p.key} style={{ width: `${(sum(p.of) / total) * 100}%`, background: p.c }}></i>)}</div>
        <div className="kpis">
          {TODAY.map((p) => (
            <div key={p.key} className="kpi"><span className="lbl"><span className="dot" style={css({ '--c': p.c })}></span> {tr(`console.integrations_hb.fate_${p.key}`)}</span>
              <b className={`num ${p.key === 'failed' && sum(p.of) > 0 ? 'down' : ''}`}>{count(sum(p.of))}</b><small>{p.key === 'failed' && q.data?.failedMost ? tr('console.integrations_hb.failed_through', { n: count(q.data.failedMost.n), name: q.data.failedMost.name }) : tr(`console.integrations_hb.fate_${p.key}_note`)}</small></div>
          ))}
        </div>
      </section>

      <div className="fbar">
        <div style={{ width: 300, maxWidth: '100%' }}><Field label="" icon="search" type="search" aria-label={tr('console.integrations_hb.find_a_number')} placeholder={tr('console.integrations_hb.find_a_number')} value={find} onChange={setFind} /></div>
        <Select style={{ width: 170 }} aria-label={tr('console.integrations_page.school')} value={school} onChange={setSchool} options={[{ value: '', label: tr('console.integrations_page.every_school') }, ...schools.map((s) => ({ value: s.slug, label: s.name }))]} />
        <Select style={{ width: 180 }} aria-label={tr('console.integrations_page.channel')} value={channel} onChange={setChannel} options={[{ value: '', label: tr('console.integrations_page.every_channel') }, ...(['sms', 'whatsapp', 'email', 'push'] as const).map((k) => ({ value: k, label: CAPABILITY_LABELS[k] }))]} />
        <Select style={{ width: 150 }} aria-label={tr('console.integrations_page.status')} value={status} onChange={setStatus} options={[{ value: '', label: tr('console.integrations_page.any_status') }, ...DELIVERY_STATUSES.map((s) => ({ value: s, label: tr(`console.integrations_hb.fate_${FATE[s].key}`) }))]} />
        <span className="sp"></span>
        <span className="note">{tr('console.integrations_page.n_shown', { n: rows.length })}</span>
      </div>

      <section className="card flush">
        {q.isError ? <div style={{ padding: 24 }}><EmptyNote icon="alert" title={tr('console.integrations_hb.could_not_load')} body={(q.error as Error).message} /></div>
          : !rows.length ? <div style={{ padding: 24 }}>{q.isLoading ? <Skeleton kind="rows" rows={3} /> : filtered ? <EmptyNote icon="search" title={tr('console.integrations_page.no_messages_match')} body={tr('console.integrations_page.try_another_school_channel_or')} /> : <EmptyState scene="activity" onAction={() => app.go('/integrations/inbox')} />}</div> : (
            <div className="tscroll"><div style={css({ '--cols': '110px 140px minmax(0,1.15fr) minmax(0,1.8fr) 130px 90px', minWidth: 900 })} className={shown.length > 25 ? 'lscroll' : undefined}>
              <div className="trow h"><span>{tr('console.integrations_hb.what_became_of_it')}</span><span>{tr('console.integrations_page.school')}</span><span>{tr('console.integrations_page.to')}</span><span>{tr('console.integrations_page.message')}</span><span>{tr('console.integrations_page.through')}</span><span></span></div>
              {shown.map((m, i) => (
                <div key={m.id} className="trow" style={css({ paddingBlock: 10, ...(i === shown.length - 1 && shown.length === rows.length ? { borderRadius: '0 0 24px 24px' } : {}) })}>
                  <span><span className={`tag xs ${FATE[m.status].tone}`} data-tip={m.sendAfter ? tr('console.integrations_page.held_until', { when: clock(m.sendAfter) }) : undefined}>{tr(`console.integrations_hb.fate_${FATE[m.status].key}`)}</span></span>
                  <span className="t2" style={{ overflowWrap: 'anywhere' }}>{schoolName(m.schoolSlug)}</span>
                  <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}><b className="num">{m.to}</b><small>{CAPABILITY_LABELS[m.channel as Capability] ?? m.channel} · {clock(m.createdAt)}</small></span>
                  <span className="note-c" style={{ overflowWrap: 'anywhere' }}>{m.error && <span style={{ color: 'var(--bad-i)' }}>{m.error} </span>}{m.channel === 'email' && m.subject ? m.subject : m.body}</span>
                  <span className="note-c">{m.connectionName ?? '–'}</span>
                  <span className="r">{write && m.status === 'failed' && <button className="btn sm" disabled={busyFor(retry, m.id)} onClick={() => retry.mutate(m.id)}>{tr('console.integrations_page.retry')}</button>}</span>
                </div>
              ))}
              {shown.length < rows.length && (
                <div className="trow" style={{ minHeight: 52, borderRadius: '0 0 24px 24px' }}>
                  <span className="note-c" style={{ gridColumn: '1/6' }}>{tr('console.integrations_hb.n_more_messages', { n: rows.length - shown.length })}</span>
                  <span className="r"><button type="button" className="lnk" onClick={() => { setAll(true); }}>{tr('console.integrations_hb.show_all_n', { n: rows.length })}</button></span>
                </div>
              )}
            </div></div>
          )}
      </section>
    </>
  );
}

/** Webhooks (design/hue/src/RvWebhooks.html): every address a provider calls, and the open one's address and last calls. */
export function Webhooks({ v, say }: { v: IntegrationsView; say: Say }) {
  const app = useApp();
  const hooked = v.connections.filter((c) => c.webhookUrl);
  const [pick, setPick] = useState('');
  const c = hooked.find((x) => x.id === pick) ?? hooked[0];
  const events = useQuery({ queryKey: ['integrations', 'events', c?.id], queryFn: () => app.api.integrations.events(c!.id), enabled: !!c });
  if (!c) return <div><EmptyState scene="webhooks" onAction={() => app.go('/integrations')} /></div>;
  const def = providerDef(c.provider);
  const secret = c.secretsSet.find((s) => /secret/i.test(s.key));
  const calls = (events.data ?? []).slice(0, 10);
  return (
    <div className="split" style={css({ '--sc': '380px minmax(0,1fr)' })}>
      <nav className="card" style={{ gap: 4, padding: 16 }} aria-label={tr('console.integrations_hb.hooks_intro')}>
        <p className="note-c" style={{ padding: '4px 12px 10px', margin: 0 }}>{tr('console.integrations_hb.hooks_intro')}</p>
        {hooked.map((x) => {
          const d = providerDef(x.provider);
          return (
            <button key={x.id} type="button" className={`li ${x.id === c.id ? 'on' : ''}`} aria-pressed={x.id === c.id} onClick={() => setPick(x.id)} style={{ textAlign: 'start', width: '100%' }}>
              <span className={`ht ${x.hook.refused ? 'bad' : ''}`} style={!x.hook.lastAt ? { background: 'var(--s2)', color: 'var(--t3)' } : undefined} aria-hidden="true"><Icon name={CAP_ICON[capOf(x)] ?? 'link'} /></span>
              <span className="grow"><b>{x.name}</b><small>{x.hook.lastAt ? tr('console.integrations_hb.last_call', { what: d?.webhooks?.events ?? '', ago: ago(x.hook.lastAt) }) : tr('console.integrations_hb.never_called')}</small></span>
              {x.hook.lastAt && (x.hook.refused ? <span className="tag xs bad">{tr('console.integrations_hb.n_refused', { n: x.hook.refused })}</span> : <span className="tag xs ok">{tr('console.integrations_hb.all_taken')}</span>)}
            </button>
          );
        })}
      </nav>

      <div className="vc" style={{ gap: 20, minWidth: 0 }}>
        <section className="card">
          <div className="ch"><span className="ht" aria-hidden="true"><Icon name={CAP_ICON[capOf(c)] ?? 'link'} /></span><span className="vc" style={{ gap: 2, minWidth: 0 }}><h2>{c.name}</h2><small>{tr('console.integrations_hb.sends', { what: def?.webhooks?.events ?? '' })}</small></span></div>
          <div className="vc" style={{ gap: 8 }}>
            <span className="lbl">{tr('console.integrations_hb.paste_this_into', { name: def?.name ?? c.provider })}</span>
            <div className="fx" style={{ gap: 10, padding: '6px 6px 6px 16px', borderRadius: 14, background: 'var(--s2)' }}>
              <span className="mono grow cut" style={{ fontSize: 14, color: 'var(--t1)' }}>{c.webhookUrl}</span>
              <button className="btn sm" onClick={() => { void navigator.clipboard.writeText(c.webhookUrl!).then(() => say(tr('console.integrations_page.copied_2'))); }}><Icon name="copy" />{tr('console.integrations_page.copy')}</button>
            </div>
          </div>
          <div className="meta">
            <span>{tr('console.integrations_hb.checked_by')} <b>{def?.webhooks?.verifies ?? '–'}</b></span>
            {secret && <span>{tr('console.integrations_hb.secret')} <b className="mono">••{secret.ending}</b></span>}
            <span>{tr('console.integrations_hb.mode')} <b>{tr(STATE_TAG[c.state].key)}</b></span>
          </div>
        </section>
        <section className="card flush">
          <div className="ch" style={{ padding: '20px 24px 8px' }}><h2>{tr('console.integrations_hb.its_last_calls')}</h2><small>{tr('console.integrations_hb.newest_first')}</small></div>
          {events.isLoading ? <div style={{ padding: '0 24px 24px' }}><Skeleton kind="rows" rows={3} /></div>
            : !calls.length ? <div style={{ padding: '0 24px 24px' }}><EmptyNote icon="link" title={tr('console.integrations_page.nothing_received_yet')} body={tr('console.integrations_page.calls_the_provider_makes_to')} /></div> : (
              <div style={css({ '--cols': '110px minmax(0,1fr) 110px' })}>
                {calls.map((e, i) => (
                  <div key={e.id} className="trow" style={css({ minHeight: 56, ...(i === calls.length - 1 ? { borderRadius: '0 0 24px 24px' } : {}) })}>
                    <span><span className={`tag xs ${e.ok ? 'ok' : 'bad'}`}>{e.ok ? tr('console.integrations_hb.taken') : tr('console.integrations_page.refused')}</span></span>
                    <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}><b>{callLines(e).title}</b>{callLines(e).detail && <small>{callLines(e).detail}</small>}</span>
                    <span className="r t2">{ago(e.at)}</span>
                  </div>
                ))}
              </div>
            )}
        </section>
      </div>
    </div>
  );
}

const ICON: Record<string, IconName> = { sms: 'messages', email: 'mail', whatsapp: 'messages', push: 'notifications' };
/** A sign-in or reset code in a message: six digits, written whole or in two threes. */
const codeIn = (text: string) => text.match(/\b(\d{3}) ?(\d{3})\b/)?.slice(1).join('') ?? null;
/** "Just now" is the last quarter of an hour. */
const RECENT = 15 * 60_000;

/** Test inbox (design/hue/src/RvInbox.html): the messages sandbox kept back, and the open one as the phone would have shown it. */
export function TestInbox({ schools, write, onAllow }: { schools: SchoolRow[]; write: boolean; onAllow: () => void }) {
  const app = useApp();
  const [school, setSchool] = useState('');
  const [channel, setChannel] = useState('');
  const [find, setFind] = useState('');
  const [pick, setPick] = useState('');
  const [copied, setCopied] = useState(false);
  const msgs = useQuery({ queryKey: ['sandbox', school], queryFn: () => app.api.sandbox(school || undefined), refetchInterval: 6000 });
  useEffect(() => { setCopied(false); }, [pick]);
  const words = find.trim().toLowerCase();
  const rows = (msgs.data ?? []).filter((m) => (!channel || m.channel === channel) && (!words || [m.to, m.body, m.subject ?? ''].some((x) => x.toLowerCase().includes(words))));
  const open = rows.find((m) => m.id === pick) ?? rows[0];
  const schoolName = (slug: string) => schools.find((s) => s.slug === slug)?.name ?? slug;
  const groups = [
    { key: 'just_now', list: rows.filter((m) => Date.now() - Date.parse(m.createdAt) < RECENT) },
    { key: 'earlier_today', list: rows.filter((m) => Date.now() - Date.parse(m.createdAt) >= RECENT && new Date(m.createdAt).toDateString() === new Date().toDateString()) },
    { key: 'before_today', list: rows.filter((m) => new Date(m.createdAt).toDateString() !== new Date().toDateString()) },
  ].filter((g) => g.list.length);
  const code = open ? codeIn(open.body) : null;
  const texts = open && open.channel === 'sms' ? Math.max(1, Math.ceil(open.body.length / 160)) : 0;
  return (
    <>
      <div className="fbar">
        <div style={{ width: 300, maxWidth: '100%' }}><Field label="" icon="search" type="search" aria-label={tr('console.integrations_hb.find_a_number_or_address')} placeholder={tr('console.integrations_hb.find_a_number_or_address')} value={find} onChange={setFind} /></div>
        <Select style={{ width: 190 }} aria-label={tr('console.integrations_page.school')} value={school} onChange={setSchool} options={[{ value: '', label: tr('console.integrations_page.every_school') }, ...schools.map((s) => ({ value: s.slug, label: s.name }))]} />
        <Select style={{ width: 180 }} aria-label={tr('console.integrations_page.channel')} value={channel} onChange={setChannel} options={[{ value: '', label: tr('console.integrations_page.every_channel') }, ...(['sms', 'whatsapp', 'email', 'push'] as const).map((k) => ({ value: k, label: CAPABILITY_LABELS[k] }))]} />
        <span className="sp"></span>
        <span className="note"><span className="dot" style={css({ '--c': 'var(--ok)' })}></span> {tr('console.integrations_hb.new_ones_appear')}</span>
      </div>

      {msgs.isLoading ? <section className="card"><Skeleton kind="rows" rows={4} /></section>
        : !rows.length ? (school || channel || words ? <section className="card"><EmptyNote icon="inbox" title={tr('console.integrations_page.nothing_for_this_school_yet')} body={tr('console.integrations_page.its_sign_in_codes_receipts')} /></section>
          : <div><EmptyState scene="inbox" onAction={() => app.go('/integrations')} /></div>) : (
          <div className="split" data-even style={css({ '--sc': '440px minmax(0,1fr)' })}>
            <section className="card" style={{ gap: 2, padding: 12 }}>
              <div className={rows.length > 8 ? 'lscroll' : undefined} data-even-scroll={rows.length > 8 ? '' : undefined} style={rows.length > 8 ? { maxHeight: 640 } : undefined}>
                {groups.map((g) => (
                  <Fragment key={g.key}>
                    <div className="gh">{tr(`console.integrations_hb.${g.key}`)}</div>
                    {g.list.map((m) => (
                      <button key={m.id} type="button" className={`li ${m.id === open?.id ? 'on' : ''}`} aria-pressed={m.id === open?.id} onClick={() => setPick(m.id)} style={{ textAlign: 'start', width: '100%' }}>
                        <span className="ht" aria-hidden="true"><Icon name={ICON[m.channel] ?? 'messages'} /></span>
                        <span className="grow"><b style={{ overflowWrap: 'anywhere' }}>{m.subject ?? m.to}</b><small style={{ overflowWrap: 'anywhere' }}>{m.channel === 'email' ? `${m.to} · ${schoolName(m.schoolSlug)}` : m.subject ? `${m.to} · ${m.body}` : m.body}</small></span>
                        <small className="t2">{g.key === 'before_today' ? ago(m.createdAt) : clock(m.createdAt)}</small>
                      </button>
                    ))}
                  </Fragment>
                ))}
              </div>
            </section>

            {open && (
              <div className="vc" style={{ gap: 20, minWidth: 0 }}>
                <section className="card" style={{ gap: 20 }}>
                  <div className="ch"><span className="ht" aria-hidden="true"><Icon name={ICON[open.channel] ?? 'messages'} /></span>
                    <span className="vc" style={{ gap: 2, minWidth: 0 }}><h2 style={{ overflowWrap: 'anywhere' }}>{tr('console.integrations_hb.channel_to', { channel: CAPABILITY_LABELS[open.channel as Capability] ?? open.channel, to: open.to })}</h2>
                      <small>{[schoolName(open.schoolSlug), open.subject, clock(open.createdAt)].filter(Boolean).join(' · ')}</small></span></div>
                  <div className="fx" style={{ gap: 24, alignItems: 'stretch', flexWrap: 'wrap' }}>
                    {code && (
                      <div className="vc" style={{ gap: 8, padding: '22px 24px', borderRadius: 20, background: 'var(--brand-soft)', color: 'var(--brand-ink)', flex: open.html ? '1 1 100%' : 'none', minWidth: 260 }}>
                        <span className="lbl" style={{ color: 'inherit' }}>{tr('console.integrations_hb.the_code')}</span>
                        <b className="num" style={{ font: '700 52px/56px var(--fd)', letterSpacing: '.06em' }}>{code.slice(0, 3)} {code.slice(3)}</b>
                        <span className="note-c" style={{ color: 'inherit' }}>{tr('console.integrations_hb.read_from_the_message')}</span>
                        <button className="btn sm pri" style={{ alignSelf: 'flex-start', marginTop: 6 }} onClick={() => { void navigator.clipboard.writeText(code).then(() => setCopied(true)); }}><Icon name={copied ? 'check' : 'copy'} />{copied ? tr('console.integrations_page.copied') : tr('console.integrations_hb.copy_the_code')}</button>
                      </div>
                    )}
                    {open.html ? (
                      <div className="vc grow" style={{ gap: 8, flex: '1 1 100%' }}>
                        <span className="lbl">{tr('console.integrations_hb.as_the_mailbox')}</span>
                        {/* Shown apart from the page: nothing in an email runs or reaches the console. */}
                        <iframe aria-label={open.subject ?? open.to} srcDoc={open.html} sandbox="allow-popups" style={{ width: '100%', height: 640, border: '1px solid var(--line)', borderRadius: 18, background: 'var(--s2)' }} />
                      </div>
                    ) : <div className="vc grow" style={{ gap: 8, flex: '1 1 260px' }}>
                      <span className="lbl">{tr('console.integrations_hb.as_the_phone')}</span>
                      <div style={{ padding: '14px 16px', borderRadius: '18px 18px 18px 6px', background: 'var(--s2)', fontSize: 15, lineHeight: '22px', maxWidth: 420, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{open.body}</div>
                      <span className="note-c">{texts ? tr('console.integrations_hb.chars_texts', { n: open.body.length, t: texts }) : tr('console.integrations_hb.chars', { n: open.body.length })}</span>
                    </div>}
                  </div>
                </section>
                <section className="card" style={{ gap: 10 }}>
                  <div className="ch"><h2>{tr('console.integrations_hb.why_it_is_here')}</h2></div>
                  <p className="body" style={{ margin: 0 }}>{tr('console.integrations_hb.why_body')}</p>
                  <div className="fx" style={{ gap: 10, flexWrap: 'wrap' }}>
                    {write && <button className="btn sm" onClick={onAllow}>{tr('console.integrations_hb.see_the_allow_list')}</button>}
                    <button type="button" className="lnk" onClick={() => { app.go('/integrations'); }}>{tr('console.integrations_hb.switch_on_connections')}</button>
                  </div>
                </section>
              </div>
            )}
          </div>
        )}
    </>
  );
}
