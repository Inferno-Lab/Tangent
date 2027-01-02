import { ADDRESS_PART_EXAMPLES, customText, docKeys, fmtDate, listLabel, listOptions, packExample, schoolCountry, tx, type AddressFormat, type AddressParts, type CustomValue, type CustomValues, type FieldDef } from '@tangent/contracts';
import { Checkbox, DateField, NumberField } from './fields';
import { AreaField, Field, PhoneField, SelectField } from './forms';
import { currentLanguage, t as tr } from './i18n';

const labelOf = (f: FieldDef) => f.names?.[currentLanguage()] || tx(f.label);
/** An example stands in the empty box; one too long to be read whole there (a school may write 60 letters) is read under it. */
const exampleIn = (example: string, hint: string) => example.length > 24
  ? { box: undefined, under: [hint, tr('ui.custom_fields.for_example', { example })].filter(Boolean).join(' ') } : { box: example || undefined, under: hint || undefined };

/**
 * The school's own fields on a form (§3.6.3), each drawn by its kind. Values go back as they are typed; the server checks and
 * keeps them. `errors` are the server's, keyed `custom.<key>`.
 */
export function CustomFieldInputs({ defs, values, onChange, errors = {}, disabled }: {
  defs: readonly FieldDef[]; values: CustomValues; onChange: (v: CustomValues) => void; errors?: Record<string, string>; disabled?: boolean;
}) {
  if (!defs.length) return null;
  const set = (k: string, v: CustomValue) => onChange({ ...values, [k]: v });
  return (
    <div className="two" style={{ flexWrap: 'wrap' }}>
      {defs.map((f) => {
        const label = f.required ? labelOf(f) : tr('ui.custom_fields.optional', { label: labelOf(f) });
        const v = values[f.key];
        const error = errors[`custom.${f.key}`];
        const common = { label, error, disabled, hint: f.hint };
        const eg = exampleIn(f.example || packExample(schoolCountry(), 'field', f.key) || '', tx(f.hint || f.patternHint || ''));
        switch (f.kind) {
          case 'number':
            return <NumberField key={f.key} {...common} decimals placeholder={f.example || undefined} value={v === null || v === undefined ? '' : String(v)} onChange={(x) => set(f.key, x === '' ? null : Number(x))} />;
          case 'date':
            return <DateField key={f.key} {...common} value={typeof v === 'string' ? v : ''} onChange={(x) => set(f.key, x || null)} />;
          case 'yesno':
            return <div key={f.key} className="fld"><Checkbox checked={v === true} disabled={disabled} label={label} onChange={(x) => set(f.key, x)} />{error && <div className="emsg">{error}</div>}</div>;
          case 'choice':
            return <SelectField key={f.key} label={label} error={error} disabled={disabled} value={typeof v === 'string' ? v : ''} onChange={(x) => set(f.key, x || null)}
              options={[{ value: '', label: tr('ui.custom_fields.not_given') }, ...listOptions(f.options, typeof v === 'string' ? v : null).map((o) => ({ value: o.key, label: listLabel([o], o.key, currentLanguage()) }))]} />;
          case 'multi': {
            const on = Array.isArray(v) ? v : [];
            return (
              <div key={f.key} className="fld" role="group" aria-label={label}>
                <label>{label}</label>
                <div className="tgrow">{listOptions(f.options, null).map((o) => {
                  const picked = on.includes(o.key);
                  return <button key={o.key} type="button" className={`chip ${picked ? 'v' : ''}`} aria-pressed={picked} disabled={disabled} onClick={() => set(f.key, picked ? on.filter((x) => x !== o.key) : [...on, o.key])}>{listLabel([o], o.key, currentLanguage())}</button>;
                })}</div>
                {error && <div className="emsg">{error}</div>}
              </div>
            );
          }
          case 'phone':
            // The school's country decides what a local number looks like, as the server checks it.
            return <PhoneField key={f.key} {...common} country={schoolCountry()} value={typeof v === 'string' ? v : ''} onChange={(x) => set(f.key, x)} />;
          default:
            if (f.document) {
              const k = docKeys(f.key);
              return (
                <div key={f.key} className="fld" role="group" aria-label={label} style={{ gridColumn: '1 / -1' }}>
                  <div className="two">
                    <Field {...common} placeholder={eg.box} hint={eg.under} maxLength={200}
                      format={f.pattern ? { pattern: f.pattern, message: tx(f.patternHint ?? '') || tr('ui.custom_fields.not_right') } : undefined}
                      value={typeof v === 'string' ? v : ''} onChange={(x) => set(f.key, x)} />
                    <Field label={tr('ui.custom_fields.issued_by', { label: labelOf(f) })} placeholder={tr('ui.custom_fields.issued_by_example')} error={errors[`custom.${k.by}`]} disabled={disabled} maxLength={120}
                      value={typeof values[k.by] === 'string' ? (values[k.by] as string) : ''} onChange={(x) => set(k.by, x)} />
                  </div>
                  <div className="two">
                    <DateField label={tr('ui.custom_fields.valid_until', { label: labelOf(f) })} error={errors[`custom.${k.until}`]} disabled={disabled}
                      value={typeof values[k.until] === 'string' ? (values[k.until] as string) : ''} onChange={(x) => set(k.until, x || null)} />
                  </div>
                </div>
              );
            }
            // A long answer gets a box of lines across the row.
            if (f.kind === 'longText') return <div key={f.key} style={{ gridColumn: '1 / -1' }}><AreaField {...common} hint={tx(f.hint || '') || undefined} rows={3} maxLength={2000}
              placeholder={f.example || packExample(schoolCountry(), 'field', f.key) || undefined} value={typeof v === 'string' ? v : ''} onChange={(x) => set(f.key, x)} /></div>;
            return <Field key={f.key} {...common} placeholder={eg.box} hint={eg.under} type={f.kind === 'email' ? 'email' : 'text'} maxLength={200}
              format={f.pattern ? { pattern: f.pattern, message: tx(f.patternHint ?? '') || tr('ui.custom_fields.not_right') } : undefined}
              value={typeof v === 'string' ? v : ''} onChange={(x) => set(f.key, x)} />;
        }
      })}
    </div>
  );
}

/** A record's custom values as lines to read (only the fields that have a value). */
export function customLines(defs: readonly FieldDef[], values: CustomValues | undefined): { label: string; text: string }[] {
  return defs.flatMap((f) => {
    const line = { label: labelOf(f), text: customText(f, values?.[f.key], currentLanguage()) };
    if (!f.document) return [line];
    const k = docKeys(f.key), by = values?.[k.by], until = values?.[k.until];
    return [line, { label: tr('ui.custom_fields.issued_by', { label: line.label }), text: typeof by === 'string' ? by : '' },
      { label: tr('ui.custom_fields.valid_until', { label: line.label }), text: typeof until === 'string' ? fmtDate(until) : '' }];
  }).filter((l) => l.text);
}

/**
 * An address in the country's parts (people.addressFormat), under the names people there know. `errors` are the server's,
 * keyed `address.<part>`.
 */
export function AddressFields({ format, parts, onChange, errors = {}, optional }: {
  format: AddressFormat; parts: AddressParts; onChange: (v: AddressParts) => void; errors?: Record<string, string>; optional?: boolean;
}) {
  return (
    <div className="two" style={{ flexWrap: 'wrap' }}>
      {format.map((p) => {
        const eg = exampleIn(p.example || packExample(schoolCountry(), 'address', p.key) || ADDRESS_PART_EXAMPLES[p.key] || '', tx(p.patternHint ?? ''));
        return <Field key={p.key} label={optional ? tr('ui.custom_fields.optional', { label: tx(p.label) }) : tx(p.label)} value={parts[p.key] ?? ''} maxLength={120}
          placeholder={eg.box} hint={eg.under} error={errors[`address.${p.key}`]}
          format={p.pattern ? { pattern: p.pattern, message: tx(p.patternHint ?? '') || tr('ui.custom_fields.not_right') } : undefined}
          onChange={(v) => onChange({ ...parts, [p.key]: v })} />;
      })}
    </div>
  );
}
