import { describe, expect, it } from 'vitest';
import { formatExample, formatProblem, squashed, TAX_NUMBERS } from './formats.js';
import { COUNTRY_PACKS } from './packs.js';
import type { AddressFormat } from './address.js';
import type { CustomFieldsSetting } from './fields.js';

describe('country formats', () => {
  it('accepts every example it shows, in its own country', () => {
    for (const c of Object.keys(TAX_NUMBERS)) expect(formatProblem('taxNumber', formatExample('taxNumber', c), c), c).toBeNull();
    for (const c of ['GB', 'IN', 'US', 'AE', 'KE', 'FR']) expect(formatProblem('phone', formatExample('phone', c), c), c).toBeNull();
    expect(formatProblem('email', formatExample('email', 'GB'), 'GB')).toBeNull();
  });

  it('refuses a value of another country’s shape, and lets an empty one and an unknown country through', () => {
    expect(formatProblem('taxNumber', '22AAAAA0000A1Z5', 'GB')).toMatch(/VAT number/);
    expect(formatProblem('taxNumber', 'GB123456789', 'IN')).toMatch(/GSTIN/);
    expect(formatProblem('taxNumber', 'anything', 'KE')).toBeNull();
    expect(formatProblem('phone', '12', 'GB')).not.toBeNull();
    expect(formatProblem('email', 'office@school', 'GB')).not.toBeNull();
    expect(formatProblem('phone', '', 'GB')).toBeNull();
  });

  it('gives every address part and identity number in the country packs an example that fits its own pattern', () => {
    const bad: string[] = [];
    for (const [c, pack] of Object.entries(COUNTRY_PACKS)) {
      const parts = (pack['people.addressFormat'] as AddressFormat | undefined) ?? [];
      // Choices, dates and yes-or-no fields show their own; a box someone types in shows an example.
      const ids = Object.values((pack['fields.custom'] as CustomFieldsSetting | undefined) ?? {}).flat().filter((f) => ['text', 'number', 'longText'].includes(f.kind));
      for (const x of [...parts, ...ids]) {
        if (!x.example) bad.push(`${c} ${x.label}: no example`);
        else if (x.pattern && !new RegExp(x.pattern).test(squashed(x.example).replace(/\./g, ''))) bad.push(`${c} ${x.label}: ${x.example}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
