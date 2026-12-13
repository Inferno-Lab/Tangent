import { describe, expect, it } from 'vitest';
import { COUNTRY_PACKS } from './packs.js';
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
