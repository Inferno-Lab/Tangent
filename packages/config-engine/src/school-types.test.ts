import { describe, expect, it } from 'vitest';
import { COUNTRY_PACKS, CURRICULA, SCHOOL_TYPES, SETTINGS_META, SchoolTypesPut, TYPE_ROLES, classSections, packSettings, schoolTypeOf, type AppLayout } from '@tangent/contracts';
import { APP_CATALOG, closeModules, featureByKey, moduleByKey } from './modules.js';
import { DEFAULT_PLANS } from './plans.js';
import { validateSettingsChanges } from './resolve.js';

const COUNTRIES = [...Object.keys(COUNTRY_PACKS), 'ZZ'];

describe('school types', () => {
  it('start with real modules, features and settings, valid in every country and curriculum', () => {
    expect(SchoolTypesPut.safeParse(SCHOOL_TYPES).success).toBe(true);
    for (const t of SCHOOL_TYPES) {
      expect([t.key, t.modules.filter((m) => moduleByKey(m)?.state !== 'live')]).toEqual([t.key, []]);
      expect([t.key, Object.keys(t.features).filter((f) => !featureByKey(f))]).toEqual([t.key, []]);
      expect([t.key, t.without.filter((k) => !(k in SETTINGS_META))]).toEqual([t.key, []]);
      for (const c of COUNTRIES) for (const cur of CURRICULA) {
        const r = validateSettingsChanges(packSettings(c, cur.key, t), [], c);
        expect([t.key, c, cur.key, r.ok ? [] : r.problems]).toEqual([t.key, c, cur.key, []]);
      }
      const plan = DEFAULT_PLANS.find((p) => p.key === t.plan);
      if (t.plan) expect([t.key, t.modules.filter((m) => !closeModules(plan!.modules).includes(m))]).toEqual([t.key, []]);
    }
  });

  it('a school is set up exactly as before there were types', () => {
    for (const c of COUNTRIES) for (const cur of CURRICULA) expect(packSettings(c, cur.key)).toEqual({ ...(COUNTRY_PACKS[c] ?? {}), ...cur.settings });
  });

  it('put in the app only what the type switches on, for the roles that use it', () => {
    for (const t of SCHOOL_TYPES.filter((x) => x.settings['app.layout'])) {
      const layout = t.settings['app.layout'] as Record<string, AppLayout>;
      const missing = Object.entries(layout).flatMap(([role, slots]) => (['dock', 'home', 'quick'] as const).flatMap((slot) => slots[slot]
        .filter((k) => !APP_CATALOG[slot].some((c) => c.key === k && c.roles.includes(role as 'parent') && (closeModules(t.modules).includes(c.module) || ['checkIn'].includes(k)))).map((k) => `${role} ${slot} ${k}`)));
      expect([t.key, missing]).toEqual([t.key, []]);
    }
  });

  it('a preschool asks nothing a preschool does not do: no test, no ranking, no quota, no late mark, no board certificates', () => {
    const p = packSettings('IN', 'Other', schoolTypeOf(SCHOOL_TYPES, 'preschool'));
    expect(p['admissions.stages']).toEqual([]);
    for (const k of ['admissions.points', 'admissions.categories', 'fees.categories', 'fees.concessions', 'reports.registers']) expect(k in p, k).toBe(false);
    expect((p['attendance.statuses'] as { meaning: string }[]).map((m) => m.meaning)).toEqual(['present', 'absent']);
    expect((p['certificates.types'] as { key: string }[]).map((c) => c.key)).toEqual(['bonafide', 'transfer', 'participation']);
    // What the country gives every school stays: how fees are paid, the privacy law, the tax names.
    for (const k of ['fees.paymentMethods', 'privacy.notice', 'tax.name']) expect(p[k]).toEqual(COUNTRY_PACKS.IN![k]);
  });

  it('every type has a role that keeps the keys to the school, and a preschool teacher sees every class and no fees', () => {
    for (const t of SCHOOL_TYPES) expect(TYPE_ROLES[t.key]?.some((r) => r.key === 'principal'), t.key).toBe(true);
    const teacher = TYPE_ROLES.preschool!.find((r) => r.key === 'teacher')!.permissions;
    expect(teacher).toContain('classes.all');
    expect(teacher.filter((x) => x.startsWith('fees.'))).toEqual([]);
  });

  it('names a class’s sections as schools do', () => {
    expect(classSections([{ grade: 1, name: '1', sections: 1 }, { grade: -2, name: 'Nursery', sections: 2 }, { grade: 0, name: 'UKG', sections: 1 }, { grade: 2, name: '2', sections: 0 }]))
      .toEqual([{ grade: -2, name: 'Nursery A', section: 'A' }, { grade: -2, name: 'Nursery B', section: 'B' }, { grade: 0, name: 'UKG', section: '' }, { grade: 1, name: '1 A', section: 'A' }]);
  });
});
