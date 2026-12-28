import { describe, expect, it } from 'vitest';
import { COUNTRY_PACKS, CURRICULA, PACK_CHOICES, ROLE_PACKS, STARTER_FEE_HEADS, rolesFor } from './packs.js';
import { packSettings } from './school-types.js';
import { PERMISSIONS, ROLE_TEMPLATES } from './permissions.js';
import { HOMEWORK_MARKS, structureFor, type AssessmentStructure } from './assessment.js';
import type { ListItem } from './lists.js';
import { SchoolSettingsSchema } from './config.js';
import { CERTIFICATE_PLACEHOLDERS, CertificateTypes, type CertificateType } from './certificates.js';
import { docKeys, type CustomFieldsSetting } from './fields.js';
import { placeholdersIn } from './templates.js';
import { BASE_REGISTERS } from './report-defs.js';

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

describe('registers in packs', () => {
  // A register added again under another key showed twice in Reports, under one title.
  it('each pack names every register once, by key and by title', () => {
    for (const [country, pack] of Object.entries(COUNTRY_PACKS)) {
      const regs = (pack['reports.registers'] ?? []) as { key: string; title: string }[];
      const twice = (xs: string[]) => xs.filter((x, i) => xs.indexOf(x) !== i);
      expect([country, twice(regs.map((r) => r.key)), twice(regs.map((r) => r.title))]).toEqual([country, [], []]);
    }
  });

  // The date sheet, the day book and the library's register were India's alone: a school elsewhere had none of them.
  it('every country, and a school with no pack, has the registers every school keeps', () => {
    const base = BASE_REGISTERS.map((r) => r.key);
    expect(base.length).toBeGreaterThan(10);
    const none = (SchoolSettingsSchema.shape['reports.registers'].parse(undefined) as { key: string }[]).map((r) => r.key);
    for (const [country, keys] of [...Object.keys(COUNTRY_PACKS).map((c) => [c, (packSettings(c, '')['reports.registers'] as { key: string }[] | undefined)?.map((r) => r.key) ?? none] as const), ['none', none] as const])
      expect([country, base.filter((k) => !keys.includes(k))]).toEqual([country, []]);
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

  it('make the year’s result only from kinds of exam and subject the school then has, and keep the usual kinds', () => {
    const usual = SchoolSettingsSchema.shape['exams.types'].parse(undefined) as ListItem[];
    let seen = 0;
    for (const c of CURRICULA) for (const country of c.countries ?? Object.keys(COUNTRY_PACKS)) {
      const v = packSettings(country, c.key);
      // Every value a country and board give together is one the settings take.
      const shape = SchoolSettingsSchema.shape as Record<string, { safeParse: (x: unknown) => { success: boolean } } | undefined>;
      for (const [k, x] of Object.entries(v)) expect(shape[k]?.safeParse(x).success ?? false, `${country} ${c.key} ${k}`).toBe(true);
      // A layout prints for wings the school starts with, or it never prints.
      const wings = ((v['classes.wings'] ?? []) as { key: string }[]).map((w) => w.key);
      for (const t of Object.values((v['documents.templates'] ?? {}) as Record<string, { blocks: { wings?: string[] }[] }>)) for (const b of t.blocks) expect(wings, `${country} ${c.key}`).toEqual(expect.arrayContaining(b.wings ?? []));
      const types = SchoolSettingsSchema.shape['exams.types'].parse(v['exams.types']) as ListItem[];
      // Exams already made and marks moved in name these: a pack adds kinds, never takes one away.
      expect(types, c.key).toEqual(expect.arrayContaining(usual));
      const list = SchoolSettingsSchema.shape['exams.structures'].parse(v['exams.structures']) as AssessmentStructure[];
      if (!list.length) continue;
      seen++;
      // Marked homework is a source every school has, beside its kinds of exam.
      const kinds = [...types.map((t) => t.key), HOMEWORK_MARKS];
      const subjects = ((v['classes.subjectKinds'] ?? []) as ListItem[]).map((k) => k.key);
      for (const st of list) {
        expect(kinds, `${c.key} ${st.key}`).toEqual(expect.arrayContaining([...st.parts.flatMap((p) => p.kinds), ...(st.retakeKind ? [st.retakeKind] : [])]));
        expect(subjects, `${c.key} ${st.key}`).toEqual(expect.arrayContaining(st.subjectKinds));
      }
    }
    expect(seen).toBe(3);
    for (const board of ['CBSE', 'ICSE', 'State']) {
      const list = packSettings('IN', board)['exams.structures'] as AssessmentStructure[];
      // RTE: 1 to 8 move up, 5 and 8 may be held back only after a re-exam; 9 on, by the board.
      expect(Array.from({ length: 12 }, (_, i) => structureFor(list, i + 1)?.detention), board).toEqual(['never', 'never', 'never', 'never', 'afterRetake', 'never', 'never', 'afterRetake', 'yes', 'yes', 'yes', 'yes']);
    }
  });
});

describe('pack choices', () => {
  it('offers only values its setting accepts, and the pack’s own value among them', () => {
    const shape = SchoolSettingsSchema.shape as Record<string, { safeParse: (v: unknown) => { success: boolean } }>;
    for (const [country, keys] of Object.entries(PACK_CHOICES)) for (const [key, choices] of Object.entries(keys)) {
      for (const [value] of choices) expect(shape[key]!.safeParse(value).success, `${country} ${key} ${value}`).toBe(true);
      const own = COUNTRY_PACKS[country]?.[key];
      if (own !== undefined) expect(choices.map(([v]) => v), `${country} ${key}`).toContain(own);
    }
  });
});

describe('a country’s starting roles', () => {
  it('rename only the roles the console kept, add the country’s own once, and grant only real permissions', () => {
    const known = new Set<string>(PERMISSIONS);
    for (const [country, pack] of Object.entries(ROLE_PACKS)) {
      for (const { key } of pack.names) expect(ROLE_TEMPLATES.some((r) => r.key === key), `${country} renames ${key}`).toBe(true);
      for (const r of pack.add) for (const p of r.permissions) expect(known.has(p), `${r.key}: ${p}`).toBe(true);
      const roles = rolesFor(country, ROLE_TEMPLATES);
      expect(new Set(roles.map((r) => r.key)).size).toBe(roles.length);
      expect(rolesFor(country, roles)).toEqual(roles);
    }
    expect(rolesFor('IN', ROLE_TEMPLATES).find((r) => r.key === 'front_desk')!.name).toBe('Receptionist');
    // A name the console changed stays the console's.
    const own = ROLE_TEMPLATES.map((r) => (r.key === 'front_desk' ? { ...r, name: 'Gate desk' } : r));
    expect(rolesFor('IN', own).find((r) => r.key === 'front_desk')!.name).toBe('Gate desk');
    expect(rolesFor('ZZ', ROLE_TEMPLATES)).toBe(ROLE_TEMPLATES);
  });
});

describe('pack coverage (docs/module-plan.md §7)', () => {
  // A setting one country alone has: what it stands for has no counterpart elsewhere. Anything else a pack fills is the engine's
  // to serve every country, so a second pack fills it too, or it was written for one country.
  const NATIONAL: Record<string, string> = {
    'documents.templates': 'the Indian boards’ report card and the NEP progress card; other countries use the starting layout',
    'calendar.weeksOffDay': 'the 2nd and 4th Saturdays off', 'calendar.weeksOff': 'the 2nd and 4th Saturdays off',
    'visitors.pickupPhoto': 'the boards’ rule that a collector is photographed',
    'year.rollOrder': 'roll numbers, which other countries’ schools do not give',
    'tax.code': 'GST’s service code', 'tax.codeLabel': 'GST’s service code', 'tax.split': 'GST split into CGST and SGST',
    'fees.categories': 'the RTE free seat', 'syllabus.goals': 'the national foundation stage’s curricular goals',
    'attendance.registers': 'England’s morning and afternoon registers', 'attendance.pmFrom': 'England’s morning and afternoon registers',
    'vocab.words': 'British words (pupil, form, head teacher); the starting words are the ones the others use',
  };
  const by = new Map<string, string[]>();
  for (const [country, pack] of Object.entries(COUNTRY_PACKS)) for (const key of Object.keys(pack)) by.set(key, [...(by.get(key) ?? []), country]);

  it('has every setting a pack fills filled by a second pack, or named as one country’s own', () => {
    expect([...by].filter(([key, countries]) => countries.length < 2 && !NATIONAL[key]).map(([key, c]) => `${key} (${c.join(', ')})`)).toEqual([]);
    // A setting named as one country's that a second pack now fills is not national any more.
    expect(Object.keys(NATIONAL).filter((key) => (by.get(key) ?? []).length !== 1)).toEqual([]);
  });

  it('fills each setting with a value its own rule accepts', () => {
    const shape = SchoolSettingsSchema.shape as Record<string, { safeParse: (v: unknown) => { success: boolean; error?: { issues: { message: string }[] } } }>;
    const bad = Object.entries(COUNTRY_PACKS).flatMap(([country, pack]) => Object.entries(pack).flatMap(([key, value]) => {
      const r = shape[key]?.safeParse(value);
      return !shape[key] ? [`${country} ${key}: no such setting`] : r!.success ? [] : [`${country} ${key}: ${r!.error!.issues[0]!.message}`];
    }));
    expect(bad).toEqual([]);
  });
});
