import { APPROVAL_KINDS, CUSTOM_ENTITIES, DOC_KINDS, NUMBER_SERIES, VOCAB_CONCEPTS, WORKFLOW_PROCESSES, settingOwner, IMPORT_KINDS, MESSAGE_EVENTS, PERMISSIONS, PERMISSION_CATALOG, PERMISSION_NEEDS, SETTING_GROUPS, SETTINGS_META, SchoolSettingsSchema, DEFAULT_APP_LAYOUT, APP_ROLE_KEYS } from '@tangent/contracts';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ADMIN_PAGES, APP_CATALOG, APP_ROLES, DEFAULT_PLANS, MODULES, activeFeatures, featureByKey, moduleByKey, pieceOn } from './index.js';

// The completeness check of docs/product-map.md §7: every piece of the product belongs to exactly one module, and a
// module's record names everything it is. A new module that leaves something out, or a list kept elsewhere that drifts, fails here.

const owners = (pick: (m: (typeof MODULES)[number]) => readonly string[]) => {
  const seen = new Map<string, string[]>();
  for (const m of MODULES) for (const k of pick(m)) seen.set(k, [...(seen.get(k) ?? []), m.key]);
  return seen;
};
const once = (pick: (m: (typeof MODULES)[number]) => readonly string[], all: readonly string[], what: string) => {
  const seen = owners(pick);
  const problems = [
    ...all.filter((k) => !seen.has(k)).map((k) => `${what} ${k} belongs to no module`),
    ...[...seen].filter(([, ms]) => ms.length > 1).map(([k, ms]) => `${what} ${k} is claimed by ${ms.join(' and ')}`),
    ...[...seen.keys()].filter((k) => !all.includes(k)).map((k) => `${what} ${k} is named by a module but does not exist`),
  ];
  expect(problems).toEqual([]);
  return seen;
};
/** A module or one of its features. */
const within = (key: string, module: string) => key === module || featureByKey(key)?.module === module;

describe('every piece of the product belongs to one module', () => {
  it('permissions, and each is gated by its own module', () => {
    const seen = once((m) => m.permissions, PERMISSIONS, 'Permission');
    for (const [p, [m]] of seen) {
      const need = PERMISSION_NEEDS[p as keyof typeof PERMISSION_NEEDS];
      if (moduleByKey(m!)?.core) expect(need === undefined || within(need, m!), `${p} needs ${need}`).toBe(true);
      else expect(need && within(need, m!), `${p} must need ${m} or one of its features`).toBe(true);
    }
    expect(PERMISSION_CATALOG.map((p) => p.key).sort()).toEqual([...PERMISSIONS].sort());
  });
  it('settings: each is school-wide or under the module that lists it', () => {
    const moduleOwned = Object.entries(SETTINGS_META).filter(([, m]) => !(SETTING_GROUPS as readonly string[]).includes(m.group)).map(([k]) => k);
    const seen = once((m) => m.settings, moduleOwned, 'Setting');
    for (const [k, [m]] of seen) expect(SETTINGS_META[k as keyof typeof SETTINGS_META].group, k).toBe(m);
    expect(Object.keys(SETTINGS_META).sort()).toEqual(Object.keys(SchoolSettingsSchema.shape).sort());
  });
  it('messages, and each is sent only while its module is on', () => {
    const seen = once((m) => m.messages, MESSAGE_EVENTS.map((e) => e.key), 'Message');
    for (const e of MESSAGE_EVENTS) expect(within(e.needs, seen.get(e.key)![0]!), `${e.key} needs ${e.needs}`).toBe(true);
  });
  it('import kinds, gated by their module', () => {
    const seen = once((m) => m.imports, IMPORT_KINDS.map((k) => k.key), 'Import kind');
    for (const k of IMPORT_KINDS) {
      const m = seen.get(k.key)![0]!;
      if (moduleByKey(m)?.core) expect(k.module === 'core' || within(k.module, m), k.key).toBe(true);
      else expect(within(k.module, m), `${k.key} is gated by ${k.module}, not ${m}`).toBe(true);
    }
  });
  it('building blocks: workflows, document templates, number series, custom-field entities and vocabulary', () => {
    once((m) => m.blocks.workflows, WORKFLOW_PROCESSES, 'Workflow');
    once((m) => m.blocks.templates, DOC_KINDS, 'Document template');
    once((m) => m.blocks.entities, CUSTOM_ENTITIES, 'Custom-field entity');
    once((m) => m.blocks.vocabulary, VOCAB_CONCEPTS.map((c) => c.key), 'Vocabulary word');
    const series = once((m) => m.blocks.series, NUMBER_SERIES, 'Number series');
    // A series is edited on its module's Settings: it is one of the module's own settings.
    for (const [k, [m]] of series) expect(moduleByKey(m!)!.settings, k).toContain(k);
  });
  it('every school-owned setting is on an admin page (its module’s Settings tab, or School profile)', () => {
    const shown = new Set(ADMIN_PAGES.flatMap((p) => p.settings ?? []));
    const missing = MODULES.filter((m) => m.state !== 'planned').flatMap((m) => m.settings.filter((k) => settingOwner(k) === 'school' && !shown.has(k)).map((k) => `${k} (${m.key})`));
    expect(missing).toEqual([]);
  });
  it('approval kinds', () => {
    once((m) => m.approvals, [...APPROVAL_KINDS], 'Approval kind');
  });
});

describe('every module says how its work flows (docs/roles-and-flows.md)', () => {
  const built = MODULES.filter((m) => m.state !== 'planned');
  const actors = new Set<string>([...PERMISSIONS, 'family', 'staff', 'driver']);
  const core = MODULES.filter((m) => m.core).flatMap((m) => m.permissions);
  it('a built module has flows, and each names real people, its own requests and its own messages', () => {
    for (const m of built) {
      expect(m.flows.length, `${m.key} has no flows`).toBeGreaterThan(0);
      for (const f of m.flows) {
        for (const a of [...f.by, ...f.seen]) expect(actors.has(a), `${m.key}: “${f.task}” names ${a}`).toBe(true);
        // A flow is done by its own module's permissions, or by people every school has (a core module's).
        for (const a of [...f.by, ...f.seen].filter((x) => (PERMISSIONS as readonly string[]).includes(x))) {
          expect(m.permissions.includes(a as never) || core.includes(a as never), `${m.key}: “${f.task}” uses ${a} of another module`).toBe(true);
        }
        if (f.decided) expect(m.approvals, `${m.key}: “${f.task}”`).toContain(f.decided);
        for (const t of f.tells ?? []) expect(m.messages, `${m.key}: “${f.task}”`).toContain(t);
      }
    }
  });
  it('nothing a module has serves no flow: every permission, request, message and page', () => {
    const problems: string[] = [];
    for (const m of built) {
      const used = new Set(m.flows.flatMap((f) => [...f.by, ...f.seen]));
      for (const p of m.permissions) if (!used.has(p)) problems.push(`${m.key}: permission ${p} is in no flow`);
      for (const a of m.approvals) if (!m.flows.some((f) => f.decided === a)) problems.push(`${m.key}: request ${a} is decided in no flow`);
      for (const t of m.messages) if (!m.flows.some((f) => f.tells?.includes(t))) problems.push(`${m.key}: message ${t} is sent in no flow`);
      for (const page of m.pages) {
        const need = [...page.anyOf, ...(page.tabs ?? []).flatMap((x) => x.anyOf ?? [])];
        const all = new Set(MODULES.flatMap((x) => x.flows.flatMap((f) => [...f.by, ...f.seen])));
        for (const p of need) if (!all.has(p)) problems.push(`${m.key}: page ${page.path} is opened by ${p}, which no flow uses`);
      }
    }
    expect(problems).toEqual([]);
  });
});

describe('every module is whole', () => {
  it('a built module has a page or says why not, and its pieces name real features', () => {
    for (const m of MODULES.filter((x) => x.state !== 'planned')) {
      expect(m.pages.length + m.app.length, `${m.key} has neither an admin page nor an app piece`).toBeGreaterThan(0);
      for (const f of [...m.pages.map((p) => p.feature), ...m.pages.flatMap((p) => p.tabs ?? []).map((t) => t.feature), ...m.app.map((a) => a.feature), ...m.dashboard.map((d) => d.feature)]) {
        // A piece is gated by a feature of its own module, or (a report or a tab that reads another module's data) by that whole module.
        if (f) expect(featureByKey(f)?.module === m.key || !!moduleByKey(f), `${m.key} names ${f}`).toBe(true);
      }
    }
  });
  it('every part of a module has its own switch, or says why it has none', () => {
    // What a module cannot do without: switched with the module itself, or a view of what another part already has.
    const PART: Record<string, string> = {
      '/approvals#sent': 'the same requests, seen by who asked', '/approvals#decided': 'the same requests, once answered',
      '/reports#learning': 'a group of reports, each by its own module', '/reports#people': 'a group of reports', '/reports#registers': 'a group of reports', '/reports#government': 'a group of reports',
      '/year#holidays': 'the school’s calendar', '/year#classes': 'the school’s classes', '/year#subjects': 'the school’s subjects', '/year#bells': 'the school’s day', '/year#year-end': 'closing the year',
      '/profile#plan': 'what the school has', '/profile#roles': 'who may do what', '/profile#data': 'the school’s own data, which the law gives it',
      '/fees#invoices': 'the bills', '/fees#receipts': 'the payments', '/fees#structure': 'what is charged', '/library#loans': 'lending is the library', '/transport#riders': 'who is on each route',
      '/staff-attendance#month': 'the register of every day marked', '/daycare#bookings': 'who comes', '/certificates#register': 'what was issued', '/payroll#pay': 'what each person is paid',
    };
    const tabs = ADMIN_PAGES.flatMap((p) => (p.tabs ?? []).slice(1).filter((t) => t.key !== 'settings').map((t) => ({ at: `${p.path}#${t.key}`, own: !!(t.feature || t.when) })));
    expect(tabs.filter((t) => !t.own && !PART[t.at]).map((t) => t.at), 'give it a feature in MODULES (named, enforced on its routes), or a reason here').toEqual([]);
    expect(Object.keys(PART).filter((k) => !tabs.some((t) => t.at === k && !t.own)), 'reasons for tabs that have a switch now, or are gone').toEqual([]);
    // A feature that stands on another module or feature is off without it.
    for (const f of MODULES.flatMap((m) => m.features)) if (f.needs) expect(!!moduleByKey(f.needs) || !!featureByKey(f.needs), `${f.key} needs ${f.needs}`).toBe(true);
    expect(activeFeatures({ features: {} }, ['people', 'daycare'])).not.toContain('daycare.billing');
    expect(activeFeatures({ features: { 'visitors.handover': true, 'visitors.pickup': false } }, ['people', 'visitors'])).not.toContain('visitors.handover');
  });
  it('every switch does something: a feature that is built is asked for by name', () => {
    const root = path.join(import.meta.dirname, '../../..');
    const read = (dir: string): string[] => readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? (/^(node_modules|dist|i18n)$/.test(e.name) ? [] : read(`${dir}/${e.name}`)) : /\.(ts|tsx|dart)$/.test(e.name) && !/\.test\./.test(e.name) ? [readFileSync(path.join(root, dir, e.name), 'utf8')] : []);
    const code = ['apps/api/src', 'apps/admin/src', 'packages/contracts/src', 'packages/web-ui/src', 'packages/integrations/src', 'lib'].flatMap(read).join('\n');
    const shows = new Set([...ADMIN_PAGES.flatMap((p) => [p.feature, ...(p.tabs ?? []).map((t) => t.feature)]), ...MODULES.flatMap((m) => m.app.map((a) => a.feature))]);
    const dead = MODULES.flatMap((m) => m.features).filter((f) => f.state !== 'planned' && !shows.has(f.key) && !code.includes(`'${f.key}'`));
    expect(dead.map((f) => f.key), 'nothing reads these switches: turning them off changes nothing').toEqual([]);
  });
  it('the admin asks before it offers what a school may not have: every switch on an admin route is asked for there', () => {
    const root = path.join(import.meta.dirname, '../../..'), of = (dir: string): string[] => readdirSync(path.join(root, dir), { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(path.join(root, dir, f), 'utf8'));
    const admin = of('apps/admin/src').join('\n'), tabs = new Set(ADMIN_PAGES.flatMap((p) => [p.feature, ...(p.tabs ?? []).flatMap((t) => [t.feature, ...(t.anyOf ?? [])])]));
    const gated = new Set(of('apps/api/src').flatMap((src) => src.split(/^(?=@Controller\()/m).filter((c) => /^@Controller\('v1(?!\/f\b)/.test(c)).flatMap((c) => [...c.matchAll(/@RequireModule\('([a-zA-Z]+\.[a-zA-Z]+)'/g)].map((m) => m[1]!))));
    expect([...gated].filter((k) => !tabs.has(k) && !admin.includes(`'${k}'`)), 'a button the server would refuse: ask useHas() first').toEqual([]);
  });
  it('a planned module has nothing built', () => {
    for (const m of MODULES.filter((x) => x.state === 'planned')) {
      expect([m.pages, m.app, m.settings, m.permissions, m.messages, m.imports, m.approvals, m.dashboard].every((l) => !l.length), m.key).toBe(true);
    }
  });
  it('pages: unique ids, paths and shortcut letters', () => {
    for (const k of ['id', 'path', 'keys'] as const) {
      const v = ADMIN_PAGES.map((p) => p[k]);
      expect(v.filter((x, i) => v.indexOf(x) !== i), k).toEqual([]);
    }
  });
  it('app pieces: unique per slot, every role can be laid out, and the default layouts use only what exists', () => {
    expect([...APP_ROLES]).toEqual([...APP_ROLE_KEYS]);
    for (const slot of ['dock', 'home', 'quick'] as const) {
      const keys = APP_CATALOG[slot].map((p) => p.key);
      expect(keys.filter((x, i) => keys.indexOf(x) !== i), slot).toEqual([]);
      for (const role of APP_ROLES) {
        for (const k of DEFAULT_APP_LAYOUT[role][slot]) expect(APP_CATALOG[slot].find((p) => p.key === k)?.roles, `${role} ${slot} ${k}`).toContain(role);
      }
    }
  });
  it('a tab made of other modules shows only while the school has one of them', () => {
    const tab = APP_CATALOG.dock.find((p) => p.key === 'academics')!;
    const on = (modules: string[]) => pieceOn(tab, { modules: [tab.module, ...modules], features: [] });
    expect([on([]), on(['syllabus']), on(['homework']), on(['exams'])]).toEqual([false, false, true, true]);
  });
  it('the top plan sells every module that is built', () => {
    const top = DEFAULT_PLANS.reduce((a, b) => (b.modules.length > a.modules.length ? b : a));
    expect(MODULES.filter((m) => !m.core && m.state !== 'planned' && !top.modules.includes(m.key)).map((m) => m.key)).toEqual([]);
  });
});
