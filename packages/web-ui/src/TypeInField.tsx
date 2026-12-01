import { useEffect, useRef, useState, type ReactNode } from 'react';
import { isLanguage, languageLabel } from '@tangent/contracts';
import { SelectField } from './forms';
import { t } from './i18n';
import { TYPE_IN, typeIn, typeWord } from './typeIn';

const SAVED = 'tangent.typeIn';
const saved = (): string => { try { return localStorage.getItem(SAVED) ?? ''; } catch { return ''; } };

/** Writes a value into a field the way typing does, so React's onChange sees it, and puts the caret back. */
function put(el: HTMLInputElement | HTMLTextAreaElement, text: string, caret: number): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, text);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.setSelectionRange(caret, caret);
}

/**
 * "Type in": the text fields inside are written in the chosen language whatever the keyboard or the page's language. Each word
 * typed by its sound in English letters becomes that script when a space or punctuation ends it (and the last one when the
 * field is left); a keyboard that already writes the script is left alone. The choice is kept on this browser.
 */
export function TypeInField({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState(saved);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || !TYPE_IN[lang]) return;
    const field = (e: Event) => (e.target instanceof HTMLTextAreaElement || (e.target instanceof HTMLInputElement && e.target.type === 'text') ? e.target : null);
    const onInput = (e: Event) => {
      const f = field(e);
      if (!f || (e as InputEvent).isComposing || f.selectionStart !== f.selectionEnd) return;
      const next = typeIn(f.value, f.selectionStart ?? f.value.length, lang);
      if (next) put(f, next.text, next.caret);
    };
    const onLeave = (e: Event) => {
      const f = field(e);
      const next = f && typeIn(f.value, f.value.length, lang, true);
      if (f && next) put(f, next.text, next.caret);
    };
    el.addEventListener('input', onInput);
    el.addEventListener('focusout', onLeave);
    return () => { el.removeEventListener('input', onInput); el.removeEventListener('focusout', onLeave); };
  }, [lang]);
  const pick = (v: string) => { setLang(v); try { localStorage.setItem(SAVED, v); } catch { /* kept for this visit only */ } };
  const options = [{ value: '', label: t('ui.type_in.keyboard') }, ...Object.keys(TYPE_IN).filter(isLanguage).map((code) => ({ value: code, label: languageLabel(code) }))];
  return (
    <div className="stack" ref={box}>
      <div>
        <SelectField label={t('ui.type_in.label')} value={lang} onChange={pick} options={options} fit />
        {TYPE_IN[lang] != null && <div className="help">{t('ui.type_in.hint', { example: typeWord('namaste', lang) })}</div>}
      </div>
      {children}
    </div>
  );
}
