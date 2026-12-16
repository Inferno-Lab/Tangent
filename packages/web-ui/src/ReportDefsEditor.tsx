import { useState } from 'react';
import { REPORT_AREAS, REPORT_SOURCES, REPORT_SOURCE_KEYS, fieldLabel, ownText, type ReportDef, type ReportFilter, type ReportSource, type ReportSourceKey } from '@tangent/contracts';
import { EmptyNote } from './EmptyCard';
import { Checkbox, NumberField } from './fields';
import { AreaField, Field, SelectField } from './forms';
import { Segmented } from './Segmented';
import { t as tr } from './i18n';

type Shape = 'list' | 'group' | 'pivot';
const OPS: ReportFilter['op'][] = ['is', 'not', 'in', 'notIn', 'above', 'below', 'empty', 'filled'];
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'report';

/**
 * The school's registers and its own reports (setting reports.registers, report-defs.ts): each reads one source and shows
 * the fields chosen, as a list, grouped with counts and totals, or laid across as a register. The server reads only the
 * source's own fields, so nothing here can reach further than the source does.
 */
export function ReportDefsEditor({ value, studentFields, disabled, onChange, presets = [] }: {
  value: ReportDef[]; studentFields: { key: string; label: string }[]; disabled?: boolean; onChange: (v: ReportDef[]) => void;
  /** The registers the school's country starts with, offered again when the school's own list lacks one (a register added later). */
  presets?: ReportDef[];
}) {
  const [open, setOpen] = useState<number | null>(null);
  const put = (i: number, d: ReportDef) => onChange(value.map((x, j) => (j === i ? d : x)));
  const add = () => {
    let key = 'my-report', n = 2;
    while (value.some((d) => d.key === key)) key = `my-report-${n++}`;
    onChange([...value, { key, title: tr('ui.report_defs.new_title'), blurb: '', area: 'Registers', source: 'students', columns: ['student', 'class'], where: [], sort: [], period: 'all' }]);
    setOpen(value.length);
  };
  return (
    <div>
      {!value.length && <EmptyNote icon="reports" title={tr('ui.report_defs.none')} body={tr('ui.report_defs.none_body')} />}
      {value.map((d, i) => (
        <div key={d.key} style={{ borderTop: i ? '1px solid var(--line)' : 0, padding: '10px 0' }}>
          {/* The title keeps room to read: on a phone the buttons go under it. */}
          <div className="kv stk" style={{ alignItems: 'center' }}>
            <span style={{ minWidth: 0 }}><b>{ownText(d.title)}</b><small style={{ display: 'block' }}>{ownText(REPORT_SOURCES[d.source].label)} · {tr(`ui.report_defs.area_${d.area.toLowerCase()}`)}</small></span>
            <span className="tgrow" style={{ flexWrap: 'nowrap', flexShrink: 0 }}>
              <button type="button" className="btn sm" onClick={() => setOpen(open === i ? null : i)}>{open === i ? tr('ui.report_defs.close') : tr(disabled ? 'ui.report_defs.see' : 'ui.report_defs.edit')}</button>
              {!disabled && <button type="button" className="btn sm" onClick={() => { onChange(value.filter((_, j) => j !== i)); setOpen(null); }}>{tr('ui.report_defs.remove')}</button>}
            </span>
          </div>
          {open === i && <One def={d} others={value.filter((_, j) => j !== i).map((x) => x.key)} studentFields={studentFields} disabled={disabled} onChange={(x) => put(i, x)} />}
        </div>
      ))}
      {!disabled && value.length < 60 && (() => {
        const button = (alone: boolean) => <button type="button" className="btn sm" style={alone ? { marginTop: 8, alignSelf: 'flex-start' } : undefined} onClick={add}>{tr('ui.report_defs.add')}</button>;
        const left = presets.filter((p) => !value.some((d) => d.key === p.key));
        if (!left.length) return button(true);
        return <div className="fend" style={{ marginTop: 8 }}>{button(false)}<div style={{ minWidth: 0, maxWidth: '100%' }}><SelectField fit label={tr('ui.settings.add_from_pack')} value=""
          options={[{ value: '', label: tr('ui.settings.choose') }, ...left.map((p) => ({ value: p.key, label: ownText(p.title) }))]}
          onChange={(k) => { const p = left.find((x) => x.key === k); if (p) onChange([...value, structuredClone(p)]); }} /></div></div>;
      })()}
    </div>
  );
}

function One({ def, others, studentFields, disabled, onChange }: { def: ReportDef; others: string[]; studentFields: { key: string; label: string }[]; disabled?: boolean; onChange: (d: ReportDef) => void }) {
  const src = REPORT_SOURCES[def.source] as ReportSource;
  const fields = [...Object.entries(src.fields).map(([key, f]) => ({ key, label: ownText(f.label), kind: f.kind })),
    ...(src.custom ? studentFields.map((f) => ({ key: `custom.${f.key}`, label: f.label, kind: 'text' as const })) : [])];
  const name = (k: string) => fields.find((f) => f.key === k)?.label ?? ownText(fieldLabel(def.source, k));
  const numbers = fields.filter((f) => f.kind === 'money' || f.kind === 'number');
  const shape: Shape = def.group ? 'group' : def.pivot ? 'pivot' : 'list';
  const set = (p: Partial<ReportDef>) => onChange({ ...def, ...p });
  const setShape = (s: Shape) => { const { group: _g, pivot: _p, ...rest } = def; onChange(s === 'group' ? { ...rest, group: { count: tr('ui.report_defs.count_default'), sum: [], avg: [] } } : s === 'pivot' ? { ...rest, pivot: { across: fields[0]!.key, value: fields[1]?.key ?? fields[0]!.key, total: '' } } : rest); };
  const setWhere = (i: number, w: Partial<ReportFilter>) => set({ where: def.where.map((x, j) => (j === i ? { ...x, ...w } : x)) });
  const tick = (list: string[], k: string, on: boolean) => (on ? [...list, k] : list.filter((x) => x !== k));
  const opts = (list: { key: string; label: string }[]) => list.map((f) => ({ value: f.key, label: f.label }));
  return (
    <div className="stack" style={{ marginTop: 10 }}>
      <Field label={tr('ui.report_defs.title')} value={def.title} maxLength={80} disabled={disabled} placeholder={tr('ui.report_defs.title_example')}
        onChange={(title) => set({ title, ...(others.includes(slug(title)) ? {} : { key: def.key.startsWith('my-report') ? slug(title) : def.key }) })} />
      <AreaField label={tr('ui.report_defs.blurb')} value={def.blurb} rows={2} maxLength={300} disabled={disabled} placeholder={tr('ui.report_defs.blurb_example')} onChange={(blurb) => set({ blurb })} />
      <div className="two">
        <SelectField label={tr('ui.report_defs.area')} value={def.area} disabled={disabled} onChange={(a) => set({ area: a as ReportDef['area'] })}
          options={REPORT_AREAS.map((a) => ({ value: a, label: tr(`ui.report_defs.area_${a.toLowerCase()}`) }))} />
        <SelectField label={tr('ui.report_defs.source')} value={def.source} disabled={disabled}
          onChange={(s) => { const k = s as ReportSourceKey; const first = Object.keys(REPORT_SOURCES[k].fields); const { group: _g, pivot: _p, ...rest } = def; onChange({ ...rest, source: k, columns: first.slice(0, 2), where: [], sort: [] }); }}
          options={REPORT_SOURCE_KEYS.map((k) => ({ value: k, label: ownText(REPORT_SOURCES[k].label) }))} />
      </div>
      <div>
        <div className="lbl" style={{ marginBottom: 6 }}>{tr(shape === 'list' ? 'ui.report_defs.columns' : shape === 'group' ? 'ui.report_defs.grouped_by' : 'ui.report_defs.down_the_side')}</div>
        <div className="tgrow" style={{ flexWrap: 'wrap' }}>
          {def.columns.map((k) => (
            <span key={k} className="chip">{name(k)}{!disabled && def.columns.length > 1 && <button type="button" className="btn sm" style={{ marginInlineStart: 6 }} aria-label={tr('ui.report_defs.remove_column', { name: name(k) })} onClick={() => set({ columns: def.columns.filter((x) => x !== k) })}>×</button>}</span>
          ))}
        </div>
        {!disabled && def.columns.length < 40 && <div style={{ marginTop: 8 }}><SelectField label={tr('ui.report_defs.add_column')} value="" onChange={(k) => k && set({ columns: [...def.columns, k] })}
          options={[{ value: '', label: tr('ui.report_defs.choose') }, ...opts(fields.filter((f) => !def.columns.includes(f.key)))]} /></div>}
      </div>
      <Segmented label={tr('ui.report_defs.shape')} value={shape} onChange={(s) => !disabled && setShape(s)}
        options={[{ value: 'list', label: tr('ui.report_defs.shape_list') }, { value: 'group', label: tr('ui.report_defs.shape_group') }, { value: 'pivot', label: tr('ui.report_defs.shape_pivot') }]} />
      {def.group && <>
        <div className="two">
          <Field label={tr('ui.report_defs.count')} value={def.group.count} maxLength={40} disabled={disabled} placeholder={tr('ui.report_defs.count_default')} onChange={(count) => set({ group: { ...def.group!, count } })} />
          <SelectField label={tr('ui.report_defs.counts')} value={def.group.countOf ?? ''} disabled={disabled} onChange={(k) => { const { countOf: _c, ...g } = def.group!; set({ group: k ? { ...g, countOf: k } : g }); }}
            options={[{ value: '', label: tr('ui.report_defs.counts_rows') }, ...fields.map((f) => ({ value: f.key, label: tr('ui.report_defs.counts_of', { name: f.label }) }))]} />
        </div>
        {numbers.length > 0 && <div className="tgrow" style={{ flexWrap: 'wrap' }}>
          {numbers.map((f) => <Checkbox key={`s${f.key}`} checked={def.group!.sum.includes(f.key)} disabled={disabled} label={tr('ui.report_defs.total_of', { name: f.label })} onChange={(on) => set({ group: { ...def.group!, sum: tick(def.group!.sum, f.key, on) } })} />)}
          {numbers.map((f) => <Checkbox key={`a${f.key}`} checked={def.group!.avg.includes(f.key)} disabled={disabled} label={tr('ui.report_defs.average_of', { name: f.label })} onChange={(on) => set({ group: { ...def.group!, avg: tick(def.group!.avg, f.key, on) } })} />)}
        </div>}
      </>}
      {def.pivot && <>
        <div className="two">
          <SelectField label={tr('ui.report_defs.across')} value={def.pivot.across} disabled={disabled} onChange={(across) => set({ pivot: { ...def.pivot!, across } })} options={opts(fields)} />
          <SelectField label={tr('ui.report_defs.in_each_cell')} value={def.pivot.value} disabled={disabled} onChange={(v) => set({ pivot: { ...def.pivot!, value: v } })} options={opts(fields)} />
        </div>
        <div className="two">
          <Field label={tr('ui.report_defs.total')} value={def.pivot.total} maxLength={40} disabled={disabled} placeholder={tr('ui.report_defs.total_example')} onChange={(total) => set({ pivot: { ...def.pivot!, total } })} />
          <SelectField label={tr('ui.report_defs.total_adds')} value={def.pivot.sumOf ?? ''} disabled={disabled} onChange={(k) => { const { sumOf: _s, ...p } = def.pivot!; set({ pivot: k ? { ...p, sumOf: k } : p }); }}
            options={[{ value: '', label: tr('ui.report_defs.total_counts') }, ...opts(numbers)]} />
        </div>
      </>}
      <div>
        <div className="lbl" style={{ marginBottom: 6 }}>{tr('ui.report_defs.only')}</div>
        {!def.where.length && <p className="help" style={{ margin: 0 }}>{tr('ui.report_defs.every_row')}</p>}
        {def.where.map((w, i) => (
          <div key={i} className="fend" style={{ gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 140 }}><SelectField label={tr('ui.report_defs.field')} value={w.field} disabled={disabled} onChange={(field) => setWhere(i, { field })} options={opts(fields)} /></div>
            <div style={{ flex: 1, minWidth: 140 }}><SelectField label={tr('ui.report_defs.op')} value={w.op} disabled={disabled} onChange={(op) => setWhere(i, { op: op as ReportFilter['op'] })} options={OPS.map((o) => ({ value: o, label: tr(`ui.report_defs.op_${o}`) }))} /></div>
            {w.op !== 'empty' && w.op !== 'filled' && <div style={{ flex: 1, minWidth: 140 }}><Field label={tr('ui.report_defs.value')} disabled={disabled} placeholder={tr(w.op === 'in' || w.op === 'notIn' ? 'ui.report_defs.values_example' : 'ui.report_defs.value_example')}
              value={Array.isArray(w.value) ? w.value.join(', ') : String(w.value ?? '')} onChange={(v) => setWhere(i, { value: w.op === 'in' || w.op === 'notIn' ? v.split(',').map((x) => x.trim()).filter(Boolean) : v })} /></div>}
            {!disabled && <button type="button" className="btn sm" onClick={() => set({ where: def.where.filter((_, j) => j !== i) })}>{tr('ui.report_defs.remove')}</button>}
          </div>
        ))}
        {!disabled && def.where.length < 10 && <button type="button" className="btn sm" style={{ marginTop: 8 }} onClick={() => set({ where: [...def.where, { field: fields[0]!.key, op: 'is', value: '' }] })}>{tr('ui.report_defs.add_filter')}</button>}
      </div>
      <div className="fend" style={{ gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 180 }}><SelectField label={tr('ui.report_defs.order')} value={def.sort[0]?.field ?? ''} disabled={disabled} onChange={(k) => set({ sort: k ? [{ field: k, desc: def.sort[0]?.desc ?? false }] : [] })}
          options={[{ value: '', label: tr('ui.report_defs.order_columns') }, ...opts(fields)]} /></div>
        {def.sort[0] && <Checkbox checked={def.sort[0].desc} disabled={disabled} label={tr('ui.report_defs.largest_first')} onChange={(desc) => set({ sort: [{ ...def.sort[0]!, desc }] })} />}
      </div>
      <div className="two">
        <SelectField label={tr('ui.report_defs.period')} value={def.period} disabled={disabled} onChange={(p) => set({ period: p as ReportDef['period'] })}
          options={(['all', 'today', 'month', 'year'] as const).map((p) => ({ value: p, label: tr(`ui.report_defs.period_${p}`) }))} />
        <NumberField label={tr('ui.report_defs.limit')} value={def.limit ? String(def.limit) : ''} min={1} max={1000} disabled={disabled} placeholder={tr('ui.report_defs.limit_example')} onChange={(v) => set({ limit: v ? Number(v) : undefined })} />
      </div>
    </div>
  );
}
