import { describe, expect, it } from 'vitest';
import { COUNTRY_PACKS, STARTER_FEE_HEADS, packSettings } from './packs.js';
import { SchoolSettingsSchema } from './config.js';
import { CERTIFICATE_PLACEHOLDERS, CertificateTypes, type CertificateType } from './certificates.js';
import { docKeys, type CustomFieldsSetting } from './fields.js';
import { placeholdersIn } from './templates.js';

describe('country packs', () => {
  it('word certificates only with what that country can fill: the record, its own fields and its school numbers', () => {
    const bad: string[] = [];
    for (const [country, pack] of Object.entries(COUNTRY_PACKS)) {
      const types = pack['certificates.types'] as CertificateType[] | undefined;
      if (!types) continue;
      expect(CertificateTypes.safeParse(types).success, country).toBe(true);
      const fields = (pack['fields.custom'] ?? {}) as Partial<CustomFieldsSetting>;
      const known = new Set<string>([...CERTIFICATE_PLACEHOLDERS,
        ...(fields.student ?? []).flatMap((f) => (f.document ? [f.key, docKeys(f.key).by, docKeys(f.key).until] : [f.key]).map((k) => `custom.${k}`)),
        ...(fields.school ?? []).map((f) => `school.${f.key}`)]);
      for (const t of types) for (const p of placeholdersIn(t.text)) if (!known.has(p)) bad.push(`${country} ${t.key}: {${p}}`);
    }
    expect(bad).toEqual([]);
  });

  it('gives every country its school numbers, used by more than one pack', () => {
    const withNumbers = Object.entries(COUNTRY_PACKS).filter(([, p]) => ((p['fields.custom'] ?? {}) as Partial<CustomFieldsSetting>).school?.length).map(([c]) => c);
    expect(withNumbers.length).toBeGreaterThanOrEqual(2);
    expect(withNumbers.sort()).toEqual(Object.keys(COUNTRY_PACKS).sort());
  });
});

describe('fee packs', () => {
  it('give every country valid starter heads and fee settings', () => {
    for (const [country, heads] of Object.entries(STARTER_FEE_HEADS)) {
      expect(new Set(heads.map((h) => h.key)).size, country).toBe(heads.length);
      // The pack's tax certificate counts heads the starter list has.
      for (const k of (packSettings(country, '')['fees.taxStatementHeads'] as string[] | undefined) ?? []) expect(heads.map((h) => h.key), country).toContain(k);
      const v = packSettings(country, '');
      const shape = SchoolSettingsSchema.shape as Record<string, { safeParse: (x: unknown) => { success: boolean; error?: unknown } } | undefined>;
      for (const [k, x] of Object.entries(v)) expect(shape[k]?.safeParse(x).success ?? false, `${country} ${k}`).toBe(true);
    }
  });
});
