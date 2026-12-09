import type { IconName } from './Icon';
import { Icon } from './Icon';
import { useEffect, useId, useLayoutEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { Select } from './Select';
import { languageLabel, phoneExample, toE164 } from '@tangent/contracts';
import { catalogueLanguages, chooseLanguage, currentLanguage, t as tr } from './i18n';

/** A counter that flips between two classes, so the same error can vibrate again each time it is hit. */
export function useShake(): { cls: string; hit: () => void } {
  const [n, setN] = useState(0);
  return { cls: n ? `shk${n}` : '', hit: () => setN((x) => (x === 1 ? 2 : 1)) };
}

const WARN = 'warning';

export function ErrorLine({ children }: { children: ReactNode }) {
  return (
    <div className="emsg" role="alert">
      <Icon name={WARN} />
      {children}
    </div>
  );
}

/**
 * What a failed save says, by field: the fields the server named, a schema's own issues, or the message under `_`. A nested
 * field (contact.phone) is also there by its last name, which is how forms keep it; a row of a list is not.
 */
export function problem(e: unknown): Record<string, string> {
  const { fields, issues, message } = (e ?? {}) as { fields?: Record<string, string>; issues?: { path: (string | number)[]; message: string }[]; message?: string };
  const named = issues?.length ? Object.fromEntries(issues.map((i) => [i.path.join('.') || '_', i.message])) : fields;
  if (!named || !Object.keys(named).length) return { _: message || tr('ui.use_login.something_went_wrong_try_again') };
  return { ...Object.fromEntries(Object.entries(named).filter(([k]) => k.includes('.') && !/\.\d/.test(k)).map(([k, v]) => [k.slice(k.lastIndexOf('.') + 1), v])), ...named };
}

/** The end of every form: what went wrong that no field above says (the general message, or a field this form does not have). */
export function FormError({ err }: { err: Record<string, string | undefined> }) {
  const at = useRef<HTMLDivElement>(null);
  const [rest, setRest] = useState('');
  useLayoutEffect(() => {
    const form = at.current?.closest('[role=dialog],form,section,.card') ?? document.body;
    const said = [...form.querySelectorAll('.emsg')].filter((m) => !at.current?.contains(m)).map((m) => m.textContent ?? '');
    setRest([...new Set(Object.values(err))].filter((m): m is string => !!m && !said.some((x) => x.includes(m))).join(' '));
  }, [err]);
  return <div ref={at} hidden={!rest}>{rest && <ErrorLine>{rest}</ErrorLine>}</div>;
}

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'type'> {
  /** Text-like only: dates, times, numbers, colours, ticks and files have their own fields (DateField, TimeField…). */
  type?: 'text' | 'email' | 'tel' | 'password' | 'search' | 'url';
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  hint?: string;
  icon?: IconName;
  /** A shape the value must have (an ID number's or a postcode's in the school's country), checked when the field is left,
   *  the way the server checks it: without the spaces and dashes people type between groups, in capitals. */
  format?: { pattern: string; message: string };
}

/** Whether [value] has the [pattern] shape, compared as the server compares it (packages/contracts/src/fields.ts). */
export const fitsFormat = (value: string, pattern: string): boolean => new RegExp(pattern).test(value.replace(/[\s-]/g, '').toUpperCase());

// What an email address looks like to every server it will be sent through: one @, a dot in the domain, no spaces.
const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

/**
 * A labelled input. The error turns it red, makes it vibrate, and says what to do. An email field checks itself when the
 * person leaves it, the way the server will.
 */
export function Field({ label, value, onChange, error, hint, icon, onBlur, format, ...rest }: FieldProps) {
  const id = useId();
  const [left, setLeft] = useState(false);
  const [peek, setPeek] = useState(false);
  const typed = value.trim();
  const own = !left || !typed ? ''
    : rest.type === 'email' && !EMAIL.test(typed) ? tr('ui.forms.email_invalid')
    : format && !fitsFormat(typed, format.pattern) ? format.message : '';
  error = error || own || undefined;
  return (
    <div className="fld">
      {label && <label htmlFor={id}>{label}</label>}
      <div className={`inp ${error ? 'err shake' : ''}`}>
        {icon && <Icon name={icon} />}
        <input id={id} value={value} onChange={(e) => { setLeft(false); onChange(e.target.value); }} onBlur={(e) => { setLeft(true); onBlur?.(e); }} aria-invalid={!!error} aria-describedby={error || hint ? `${id}-m` : undefined} {...rest} type={peek && rest.type === 'password' ? 'text' : rest.type}
          // An email box shows the shape of an address when the page gives no example of its own.
          placeholder={rest.disabled ? '–' : rest.placeholder ?? (rest.type === 'email' ? tr('ui.forms.email_example') : undefined)} />
        {/* A password can be looked at while it is typed, as on the sign-in page. */}
        {rest.type === 'password' && <button type="button" className="eye" aria-pressed={peek} aria-label={peek ? tr('ui.use_login.hide_password') : tr('ui.use_login.show_password')} onClick={() => setPeek((x) => !x)}><Icon name={peek ? 'hide' : 'show'} /></button>}
      </div>
      {error ? <div id={`${id}-m`}><ErrorLine>{error}</ErrorLine></div> : hint ? <div id={`${id}-m`} className="help">{hint}</div> : null}
    </div>
  );
}

/**
 * A phone number, checked when the person leaves the field the way the server checks it: a local number in the school's
 * `country`, or any number written with its country code. The hint shows the form it is saved in.
 */
export function PhoneField({ country, value, onChange, error, hint, ...rest }: Omit<FieldProps, 'type'> & { country: string }) {
  const [left, setLeft] = useState(false);
  const typed = value.trim();
  const e164 = typed ? toE164(typed, country) : null;
  const own = left && typed && !e164 ? (country ? tr('ui.forms.phone_invalid', { example: phoneExample(country) }) : tr('ui.forms.phone_needs_code')) : '';
  return (
    <Field type="tel" inputMode="tel" autoComplete="tel" maxLength={24} placeholder={phoneExample(country)} value={value} onBlur={() => setLeft(true)}
      onChange={(v) => { setLeft(false); onChange(v); }} error={error || own || undefined}
      hint={e164 && e164 !== typed.replace(/[\s()-]/g, '') ? tr('ui.forms.phone_saved_as', { n: e164 }) : hint} {...rest} />
  );
}

interface SelectProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  error?: string;
  disabled?: boolean;
  /** As wide as its longest choice, so no choice is cut and rows of the same choices line up (in any language). */
  fit?: boolean;
}

export function SelectField({ label, value, onChange, options, error, disabled, fit }: SelectProps) {
  const id = useId();
  // ch is a little wider than an average letter, so the longest label fits beside the chevron; on a narrow screen the box
  // still shrinks to its row (the width is wanted, not forced).
  const longest = fit ? Math.max(0, ...options.map((o) => o.label.length)) : 0;
  return (
    <div className="fld" style={fit ? { width: `max(140px, calc(${longest}ch + 64px))`, maxWidth: '100%' } : undefined}>
      {label && <label htmlFor={id}>{label}</label>}
      <Select id={id} value={value} onChange={onChange} options={options} invalid={!!error} disabled={disabled} className={error ? 'shake' : ''} />
      {error && <ErrorLine>{error}</ErrorLine>}
    </div>
  );
}

/**
 * The language this person reads the app in, from the languages it has words in: on every signed-in account page (admin and
 * console), so it can always be changed after the sign-in page. `onPick` saves it to the account first (the admin's prefs).
 */
export function LanguageField({ onPick }: { onPick?: (code: string) => Promise<unknown> }) {
  const [langs, setLangs] = useState<string[]>([currentLanguage()]);
  useEffect(() => { void catalogueLanguages().then((l) => setLangs(l.includes(currentLanguage()) ? l : [currentLanguage(), ...l])); }, []);
  const pick = (code: string) => void (onPick?.(code) ?? Promise.resolve()).catch(() => undefined).finally(() => chooseLanguage(code));
  return <SelectField label={tr('ui.settings.language')} value={currentLanguage()} onChange={pick} options={langs.map((l) => ({ value: l, label: languageLabel(l) }))} fit />;
}

/** A multi-line input in the same box as Field: notes, reasons, answers. */
export function AreaField({ label, value, onChange, error, hint, rows = 4, ...rest }: { label: string; value: string; onChange: (v: string) => void; error?: string; hint?: string; rows?: number; maxLength?: number; placeholder?: string; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="fld">
      {label && <label htmlFor={id}>{label}</label>}
      <div className={`inp ${error ? 'err shake' : ''}`} style={{ height: 'auto', alignItems: 'stretch' }}>
        <textarea id={id} className="ta" rows={rows} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} style={{ padding: '12px 0', resize: 'vertical', width: '100%', font: '400 15px/1.5 var(--fb)' }} {...rest} placeholder={rest.disabled ? '–' : rest.placeholder} />
      </div>
      {error ? <div className="emsg" role="alert">{error}</div> : hint ? <div className="help">{hint}</div> : null}
    </div>
  );
}
