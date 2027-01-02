import { describe, expect, it } from 'vitest';
import { activeFeatures, activeModules, changeEntitlement, closeModules, dependents, resolveConfig, validateSettingsChanges, DEFAULT_PLANS, MODULES } from './index.js';

const entitlement = (modules: string[], locks: string[] = [], overrides = {}) => ({
  plan: 'standard', modules, limits: { students: 100, storageGb: 1, smsPerMonth: 10 }, locks, overrides, version: 1,
});

describe('modules', () => {
  it('always keeps core modules and adds requirements', () => {
    expect(closeModules(['fees'])).toEqual(['school', 'people', 'fees']);
    expect(closeModules(['nonsense'])).toEqual(['school', 'people']);
  });
  it('reports what a switch-off would break', () => {
    expect(dependents('people', ['people', 'fees', 'notices'])).toEqual(['fees']);
  });
  it('every plan resolves to itself (no unknown modules)', () => {
    for (const p of DEFAULT_PLANS) expect(closeModules(p.modules)).toEqual(expect.arrayContaining(p.modules));
  });
  it('a module counts only within its dates', () => {
    const ent = { modules: ['fees', 'library'], dates: { library: { until: '2026-11-30' }, fees: { from: '2026-12-01' } } };
    expect(activeModules(ent, '2026-11-05')).toEqual(['school', 'people', 'library']);
    expect(activeModules(ent, '2026-12-01')).toEqual(['school', 'people', 'fees']);
  });
  it('built features are on unless taken away, planned ones never', () => {
    expect(activeFeatures({}, ['fees'])).toEqual(['fees.onlinePayment', 'fees.reminders', 'fees.lateFines', 'fees.concessions', 'fees.taxReceipts', 'fees.refunds', 'fees.taxStatement']);
    expect(activeFeatures({ features: { 'fees.onlinePayment': false, 'fees.concessions': false, 'fees.tally': true } }, ['fees'])).toEqual(['fees.reminders', 'fees.lateFines', 'fees.taxReceipts', 'fees.refunds', 'fees.taxStatement']);
  });
  it('keeps a feature declared off away until Tangent turns it on, and keeps that choice', () => {
    expect(activeFeatures({}, ['notices'])).not.toContain('notices.numbered');
    expect(activeFeatures({ features: { 'notices.numbered': true } }, ['notices'])).toContain('notices.numbered');
    const cur = { plan: 'premium', modules: ['notices'], features: {}, limits: { students: 1, storageGb: 1, smsPerMonth: 1 }, version: 1 } as never;
    const on = changeEntitlement(cur, { features: { 'notices.numbered': true } });
    expect([on.next.features, on.added]).toEqual([{ 'notices.numbered': true }, ['notices.numbered']]);
    // Switched back to its default, it leaves the document.
    expect(changeEntitlement(on.next, { features: { 'notices.numbered': false } }).next.features).toEqual({});
  });
  it('every catalogue key is unique and every feature is named after its module', () => {
    const keys = [...MODULES.map((m) => m.key), ...MODULES.flatMap((m) => m.features.map((f) => f.key))];
    expect(new Set(keys).size).toBe(keys.length);
    for (const m of MODULES) for (const f of m.features) expect(f.key.startsWith(m.key + '.')).toBe(true);
  });
});

describe('resolveConfig', () => {
  const settings = { version: 2, values: { 'school.name': 'Greenfield', 'school.shortName': 'GIS', 'brand.color': '#123456' }, locked: [], updatedAt: null };
  it('limits modules to the plan and filters the menu by permission', () => {
    const cfg = resolveConfig({ settings, entitlement: entitlement(['fees', 'notices']), audience: { permissions: ['students.read'] } });
    expect(cfg.modules).toEqual(['school', 'people', 'fees', 'notices']);
    expect(cfg.menu.flatMap((g) => g.pages.map((p) => p.label))).toEqual(['Dashboard', 'Students']);
  });
  it('leaves out a setting that belongs to a module or feature the school does not have', () => {
    const shown = (modules: string[], features = {}) => resolveConfig({ settings, entitlement: { ...entitlement(modules), features } }).menu.flatMap((g) => g.pages.flatMap((p) => p.settings));
    expect(shown(['transport', 'fees'])).toEqual(expect.arrayContaining(['transport.feeBy', 'transport.families', 'staff.documents']));
    const without = shown(['transport'], { 'people.serviceBook': false });
    expect(without).toContain('transport.families');
    expect(without.filter((k) => ['transport.feeBy', 'transport.slabs', 'transport.feePer', 'staff.documents', 'staff.qualifications'].includes(k))).toEqual([]);
    // Staff keeps no other setting, so it has no Settings tab either.
    const staff = resolveConfig({ settings, entitlement: { ...entitlement([]), features: { 'people.serviceBook': false } } }).menu.flatMap((g) => g.pages).find((p) => p.href === '/staff')!;
    expect(staff.tabs).toEqual([]);
  });
  it('builds the whole menu in group order, tabs with their own addresses, Moving in only before go-live', () => {
    const all = resolveConfig({ settings, entitlement: entitlement(['fees', 'library']), live: false });
    expect(all.menu.map((g) => g.group)).toEqual(['Home', 'People', 'Money', 'Campus', 'School']);
    expect(all.menu.find((g) => g.group === 'Money')!.pages[0]!.tabs.map((t) => t.href)).toEqual(['/fees/overview', '/fees/invoices', '/fees/receipts', '/fees/online', '/fees/structure', '/fees/settings']);
    expect(all.menu.flatMap((g) => g.pages.map((p) => p.id))).toContain('move');
    expect(resolveConfig({ settings, entitlement: entitlement(['fees']) }).menu.flatMap((g) => g.pages.map((p) => p.id))).not.toContain('move');
  });
  it('puts the school’s name in its privacy notice', () => {
    const values = { ...settings.values, 'privacy.notice': '{school} keeps your data. Write to {school}.' };
    expect(resolveConfig({ settings: { ...settings, values }, entitlement: entitlement([]) }).privacy.notice).toBe('Greenfield keeps your data. Write to Greenfield.');
  });
  it('lays out each app role from what the school has', () => {
    const values = { ...settings.values, 'app.roles': ['parent', 'driver', 'nobody'], 'app.layout': { parent: { dock: ['home', 'fees', 'library'], home: [], quick: ['payFees'] }, student: { dock: ['home'], home: [], quick: [] }, teacher: { dock: [], home: [], quick: [] }, driver: { dock: ['trips'], home: [], quick: [] } } };
    const cfg = resolveConfig({ settings: { ...settings, values }, entitlement: entitlement(['fees']) });
    expect(cfg.app.roles).toEqual(['parent', 'driver']);
    expect(cfg.app.layout.parent).toEqual({ dock: ['home', 'fees'], home: [], quick: ['payFees'] });
    expect(cfg.app.layout.driver.dock).toEqual([]);
    // Three tabs and More at most, whatever was saved: the fourth stands in only where the school lacks one before it.
    const four = { ...values, 'app.layout': { ...values['app.layout'], parent: { dock: ['home', 'academics', 'chat', 'fees'], home: [], quick: [] } } };
    const dock = (modules: string[]) => resolveConfig({ settings: { ...settings, values: four }, entitlement: entitlement(modules) }).app.layout.parent.dock;
    expect(dock(['fees', 'homework', 'people', 'chat'])).toEqual(['home', 'academics', 'chat']);
    expect(dock(['fees', 'homework', 'people'])).toEqual(['home', 'academics', 'fees']);
  });
  it('words: the school’s own, with the usual English ending when only one is given', () => {
    const cfg = resolveConfig({ settings: { ...settings, values: { ...settings.values, 'vocab.words': { en: { student: { one: 'Child', many: 'Children' }, class: { one: 'Form' } } } } }, entitlement: entitlement(['people']) });
    expect(cfg.vocabulary).toMatchObject({ student: 'Child', students: 'Children', class: 'Form', classes: 'Forms', guardian: 'parent' });
    expect(cfg.menu.flatMap((g) => g.pages.map((p) => p.label))).toContain('Children');
  });
  it('platform locks beat school values', () => {
    const cfg = resolveConfig({ settings, entitlement: entitlement(['fees'], ['brand.color'], { 'brand.color': '#ABCDEF' }) });
    expect(cfg.school.color).toBe('#ABCDEF');
  });
});

describe('validateSettingsChanges', () => {
  it('rejects unknown, locked and invalid values without applying any', () => {
    const r = validateSettingsChanges({ 'brand.color': 'red', 'school.name': 'Ok name', nope: 1, 'fees.lateFeePct': 5 }, ['fees.lateFeePct']);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.map((p) => p.key).sort()).toEqual(['brand.color', 'fees.lateFeePct', 'nope']);
  });

  it('checks a phone, an email and a tax registration against the school’s country', () => {
    expect(validateSettingsChanges({ 'school.phone': '07400 123456', 'school.email': 'office@example.org', 'tax.number': 'GB123456789' }, [], 'GB').ok).toBe(true);
    const bad = validateSettingsChanges({ 'school.phone': '12', 'school.email': 'office@', 'tax.number': '22AAAAA0000A1Z5' }, [], 'GB');
    expect(bad.ok ? [] : bad.problems.map((p) => p.key).sort()).toEqual(['school.email', 'school.phone', 'tax.number']);
    // A phone is kept in full, as its field says while it is typed.
    const kept = validateSettingsChanges({ 'school.phone': '07400 123456' }, [], 'GB');
    expect(kept.ok && kept.values['school.phone']).toBe('+447400123456');
    // The country being set in the same change is the one the rest is checked against.
    expect(validateSettingsChanges({ 'school.country': 'IN', 'tax.number': '22AAAAA0000A1Z5' }, [], 'GB').ok).toBe(true);
  });

  it('checks the school’s own numbers by the fields it has now', () => {
    const own = { school: [{ key: 'hotline', label: 'Hotline', kind: 'phone' as const }] };
    const kept = validateSettingsChanges({ 'school.numbers': { hotline: '07400 123456', old: 'kept' } }, [], 'GB', own);
    expect(kept.ok && kept.values['school.numbers']).toEqual({ hotline: '+447400123456', old: 'kept' });
    expect(validateSettingsChanges({ 'school.numbers': { hotline: '12' } }, [], 'GB', own).ok).toBe(false);
  });
});

describe('changeEntitlement', () => {
  const cur = { plan: 'standard', modules: ['people', 'fees', 'chat'], limits: { students: 100, storageGb: 1, smsPerMonth: 10 }, locks: [], overrides: {}, version: 3 };
  it('lists what a push takes away and adds, and keeps only real differences', () => {
    const r = changeEntitlement(cur, { modules: ['fees', 'library'], features: { 'fees.onlinePayment': false, 'fees.reminders': true } });
    expect(r.problems).toEqual([]);
    expect(r.removed).toEqual(['chat', 'fees.onlinePayment']);
    expect(r.added).toEqual(['library']);
    expect(r.next).toMatchObject({ modules: ['school', 'people', 'fees', 'library'], features: { 'fees.onlinePayment': false }, version: 4 });
  });
  it('refuses what is not built, bad dates and the core module', () => {
    expect(changeEntitlement(cur, { modules: ['hostel'] }).problems[0]).toMatch(/not built yet/);
    expect(changeEntitlement(cur, { features: { 'fees.tally': true } }).problems[0]).toMatch(/not built yet/);
    expect(changeEntitlement(cur, { dates: { fees: { from: '2026-12-01', until: '2026-11-01' } } }).problems[0]).toMatch(/ends before it starts/);
    expect(changeEntitlement(cur, { dates: { fees: { until: '2020-01-01' } } }).removed).toEqual(['fees']);
  });
});
