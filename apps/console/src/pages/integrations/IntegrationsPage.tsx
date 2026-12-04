import { Fragment, useRef, useState } from 'react';
import { useParams } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CAPABILITIES, CAPABILITY_LABELS, providerDef, type Capability, type ConnectionRow, type IntegrationsView, type LiveGap, type RouteRow, type TemplateRow } from '@tangent/contracts';
import { Field, Menu, Segmented, Icon, type IconName, EmptyState, EmptyNote, t as tr } from '@tangent/web-ui';
import { Page, useToast } from '../../app/Page';
import { useApp } from '../../app/context';
import { ago, count, price } from '../../app/format';
import { tabsOf } from '../../app/nav';
import { AllowDialog, CAP_ICON, ConnectionDialog, DeleteDialog, MESSAGE_KEYS, RouteDialog, STATE_TAG, TemplateDialog, TestDialog, capOf, type Say } from './IntegrationsDialogs';
import { Activity, Routing, Templates, TestInbox, Webhooks } from './IntegrationsTabs';

type Tab = 'connections' | 'routing' | 'templates' | 'activity' | 'webhooks';
/** The groups the Connections list is drawn in, each by what its connections do. */
const GROUPS: { key: string; caps: Capability[] }[] = [
  { key: 'messages', caps: ['sms', 'whatsapp', 'email', 'push'] },
  { key: 'money', caps: ['payments'] },
  { key: 'school_day', caps: ['clocks', 'holidays', 'maps', 'tracking'] },
  { key: 'platform', caps: CAPABILITIES.filter((k) => !['sms', 'whatsapp', 'email', 'push', 'payments', 'clocks', 'holidays', 'maps', 'tracking'].includes(k)) },
];
/** How many connections the list shows before "Show all". */
const FOLD = 8;

export function IntegrationsPage() {
  const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  // The tabs have addresses (/integrations/routing); the Test inbox is there only while messages go to it.
  const { tab: asked } = useParams({ strict: false }) as { tab?: string };
  const [dlg, setDlg] = useState<
    | { kind: 'add' } | { kind: 'edit'; c: ConnectionRow } | { kind: 'test'; c: ConnectionRow } | { kind: 'route'; capability: Capability; schoolId: string | null; route?: RouteRow }
    | { kind: 'template'; connectionId: string; messageKey: string; t?: TemplateRow } | { kind: 'allow' } | { kind: 'delete'; c: ConnectionRow } | null>(null);
  const view = useQuery({ queryKey: ['integrations'], queryFn: app.api.integrations.view });
  const schools = useQuery({ queryKey: ['schools'], queryFn: () => app.api.schools() });
  const write = app.can('integrations.write');
  const refresh = () => void qc.invalidateQueries({ predicate: (q) => ['integrations', 'actions', 'activity'].includes(String(q.queryKey[0])) });
  const done = (m: string) => { setDlg(null); refresh(); say(m); };
  const v = view.data;
  const live = (schools.data ?? []).filter((s) => s.status !== 'archived');
  const tabList = tabsOf('/integrations', app.can).filter((t) => t.key !== 'inbox' || v?.mode !== 'live');
  const tab = (tabList.find((t) => t.key === asked)?.key ?? 'connections') as Tab | 'inbox';
  const counts: Record<string, number | undefined> = { connections: v?.connections.length, routing: v?.routes.length, templates: v?.templates.length };
  const act = useMutation({
    mutationFn: async ({ c, what }: { c: ConnectionRow; what: 'live' | 'pause' | 'resume' }) => {
      if (what === 'live') { const a = await app.api.integrations.live(c.id); return a.status === 'pending_approval' ? tr('console.integrations_page.asked_for_approval_to_take', { name: c.name }) : tr('console.integrations_page.is_live', { name: c.name }); }
      await app.api.integrations.update(c.id, { state: what === 'pause' ? 'paused' : 'test' });
      return what === 'pause' ? tr('console.integrations_page.is_paused_its_routes_use', { name: c.name }) : tr('console.integrations_page.is_back_in_test', { name: c.name });
    },
    onSuccess: (m) => { refresh(); say(m); }, onError: (e) => say((e as Error).message, 'bad'),
  });
  return (
    <Page title={tr('console.integrations_page.integrations')} sub={tr('console.integrations_page.every_third_party_the_platform')} toast={toast}
      loading={view.isLoading} error={view.isError ? { message: (view.error as Error).message, retry: () => void view.refetch() } : null}
      tabs={v && <Segmented label={tr('console.integrations_page.integrations')} value={tab} onChange={(k) => app.go(k === 'connections' ? '/integrations' : `/integrations/${k}`)} options={tabList.map((t) => ({ value: t.key, label: t.label, count: counts[t.key] }))} />}
      actions={write ? <button className="btn pri" onClick={() => setDlg({ kind: 'add' })}><Icon name="plus" />{tr('console.integrations_page.add_a_connection')}</button> : undefined}
      overlays={v && <>
        {dlg?.kind === 'add' && <ConnectionDialog schools={live} onClose={() => setDlg(null)} onDone={done} />}
        {dlg?.kind === 'edit' && <ConnectionDialog schools={live} c={dlg.c} onClose={() => setDlg(null)} onDone={done} />}
        {dlg?.kind === 'test' && <TestDialog c={dlg.c} onClose={() => { setDlg(null); refresh(); }} />}
        {dlg?.kind === 'route' && <RouteDialog view={v} schools={live} {...dlg} onClose={() => setDlg(null)} onDone={done} />}
        {dlg?.kind === 'template' && <TemplateDialog {...dlg} onClose={() => setDlg(null)} onDone={done} />}
        {dlg?.kind === 'allow' && <AllowDialog list={v.allowList} onClose={() => setDlg(null)} onDone={done} />}
        {dlg?.kind === 'delete' && <DeleteDialog c={dlg.c} onClose={() => setDlg(null)} onDone={done} />}
      </>}>
      {v && (
        <div className="hb" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {tab === 'connections' && <>
            <Mode v={v} write={write} say={say} onAllow={() => setDlg({ kind: 'allow' })} refresh={refresh} />
            {v.mode === 'sandbox' && <Gaps write={write} />}
            <Connections v={v} write={write} busy={act.isPending} onEdit={(c) => setDlg({ kind: 'edit', c })} onTest={(c) => setDlg({ kind: 'test', c })} onDelete={(c) => setDlg({ kind: 'delete', c })}
              onAct={(c, what) => act.mutate({ c, what })} onAdd={() => setDlg({ kind: 'add' })} />
          </>}
          {tab === 'routing' && <Routing v={v} schools={live} write={write} onEdit={(capability, schoolId, route) => setDlg({ kind: 'route', capability, schoolId, route })} />}
          {tab === 'templates' && <Templates v={v} write={write} say={say} onEdit={(connectionId, messageKey, t) => setDlg({ kind: 'template', connectionId, messageKey, t })} />}
          {tab === 'activity' && <Activity schools={live} write={write} say={say} />}
          {tab === 'webhooks' && <Webhooks v={v} say={say} />}
          {tab === 'inbox' && <TestInbox schools={live} write={write} onAllow={() => setDlg({ kind: 'allow' })} />}
        </div>
      )}
    </Page>
  );
}

/** How messages go out (sandbox or live), with the platform's three figures beside it. */
function Mode({ v, write, say, onAllow, refresh }: { v: IntegrationsView; write: boolean; say: Say; onAllow: () => void; refresh: () => void }) {
  const app = useApp();
  const mode = useMutation({
    mutationFn: (m: 'sandbox' | 'live') => app.api.integrations.mode(m),
    onSuccess: (r) => { refresh(); say(r.action ? tr('console.integrations_page.asked_for_approval_to_switch') : tr('console.integrations_page.back_to_sandbox_messages_go')); },
    onError: (e) => say((e as Error).message, 'bad'),
  });
  const sandbox = v.mode === 'sandbox';
  const failing = v.connections.filter((c) => c.health.ok === false).length;
  return (
    <section className="card deep" style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: 36, padding: 28 }} role="status">
      <div className="vc" style={{ gap: 12, flex: '1 1 320px', minWidth: 0 }}>
        <span className="fx" style={{ gap: 10, flexWrap: 'wrap' }}>
          <span className={`tag ${sandbox ? 'warn' : 'ok'}`}><Icon name={sandbox ? 'inbox' : 'send'} />{sandbox ? tr('console.integrations_hb.sandbox') : tr('console.integrations_page.live')}</span>
          <span className="lbl">{tr('console.integrations_hb.how_messages_go_out')}</span>
        </span>
        <b style={{ font: '700 24px/30px var(--fd)', letterSpacing: '-0.02em', color: 'var(--on-deep)' }}>{sandbox ? tr('console.integrations_hb.families_get_nothing_yet') : tr('console.integrations_hb.families_get_real_messages')}</b>
        <span className="note">{!sandbox ? tr('console.integrations_hb.back_to_sandbox_note') : v.allowList.length ? tr('console.integrations_hb.except_the_allow_list', { n: v.allowList.length }) : tr('console.integrations_hb.allow_list_empty')}</span>
        {write && (
          <span className="fx" style={{ gap: 10, marginTop: 4, flexWrap: 'wrap' }}>
            {sandbox && <button className="btn ond" onClick={onAllow}><Icon name="people" />{tr('console.integrations_hb.allow_list_n', { n: v.allowList.length })}</button>}
            <button className={`btn ${sandbox ? 'bri' : 'ond'}`} disabled={mode.isPending} onClick={() => mode.mutate(sandbox ? 'live' : 'sandbox')}>{sandbox ? tr('console.integrations_hb.switch_to_live') : tr('console.integrations_page.back_to_sandbox')}</button>
            {sandbox && <span className="note">{tr('console.integrations_page.a_second_person_approves_it')}</span>}
          </span>
        )}
      </div>
      <div className="kpis" style={{ alignSelf: 'center', flex: '1.35 1 420px', minWidth: 0 }}>
        <div className="kpi"><span className="lbl">{tr('console.integrations_page.connections')}</span><b className="num">{v.connections.length}</b>
          <small>{tr('console.integrations_hb.n_live', { n: v.connections.filter((c) => c.state === 'live').length })}{failing > 0 && <> · <span className="down">{tr('console.integrations_hb.n_failing', { n: failing })}</span></>}</small></div>
        <div className="kpi"><span className="lbl">{tr('console.integrations_page.sent_this_month')}</span><b className="num">{count(v.connections.reduce((n, c) => n + c.usage.count, 0))}</b><small>{tr('console.integrations_page.through_real_providers')}</small></div>
        <div className="kpi"><span className="lbl">{tr('console.integrations_page.cost_this_month')}</span><b className="num">{price(v.connections.reduce((n, c) => n + c.usage.costPaise, 0) / 100)}</b><small>{tr('console.integrations_hb.at_each_price')}</small></div>
      </div>
    </section>
  );
}

/** What still stands between the platform and real messages, each with the one thing that clears it. */
function Gaps({ write }: { write: boolean }) {
  const app = useApp();
  const gaps = useQuery({ queryKey: ['integrations', 'gaps'], queryFn: app.api.integrations.gaps });
  const list = gaps.data?.gaps ?? [];
  if (!list.length) return null;
  const line = (g: LiveGap) => {
    if (g.kind === 'route') return { icon: 'route' as IconName, title: tr('console.integrations_hb.gap_route', { cap: CAPABILITY_LABELS[g.capability] }), small: tr('console.integrations_hb.gap_route_small'), act: tr('console.integrations_hb.set_one'), go: '/integrations/routing' };
    if (g.kind === 'live') return { icon: 'bolt' as IconName, title: tr('console.integrations_hb.gap_live', { name: g.name ?? '' }), small: tr('console.integrations_hb.gap_live_small', { cap: CAPABILITY_LABELS[g.capability].toLowerCase() }), act: tr('console.integrations_hb.show_it'), go: '' };
    const names = g.missing.map((k) => MESSAGE_KEYS.find((m) => m.key === k)?.label ?? k);
    return {
      icon: 'file' as IconName, title: tr('console.integrations_hb.gap_templates', { name: g.name ?? '', n: g.missing.length }),
      small: tr('console.integrations_hb.gap_templates_small', { first: names.slice(0, 2).join(tr('console.integrations_hb.and_word')), n: Math.max(0, names.length - 2), how: CAPABILITY_LABELS[g.capability].toLowerCase() }),
      act: tr('console.integrations_hb.map_them'), go: '/integrations/templates',
    };
  };
  return (
    <section className="card" style={{ gap: 10 }}>
      <div className="ch"><h2>{tr('console.integrations_hb.before_families')}</h2><span className="tag xs warn">{tr('console.integrations_page.n_to_do', { n: list.length })}</span></div>
      <div className="rows" style={{ margin: 0 }}>
        {list.map((g) => {
          const l = line(g);
          return (
            <div key={g.text} className="row" style={{ minHeight: 52, flexWrap: 'wrap' }}>
              <span className="ht warn" aria-hidden="true"><Icon name={l.icon} /></span>
              <span className="grow" style={{ flex: '1 1 220px' }}><b>{l.title}</b><small>{l.small}</small></span>
              {write && l.go && <button className="btn sm" onClick={() => app.go(l.go)}>{l.act}</button>}
              {/* Going live is on the connection's own row (a test, then a second person): this brings that row into view. */}
              {write && g.kind === 'live' && g.connectionId && <button className="btn sm" onClick={() => { const row = document.getElementById(`con-${g.connectionId}`); row?.scrollIntoView({ block: 'center', behavior: 'smooth' }); row?.focus({ preventScroll: true }); }}>{l.act}</button>}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/**
 * Every connection as one row of one list, in groups by what it does: what it is and what it serves, whether it works, what it
 * sent this month, and the one thing to do next, with the rest under the row's More button.
 */
function Connections({ v, write, busy, onEdit, onTest, onDelete, onAct, onAdd }: {
  v: IntegrationsView; write: boolean; busy: boolean; onEdit: (c: ConnectionRow) => void; onTest: (c: ConnectionRow) => void; onDelete: (c: ConnectionRow) => void;
  onAct: (c: ConnectionRow, what: 'live' | 'pause' | 'resume') => void; onAdd: () => void;
}) {
  const [menu, setMenu] = useState('');
  const [find, setFind] = useState('');
  const [all, setAll] = useState(false);
  if (!v.connections.length) return <div><EmptyState scene="integrations" onAction={write ? onAdd : undefined} /></div>;
  const words = find.trim().toLowerCase();
  const sorted = GROUPS.flatMap((g) => v.connections.filter((c) => g.caps.includes(capOf(c))).sort((a, b) => g.caps.indexOf(capOf(a)) - g.caps.indexOf(capOf(b)) || a.name.localeCompare(b.name)));
  const found = words ? sorted.filter((c) => [c.name, c.provider, providerDef(c.provider)?.name ?? '', c.schoolName ?? '', CAPABILITY_LABELS[capOf(c)]].some((x) => x.toLowerCase().includes(words))) : sorted;
  const shown = words || all ? found : found.slice(0, FOLD);
  const hidden = found.slice(shown.length);
  const groupOf = (c: ConnectionRow) => GROUPS.find((g) => g.caps.includes(capOf(c)))!.key;
  return (
    <section className="card flush">
      <div className="ch" style={{ padding: '20px 24px 8px', flexWrap: 'wrap', gap: 10 }}>
        <h2>{tr('console.integrations_page.connections')}</h2><small>{tr('console.integrations_hb.by_what_they_do')}</small><span className="sp"></span>
        <div style={{ width: 240, maxWidth: '100%' }}><Field label="" icon="search" type="search" aria-label={tr('console.integrations_hb.find_a_connection')} placeholder={tr('console.integrations_hb.find_a_connection')} value={find} onChange={setFind} /></div>
      </div>
      {!shown.length ? <div style={{ padding: '0 24px 24px' }}><EmptyNote icon="search" title={tr('console.integrations_hb.no_connection_found')} body={tr('console.integrations_hb.no_connection_found_body', { q: find.trim() })} /></div> : (
        <div className="tscroll"><div style={{ '--cols': 'minmax(0,1.7fr) 150px minmax(0,1.2fr) 120px 150px', minWidth: 900 } as React.CSSProperties}>
          <div className="trow h"><span>{tr('console.integrations_hb.connection')}</span><span>{tr('console.integrations_hb.for')}</span><span>{tr('console.integrations_hb.state')}</span><span className="r">{tr('console.integrations_hb.this_month')}</span><span></span></div>
          {shown.map((c, i) => {
            const def = providerDef(c.provider);
            const st = STATE_TAG[c.state];
            const failing = c.health.ok === false;
            const first = i === 0 || groupOf(shown[i - 1]!) !== groupOf(c);
            const last = i === shown.length - 1 && !hidden.length;
            // The one thing to do next: set it up, mend its key, take it live, bring it back, or test it.
            const next = c.state === 'draft' ? { text: tr('console.integrations_hb.set_up'), pri: true, run: () => onEdit(c) }
              : failing ? { text: tr('console.integrations_hb.change_key'), pri: true, run: () => onEdit(c) }
              : c.state === 'test' && c.health.ok ? { text: tr('console.integrations_page.go_live'), pri: true, run: () => onAct(c, 'live') }
              : c.state === 'paused' ? { text: tr('console.integrations_page.back_to_test'), pri: false, run: () => onAct(c, 'resume') }
              : { text: tr('console.integrations_page.test'), pri: false, run: () => onTest(c) };
            const edits = c.state === 'draft' || failing;
            const tests = !edits && !(c.state === 'test' && c.health.ok) && c.state !== 'paused';
            return (
              <Fragment key={c.id}>
                {first && <div className="gh" style={{ padding: '14px 20px 6px' }}>{tr(`console.integrations_hb.group_${groupOf(c)}`)}</div>}
                <div id={`con-${c.id}`} tabIndex={-1} className="trow" style={{ ...(failing ? { background: 'color-mix(in srgb,var(--bad) 8%,transparent)' } : {}), ...(last ? { borderRadius: '0 0 24px 24px' } : {}) }}>
                  <span className="fx" style={{ gap: 12 }}><span className={`ht ${failing ? 'bad' : ''}`} aria-hidden="true"><Icon name={CAP_ICON[capOf(c)] ?? 'integrations'} /></span>
                    <span style={{ minWidth: 0 }}><b>{c.name}</b><small style={{ overflowWrap: 'anywhere' }}>{[def?.name ?? c.provider, ...(c.secretsSet.length ? c.secretsSet.map((x) => `${x.key} ••${x.ending}`) : [tr('console.integrations_page.no_keys_yet')])].join(' · ')}</small></span></span>
                  <span className="t2">{c.scope === 'platform' ? tr('console.integrations_page.tangent_wide') : c.schoolName ?? ''}</span>
                  <span className="vc" style={{ gap: 4 }}>
                    <span className="fx" style={{ gap: 8, flexWrap: 'wrap' }}>
                      <span className={`tag xs ${st.tone}`}>{tr(st.key)}</span>
                      {failing ? <span className="tag xs bad">{tr('console.integrations_page.failing', { ago: ago(c.health.checkedAt) })}</span>
                        : <span className="note-c">{c.state === 'paused' ? tr('console.integrations_hb.paused_note') : c.health.ok === null ? tr('console.integrations_page.not_tested_yet') : c.state === 'live' ? tr('console.integrations_page.healthy', { ago: ago(c.health.checkedAt) }) : tr('console.integrations_hb.passed_a_test', { ago: ago(c.health.checkedAt) })}</span>}
                    </span>
                    {failing && c.health.error && <small style={{ color: 'var(--bad-i)', overflowWrap: 'anywhere' }}>{c.health.error}</small>}
                  </span>
                  <span className="r"><b className="num">{count(c.usage.count)}</b>{c.usage.costPaise > 0 && <small>{price(c.usage.costPaise / 100)}</small>}</span>
                  <span className="fx r" style={{ gap: 6, justifyContent: 'flex-end' }}>
                    {write && <>
                      <button className={`btn sm ${next.pri ? 'pri' : ''}`} disabled={busy && !edits} onClick={next.run}>{next.text}</button>
                      <ConnectionMenu open={menu === c.id} onOpenChange={(o) => setMenu(o ? c.id : '')} label={c.name}>
                        {!tests && <button role="menuitem" onClick={() => { setMenu(''); onTest(c); }}><Icon name="play" />{tr('console.integrations_page.test')}</button>}
                        {c.state === 'live' && <button role="menuitem" disabled={busy} onClick={() => { setMenu(''); onAct(c, 'pause'); }}><Icon name="pause" />{tr('console.integrations_page.pause')}</button>}
                        {!edits && <button role="menuitem" onClick={() => { setMenu(''); onEdit(c); }}><Icon name="edit" />{tr('console.integrations_page.change')}</button>}
                        <button role="menuitem" className="dng" onClick={() => { setMenu(''); onDelete(c); }}><Icon name="trash" />{tr('console.integrations_page.delete')}</button>
                      </ConnectionMenu>
                    </>}
                  </span>
                </div>
              </Fragment>
            );
          })}
          {hidden.length > 0 && (
            <div className="trow" style={{ minHeight: 52, borderRadius: '0 0 24px 24px' }}>
              <span className="note-c" style={{ gridColumn: '1/5' }}>{tr('console.integrations_hb.and_n_more', { n: hidden.length, what: [...new Set(hidden.map((c) => CAPABILITY_LABELS[capOf(c)].toLowerCase()))].join(', ') })}</span>
              <span className="r"><a href="#all" onClick={(e) => { e.preventDefault(); setAll(true); }} style={{ color: 'var(--brand-ink)', font: '600 13px/18px var(--fb)' }}>{tr('console.integrations_hb.show_all_n', { n: found.length })}</a></span>
            </div>
          )}
        </div></div>
      )}
    </section>
  );
}

/** A small round "more" button for a row, opening the row's other actions. */
function ConnectionMenu({ open, onOpenChange, label, children }: { open: boolean; onOpenChange: (o: boolean) => void; label: string; children: React.ReactNode }) {
  const btn = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={btn} type="button" className="ib sm" aria-haspopup="menu" aria-expanded={open} aria-label={tr('console.integrations_page.more_for', { name: label })} data-tip={tr('console.integrations_page.more')} onClick={() => onOpenChange(!open)}>
        <Icon name="more" />
      </button>
      <Menu open={open} anchor={btn} onClose={() => onOpenChange(false)} label={label}>{children}</Menu>
    </>
  );
}

