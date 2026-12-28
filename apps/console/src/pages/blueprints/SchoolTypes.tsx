import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MODULES, featureOn, featureTitle } from '@tangent/config-engine';
import { COUNTRY_PACKS, DEFAULT_SCHOOL_TYPE, GRADE_MAX, GRADE_MIN, SETTINGS_META, countryName, gradeName, type RowField, type SchoolType, type SettingKey, type TypeClass } from '@tangent/contracts';
import { Checkbox, EmptyNote, Field, FormError, Icon, RowsEditor, SelectField, SettingRow, Skeleton, problem, settingText, t as tr, useShake, useUnsaved } from '@tangent/web-ui';
import { Card } from '../../app/Page';
import { useApp } from '../../app/context';

type Row = Record<string, unknown>;
const LADDER = Array.from({ length: GRADE_MAX - GRADE_MIN + 1 }, (_, i) => GRADE_MIN + i);
const gradeWords = (g: number) => (/^\d+$/.test(gradeName(g)) ? tr('console.school_types.class_n', { n: g }) : gradeName(g));
const CLASS_FIELDS = (): RowField[] => [
  { key: 'grade', label: tr('console.school_types.level'), kind: 'enum', options: LADDER.map((g) => [String(g), gradeWords(g)]) },
  { key: 'name', label: tr('console.school_types.class_name'), kind: 'text', max: 20, example: 'Nursery' },
  { key: 'sections', label: tr('console.school_types.sections'), kind: 'number', min: 0, max: 26, start: 1 },
];
const SUBJECT_FIELDS = (): RowField[] => [
  { key: 'name', label: tr('console.school_types.subject'), kind: 'text', max: 40, example: 'Language' },
  { key: 'color', label: tr('console.school_types.colour'), kind: 'enum', start: 'v', options: [['v', tr('console.school_types.brand')], ['c', tr('console.school_types.coral')], ['g', tr('console.school_types.green')], ['a', tr('console.school_types.amber')], ['b', tr('console.school_types.blue')], ['n', tr('console.school_types.grey')]] },
  { key: 'perWeek', label: tr('console.school_types.times_a_week'), kind: 'number', min: 0, max: 40, start: 5 },
];
const DAY_FIELDS = (): RowField[] => [
  { key: 'label', label: tr('console.school_types.part_of_the_day'), kind: 'text', max: 24, example: 'Circle time' },
  { key: 'from', label: tr('console.school_types.from'), kind: 'text', max: 5, example: '09:00' },
  { key: 'to', label: tr('console.school_types.to'), kind: 'text', max: 5, example: '09:30' },
  { key: 'kind', label: tr('console.school_types.what_it_is'), kind: 'enum', start: 'period', options: [['period', tr('console.school_types.lesson')], ['break', tr('console.school_types.break')], ['lunch', tr('console.school_types.lunch')]] },
];

/** The kinds of school, kept for five minutes: the wizard, Blueprints and a school's Configuration read the same list. */
export function useSchoolTypes() { const app = useApp();
  return useQuery({ queryKey: ['school-types'], queryFn: app.api.schoolTypes.get, staleTime: 5 * 60_000 });
}

/** Classes with how many sections each opens with, for a type and for one new school. */
export function ClassRows({ value, onChange, disabled = false }: { value: TypeClass[]; onChange: (v: TypeClass[]) => void; disabled?: boolean }) {
  return <RowsEditor fields={CLASS_FIELDS()} max={30} disabled={disabled} values={{}} languages={[]} value={value.map((c, i) => ({ ...c, key: `c${i}`, grade: String(c.grade) }))}
    onChange={(rows) => onChange(rows.map((r) => { // A new row is the next class up, named as schools usually name it, until someone says otherwise.
      const grade = r.grade === undefined ? LADDER.find((g) => !value.some((c) => c.grade >= g)) ?? GRADE_MAX : Number(r.grade);
      const was = r.name === undefined ? '' : String(r.name);
      return { grade, name: was || r.grade !== undefined && value.some((c) => c.name === was) ? was : gradeName(grade), sections: Number(r.sections ?? 0) }; }))} />;
}

/** Settings in one list: each as the admin shows it, changed here, with one more added by its name. */
export function SettingsList({ values, base = {}, country = '', disabled = false, addable = false, onChange, onRemove }: { values: Record<string, unknown>; base?: Record<string, unknown>; country?: string; disabled?: boolean; addable?: boolean;
  onChange: (key: string, v: unknown) => void; onRemove?: (key: string) => void }) {
  const keys = Object.keys(values).filter((k) => k in SETTINGS_META) as SettingKey[];
  const ctx = { classes: [], feeHeads: [], entitled: MODULES.map((m) => m.key), features: MODULES.flatMap((m) => m.features.map((x) => x.key)), values: { 'school.country': country, ...base, ...values } };
  return (
    <div>
      {keys.map((k) => (
        <div key={k} className="setr">
          <SettingRow meta={SETTINGS_META[k]} value={values[k]} disabled={disabled} ctx={ctx} onChange={(v) => onChange(k, v)} />
          {onRemove && !disabled && <button type="button" className="btn sm" style={{ marginTop: 8 }} onClick={() => onRemove(k)}>{tr('console.school_types.leave_at_the_default')}</button>}
        </div>
      ))}
      {addable && !disabled && <div className="tgrow" style={{ marginTop: 12 }}><SelectField fit label={tr('console.school_types.add_a_setting')} value="" onChange={(k) => k && onChange(k, structuredClone(base[k] ?? blankOf(k as SettingKey)))}
        options={[{ value: '', label: tr('console.school_types.choose_a_setting') }, ...(Object.keys(SETTINGS_META) as SettingKey[]).filter((k) => !keys.includes(k)).map((k) => ({ value: k, label: SETTINGS_META[k].label })).sort((a, b) => a.label.localeCompare(b.label))]} /></div>}
    </div>
  );
}
/** What a setting's editor starts from when the type did not set it yet. */
const blankOf = (k: SettingKey): unknown => { const m = SETTINGS_META[k]; return m.kind === 'bool' ? true : m.kind === 'number' ? m.min ?? 0 : m.kind === 'enum' ? m.options?.[0]?.[0] ?? '' : ''; };

/** Blueprints → School types: what a new school of each kind starts with. A school already running keeps what it has. */
export function SchoolTypes({ sel, onSel, say }: { sel: string; onSel: (key: string) => void; say: (m: string, tone?: 'ok' | 'bad') => void }) { const app = useApp();
  const qc = useQueryClient();
  const q = useSchoolTypes();
  const plans = useQuery({ queryKey: ['plans'], queryFn: app.api.plans, staleTime: 5 * 60_000 });
  const [list, setList] = useState<SchoolType[] | null>(null);
  const [country, setCountry] = useState('');
  const [err, setErr] = useState<Record<string, string>>({});
  const shake = useShake();
  useEffect(() => { if (q.data) setList(q.data); }, [q.data]);
  const dirty = !!list && JSON.stringify(list) !== JSON.stringify(q.data);
  useUnsaved(dirty);
  const save = useMutation({ mutationFn: () => app.api.schoolTypes.set(list!),
    onSuccess: (r) => { qc.setQueryData(['school-types'], r); setList(r); say(tr('console.school_types.saved')); },
    onError: (e) => { setErr(problem(e)); shake.hit(); } });
  if (!list) return <Skeleton kind="form" rows={6} className="s12" />;
  const can = app.can('blueprints.write');
  const cur = list.find((t) => t.key === sel) ?? list[0]!;
  const put = (x: Partial<SchoolType>) => { setList(list.map((t) => (t.key === cur.key ? { ...t, ...x } : t))); setErr({}); };
  const copy = () => { let n = 2; while (list.some((t) => t.key === `${cur.key.slice(0, 20)}-${n}`)) n++; const t = { ...structuredClone(cur), key: `${cur.key.slice(0, 20)}-${n}`, name: tr('console.school_types.copy_of', { name: cur.name }).slice(0, 40) }; setList([...list, t]); onSel(t.key); };
  const modules = MODULES.filter((m) => m.state !== 'planned' && !m.core);
  const on = cur.modules.length ? cur.modules : modules.map((m) => m.key);
  const settings = country ? cur.countries[country] ?? {} : cur.settings;
  const setSettings = (next: Record<string, unknown>) => {
    if (!country) return put({ settings: next });
    const { [country]: _was, ...rest } = cur.countries;
    put({ countries: Object.keys(next).length ? { ...rest, [country]: next } : rest });
  };
  const rows = <K extends 'subjects' | 'day'>(k: K) => (v: Row[]) => put({ [k]: v.map(({ key: _key, ...r }) => ({ ...(k === 'day' ? { label: '', from: '', to: '' } : { name: '' }), ...r })) } as Partial<SchoolType>);
  return (
    <Card title={tr('console.school_types.school_types')} chip={<span className="chip">{list.length}</span>} span="s12">
      <div className={shake.cls}>
        <div className="help" style={{ marginTop: 0 }}>{tr('console.school_types.help')}</div>
        <div className="tgrow" style={{ marginTop: 12 }}>
          {list.map((t) => <button key={t.key} type="button" className={`chip ${t.key === cur.key ? 'v' : ''}`} aria-pressed={t.key === cur.key} onClick={() => onSel(t.key)} style={{ cursor: 'pointer' }}>{t.name}</button>)}
          {can && <button type="button" className="chip" onClick={copy} style={{ cursor: 'pointer' }}>{tr('console.school_types.copy_this_one')}</button>}
        </div>
        <div className="two" style={{ marginTop: 12 }}>
          <Field label={tr('console.school_types.name')} value={cur.name} onChange={(name) => put({ name })} maxLength={40} disabled={!can} placeholder={tr('console.school_types.name_example')} />
          <SelectField label={tr('console.school_types.plan_offered_first')} value={cur.plan} onChange={(plan) => put({ plan })} disabled={!can} options={[{ value: '', label: tr('console.school_types.the_biggest_plan') }, ...(plans.data ?? []).map((p) => ({ value: p.key, label: p.name }))]} />
        </div>
        <Field label={tr('console.school_types.in_one_line')} value={cur.blurb} onChange={(blurb) => put({ blurb })} maxLength={200} disabled={!can} placeholder={tr('console.school_types.in_one_line_example')} />
        <div className="two">
          <Field label={tr('console.school_types.first_admin_s_post')} value={cur.admin.designation} onChange={(designation) => put({ admin: { ...cur.admin, designation } })} maxLength={40} disabled={!can} placeholder={tr('console.school_types.post_example')} />
          <Field label={tr('console.school_types.first_admin_s_department')} value={cur.admin.department} onChange={(department) => put({ admin: { ...cur.admin, department } })} maxLength={40} disabled={!can} placeholder={tr('console.school_types.department_example')} />
        </div>
        <Checkbox label={tr('console.school_types.country_roles')} checked={cur.countryRoles} disabled={!can} onChange={(countryRoles) => put({ countryRoles })} />

        <Part title={tr('console.school_types.modules')} help={cur.modules.length ? '' : tr('console.school_types.all_of_the_plan_s')}>
          <div className="tgrow">{modules.map((m) => <button key={m.key} type="button" className={`chip ${on.includes(m.key) ? 'v' : ''}`} aria-pressed={on.includes(m.key)} disabled={!can} style={{ cursor: can ? 'pointer' : 'default' }}
            onClick={() => put({ modules: on.includes(m.key) ? on.filter((k) => k !== m.key) : [...on, m.key] })}>{m.name}</button>)}</div>
        </Part>
        <Part title={tr('console.school_types.features')} help={tr('console.school_types.features_help')}>
          <div className="tgrow">{MODULES.filter((m) => m.core || on.includes(m.key)).flatMap((m) => m.features.filter((f) => f.state !== 'planned').map((f) => { const is = featureOn(f.key, cur.features);
            return <button key={f.key} type="button" className={`chip ${is ? 'v' : ''}`} aria-pressed={is} disabled={!can} style={{ cursor: can ? 'pointer' : 'default' }}
              onClick={() => { const { [f.key]: _was, ...rest } = cur.features; put({ features: featureOn(f.key, undefined) === !is ? rest : { ...rest, [f.key]: !is } }); }}>{m.name}: {featureTitle(f.key)}</button>; }))}</div>
        </Part>
        <Part title={tr('console.school_types.classes')} help={tr('console.school_types.classes_help')}><ClassRows value={cur.classes} disabled={!can} onChange={(classes) => put({ classes })} /></Part>
        <Part title={tr('console.school_types.subjects')}><RowsEditor fields={SUBJECT_FIELDS()} max={40} disabled={!can} values={{}} languages={[]} value={cur.subjects.map((s, i) => ({ ...s, key: `s${i}` }))} onChange={rows('subjects')} /></Part>
        <Part title={tr('console.school_types.the_day')} help={tr('console.school_types.the_day_help')}><RowsEditor fields={DAY_FIELDS()} max={20} disabled={!can} values={{}} languages={[]} value={cur.day.map((s, i) => ({ ...s, key: `d${i}` }))} onChange={rows('day')} /></Part>
        <Part title={tr('console.school_types.settings')} help={tr('console.school_types.settings_help')}>
          <div className="tgrow"><SelectField fit label={tr('console.school_types.where')} value={country} onChange={setCountry} options={[{ value: '', label: tr('console.school_types.everywhere') }, ...Object.keys(COUNTRY_PACKS).map((c) => ({ value: c, label: countryName(c) }))]} /></div>
          {!Object.keys(settings).length && <EmptyNote icon="setup" title={tr('console.school_types.no_settings')} body={tr('console.school_types.no_settings_body')} />}
          <SettingsList key={`${cur.key}:${country}`} values={settings} base={{ ...(COUNTRY_PACKS[country] ?? {}), ...(country ? cur.settings : {}) }} country={country} disabled={!can} addable
            onChange={(k, v) => setSettings({ ...settings, [k]: v })} onRemove={(k) => { const { [k]: _was, ...rest } = settings; setSettings(rest); }} />
        </Part>
        <Part title={tr('console.school_types.not_from_the_country')} help={tr('console.school_types.not_from_the_country_help')}>
          <div className="tgrow">{cur.without.map((k) => <button key={k} type="button" className="chip v" disabled={!can} aria-label={tr('console.school_types.take_off', { name: SETTINGS_META[k as SettingKey]?.label ?? k })} style={{ cursor: can ? 'pointer' : 'default' }}
            onClick={() => put({ without: cur.without.filter((x) => x !== k) })}>{SETTINGS_META[k as SettingKey]?.label ?? k}{can && <Icon name="close" size={14} />}</button>)}</div>
          {can && <div className="tgrow" style={{ marginTop: 12 }}><SelectField fit label={tr('console.school_types.add_a_setting')} value="" onChange={(k) => k && put({ without: [...cur.without, k] })}
            options={[{ value: '', label: tr('console.school_types.choose_a_setting') }, ...[...new Set(Object.values(COUNTRY_PACKS).flatMap((p) => Object.keys(p)))].filter((k) => k in SETTINGS_META && !cur.without.includes(k)).map((k) => ({ value: k, label: SETTINGS_META[k as SettingKey].label })).sort((a, b) => a.label.localeCompare(b.label))]} /></div>}
        </Part>
        <FormError err={err} />
        {can && (
          <div className="tgrow" style={{ marginTop: 16 }}>
            <button className="btn pri" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>{tr('console.school_types.save')}</button>
            <button className="btn" disabled={!dirty} onClick={() => { setList(q.data!); setErr({}); }}>{tr('console.blueprints_page.discard')}</button>
            {cur.key !== DEFAULT_SCHOOL_TYPE && <button className="btn dng" onClick={() => { setList(list.filter((t) => t.key !== cur.key)); onSel(DEFAULT_SCHOOL_TYPE); }}>{tr('console.school_types.remove_this_type')}</button>}
          </div>
        )}
      </div>
    </Card>
  );
}

function Part({ title, help, children }: { title: string; help?: string; children: React.ReactNode }) {
  return <div style={{ marginTop: 20 }}><div className="lbl" style={{ marginBottom: 8 }}>{title}</div>{help && <div className="help" style={{ margin: '0 0 10px' }}>{help}</div>}{children}</div>;
}

/** One setting in words, for the review of a new school. */
export const settingLine = (key: string, v: unknown): string => settingText(SETTINGS_META[key as SettingKey], v);
