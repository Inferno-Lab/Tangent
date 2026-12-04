import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HttpError, type CellRow } from '@tangent/api-client';
import { DEPLOY_TARGET_LABELS, type SchoolRow } from '@tangent/contracts';
import { Dialog, Field, NumberField, SelectField, useShake, Icon, EmptyState, EmptyNote, t as tr, tintFor } from '@tangent/web-ui';
import { Page, useToast } from '../../app/Page';
import { useApp } from '../../app/context';
import { url } from '../../app/base';
import { statusOf } from '../../app/format';

const TARGET: Record<string, string> = DEPLOY_TARGET_LABELS;
/** The old chip tones as the board's tags. */
const TONE: Record<string, string> = { g: 'ok', a: 'warn', c: 'bad', v: 'info', n: '' };
/** Schools a cell's card lists before "All N schools". */
const SHOWN = 6;
const pct = (c: CellRow) => (c.maxSchools ? Math.min(100, Math.round((c.schools / c.maxSchools) * 100)) : 0);
const initials = (name: string) => name.split(/\s+/).filter((w) => /^\p{L}/u.test(w)).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const fields = (e: unknown): Record<string, string> => (e instanceof HttpError && Object.keys(e.fields).length ? e.fields : { _: (e as Error).message });

export function CellsPage() {
  const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const [dlg, setDlg] = useState<{ kind: 'add' } | { kind: 'manage'; cell: CellRow } | { kind: 'move'; school: SchoolRow } | null>(null);
  const cells = useQuery({ queryKey: ['cells'], queryFn: app.api.cells });
  const schools = useQuery({ queryKey: ['schools'], queryFn: () => app.api.schools() });
  const list = cells.data ?? [];
  const canCells = app.can('policy.write');
  const canMove = app.can('schools.write');
  const [all, setAll] = useState<string[]>([]);
  const actions = useQuery({ queryKey: ['actions'], queryFn: app.api.actions.list, retry: false });
  const moving = (actions.data ?? []).filter((a) => a.action === 'school.move' && !a.dryRun && (a.status === 'pending_approval' || a.status === 'running'));
  const places = list.reduce((n, c) => n + c.maxSchools, 0);
  const placed = list.reduce((n, c) => n + c.schools, 0);
  const open = list.filter((c) => c.accepting);
  const room = open.reduce((n, c) => n + Math.max(0, c.maxSchools - c.schools), 0);
  const refresh = () => void qc.invalidateQueries({ predicate: (q) => ['cells', 'schools', 'fleet', 'actions'].includes(String(q.queryKey[0])) });
  return (
    <Page title={tr('console.cells_page.cells')} sub={tr('console.cells_page.where_schools_run_each_cell')} toast={toast} loading={cells.isLoading}
      error={cells.isError ? { message: (cells.error as Error).message, retry: () => void cells.refetch() } : null}
      actions={canCells ? <button className="btn pri" onClick={() => setDlg({ kind: 'add' })}><Icon name="plus" />{tr('console.cells_page.add_a_cell')}</button> : undefined}
      overlays={<>
        {dlg?.kind === 'add' && <AddCell onClose={() => setDlg(null)} onDone={(m) => { setDlg(null); refresh(); say(m); }} />}
        {dlg?.kind === 'manage' && <ManageCell cell={dlg.cell} onClose={() => setDlg(null)} onDone={(m) => { setDlg(null); refresh(); say(m); }} />}
        {dlg?.kind === 'move' && <MoveSchool school={dlg.school} cells={list} onClose={() => setDlg(null)} onDone={(m) => { setDlg(null); refresh(); say(m); }} />}
      </>}>
      {list.length === 0 ? (
        <div>
          <EmptyState scene="cells" onAction={canCells ? () => setDlg({ kind: 'add' }) : undefined} />
        </div>
      ) : (
        <div className="hb" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <section className="card deep" style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: 40, padding: 28 }}>
            <div className="vc" style={{ gap: 10, flex: '1 1 300px', minWidth: 0 }}>
              <span className="lbl">{tr('console.cells_page.room_for_new_schools')}</span>
              <div className="fig" style={{ fontSize: 56, lineHeight: '60px' }}>{tr('console.cells_page.n_places', { n: room })}</div>
              <span className="note">{tr('console.cells_page.in_the_open_cells', { n: open.length })} · <b style={{ color: 'var(--on-deep)' }}>{tr('console.cells_page.n_of_m_used', { n: placed, m: places })}</b></span>
            </div>
            <div className="vc" style={{ gap: 14, justifyContent: 'center', flex: '1.4 1 380px', minWidth: 0 }}>
              {list.map((c) => (
                <div key={c.key} className="mrow" style={{ '--mc': 'minmax(0,150px) minmax(60px,1fr) auto', borderColor: 'var(--deep3)' } as React.CSSProperties}>
                  <span style={{ color: 'var(--on-deep)', minWidth: 0 }}><b style={{ overflowWrap: 'anywhere' }}>{c.key}</b><small style={{ color: 'var(--on-deep2)' }}>{c.region}</small></span>
                  <span className="bar" style={{ height: 10, background: 'var(--deep3)' }}><i style={{ width: `${pct(c)}%`, background: !c.accepting ? 'var(--on-deep2)' : pct(c) > 80 ? 'var(--warn-d)' : 'var(--bright)' }}></i></span>
                  <span className="r num" style={{ color: 'var(--on-deep)' }}>{tr('console.cells_page.n_of_m', { n: c.schools, m: c.maxSchools })}</span>
                </div>
              ))}
            </div>
          </section>

          {moving.length > 0 && (
            <section className="card" style={{ gap: 12 }}>
              <div className="ch" style={{ flexWrap: 'wrap' }}><span className="ht info" aria-hidden="true"><Icon name="route" /></span><h2>{tr('console.cells_page.moving_now')}</h2><small>{tr('console.cells_page.moving_note')}</small></div>
              <div className="rows" style={{ margin: 0 }}>
                {moving.map((a) => {
                  const tint = tintFor(a.schoolName ?? '');
                  return (
                    <div key={a.id} className="row" style={{ flexWrap: 'wrap' }}>
                      <span className="av" style={{ background: tint.bg, color: tint.fg }} aria-hidden="true">{initials(a.schoolName ?? '')}</span>
                      <span className="grow" style={{ flex: '1 1 260px' }}><b>{a.schoolName}</b><small>{a.status === 'pending_approval' ? tr('console.cells_page.move_waiting', { asked: a.asked }) : a.asked}</small></span>
                      <span className={`tag ${a.status === 'pending_approval' ? 'warn' : 'info'}`}>{a.status === 'pending_approval' ? tr('console.cells_page.waiting_for_approval') : tr('console.format.moving')}</span>
                      {a.status === 'pending_approval' && <a className="btn sm" href={url('/approvals')} onClick={(e) => { e.preventDefault(); app.go('/approvals'); }}>{tr('console.cells_page.open_in_approvals')}</a>}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section className="ccs" style={{ '--cn': Math.min(3, list.length) } as React.CSSProperties} data-even="">
            {list.map((c) => {
              const here = (schools.data ?? []).filter((s) => s.cell === c.key);
              const shown = all.includes(c.key) ? here : here.slice(0, SHOWN);
              const full = pct(c);
              return (
                <div key={c.key} className="cc" role="group" aria-label={c.key}>
                  <div className="fx" style={{ gap: 10 }}>
                    <span className="ht" aria-hidden="true"><Icon name="cells" /></span>
                    <span className="grow"><b style={{ font: '700 17px/22px var(--fd)', overflowWrap: 'anywhere' }}>{c.key}</b><small className="t2" style={{ display: 'block', fontSize: 13 }}>{[...new Set([TARGET[c.target] ?? c.target, c.region].map((x) => x.trim()).filter(Boolean).map((x) => x.charAt(0).toUpperCase() + x.slice(1)))].join(' · ')}</small></span>
                    {canCells && <button className="btn sm" onClick={() => setDlg({ kind: 'manage', cell: c })}>{tr('console.cells_page.manage')}</button>}
                  </div>
                  <div className="vc" style={{ gap: 8 }}>
                    <div className="fx" style={{ gap: 8, fontSize: 14, flexWrap: 'wrap' }}><b className="num">{c.schools}</b><span className="t2">{tr('console.cells_page.of_n_schools', { n: c.maxSchools })}</span><span className="sp"></span>
                      {!c.accepting ? <span className="tag xs">{tr('console.cells_page.closed_to_new_schools')}</span> : full > 80 ? <span className="tag xs warn">{tr('console.cells_page.nearly_full')}</span> : <span className="tag xs ok">{tr('console.cells_page.open')}</span>}</div>
                    <div className="bar"><i style={{ width: `${full}%`, ...(!c.accepting ? { background: 'var(--t3)' } : full > 80 ? { background: 'var(--warn)' } : {}) }}></i></div>
                  </div>
                  <div className="lbl" style={{ marginTop: 4 }}>{tr('console.cells_page.schools_here')}</div>
                  {here.length === 0 ? <EmptyNote icon="cells" title={tr('console.cells_page.no_schools_here_yet')} body={tr('console.cells_page.schools_placed_in_this_cell')} /> : (
                    <div className={`vc ${shown.length > 25 ? 'lscroll' : ''}`} data-even-scroll="">
                      {shown.map((s) => {
                        const st = statusOf(s);
                        const tint = tintFor(s.name);
                        return (
                          <div key={s.id} className="sr">
                            <span className="av sm" style={{ background: tint.bg, color: tint.fg }} aria-hidden="true">{initials(s.name)}</span>
                            <span style={{ minWidth: 0 }}><a href={url(`/schools/${s.id}`)} onClick={(e) => { e.preventDefault(); app.go(`/schools/${s.id}`); }} style={{ color: 'inherit', overflowWrap: 'anywhere' }}><b>{s.name}</b></a><small>{tr('console.cells_page.n_students', { n: s.students })}</small></span>
                            <span className="fx" style={{ gap: 6 }}><span className={`tag xs ${TONE[st.tone] ?? ''}`}>{st.text}</span>{canMove && list.length > 1 && s.status === 'live' && <button className="btn sm" onClick={() => setDlg({ kind: 'move', school: s })}>{tr('console.cells_page.move')}</button>}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {here.length > SHOWN && !all.includes(c.key) && <a href={`#${c.key}`} onClick={(e) => { e.preventDefault(); setAll([...all, c.key]); }} style={{ color: 'var(--brand-ink)', font: '600 13px/18px var(--fb)', marginTop: 'auto' }}>{tr('console.cells_page.all_n_schools', { n: here.length })}</a>}
                  {!c.accepting && here.length > 0 && <p className="note-c" style={{ marginTop: 'auto' }}>{tr('console.cells_page.closed_note')}</p>}
                </div>
              );
            })}
          </section>
        </div>
      )}
    </Page>
  );
}

function AddCell({ onClose, onDone }: { onClose: () => void; onDone: (m: string) => void }) {
  const app = useApp();
  // Only the places this deployment can run a cell on, as the server says.
  const targets = useQuery({ queryKey: ['cell-targets'], queryFn: app.api.cellTargets, staleTime: Infinity });
  const [f, setF] = useState({ key: '', target: '', region: '', maxSchools: '25', connectionId: '' });
  const target = f.target || targets.data?.[0]?.key || '';
  const view = useQuery({ queryKey: ['integrations'], queryFn: app.api.integrations.view });
  const dbs = (view.data?.connections ?? []).filter((c) => (c.provider === 'postgres-server' || c.provider === 'neon') && c.state !== 'draft');
  const [err, setErr] = useState<Record<string, string>>({});
  const shake = useShake();
  const set = (k: keyof typeof f) => (v: string) => { setF((x) => ({ ...x, [k]: v })); setErr((e) => ({ ...e, [k]: '', _: '' })); };
  const make = useMutation({ mutationFn: () => app.api.createCell({ key: f.key.trim().toLowerCase(), target: target as 'local', region: f.region.trim(), maxSchools: Number(f.maxSchools), connectionId: f.connectionId || null }), onSuccess: (r) => onDone(tr('console.cells_page.cell_added', { key: r.key, note: r.note })), onError: (e) => { setErr(fields(e)); shake.hit(); } });
  const go = () => {
    const p: Record<string, string> = {};
    if (!/^[a-z][a-z0-9-]{1,22}[a-z0-9]$/.test(f.key.trim().toLowerCase())) p.key = tr('console.cells_page.use_3_to_24_letters');
    if (f.region.trim().length < 2) p.region = tr('console.cells_page.name_the_place_like_frankfurt');
    if (!(Number(f.maxSchools) >= 1)) p.maxSchools = tr('console.cells_page.at_least_1');
    if (target === 'aws-cell' && !f.connectionId) p.connectionId = tr('console.cells_page.a_cloud_cell_needs_the');
    setErr(p);
    if (Object.keys(p).length) shake.hit(); else make.mutate();
  };
  return (
    <Dialog title={tr('console.cells_page.add_a_cell')} onClose={onClose} width={500} shake={shake.cls}>
      <div className="stack">
        <Field label={tr('console.cells_page.name')} value={f.key} onChange={set('key')} error={err.key} placeholder="eu-west-2" />
        <SelectField label={tr('console.cells_page.runs_on')} value={target} onChange={set('target')} options={(targets.data ?? []).map((t) => ({ value: t.key, label: t.label }))} />
        {targets.data?.find((t) => t.key === target) && <div className="help">{targets.data.find((t) => t.key === target)!.note}</div>}
        <div className="two"><Field label={tr('console.cells_page.region')} value={f.region} onChange={set('region')} error={err.region} placeholder={tr('console.cells_page.frankfurt')} /><NumberField label={tr('console.cells_page.most_schools')} min={1} value={f.maxSchools} onChange={set('maxSchools')} error={err.maxSchools} /></div>
        <SelectField label={target === 'aws-cell' ? tr('console.cells_page.where_its_schools_databases_are') : tr('console.cells_page.where_its_schools_databases_are_2')} value={f.connectionId} onChange={set('connectionId')} error={err.connectionId}
          options={[{ value: '', label: target === 'aws-cell' ? tr('console.cells_page.choose_a_school_databases_connection') : tr('console.cells_page.the_registry_s_own_server') }, ...dbs.map((c) => ({ value: c.id, label: c.name }))]} />
        {!dbs.length && <EmptyNote icon="cells" title={tr('console.cells_page.no_database_servers_yet')} body={tr('console.cells_page.add_a_postgresql_server_or')} />}
        {err._ && <div className="emsg" role="alert">{err._}</div>}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
        <button className="btn" onClick={onClose}>{tr('console.cells_page.cancel')}</button>
        <button className="btn pri" disabled={make.isPending} onClick={go}>{make.isPending ? tr('console.cells_page.adding') : tr('console.cells_page.add_cell')}</button>
      </div>
    </Dialog>
  );
}

function ManageCell({ cell, onClose, onDone }: { cell: CellRow; onClose: () => void; onDone: (m: string) => void }) {
  const app = useApp();
  const [region, setRegion] = useState(cell.region);
  const [max, setMax] = useState(String(cell.maxSchools));
  const [accepting, setAccepting] = useState(cell.accepting);
  const [err, setErr] = useState<Record<string, string>>({});
  const shake = useShake();
  const save = useMutation({ mutationFn: () => app.api.patchCell(cell.key, { region: region.trim(), maxSchools: Number(max), accepting }), onSuccess: () => onDone(tr('console.cells_page.cell_was_updated', { key: cell.key })), onError: (e) => { setErr(fields(e)); shake.hit(); } });
  const [sure, setSure] = useState(false);
  const remove = useMutation({ mutationFn: () => app.api.removeCell(cell.key), onSuccess: () => onDone(tr('console.cells_page.cell_was_removed', { key: cell.key })), onError: (e) => { setErr(fields(e)); shake.hit(); } });
  return (
    <Dialog title={tr('console.cells_page.cell', { key: cell.key })} tag={{ text: TARGET[cell.target] ?? cell.target, tone: 'v' }} onClose={onClose} width={480} shake={shake.cls}>
      <div className="stack">
        <div className="two"><Field placeholder={tr('console.cells_page.region_example')} label={tr('console.cells_page.region')} value={region} onChange={setRegion} error={err.region} /><NumberField label={tr('console.cells_page.most_schools')} min={Math.max(1, cell.schools)} value={max} onChange={(v) => { setMax(v); setErr({}); }} error={err.maxSchools} hint={tr('console.cells_page.run_here_now', { schools: cell.schools })} /></div>
        <div className="tgl" style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div style={{ flex: 1 }}><b style={{ font: '700 14px var(--fb)' }}>{tr('console.cells_page.accept_new_schools')}</b><div className="help">{tr('console.cells_page.turn_this_off_to_drain')}</div></div>
          <button className={`sw ${accepting ? 'on' : ''}`} role="switch" aria-checked={accepting} aria-label={tr('console.cells_page.accept_new_schools')} onClick={() => setAccepting(!accepting)}></button>
        </div>
        {err._ && <div className="emsg" role="alert">{err._}</div>}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
        {cell.schools === 0 ? (sure
          ? <span className="tgrow"><button className="btn sm dngf" disabled={remove.isPending} onClick={() => remove.mutate()}>{tr('console.cells_page.yes_remove_it')}</button><button className="btn sm" onClick={() => setSure(false)}>{tr('console.cells_page.keep')}</button></span>
          : <button className="btn dng" onClick={() => setSure(true)}>{tr('console.cells_page.remove_this_cell')}</button>) : <span className="help" style={{ margin: 0 }}>{tr('console.cells_page.an_empty_cell_can_be')}</span>}
        <span className="tgrow">
          <button className="btn" onClick={onClose}>{tr('console.cells_page.cancel')}</button>
          <button className="btn pri" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? tr('console.cells_page.saving') : tr('console.cells_page.save')}</button>
        </span>
      </div>
    </Dialog>
  );
}

function MoveSchool({ school, cells, onClose, onDone }: { school: SchoolRow; cells: CellRow[]; onClose: () => void; onDone: (m: string) => void }) {
  const app = useApp();
  const here = cells.find((c) => c.key === school.cell);
  const options = cells.filter((c) => c.key !== school.cell);
  const usable = (c: CellRow) => c.accepting && c.schools < c.maxSchools && c.target === here?.target;
  const [to, setTo] = useState(options.find(usable)?.key ?? options[0]?.key ?? '');
  const [err, setErr] = useState('');
  const move = useMutation({
    mutationFn: (dry: boolean) => app.api.actions.request({ action: 'school.move', schoolId: school.id, params: { cell: to }, dryRun: dry }),
    onSuccess: (r) => (r.status === 'failed' ? setErr(r.summary) : onDone(r.status === 'pending_approval' ? tr('console.cells_page.sent_for_approval_a_second') : r.summary)),
    onError: (e) => setErr((e as Error).message),
  });
  const target = cells.find((c) => c.key === to);
  const why = target && !usable(target) ? (!target.accepting ? tr('console.cells_page.that_cell_is_closed_to') : target.schools >= target.maxSchools ? tr('console.cells_page.that_cell_is_full') : tr('console.cells_page.that_cell_runs_on_a')) : '';
  return (
    <Dialog title={tr('console.cells_page.move_2', { name: school.name })} tag={{ text: tr('console.cells_page.from', { cell: school.cell }), tone: 'v' }} onClose={onClose} width={500}>
      <div className="stack">
        <SelectField label={tr('console.cells_page.move_to')} value={to} onChange={(v) => { setTo(v); setErr(''); }} options={options.map((c) => ({ value: c.key, label: tr('console.cells_page.of_schools', { key: c.key, schools: c.schools, maxSchools: c.maxSchools, p3: usable(c) ? '' : tr('console.cells_page.not_available') }) }))} />
        {why && <div className="emsg" role="alert">{why}</div>}
        <div className="help">{tr('console.cells_page.on_the_test_track_every')}</div>
        {err && <div className="emsg" role="alert">{err}</div>}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
        <button className="btn" onClick={onClose}>{tr('console.cells_page.cancel')}</button>
        <button className="btn" disabled={!to || move.isPending} onClick={() => move.mutate(true)}>{tr('console.cells_page.rehearse')}</button>
        <button className="btn pri" disabled={!to || !!why || move.isPending} onClick={() => move.mutate(false)}>{move.isPending ? tr('console.cells_page.asking') : tr('console.cells_page.move_school')}</button>
      </div>
    </Dialog>
  );
}
