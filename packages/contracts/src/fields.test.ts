import { describe, expect, it } from 'vitest';
import { FieldDef, checkCustom, customText } from './fields.js';
import { COUNTRY_PACKS } from './packs.js';
import { setLocaleSource } from './locale.js';

describe('the school’s own fields', () => {
  const defs: FieldDef[] = [
    { key: 'diet', label: 'Diet', kind: 'choice', options: [{ key: 'veg', name: 'Vegetarian', names: { fr: 'Végétarien' } }] },
    { key: 'clubs', label: 'Clubs', kind: 'multi', options: [{ key: 'chess', name: 'Chess' }, { key: 'art', name: 'Art' }] },
    { key: 'pass', label: 'Bus pass', kind: 'yesno', required: true },
    { key: 'born', label: 'Born on', kind: 'date' },
  ];
  it('reads values as people type them and keeps them by key', () => {
    expect(checkCustom(defs, { diet: 'végétarien', clubs: 'Chess; art', pass: 'oui', born: '2014-02-03' }, true))
      .toEqual({ values: { diet: 'veg', clubs: ['chess', 'art'], pass: true, born: '2014-02-03' }, errors: {} });
  });
  it('names the field that is wrong, and asks for a needed one only on a new record', () => {
    expect(checkCustom(defs, { diet: 'Halal', born: '3 Feb' }, true).errors).toMatchObject({ diet: expect.any(String), born: expect.any(String), pass: expect.any(String) });
    expect(checkCustom(defs, { diet: 'veg' }, false).errors).toEqual({});
  });
  it('checks a country’s ID numbers by their format, whatever spaces and dashes are typed', () => {
    const ids = (COUNTRY_PACKS.AE!['fields.custom'] as { student: FieldDef[] }).student;
    expect(checkCustom(ids, { emirates_id: '784-1990-1234567-1' }, false).errors).toEqual({});
    expect(checkCustom(ids, { emirates_id: '123-4' }, false).errors.emirates_id).toMatch(/15 digits/);
  });
  it('writes a value back in the reader’s language', () => {
    expect(customText(defs[0]!, 'veg', 'fr')).toBe('Végétarien');
    expect(customText(defs[1]!, ['chess', 'art'])).toBe('Chess, Art');
  });
});

describe('a phone answer in the school’s own fields', () => {
  it('follows the school’s country, as every other phone field does', () => {
    const defs: FieldDef[] = [{ key: 'alt', label: 'Second phone', kind: 'phone' }];
    setLocaleSource(() => ({ country: 'GB' }));
    // Kept in full, as the field says while it is typed.
    expect(checkCustom(defs, { alt: '07700 900123' }, true)).toEqual({ values: { alt: '+447700900123' }, errors: {} });
    expect(checkCustom(defs, { alt: '12345' }, true).errors.alt).toBeTruthy();
    expect(checkCustom(defs, { alt: '+33 6 12 34 56 78' }, true).errors).toEqual({});
    setLocaleSource(() => undefined);
  });
});

describe('an ID document', () => {
  const passport: FieldDef = { key: 'passport', label: 'Passport number', kind: 'text', document: true };
  it('keeps who issued it and the day it runs out beside its number, and checks that day', () => {
    expect(checkCustom([passport], { passport: 'A1234567', passport__by: ' Passport Office ', passport__until: '2031-05-01' }, true))
      .toEqual({ values: { passport: 'A1234567', passport__by: 'Passport Office', passport__until: '2031-05-01' }, errors: {} });
    expect(checkCustom([passport], { passport__until: '1 May' }, false).errors).toHaveProperty('passport__until');
    // A field that is not a document keeps nothing else.
    expect(checkCustom([{ ...passport, document: undefined }], { passport: 'A1', passport__by: 'X' }, true).values).toEqual({ passport: 'A1' });
  });
  it('is a text field, and no key of the school’s own can take its place', () => {
    expect(FieldDef.safeParse({ ...passport, kind: 'date' }).success).toBe(false);
    expect(FieldDef.safeParse({ key: 'passport__by', label: 'X', kind: 'text' }).success).toBe(false);
  });
  it('is marked in every pack that has a passport', () => {
    for (const pack of Object.values(COUNTRY_PACKS)) {
      for (const f of Object.values((pack['fields.custom'] ?? {}) as Record<string, FieldDef[]>).flat()) if (f.key === 'passport') expect(f.document).toBe(true);
    }
  });
});
