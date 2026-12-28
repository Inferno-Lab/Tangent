import { languageLabel, tx, type ListItem, type RowField } from '@tangent/contracts';
import { EmptyNote } from './EmptyCard';
import { Checkbox, DateField, NumberField, TimeField } from './fields';
import { gradeOptions } from './grades';
import { AreaField, Field, SelectField } from './forms';
import { Icon } from './Icon';
import { t as tr } from './i18n';

type Row = Record<string, unknown>;

const span = (from: number, to: number) => Array.from({ length: Math.max(1, Math.min(to, 20) - Math.max(from, -5) + 1) }, (_, i) => Math.max(from, -5) + i);

/**
 * A setting that is a list of rows with the same parts (`rows` in SETTINGS_META): what a result is made of, a wing of the
 * school, a report's columns. Drawn from the field list alone, so a new one needs no editor of its own. A row keeps its key
 * when renamed, so whatever was recorded under it still is.
 */
export function RowsEditor({ fields, value, max, disabled, values, languages, onChange, depth = 0, presets = [] }: {
  fields: RowField[]; value: Row[]; max: number; disabled: boolean;
  /** Ready-made rows the school's country offers (a state's professional tax), each added once. */
  presets?: Row[];
  /** The settings as they are now: a field may choose from another setting's list. */
  values: Record<string, unknown>;
  languages: string[]; onChange: (v: Row[]) => void; depth?: number;
}) {
  const put = (i: number, patch: Row) => onChange(value.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  // A field may sit one level in (`words.passed`): read and written inside its object.
  const read = (row: Row, k: string): unknown => { const [a, b] = k.split('.') as [string, string?]; return b ? (row[a] as Row | undefined)?.[b] : row[a]; };
  const write = (row: Row, k: string, x: unknown): Row => { const [a, b] = k.split('.') as [string, string?]; return b ? { [a]: { ...(row[a] as Row | undefined), [b]: x } } : { [a]: x }; };
  // Another setting's list, after any fixed choices (a "none" first).
  const choices = (f: RowField): { value: string; label: string }[] => [
    ...(f.options ?? []).map(([v, l]) => ({ value: v, label: l })),
    ...(f.from ? ((values[f.from] as ListItem[] | undefined) ?? []).filter((x) => x.active !== false).map((x) => ({ value: x.key, label: x.name })) : []),
  ];
  const blank = (): Row => ({ key: `r${Date.now().toString(36)}${value.length}`, ...Object.fromEntries(fields.filter((f) => f.start !== undefined).map((f) => [f.key, f.start])) });

  const control = (f: RowField, row: Row, i: number) => {
    const v = read(row, f.key);
    const set = (x: unknown) => put(i, write(row, f.key, x));
    switch (f.kind) {
      case 'text': return <div key={f.key} style={{ flex: '1 1 200px', minWidth: 0 }}><Field label={f.label} placeholder={f.example} value={String(v ?? '')} maxLength={f.max ?? 60} disabled={disabled} onChange={set} /></div>;
      case 'number': return <div key={f.key} style={{ width: 150 }}><NumberField label={f.label} min={f.min} max={f.max} decimals={f.decimals} value={v == null ? '' : String(v)} disabled={disabled} onChange={(x) => set(x === '' ? f.start ?? null : Number(x))} /></div>;
      case 'date': return <div key={f.key} style={{ width: 190 }}><DateField label={f.label} value={String(v ?? '')} disabled={disabled} onChange={(x) => set(x || null)} /></div>;
      case 'time': return <div key={f.key} style={{ width: 150 }}><TimeField label={f.label} value={String(v ?? '')} disabled={disabled} onChange={(x) => set(x)} /></div>;
      case 'bool': return <Checkbox key={f.key} checked={v === true} disabled={disabled} label={f.label} onChange={set} />;
      case 'enum': return <div key={f.key} style={{ minWidth: 0, maxWidth: '100%' }}><SelectField fit label={f.label} value={String(v ?? '')} disabled={disabled} onChange={set} options={choices(f)} /></div>;
      case 'grades': { const g = (v as number[] | undefined) ?? []; const from = g[0], to = g[g.length - 1], any = { value: '', label: '–' };
        return [
          <div key={`${f.key}-a`} style={{ minWidth: 0, maxWidth: '100%' }}><SelectField fit label={tr('ui.settings.from_grade')} value={from === undefined ? '' : String(from)} disabled={disabled} options={[any, ...gradeOptions(g)]} onChange={(x) => set(x === '' ? [] : span(Number(x), Math.max(Number(x), to ?? Number(x))))} /></div>,
          <div key={`${f.key}-b`} style={{ minWidth: 0, maxWidth: '100%' }}><SelectField fit label={tr('ui.settings.to_grade')} value={to === undefined ? '' : String(to)} disabled={disabled} options={[any, ...gradeOptions(g)]} onChange={(x) => set(x === '' ? [] : span(Math.min(from ?? Number(x), Number(x)), Number(x)))} /></div>,
        ]; }
      default: return null;
    }
  };
  const below = (f: RowField, row: Row, i: number) => {
    const v = read(row, f.key);
    const set = (x: unknown) => put(i, write(row, f.key, x));
    if (f.kind === 'pick') { const on = (v as string[] | undefined) ?? []; const all = choices(f);
      return <div key={f.key} className="tgrow" role="group" aria-label={f.label}><span className="help" style={{ margin: 0 }}>{f.label}</span>
        {all.map((c) => <button key={c.value} type="button" className={`chip ${on.includes(c.value) ? 'v' : ''}`} aria-pressed={on.includes(c.value)} disabled={disabled} style={{ cursor: disabled ? 'default' : 'pointer' }}
          onClick={() => set(on.includes(c.value) ? on.filter((x) => x !== c.value) : [...on, c.value])}>{c.label}</button>)}
        {!all.length && <span className="help" style={{ margin: 0 }}>{tr('ui.settings.no_choices_yet')}</span>}</div>; }
    if (f.kind === 'long') return <AreaField key={f.key} label={f.label} placeholder={f.example} value={String(v ?? '')} maxLength={f.max ?? 2000} disabled={disabled} onChange={set} />;
    // A short list of words in one box, separated by commas, kept as a list.
    if (f.kind === 'words') return <AreaField rows={2} key={f.key} label={f.label} placeholder={f.example} hint={f.help ?? tr('ui.settings.commas_between')} value={((v as string[] | undefined) ?? []).join(', ')} maxLength={600} disabled={disabled}
      onChange={(x) => set(x.split(/,\s?/).filter((w, j, all) => w || j === all.length - 1))} />;
    if (f.kind === 'rows') return <div key={f.key} className="fld" role="group" aria-label={f.label}><label>{f.label}</label>
      <RowsEditor fields={f.rows ?? []} value={(v as Row[] | undefined) ?? []} max={f.max ?? 20} disabled={disabled} values={values} languages={languages} onChange={set} depth={depth + 1} /></div>;
    return null;
  };
  const isBelow = (f: RowField) => ['pick', 'long', 'words', 'rows'].includes(f.kind);
  const shown = (row: Row) => fields.filter((f) => !f.when || f.when[1].includes(String(row[f.when[0]] ?? '')));

  return (
    <div className="stack" style={{ gap: 10 }}>
      {!value.length && depth === 0 && <EmptyNote icon="grid" title={tr('ui.settings.nothing_added_yet')} body={tr('ui.settings.nothing_added_body')} />}
      {value.map((row, i) => (
        <div key={String(row.key ?? i)} className="stack rowset">
          <div className="fend">
            {shown(row).filter((f) => !isBelow(f)).flatMap((f) => control(f, row, i))}
            <button type="button" className="btn sm" disabled={disabled} onClick={() => onChange(value.filter((_, j) => j !== i))}>{tr('ui.settings.remove')}</button>
          </div>
          {shown(row).filter((f) => isBelow(f)).map((f) => below(f, row, i))}
          {fields.some((f) => f.named) && languages.length > 0 && <div className="two">{languages.map((l) => { const names = (row.names as Record<string, string> | undefined) ?? {};
            return <div key={l}><Field label={languageLabel(l)} placeholder={String(row.name ?? '')} value={names[l] ?? ''} maxLength={60} disabled={disabled}
              onChange={(x) => { const next = { ...names, [l]: x }; if (!x) delete next[l]; put(i, { names: Object.keys(next).length ? next : undefined }); }} /></div>; })}</div>}
        </div>
      ))}
      {value.length < max && (() => {
        // Alone it sits at the start; beside the pack's choice the row lines it up with that box.
        const add = (alone: boolean) => <button type="button" className="btn sm" style={alone ? { alignSelf: 'flex-start' } : undefined} disabled={disabled} onClick={() => onChange([...value, blank()])}><Icon name="plus" />{tr('ui.settings.add')}</button>;
        const left = presets.filter((p) => !value.some((r) => r.key === p.key));
        if (!left.length) return add(true);
        return <div className="fend">{add(false)}<div style={{ minWidth: 0, maxWidth: '100%' }}><SelectField fit label={tr('ui.settings.add_from_pack')} value="" disabled={disabled}
          options={[{ value: '', label: tr('ui.settings.choose') }, ...left.map((p) => ({ value: String(p.key), label: tx(String(p.name)) }))]}
          onChange={(k) => { const p = left.find((x) => x.key === k); if (p) onChange([...value, structuredClone(p)]); }} /></div></div>;
      })()}
    </div>
  );
}
