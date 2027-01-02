import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HttpError } from '@tangent/api-client';
import { DEFAULT_SCHOOL_TYPE, KEYS_TO_THE_SCHOOL, PERMISSION_CATALOG, STEP_LABELS, type BlueprintRow, type RoleTemplate, DEPLOY_TARGET_LABELS } from '@tangent/contracts';
import { AreaField, Checkbox, Dialog, ErrorLine, NotYet, Field, SelectField, Switch, useShake, Icon, EmptyState, EmptyNote, t as tr, useUnsaved, FormError, problem } from '@tangent/web-ui';
import { Card, Page, useToast } from '../../app/Page';
import { useApp } from '../../app/context';
import { ago } from '../../app/format';
import { ApplyDialog } from '../school/ConfigTab';
import { SchoolTypes, useSchoolTypes } from './SchoolTypes';

const REQUIRED = ['database', 'migrate-seed', 'admin'];
const TARGET: Record<string, string> = DEPLOY_TARGET_LABELS;

/**
 * The recipe a new school is set up with, per place it can run: which set-up steps run, saved as versions and switched on as a
 * second step; what a new school of each kind starts with, and its roles. Rules for risky changes are under Console settings, how a release
 * rolls out under Releases.
 */
export function BlueprintsPage() { const app = useApp();
  const qc = useQueryClient();
  const { toast, say } = useToast();
  const bps = useQuery({ queryKey: ['blueprints'], queryFn: app.api.blueprints.list });
  const [open, setOpen] = useState('');
  const [draft, setDraft] = useState<Record<string, BlueprintRow['steps']>>({});
  const [adding, setAdding] = useState(false);
  const [type, setType] = useState(DEFAULT_SCHOOL_TYPE);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['blueprints'] });
  const save = useMutation({ mutationFn: (bp: BlueprintRow) => app.api.blueprints.save({ key: bp.key, name: bp.name, target: bp.target, plan: bp.plan, steps: draft[bp.id] ?? bp.steps }),
    onSuccess: (r) => { refresh(); setDraft({}); say(tr('console.blueprints_page.saved_as_version_switch_it', { version: r.version })); },
    onError: (e) => say(e instanceof HttpError ? e.message : (e as Error).message, 'bad') });
  const activate = useMutation({ mutationFn: (bp: BlueprintRow) => app.api.blueprints.activate(bp.id),
    onSuccess: (_, bp) => { refresh(); say(tr('console.blueprints_page.version_of_is_on_new', { version: bp.version, name: bp.name })); },
    onError: (e) => say((e as Error).message, 'bad') });
  const canBp = app.can('blueprints.write');
  const all = bps.data ?? [];
  const keys = [...new Set(all.map((b) => b.key))];
  return (
    <Page title={tr('console.blueprints_page.blueprints')} sub={tr('console.blueprints_page.how_a_new_school_is')} toast={toast} loading={bps.isLoading} error={bps.isError && !bps.data ? { message: (bps.error as Error).message, retry: () => void bps.refetch() } : null}
      actions={canBp ? <button className="btn pri" onClick={() => setAdding(true)}><Icon name="plus" />{tr('console.blueprints_page.new_blueprint')}</button> : undefined}
      overlays={adding && <NewBlueprint from={all.filter((b) => b.active)} onClose={() => setAdding(false)} onDone={(m) => { setAdding(false); refresh(); say(m); }} />}>
      <section className="grid">
        <div className="s12 flow" style={{ '--min': '320px', gap: 16, minWidth: 0 } as React.CSSProperties}>
          {keys.length === 0 && <EmptyState scene="blueprints" onAction={canBp ? () => setAdding(true) : undefined} />}
          {keys.map((k) => { const versions = all.filter((b) => b.key === k).sort((x, y) => y.version - x.version);
            const on = versions.find((b) => b.active);
            const newest = versions[0]!;
            const bp = on ?? newest;
            const waiting = newest !== on ? newest : null;
            const steps = draft[bp.id] ?? bp.steps;
            const isOpen = open === bp.id;
            return (
              <Card key={k} title={bp.name} chip={<span className={`chip ${on ? 'v' : 'a'}`}>{TARGET[bp.target] ?? bp.target} · {on ? tr('console.blueprints_page.v_on', { version: on.version }) : tr('console.blueprints_page.not_on')}</span>}>
                <div className="help">{bp.plan ? tr('console.blueprints_page.only_for_the_plan', { plan: bp.plan }) : ''}{tr('console.blueprints_page.by')}{' '}{bp.createdBy} · {ago(bp.createdAt)}. {tr('console.blueprints_page.n_of_steps_on', { on: steps.filter((s) => s.enabled).length, n: steps.length })}</div>
                {waiting && (
                  <div className="kv" style={{ marginTop: 8 }}>
                    <span>{tr('console.blueprints_page.version')}{' '}{waiting.version} {tr('console.blueprints_page.saved')}{' '}{ago(waiting.createdAt)} {tr('console.blueprints_page.by_2')}{' '}{waiting.createdBy}{tr('console.blueprints_page.not_on_yet')}</span>
                    {canBp && <b><button className="btn sm pri" disabled={activate.isPending} onClick={() => activate.mutate(waiting)}>{tr('console.blueprints_page.switch_it_on')}</button></b>}
                  </div>
                )}
                <button className="btn sm" style={{ marginTop: 10 }} onClick={() => setOpen(isOpen ? '' : bp.id)} aria-expanded={isOpen}>{isOpen ? tr('console.blueprints_page.hide_steps') : tr('console.blueprints_page.show_steps')}</button>
                {isOpen && (
                  <div style={{ marginTop: 10 }}>
                    {steps.map((s, i) => { const must = REQUIRED.includes(s.key);
                      return (
                        <div key={s.key} style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '12px 0', borderTop: '1px solid var(--line)' }}>
                          <span className="av" style={{ width: 28, height: 28, fontSize: 12, background: 'var(--s2)', color: 'var(--ink3)', boxShadow: 'none' }}>{i + 1}</span>
                          <span style={{ flex: 1, minWidth: 0 }}><b style={{ font: '700 14px var(--fb)', display: 'block' }}>{STEP_LABELS[s.key]}</b><small style={{ color: 'var(--ink3)', font: '400 12px var(--fb)' }}>{must ? tr('console.blueprints_page.always_runs') : s.optional ? tr('console.blueprints_page.optional_can_be_skipped_if') : tr('console.blueprints_page.runs_unless_switched_off')}</small></span>
                          <Switch on={s.enabled} label={STEP_LABELS[s.key]} disabled={must || !canBp} onChange={(enabled) => setDraft({ ...draft, [bp.id]: steps.map((x) => (x.key === s.key ? { ...x, enabled } : x)) })} />
                        </div>
                      );
                    })}
                    {canBp && draft[bp.id] && JSON.stringify(draft[bp.id]) !== JSON.stringify(bp.steps) && <div className="tgrow" style={{ marginTop: 12 }}><button className="btn pri" disabled={save.isPending} onClick={() => save.mutate(bp)}>{tr('console.blueprints_page.save_as_a_new_version')}</button><button className="btn" onClick={() => setDraft({})}>{tr('console.blueprints_page.discard')}</button></div>}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
        <SchoolTypes sel={type} onSel={setType} say={say} />
        <StartingRoles key={type} type={type} say={say} />
        <SetupTemplates say={say} />
      </section>
    </Page>
  );
}

/** Saved setups (a school's settings and roles, never who it is), applied to many schools at once. Saved from a school's Configuration. */
function SetupTemplates({ say }: { say: (m: string, tone?: 'ok' | 'bad') => void }) { const app = useApp();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['config-templates'], queryFn: app.api.config.templates });
  const [applying, setApplying] = useState(false);
  const rows = list.data ?? [];
  return (
    <Card title={tr('console.blueprints_page.setup_templates')} chip={list.data && <span className="chip">{rows.length}</span>} span="s12">
      <div className="help" style={{ marginTop: 0 }}>{tr('console.blueprints_page.saved_from_a_school_s')}</div>
      {!list.data ? <NotYet q={list} /> : !rows.length && <EmptyNote icon="blueprints" title={tr('console.blueprints_page.no_blueprints_yet')} body={tr('console.blueprints_page.save_one_from_a_school')} />}
      {rows.map((t) => <div key={t.id} className="kv">{t.name}<b>{t.keys} {tr('console.blueprints_page.settings')}{' '}{t.roles} {tr('console.blueprints_page.roles')}{' '}{ago(t.createdAt)}</b></div>)}
      {app.can('schools.configure') && rows.length > 0 && <button className="btn pri" style={{ marginTop: 12 }} onClick={() => setApplying(true)}>{tr('console.blueprints_page.apply_to_schools')}</button>}
      {applying && <ApplyDialog onClose={() => setApplying(false)} onDone={(n) => { setApplying(false); void qc.invalidateQueries({ queryKey: ['config'] }); say(tr('console.blueprints_page.applied_to', { n })); }} />}
    </Card>
  );
}

/** The roles every new school of one kind starts with (decision D6). Built-in ones can be renamed and changed, not removed; more can be added. */
function StartingRoles({ type, say }: { type: string; say: (m: string, tone?: 'ok' | 'bad') => void }) { const app = useApp();
  const qc = useQueryClient();
  const types = useSchoolTypes();
  const saved = types.data?.find((t) => t.key === type);
  const q = useQuery({ queryKey: ['role-templates', type], queryFn: () => app.api.roleTemplates.get(type), enabled: !!saved });
  const [list, setList] = useState<RoleTemplate[] | null>(null);
  const [sel, setSel] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => { if (q.data) { setList(q.data); setSel((s) => s || q.data[0]?.key || ''); } }, [q.data]);
  const groups = useMemo(() => [...new Set(PERMISSION_CATALOG.map((p) => p.area))].map((a) => ({ area: a, items: PERMISSION_CATALOG.filter((p) => p.area === a) })), []);
  const save = useMutation({ mutationFn: () => app.api.roleTemplates.set(type, list!),
    onSuccess: (r) => { qc.setQueryData(['role-templates', type], r); setList(r); say(tr('console.blueprints_page.starting_roles_saved_schools_set')); },
    onError: (e) => setErr(e instanceof HttpError ? e.message : (e as Error).message) });
  const can = app.can('blueprints.write');
  useUnsaved(!!list && JSON.stringify(list) !== JSON.stringify(q.data));
  // A type just copied has its own roles once it is saved.
  if (types.data && !saved) return null;
  if (!list) return <div className="s12"><NotYet q={types.data ? q : types} kind="form" rows={4} /></div>;
  const cur = list.find((r) => r.key === sel);
  const put = (r: RoleTemplate) => { setList(list.map((x) => (x.key === r.key ? r : x))); setErr(''); };
  const dirty = JSON.stringify(list) !== JSON.stringify(q.data);
  // Only the principal's role stays: a school is set up with it, and it keeps the keys to the school.
  const builtIn = (k: string) => k === 'principal';
  const add = () => { let n = 1; while (list.some((r) => r.key === `role_${n}`)) n++; const r = { key: `role_${n}`, name: tr('console.blueprints_page.new_role'), description: '', permissions: ['web.use' as const] }; setList([...list, r]); setSel(r.key); };
  return (
    <Card title={tr('console.blueprints_page.starting_roles_of', { type: saved?.name ?? '' })} chip={<span className="chip">{list.length}</span>} span="s12">
      <div className="help" style={{ marginTop: 0 }}>{tr('console.blueprints_page.every_new_school_starts_with')}</div>
      <div className="tgrow" style={{ marginTop: 12 }}>
        {list.map((r) => <button key={r.key} type="button" className={`chip ${r.key === sel ? 'v' : ''}`} aria-pressed={r.key === sel} onClick={() => setSel(r.key)} style={{ cursor: 'pointer' }}>{r.name}</button>)}
        {can && <button type="button" className="chip" onClick={add} style={{ cursor: 'pointer' }}>{tr('console.blueprints_page.add_a_role')}</button>}
      </div>
      {cur && (
        <div style={{ marginTop: 12 }}>
          <div className="two">
            <Field placeholder={tr('console.blueprints_page.role_name_example')} label={tr('console.blueprints_page.role_name')} value={cur.name} onChange={(v) => put({ ...cur, name: v })} disabled={!can} maxLength={40} />
            <AreaField rows={2} placeholder={tr('console.blueprints_page.what_it_is_for_example')} label={tr('console.blueprints_page.what_it_is_for')} value={cur.description} onChange={(v) => put({ ...cur, description: v })} disabled={!can} maxLength={160} />
          </div>
          {cur.key === 'principal' && <div className="help">{tr('console.blueprints_page.the_principal_always_has_everything')}</div>}
          {(
            <div className="rolh2" style={{ marginTop: 12 }}>
              {groups.map((g) => (
                <fieldset key={g.area} style={{ border: 0, padding: 0, margin: '0 0 10px' }}>
                  <legend className="lbl" style={{ marginBottom: 6 }}>{g.area}</legend>
                  {g.items.map((p) => (
                    <label key={p.key} className="hwc" style={{ display: 'flex', whiteSpace: 'normal', alignItems: 'flex-start', padding: '4px 0' }}>
                      <Checkbox checked={cur.permissions.includes(p.key) || (cur.key === 'principal' && (KEYS_TO_THE_SCHOOL as readonly string[]).includes(p.key))} disabled={!can || (cur.key === 'principal' && (KEYS_TO_THE_SCHOOL as readonly string[]).includes(p.key))} onChange={(c) => put({ ...cur, permissions: c ? [...cur.permissions, p.key] : cur.permissions.filter((x) => x !== p.key) })} />
                      <span>{p.label}{p.sensitive && <span className="chip a" style={{ marginInlineStart: 6, height: 20, padding: '0 8px' }}>{tr('console.blueprints_page.careful')}</span>}</span>
                    </label>
                  ))}
                </fieldset>
              ))}
            </div>
          )}
          {can && !builtIn(cur.key) && <button className="btn sm dng" onClick={() => { setList(list.filter((x) => x.key !== cur.key)); setSel(list[0]?.key ?? ''); }}>{tr('console.blueprints_page.remove_this_role')}</button>}
        </div>
      )}
      {err && <ErrorLine>{err}</ErrorLine>}
      {can && <div className="tgrow" style={{ marginTop: 12 }}><button className="btn pri" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>{tr('console.blueprints_page.save_starting_roles')}</button><button className="btn" disabled={!dirty} onClick={() => setList(q.data!)}>{tr('console.blueprints_page.discard')}</button></div>}
    </Card>
  );
}

function NewBlueprint({ from, onClose, onDone }: { from: BlueprintRow[]; onClose: () => void; onDone: (m: string) => void }) { const app = useApp();
  const [f, setF] = useState({ name: '', key: '', target: from[0]?.target ?? 'free-test', plan: '' });
  const [err, setErr] = useState<Record<string, string>>({});
  const shake = useShake();
  const plans = useQuery({ queryKey: ['plans'], queryFn: app.api.plans });
  const set = (k: keyof typeof f) => (v: string) => { setF((x) => ({ ...x, [k]: v })); setErr((e) => ({ ...e, [k]: '', _: '' })); };
  const make = useMutation({ mutationFn: () => { const base = from.find((b) => b.target === f.target)?.steps ?? from[0]!.steps;
      return app.api.blueprints.save({ key: f.key.trim(), name: f.name.trim(), target: f.target as 'local', plan: f.plan || null, steps: base });
    },
    onSuccess: (r) => onDone(tr('console.blueprints_page.is_saved_check_its_steps', { name: r.name, p1: TARGET[r.target] ?? r.target, p2: r.plan ? tr('console.blueprints_page.with_the_plan', { plan: r.plan }) : '' })),
    onError: (e) => { setErr(problem(e)); shake.hit(); } });
  const go = () => { const p: Record<string, string> = {};
    if (f.name.trim().length < 3) p.name = tr('console.blueprints_page.give_it_a_name');
    if (!/^[a-z][a-z0-9-]{2,40}$/.test(f.key.trim())) p.key = tr('console.blueprints_page.use_3_to_41_lowercase');
    if (from.some((b) => b.key === f.key.trim())) p.key = tr('console.blueprints_page.a_blueprint_with_that_key');
    setErr(p);
    if (Object.keys(p).length) shake.hit(); else make.mutate();
  };
  return (
    <Dialog title={tr('console.blueprints_page.new_blueprint')} onClose={onClose} width={500} shake={shake.cls}>
      <div className="stack">
        <div className="help">{tr('console.blueprints_page.it_starts_as_a_copy')}</div>
        <Field label={tr('console.blueprints_page.name')} value={f.name} onChange={set('name')} error={err.name} placeholder={tr('console.blueprints_page.small_schools_free_test')} />
        <Field label={tr('console.blueprints_page.key')} value={f.key} onChange={set('key')} error={err.key} placeholder="small-schools" />
        <div className="two">
          <SelectField label={tr('console.blueprints_page.place')} value={f.target} onChange={set('target')} options={Object.entries(TARGET).map(([value, label]) => ({ value, label }))} />
          <SelectField label={tr('console.blueprints_page.only_for_the_plan_2')} value={f.plan} onChange={set('plan')} options={[{ value: '', label: tr('console.blueprints_page.every_plan') }, ...(plans.data ?? []).map((p) => ({ value: p.key, label: p.name }))]} />
        </div>
        <FormError err={err} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
        <button className="btn" onClick={onClose}>{tr('console.blueprints_page.cancel')}</button>
        <button className="btn pri" disabled={make.isPending} onClick={go}>{make.isPending ? tr('console.blueprints_page.saving') : tr('console.blueprints_page.create')}</button>
      </div>
    </Dialog>
  );
}
