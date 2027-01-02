import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { APP_CATALOG, APP_ROLES, APP_ROLE_LABELS, MODULES } from '@tangent/config-engine';
import { COUNTRY_PACKS, CURRICULA, DEFAULT_SCHOOL_TYPE, curriculaFor, packVersion, tx, DEFAULT_BRAND, SETTING_GROUPS, SETTINGS_META, SchoolSettingsSchema, TIGHTEN, settingOwner, type SchoolConfig, type SchoolImage, type SettingKey, type SplashGround, hueContrast, hueOf, hueTokens } from '@tangent/contracts';
import { Checkbox, Dialog, EmptyCard, ErrorLine, Field, Select, SelectField, SettingChanges, SettingRow, useFileUrl, useShake, Icon, EmptyNote, t as tr, useUnsaved, Skeleton, useStartsAtTop, confirmFirst, FormError, problem, NotYet } from '@tangent/web-ui';
import { useApp } from '../../app/context';
import { ago } from '../../app/format';
import { useSchoolTypes } from '../blueprints/SchoolTypes';
import { SplashPreview } from './SplashPreview';

type Say = (text: string, tone?: 'ok' | 'bad') => void;
const KEYS = Object.keys(SETTINGS_META) as SettingKey[];
const shape = SchoolSettingsSchema.shape as Record<string, { safeParse: (v: unknown) => { data?: unknown } }>;
const dflt = (k: string): unknown => shape[k]?.safeParse(undefined).data;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The groups a school's settings sit in: the six school-wide ones, then one per module it has. */
const groupLabel = (g: string) => (MODULES.find((m) => m.key === g) ? (g === 'school' ? tr('console.config_tab.academic_year') : MODULES.find((m) => m.key === g)!.name) : tx(g));

/**
 * Everything Tangent sets for one school, built from SETTINGS_META: a new setting appears here without a new screen. Groups sit
 * in a side list with their own address (?group=…), a search finds any setting, and changes in several groups go in one save.
 */
export function ConfigTab({ schoolId, say }: { schoolId: string; say: Say }) { const app = useApp();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['config', schoolId], queryFn: () => app.api.config.get(schoolId) });
  const [edits, setEdits] = useState<Record<string, unknown>>({});
  // The images picked and not saved yet (the logo, the head's signature), by their setting.
  const [images, setImages] = useState<Partial<Record<SchoolImage, File>>>({});
  const newLogo = useFileUrl(images['brand.logoFileId']);
  const [note, setNote] = useState('');
  const [err, setErr] = useState<Record<string, string>>({});
  const [group, setGroupState] = useState<string>(() => new URLSearchParams(window.location.search).get('group') ?? SETTING_GROUPS[0]);
  const [find, setFind] = useState('');
  const [unused, setUnused] = useState(() => new URLSearchParams(window.location.search).get('unused') === '1');
  const pane = useRef<HTMLDivElement>(null);
  useStartsAtTop(pane, `${group}|${find.trim()}`);
  const shake = useShake();
  const can = app.can('schools.configure');
  // How much of each language is translated, so Languages offered marks one that is not whole.
  const langs = useQuery({ queryKey: ['languages'], queryFn: app.api.languages.summary });
  const translated = useMemo(() => Object.fromEntries((langs.data ?? []).map((l) => {
    const all = Object.values(l.surfaces);
    const total = all.reduce((n, x) => n + x.total, 0);
    return [l.code, total ? Math.floor((all.reduce((n, x) => n + x.translated, 0) / total) * 100) : 0];
  })), [langs.data]);
  const cfg = q.data;
  const setGroup = (g: string) => { setGroupState(g);
    setFind('');
    const u = new URL(window.location.href);
    u.searchParams.set('group', g);
    window.history.replaceState(window.history.state, '', u);
  };
  const value = (k: string): unknown => (k in edits ? edits[k] : cfg && k in cfg.values ? cfg.values[k] : dflt(k));
  const changed = cfg ? Object.keys(edits).filter((k) => !same(edits[k], k in cfg.values ? cfg.values[k] : dflt(k))) : [];
  const refresh = () => void qc.invalidateQueries({ queryKey: ['config', schoolId] });
  const save = useMutation({ mutationFn: async () => { // The logo is a file: it goes up first, then the rest of the change, so both are one save with one note.
      let at = cfg!.version;
      for (const [setting, file] of Object.entries(images) as [SchoolImage, File][]) { const data = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] ?? ''); r.onerror = () => no(new Error(tr('console.config_tab.that_file_could_not_be'))); r.readAsDataURL(file); });
        const { version } = await app.api.logo(schoolId, { name: file.name, mime: file.type as 'image/png', data, setting });
        // An image saved is a version of its own: the rest is saved on top of it, unless someone else changed something meanwhile.
        if (version === at + 1) at = version;
        setImages(({ [setting]: _, ...x }) => x);
      }
      if (!changed.length) return { saved: true } as const;
      return app.api.config.patch(schoolId, { expectedVersion: at, changes: Object.fromEntries(changed.map((k) => [k, edits[k]])), note: note.trim() });
    },
    onSuccess: (r) => { setEdits({}); setImages({}); setNote(''); setErr({}); refresh();
      say('pending' in r ? tr('console.config_tab.a_risky_setting_is_in') : tr('console.config_tab.saved_the_school_s_admin'));
    },
    onError: (e) => { setErr(problem(e));
      refresh(); // an image may have been saved before the rest was refused
      shake.hit();
      // The first message scrolls into view in a long list, and a toast says it wherever the person is looking.
      say((e as Error).message, 'bad');
      requestAnimationFrame(() => document.querySelector('.pane-body .emsg')?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
    } });

  useUnsaved(changed.length > 0, false, changed.map((k) => (k in SETTINGS_META ? SETTINGS_META[k as keyof typeof SETTINGS_META].label : k)));
  if (q.isLoading) return <Skeleton kind="form" rows={6} />;
  if (!cfg) return <EmptyCard error title={tr('console.config_tab.configuration')} chip={{ text: tr('console.config_tab.couldn_t_load'), tone: 'c' }} icon="warning" heading={tr('console.config_tab.the_school_s_configuration_didn')} body={(q.error as Error)?.message ?? ''} actions={<button className="btn pri" onClick={() => void q.refetch()}>{tr('console.config_tab.try_again')}</button>} />;

  const shown = (k: SettingKey) => unused || !SETTINGS_META[k].notUsedYet;
  const groups = [...SETTING_GROUPS as readonly string[], ...MODULES.filter((m) => m.settings.length && cfg.entitled.includes(m.key)).map((m) => m.key)];
  // A module the school does not have keeps its settings out of sight (P9), named in one line.
  const off = MODULES.filter((m) => m.settings.length && !m.core && !cfg.entitled.includes(m.key));
  const needle = find.trim().toLowerCase();
  const keys = needle
    ? KEYS.filter((k) => shown(k) && groups.includes(SETTINGS_META[k].group) && `${SETTINGS_META[k].label} ${SETTINGS_META[k].help ?? ''} ${k}`.toLowerCase().includes(needle))
    : KEYS.filter((k) => SETTINGS_META[k].group === group && shown(k));
  const dirtyGroups = [...new Set(changed.map((k) => SETTINGS_META[k as SettingKey]?.group).filter(Boolean))] as string[];
  const hiddenCount = KEYS.filter((k) => SETTINGS_META[k].notUsedYet).length;
  const total = changed.length + Object.keys(images).length;
  const word = (k: SettingKey) => String(value(k) ?? '').trim();
  // The letters as the app picks them: the school's own, else the first of its name's first two words.
  const letters = (word('brand.logoText') || word('school.name').split(/\s+/).slice(0, 2).map((w) => [...w][0] ?? '').join('')).toUpperCase();
  const splash = <SplashPreview ground={value('app.splashGround') as SplashGround} name={word('school.name')} tagline={value('app.splashTagline') ? word('school.tagline') : ''} poweredBy={value('app.splashPoweredBy') === true} letters={letters} colour={word('brand.color')} logoUrl={newLogo || cfg.logoUrl || null} />;
  return (
    <section className="grid">
      <div className="card s12 rise">
        <div className="ch" style={{ flexWrap: 'wrap', gap: 10 }}>
          <h2>{tr('console.config_tab.configuration')}</h2><span className="chip">{tr('console.config_tab.version')}{' '}{cfg.version}</span><span className="grow"></span>
          <div className="srch" style={{ minWidth: 220 }}><Icon name="search" /><input value={find} onChange={(e) => setFind(e.target.value)} placeholder={tr('console.config_tab.find_a_setting')} aria-label={tr('console.config_tab.find_a_setting')} style={{ border: 0, outline: 0, background: 'none', font: '600 13px var(--fb)', color: 'var(--ink)', flex: 1, minWidth: 0 }} /></div>
        </div>
        <div className="help">{tr('console.config_tab.the_school_changes_its_own')}{off.length ? tr('console.config_tab.not_in_its_plan_so', { p0: off.map((m) => m.name).join(', ') }) : ''}</div>
        {dirtyGroups.length > 0 && (
          <div className="tgrow" style={{ marginTop: 10, alignItems: 'center' }}>
            <span className="chip a">{tr('console.config_tab.unsaved_changes', { n: dirtyGroups.length })}</span>
            {dirtyGroups.map((g) => <button key={g} className="btn sm" onClick={() => setGroup(g)}>{groupLabel(g)}</button>)}
          </div>
        )}
      </div>

      <div className="s12 sidesplit rise">
        <nav className="card" aria-label={tr('console.config_tab.setting_groups')} style={{ padding: 12 }}>
          {[['wide', groups.filter((g) => !MODULES.some((m) => m.key === g))], ['mods', groups.filter((g) => MODULES.some((m) => m.key === g))]].map(([part, list]) => (
            <div key={part as string} style={{ display: 'contents' }}>
              <div className="lbl" style={{ padding: part === 'wide' ? '4px 12px 6px' : '14px 12px 6px' }}>{part === 'wide' ? tr('console.config_tab.whole_school') : tr('console.config_tab.modules')}</div>
              {(list as string[]).map((g) => { const n = changed.filter((k) => SETTINGS_META[k as SettingKey]?.group === g).length;
                return (
                  <button key={g} className={`rpb ${!needle && g === group ? 'on' : ''}`} aria-current={!needle && g === group} onClick={() => setGroup(g)} style={{ width: '100%' }}>
                    <b>{groupLabel(g)}{n ? tr('console.config_tab.changed', { n }) : ''}</b><small>{tr('console.config_tab.n_settings', { n: KEYS.filter((k) => SETTINGS_META[k].group === g && shown(k)).length })}</small>
                  </button>
                );
              })}
            </div>
          ))}
          {hiddenCount > 0 && <div style={{ padding: '10px 8px 0' }}><Checkbox checked={unused} onChange={setUnused} label={tr('console.config_tab.show_not_in_use_yet', { hiddenCount })} /></div>}
        </nav>

        <div className={`card pane ${shake.cls}`}>
          <div className="ch"><h2>{needle ? tr('console.config_tab.settings_matching', { p0: find.trim() }) : groupLabel(group)}</h2><span className="chip">{keys.length}</span></div>
          <div ref={pane} className="pane-body" style={{ marginTop: 8 }}>
            {keys.length === 0 && <div style={{ marginTop: 12 }}><EmptyNote icon={needle ? 'search' : 'setup'} title={needle ? tr('console.config_tab.no_setting_matches', { p0: find.trim() }) : tr('console.config_tab.no_settings_here')} body={needle ? tr('console.config_tab.search_by_what_the_setting') : tr('console.config_tab.this_group_has_nothing_to')} /></div>}
            {keys.map((k) => (
              <div key={k} className="setr">
                <LockLine k={k} cfg={cfg} schoolId={schoolId} can={can} current={value(k)} say={say} group={needle ? groupLabel(SETTINGS_META[k].group) : ''} />
                <SettingRow meta={SETTINGS_META[k]} value={value(k)} error={err[k]} disabled={!can} ctx={langs.data ? { ...cfg, translated } : cfg} logo={images[k as SchoolImage] ?? null} onLogo={(f) => setImages(({ [k as SchoolImage]: _, ...x }) => (f ? { ...x, [k]: f } : x))} after={k === 'brand.color' ? <HueSwatches colour={String(value(k) || DEFAULT_BRAND)} /> : k === 'app.splashGround' ? splash : undefined}
                  onChange={(v) => { setEdits((x) => ({ ...x, [k]: v })); setErr({}); }} />
              </div>
            ))}
          </div>
          {can && (
            <div className="pane-foot">
              <FormError err={err} />
              <div className="fend" style={{ gap: 10 }}>
                <div style={{ flex: 1, minWidth: 220 }}><Field label={tr('console.config_tab.why_kept_in_the_history')} value={note} onChange={setNote} maxLength={200} placeholder={tr('console.config_tab.for_example_the_principal_asked')} /></div>
                <button className="btn" disabled={!total || save.isPending} onClick={() => { setEdits({}); setImages({}); setErr({}); }}>{tr('console.config_tab.discard_all')}</button>
                <button className="btn pri" disabled={!total || save.isPending} onClick={() => save.mutate()}>{save.isPending ? tr('console.config_tab.saving') : total ? tr('console.config_tab.save', { total }) : tr('console.config_tab.save_2')}</button>
              </div>
            </div>
          )}
        </div>
      </div>

      <History cfg={cfg} schoolId={schoolId} can={can} say={say} />
      <Packs cfg={cfg} schoolId={schoolId} can={can} say={say} />
      <Templates schoolId={schoolId} can={can} say={say} />
      <Preview cfg={cfg} schoolId={schoolId} />
    </section>
  );
}

function History({ cfg, schoolId, can, say }: { cfg: SchoolConfig; schoolId: string; can: boolean; say: Say }) { const app = useApp();
  const qc = useQueryClient();
  const [sure, setSure] = useState<string | null>(null);
  const back = useMutation({ mutationFn: (versionId: string) => app.api.config.rollback(schoolId, versionId),
    onSuccess: (r) => { setSure(null); void qc.invalidateQueries({ queryKey: ['config', schoolId] }); say(tr('console.config_tab.rolled_back_the_configuration_is', { version: r.version })); },
    onError: (e) => say((e as Error).message, 'bad') });
  return (
    <div className="card s12 rise">
      <div className="ch"><h2>{tr('console.config_tab.history')}</h2><span className="chip">{tr('console.config_tab.n_changes', { n: cfg.versions.length })}</span></div>
      {!cfg.versions.length && <EmptyNote icon="layers" title={tr('console.config_tab.no_changes_yet')} body={tr('console.config_tab.every_change_made_here_is')} />}
      {cfg.versions.map((v) => (
        <div key={v.id} className="rw" style={{ height: 'auto', padding: '10px 0', display: 'flex', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <span className="chip v">v{v.version}</span>
          <span style={{ flex: 1, minWidth: 200 }}>
            <b style={{ font: '700 13px var(--fb)' }}>{v.changes.map((c) => SETTINGS_META[c.key as SettingKey]?.label ?? c.key).join(', ') || tr('console.config_tab.no_change')}</b>
            <small style={{ display: 'block', color: 'var(--ink3)' }}>{v.by} · {ago(v.at)}{v.note ? ` · ${v.note}` : ''}</small>
          </span>
          {can && v.id !== cfg.versions[0]?.id && (sure === v.id
            ? <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><button className="btn sm dng" disabled={back.isPending} onClick={() => back.mutate(v.id)}>{tr('console.config_tab.roll_back_to_v')}{v.version}</button><button className="btn sm" onClick={() => setSure(null)}>{tr('console.config_tab.keep')}</button></span>
            : <button className="btn sm" onClick={() => setSure(v.id)}>{tr('console.config_tab.roll_back')}</button>)}
        </div>
      ))}
    </div>
  );
}

/**
 * Re-applies part of a starter pack to a live school (one-shot plan 3.2): what each part would change is shown first, and a
 * second person approves before anything changes. Only what differs is written, worked out again when it is approved.
 */
function Packs({ cfg, schoolId, can, say }: { cfg: SchoolConfig; schoolId: string; can: boolean; say: Say }) { const app = useApp();
  const [country, setCountry] = useState(cfg.pack?.country || String(cfg.values['school.country'] ?? '') || Object.keys(COUNTRY_PACKS)[0]!);
  const [curriculum, setCurriculum] = useState(cfg.pack?.curriculum ?? '');
  const given = cfg.pack;
  const types = useSchoolTypes();
  const school = useQuery({ queryKey: ['school', schoolId], queryFn: () => app.api.school(schoolId) });
  const [picked, setPicked] = useState('');
  const type = picked || school.data?.schoolType || DEFAULT_SCHOOL_TYPE;
  const typeOf = (key?: string) => types.data?.find((t) => t.key === (key || DEFAULT_SCHOOL_TYPE));
  const [groups, setGroups] = useState<string[]>([]);
  const [replace, setReplace] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const parts = useQuery({ queryKey: ['packs', schoolId, country, curriculum, type], queryFn: () => app.api.packPreview(schoolId, country, curriculum, type), enabled: !!school.data });
  const ask = useMutation({ mutationFn: () => app.api.packApply(schoolId, { country, curriculum, type, groups, replace, note: note.trim() }),
    onSuccess: (r) => { setGroups([]); setReplace([]); setNote(''); say(r.status === 'pending_approval' ? tr('console.config_tab.pack_waits') : tr('console.config_tab.pack_applied')); },
    onError: (e) => say((e as Error).message, 'bad') });
  return (
    <div className="card s12 rise">
      <div className="ch"><h2>{tr('console.config_tab.starter_packs')}</h2></div>
      <div className="help">{tr('console.config_tab.starter_packs_help')}</div>
      {given && !types.data && <NotYet q={types} rows={1} />}
      {given && types.data && <div className="kv" style={{ marginTop: 10 }}>{tr('console.config_tab.pack_given')}<b>{[typeOf(given.type)?.name, given.country, CURRICULA.find((c) => c.key === given.curriculum)?.name ?? given.curriculum].filter(Boolean).join(' · ')} · {ago(given.at)}
        {' '}<span className={`st ${packVersion(given.country, given.curriculum, typeOf(given.type)) === given.version ? 'g' : 'a'}`}>{packVersion(given.country, given.curriculum, typeOf(given.type)) === given.version ? tr('console.config_tab.pack_current') : tr('console.config_tab.pack_changed')}</span></b></div>}
      <div className="fend" style={{ gap: 10, marginTop: 10 }}>
        <div style={{ minWidth: 0, maxWidth: '100%' }}><SelectField fit label={tr('console.config_tab.kind_of_school')} value={type} onChange={(v) => { setPicked(v); setGroups([]); }} options={(types.data ?? []).map((t) => ({ value: t.key, label: t.name }))} /></div>
        <div style={{ minWidth: 0, maxWidth: '100%' }}><SelectField fit label={tr('console.config_tab.country_pack')} value={country} onChange={(v) => { setCountry(v); setGroups([]); }} options={Object.keys(COUNTRY_PACKS).map((c) => ({ value: c, label: c }))} /></div>
        <div style={{ minWidth: 0, maxWidth: '100%' }}><SelectField fit label={tr('console.config_tab.curriculum_pack')} value={curriculum} onChange={(v) => { setCurriculum(v); setGroups([]); }}
          options={[{ value: '', label: tr('console.config_tab.none') }, ...curriculaFor(country).map((c) => ({ value: c.key, label: c.name }))]} /></div>
      </div>
      {!parts.data ? <div style={{ marginTop: 12 }}><NotYet q={parts} rows={2} /></div>
        : !parts.data.length ? <EmptyNote icon="checkCircle" title={tr('console.config_tab.pack_nothing_differs')} body={tr('console.config_tab.pack_nothing_differs_body')} />
        : parts.data.map((p) => (
          <div key={p.group} style={{ marginTop: 12 }}>
            <Checkbox label={`${p.group === 'modules-and-features' ? p.label : groupLabel(p.group)} (${p.changes.length})`} checked={groups.includes(p.group)} disabled={!can} onChange={(on) => setGroups(on ? [...groups, p.group] : groups.filter((g) => g !== p.group))} />
            <div style={{ paddingInlineStart: 32 }}><SettingChanges changes={p.changes.filter((c) => !c.own)} />
              {p.changes.some((c) => c.own) && <div className="lbl" style={{ margin: '10px 0 6px' }}>{tr('console.config_tab.school_s_own')}</div>}
              {p.changes.filter((c) => c.own).map((c) => <div key={c.key} style={{ marginBottom: 8 }}><SettingChanges changes={[c]} />
                <Checkbox label={tr('console.config_tab.replace_with_the_pack_s')} checked={replace.includes(c.key)} disabled={!can || !groups.includes(p.group)} onChange={(on) => setReplace(on ? [...replace, c.key] : replace.filter((k) => k !== c.key))} /></div>)}</div>
          </div>
        ))}
      {can && groups.length > 0 && (
        <div className="fend" style={{ gap: 10, marginTop: 12 }}>
          <div style={{ flex: 1, minWidth: 220 }}><Field placeholder={tr('console.config_tab.why_kept_in_the_history_example')} label={tr('console.config_tab.why_kept_in_the_history')} value={note} onChange={setNote} maxLength={200} /></div>
          <button className="btn pri" disabled={ask.isPending} onClick={() => ask.mutate()}>{tr('console.config_tab.ask_to_reapply')}</button>
        </div>
      )}
    </div>
  );
}

function Templates({ schoolId, can, say }: { schoolId: string; can: boolean; say: Say }) { const app = useApp();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['config-templates'], queryFn: app.api.config.templates });
  const [name, setName] = useState('');
  const [applying, setApplying] = useState(false);
  const save = useMutation({ mutationFn: () => app.api.config.saveTemplate(schoolId, name.trim()),
    onSuccess: () => { setName(''); void qc.invalidateQueries({ queryKey: ['config-templates'] }); say(tr('console.config_tab.saved_as_a_template_its')); },
    onError: (e) => say((e as Error).message, 'bad') });
  return (
    <div className="card s12 rise">
      <div className="ch"><h2>{tr('console.config_tab.templates')}</h2>{list.data && <span className="chip">{list.data.length}</span>}</div>
      <div className="help">{tr('console.config_tab.a_template_carries_settings_and')}</div>
      {list.isError && !list.data && <NotYet q={list} />}
      {(list.data ?? []).map((t) => <div key={t.id} className="kv">{t.name}<b>{t.keys} {tr('console.config_tab.settings_2')}{' '}{t.roles} {tr('console.config_tab.roles')}{' '}{ago(t.createdAt)}</b></div>)}
      {can && (
        <div className="fend" style={{ gap: 10, marginTop: 12 }}>
          <div style={{ flex: 1, minWidth: 200 }}><Field label={tr('console.config_tab.save_this_school_s_setup')} value={name} onChange={setName} maxLength={60} placeholder={tr('console.config_tab.for_example_cbse_day_school')} /></div>
          <button className="btn" disabled={name.trim().length < 2 || save.isPending} onClick={() => save.mutate()}>{tr('console.config_tab.save_template')}</button>
          <button className="btn pri" disabled={!(list.data ?? []).length} onClick={() => setApplying(true)}>{tr('console.config_tab.start_from_a_template')}</button>
        </div>
      )}
      {applying && <ApplyDialog only={schoolId} onClose={() => setApplying(false)} onDone={(n) => { setApplying(false); void qc.invalidateQueries({ queryKey: ['config'] }); say(tr('console.config_tab.applied_to', { n })); }} />}
    </div>
  );
}

/** Applies a saved setup: to this school only (its Configuration), or to the schools chosen (Blueprints → Setup templates). */
export function ApplyDialog({ only, onClose, onDone }: { only?: string; onClose: () => void; onDone: (n: number) => void }) { const app = useApp();
  const list = useQuery({ queryKey: ['config-templates'], queryFn: app.api.config.templates });
  const schools = useQuery({ queryKey: ['schools'], queryFn: () => app.api.schools() });
  const [tpl, setTpl] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set(only ? [only] : []));
  const [err, setErr] = useState('');
  const go = useMutation({ mutationFn: () => app.api.config.applyTemplate(tpl, [...picked]), onSuccess: (r) => onDone(r.applied), onError: (e) => setErr((e as Error).message) });
  const rows = (schools.data ?? []).filter((s) => s.status !== 'archived' && s.status !== 'onboarding');
  return (
    <Dialog title={tr('console.config_tab.apply_a_template')} onClose={onClose} width={560}>
      <SelectField label={tr('console.config_tab.template')} value={tpl} onChange={setTpl} options={[{ value: '', label: tr('console.config_tab.choose_a_template') }, ...(list.data ?? []).map((t) => ({ value: t.id, label: t.name }))]} />
      {!only && <>
        <div className="lbl" style={{ margin: '12px 0 6px' }}>{tr('console.config_tab.schools')}</div>
        <div style={{ maxHeight: 260, overflow: 'auto' }}>
          {rows.map((s) => (
            <label key={s.id} className="hwc" style={{ display: 'flex', padding: '6px 0' }}>
              <Checkbox checked={picked.has(s.id)} onChange={(c) => { const n = new Set(picked); if (c) n.add(s.id); else n.delete(s.id); setPicked(n); }} />{s.name}
            </label>
          ))}
        </div>
      </>}
      {err && <ErrorLine>{err}</ErrorLine>}
      <div className="help" style={{ marginTop: 10 }}>{tr('console.config_tab.each_school_gets_a_new')}</div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
        <button className="btn" onClick={onClose}>{tr('console.config_tab.cancel')}</button>
        <button className="btn pri" disabled={!tpl || !picked.size || go.isPending} onClick={() => go.mutate()}>{tr('console.config_tab.apply_to', { n: picked.size })}</button>
      </div>
    </Dialog>
  );
}

/** The admin menu and the app's layout exactly as one role at this school sees them. */
function Preview({ cfg, schoolId }: { cfg: SchoolConfig; schoolId: string }) { const app = useApp();
  const [roleId, setRoleId] = useState(cfg.roles[0]?.id ?? '');
  const p = useQuery({ queryKey: ['config-preview', schoolId, roleId, cfg.version], queryFn: () => app.api.config.preview(schoolId, roleId), enabled: !!roleId });
  const label = useMemo(() => Object.fromEntries([...APP_CATALOG.dock, ...APP_CATALOG.home, ...APP_CATALOG.quick].map((c) => [c.key, c.label])), []);
  // Rows of tiles whose last row shares its width (`flow`): seven menu groups never leave an empty slot.
  const tiles = 'flow';
  const tile = { padding: 14, borderRadius: 18, background: 'var(--s2)', minWidth: 0 } as const;
  const chips = (keys: string[], tone = '') => <div className="tgrow fx" style={{ gap: 6, marginTop: 6 }}>{keys.map((k) => <span key={k} className={`chip ${tone}`}>{label[k] ?? k}</span>)}</div>;
  return (
    <div className="card s12 rise">
      <div className="ch">
        <h2>{tr('console.config_tab.preview')}</h2><span className="grow"></span>
        <Select compact aria-label={tr('console.config_tab.as_this_role_sees_it')} value={roleId} onChange={setRoleId} options={cfg.roles.map((r) => ({ value: r.id, label: r.name }))} />
      </div>
      <div className="help">{tr('console.config_tab.the_admin_menu_this_role')}</div>
      {!p.data ? !!roleId && <div style={{ marginTop: 12 }}><NotYet q={p} kind="grid" /></div> : (
        <>
          <div className="lbl" style={{ margin: '16px 0 8px' }}>{tr('console.config_tab.admin_menu_for', { role: cfg.roles.find((r) => r.id === roleId)?.name ?? '' })}</div>
          {!p.data.menu.length ? <EmptyNote icon="lock" title={tr('console.config_tab.no_pages')} body={tr('console.config_tab.no_pages_body')} /> : (
            <div className={tiles}>
              {p.data.menu.map((g) => (
                <div key={g.group} style={tile}><b style={{ font: '700 14px var(--fb)' }}>{g.group}</b>
                  <div className="tgrow" style={{ gap: 6, marginTop: 6 }}>{g.pages.map((n) => <span key={n.id} className="chip">{n.label}</span>)}</div></div>
              ))}
            </div>
          )}
          <div className="lbl" style={{ margin: '20px 0 8px' }}>{tr('console.config_tab.the_app_for_each_role')}</div>
          {/* Only the roles that use the app get a row; the ones turned off are named on one line under them. One role a row:
              side by side, a driver's few tabs stood nearly empty beside a parent's long list. */}
          <div className="stack" style={{ gap: 10 }}>
            {APP_ROLES.filter((r) => p.data!.app.roles.includes(r)).map((r) => {
              const l = p.data!.app.layout[r];
              return (
                <div key={r} style={tile}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}><b style={{ font: '700 14px var(--fb)' }}>{APP_ROLE_LABELS[r]}</b></div>
                  <>
                    <small className="help" style={{ display: 'block', marginTop: 8 }}>{tr('console.config_tab.bottom_tabs')}</small>{chips(l.dock, 'v')}
                    {l.home.length > 0 && <><small className="help" style={{ display: 'block', marginTop: 8 }}>{tr('console.config_tab.home_cards')}</small>{chips(l.home)}</>}
                  </>
                </div>
              );
            })}
          </div>
          {APP_ROLES.some((r) => !p.data!.app.roles.includes(r)) && (
            <p className="help" style={{ margin: '10px 0 0' }}>{tr('console.config_tab.roles_off', { roles: APP_ROLES.filter((r) => !p.data!.app.roles.includes(r)).map((r) => APP_ROLE_LABELS[r]).join(', ') })}</p>
          )}
        </>
      )}
    </div>
  );
}

/** The seed colour card of the School board: what the brand colour's hue makes, each colour with the text it carries checked against AA. */
function HueSwatches({ colour }: { colour: string }) { const h = hueOf(/^#[0-9a-fA-F]{6}$/.test(colour) ? colour : DEFAULT_BRAND);
  const t = hueTokens(h, 'light');
  const ROWS: [string, string, string, string][] = [['deep', tr('console.config_tab.deep'), tr('console.config_tab.frame_menu_and_tab_bar'), 'on-deep'], ['bright', tr('console.config_tab.bright'), tr('console.config_tab.you_are_here_the_main'), 'on-bright'], ['brand', tr('console.config_tab.brand'), tr('console.config_tab.buttons_and_links'), 'on-brand'],
    ['brand-soft', tr('console.config_tab.soft'), tr('console.config_tab.selected_rows_quiet_buttons'), 'brand-ink'], ['hero', tr('console.config_tab.hero'), tr('console.config_tab.the_headline_card'), 'on-deep'], ['heat4', tr('console.config_tab.heat'), tr('console.config_tab.how_much_quiet_to_loud'), 'heat-hi-t']];
  return (
    <div className="hue-sw" style={{ marginTop: 12 }}>
      <div className="help" style={{ margin: '0 0 6px' }}>{tr('console.config_tab.hue')}{' '}{h}{tr('console.config_tab.one_hue_makes_every_colour')}</div>
      {ROWS.map(([k, name, what, on]) => (
        <div key={k} className="kv" style={{ alignItems: 'center' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <i style={{ background: t[k] }} aria-hidden="true" />
            <span style={{ minWidth: 0 }}><b style={{ display: 'block', color: 'var(--ink)', fontWeight: 600 }}>{name}</b><small>{what}</small></span>
          </span>
          <span className="chip g" data-tip={tr('console.config_tab.text_on_it_to_1', { p0: hueContrast(t[on]!, t[k]!).toFixed(1) })}>{tr('console.config_tab.aa')}</span>
        </div>
      ))}
      <div className="help" style={{ marginTop: 8 }}>{tr('console.config_tab.every_text_pair_is_checked')}</div>
    </div>
  );
}

/**
 * Whose setting it is, and Tangent's lock for this school: a locked setting keeps Tangent's value whatever the school chooses
 * (on a security or privacy setting the value is a floor the school may tighten). The reason is shown to the school.
 */
function LockLine({ k, cfg, schoolId, can, current, say, group }: { k: SettingKey; cfg: SchoolConfig; schoolId: string; can: boolean; current: unknown; say: Say; group: string }) { const app = useApp();
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  const lock = cfg.locks.find((l) => l.key === k);
  const floor = !!TIGHTEN[k];
  const go = useMutation({ mutationFn: (locked: boolean) => app.api.config.lock(schoolId, { key: k, locked, value: current, note: note.trim() }),
    onSuccess: (_r, locked) => { setAsking(false); setNote(''); void qc.invalidateQueries({ queryKey: ['config', schoolId] }); say(locked ? (floor ? tr('console.config_tab.set_as_the_school_s') : tr('console.config_tab.locked_for_this_school')) : tr('console.config_tab.unlocked_the_school_can_change')); },
    onError: (e) => say((e as Error).message, 'bad') });
  const owner = settingOwner(k);
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
      {group && <span className="lbl">{group}</span>}
      <span className={`chip ${owner === 'tangent' ? 'v' : ''}`}>{owner === 'tangent' ? tr('console.config_tab.tangent_s') : tr('console.config_tab.the_school_s')}</span>
      {lock && <span className="chip a" data-tip={lock.note || undefined}>{floor ? tr('console.config_tab.minimum_set_by_tangent') : tr('console.config_tab.locked_by_tangent')}</span>}
      {can && owner === 'school' && (lock
        ? <button className="btn sm ghost" disabled={go.isPending} onClick={() => confirmFirst({ title: tr('console.config_tab.unlock_q'), body: tr('console.config_tab.unlock_q_body'), yes: tr('console.config_tab.unlock_q_yes'), danger: false }, () => go.mutate(false))}>{tr('console.config_tab.unlock')}</button>
        : <button className="btn sm ghost" onClick={() => setAsking(true)}>{floor ? tr('console.config_tab.set_as_minimum') : tr('console.config_tab.lock_for_this_school')}</button>)}
      {asking && (
        <Dialog title={floor ? tr('console.config_tab.set_as_the_school_s_2') : tr('console.config_tab.lock_this_setting')} tag={{ text: SETTINGS_META[k].label, tone: 'v' }} onClose={() => setAsking(false)} width={480}>
          <div className="help" style={{ marginTop: 0 }}>{floor ? tr('console.config_tab.the_school_can_make_it') : tr('console.config_tab.the_school_sees_it_read')} {tr('console.config_tab.the_value_is_the_one')}</div>
          <Field label={tr('console.config_tab.why_the_school_sees_this')} value={note} onChange={setNote} maxLength={200} placeholder={tr('console.config_tab.for_example_the_group_sets')} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
            <button className="btn" onClick={() => setAsking(false)}>{tr('console.config_tab.cancel')}</button>
            <button className="btn pri" disabled={go.isPending} onClick={() => go.mutate(true)}>{floor ? tr('console.config_tab.set_minimum') : tr('console.config_tab.lock')}</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
