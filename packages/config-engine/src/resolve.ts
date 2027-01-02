import {
  SETTINGS_META,
  SchoolSettingsSchema,
  TIGHTEN,
  formatMessage,
  formatProblem,
  fullPhone,
  keepStandardFields,
  checkCustom,
  type CustomFieldsSetting,
  type CustomValues,
  importKind,
  wordsFor,
  settingOwner,
  type AppLayout,
  type EffectiveConfig,
  type EntitlementDoc,
  type SettingsDoc,
  type Vocabulary,
  ownText, textLang, tx, APP_DOCK_TABS,
} from '@tangent/contracts';
import { APP_CATALOG, APP_ROLES, activeFeatures, activeModules, adminMenu, moduleByKey, pieceOn, type AppRole } from './modules.js';

/** Layer 1: platform defaults, taken from the schema so there is one source. */
export function platformDefaults(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(SchoolSettingsSchema.shape)) {
    const parsed = (field as { safeParse: (v: unknown) => { success: boolean; data?: unknown } }).safeParse(undefined);
    if (parsed.success) out[key] = parsed.data;
  }
  return out;
}

export interface ResolveInput {
  /** Layer 4, as saved by the school. */
  settings: SettingsDoc;
  /** Layers 2 and 3. */
  entitlement: EntitlementDoc;
  /** Layer 5: who is asking. Leave out for the unfiltered document. */
  audience?: { permissions: readonly string[] };
  /** Console flags for this school: a school's own value already wins over a fleet-wide one. */
  flags?: Record<string, boolean>;
  /** Whether the school has gone live (Moving in leaves the menu then). */
  live?: boolean;
}

/** Layers 1 to 5 in order. A higher layer changes a value only where the lower layer allows it (locks). */
export function resolveConfig({ settings, entitlement, audience, flags, live = true }: ResolveInput): EffectiveConfig {
  const merged: Record<string, unknown> = { ...platformDefaults() };
  for (const [k, v] of Object.entries(settings.values)) if (!entitlement.locks.includes(k) || TIGHTEN[k as keyof typeof TIGHTEN]) merged[k] = v;
  // A lock fixes the value; on a setting the school may only tighten, Tangent's value is the floor and the stricter one wins.
  for (const [k, v] of Object.entries(entitlement.overrides)) merged[k] = stricter(k, merged[k], v);
  // Every value read through its own schema, so one saved in an older shape reads as today's (payment methods as plain keys).
  const shape = SchoolSettingsSchema.shape as Record<string, { safeParse: (v: unknown) => { success: boolean; data?: unknown } }>;
  for (const k of Object.keys(merged)) {
    const p = shape[k]?.safeParse(merged[k]);
    if (p?.success) merged[k] = p.data;
  }
  // The country's standard fields as its pack has them today, for a school whose fields were saved before the pack changed.
  if (merged['fields.custom'] && typeof merged['school.country'] === 'string') merged['fields.custom'] = keepStandardFields(merged['fields.custom'] as CustomFieldsSetting, merged['school.country']);

  const entitled = activeModules(entitlement);
  // A console kill switch (`kill.<module>` or `kill.<feature>`) takes it away from every app until it is lifted.
  const enabled = entitled.filter((k) => flags?.[`kill.${k}`] !== true);
  const features = activeFeatures(entitlement, enabled).filter((k) => flags?.[`kill.${k}`] !== true);
  const has = { modules: enabled, features };
  const str = (k: string, fallback = '') => (typeof merged[k] === 'string' ? (merged[k] as string) : fallback);
  const lang = str('school.language', 'en');
  const words = vocabulary(merged);
  // The school's word for its students and classes, in the reader's language when that is not the school's.
  const own = (school: string, reader: string) => (['en', lang].includes(textLang()) ? formatMessage(school, {}, lang, words) : reader);

  const menu: EffectiveConfig['menu'] = adminMenu(has, audience ? audience.permissions : null, live).map((g) => ({
    group: g.group,
    pages: g.pages.map((p) => ({
      id: p.id, module: p.module, icon: p.icon, keys: p.keys, href: p.path,
      label: p.id === 'stu' ? own('{@Students}', tx('{@Students}')) : p.label,
      tabs: (p.tabs ?? []).filter((t) => t.when?.(merged) ?? true).map((t) => ({ key: t.key, label: t.key === 'classes' ? own('{@Classes}', tx('{@Classes}')) : t.label, href: `${p.path === '/' ? '' : p.path}/${t.key}` })),
      settings: p.settings ?? [],
    })),
  }));

  const roles = (Array.isArray(merged['app.roles']) ? (merged['app.roles'] as AppRole[]) : []).filter((r) => APP_ROLES.includes(r));
  const saved = (merged['app.layout'] ?? {}) as Partial<Record<AppRole, AppLayout>>;
  const layout = Object.fromEntries(APP_ROLES.map((role) => {
    const pick = (slot: 'dock' | 'home' | 'quick') => {
      const allowed = new Set(APP_CATALOG[slot].filter((c) => c.roles.includes(role) && pieceOn(c, has)).map((c) => c.key));
      return (saved[role]?.[slot] ?? []).filter((k) => allowed.has(k));
    };
    return [role, { dock: pick('dock').slice(0, APP_DOCK_TABS), home: pick('home'), quick: pick('quick') }];
  })) as Record<AppRole, AppLayout>;

  return {
    version: settings.version * 1000 + entitlement.version,
    school: {
      name: str('school.name'),
      shortName: str('school.shortName'),
      color: str('brand.color', '#6A4CF5'),
      logoText: str('brand.logoText') || str('school.shortName').slice(0, 1).toUpperCase(),
      language: str('school.language', 'en'),
      tagline: str('school.tagline'),
      place: str('school.place'),
      address: str('school.address'),
      phone: str('school.phone'),
      email: str('school.email'),
    },
    modules: enabled,
    features,
    menu,
    settings: merged,
    vocabulary: words,
    vocab: (merged['vocab.words'] ?? {}) as Vocabulary,
    limits: entitlement.limits,
    app: { roles, layout },
    // A country pack's notice says {school}; the school's own name goes in its place.
    privacy: { notice: ownText(str('privacy.notice')).replace(/\{school\}/g, str('school.name')), officerName: str('privacy.officerName'), officerEmail: str('privacy.officerEmail'), officerPhone: str('privacy.officerPhone') },
    flags: flags ?? {},
  };
}

/** For a setting the school may only tighten, the stricter of the school's value and Tangent's floor; otherwise Tangent's. */
export function stricter(key: string, school: unknown, floor: unknown): unknown {
  const how = TIGHTEN[key as keyof typeof TIGHTEN];
  if (!how || school === undefined) return floor;
  if (how === 'on') return floor === true || school === true;
  if (typeof school !== 'number' || typeof floor !== 'number') return floor;
  return how === 'min' ? Math.max(school, floor) : Math.min(school, floor);
}

/**
 * Who may change one of the school's settings: someone who runs the school's settings (`settings.manage`) and can see the module
 * it belongs to, or someone who holds the module's own setup permission (the accountant's `fees.setup` for Fees), as the
 * module's manifest says. Changing how a module works is overseeing it, not doing its daily work.
 */
export function maySetting(key: string, permissions: readonly string[]): boolean {
  const m = moduleByKey(SETTINGS_META[key as keyof typeof SETTINGS_META]?.group ?? '');
  if (m?.setup && permissions.includes(m.setup)) return true;
  const reads = (m?.permissions ?? []).filter((p) => p.endsWith('.read'));
  return permissions.includes('settings.manage') && (!reads.length || reads.some((p) => permissions.includes(p)));
}

/** Who may change a part of the school's setup (an import kind: classes, holidays, fee structures…): a module's own with its setup
 * permission (the accountant's `fees.setup`), the school's calendar and classes with `setup.write`. The server and the admin ask this. */
export function maySetUp(kindKey: string, permissions: readonly string[]): boolean {
  const kind = importKind(kindKey);
  return !!kind && permissions.includes(moduleByKey(kind.module)?.setup ?? 'setup.write');
}

/** Whether a person may see a module's Settings tab: whoever reads the school's settings, or holds the module's setup permission. */
export const maySeeSettings = (moduleKey: string, permissions: readonly string[]): boolean =>
  permissions.includes('settings.read') || (!!moduleByKey(moduleKey)?.setup && permissions.includes(moduleByKey(moduleKey)!.setup!));

/**
 * Checks a change the school makes itself: only its own settings, none Tangent has locked, a tightened setting no looser than
 * Tangent's floor, and the person allowed. Returns the problems by key (empty when the change may go ahead).
 */
export function checkSchoolChanges(changes: Record<string, unknown>, entitlement: Pick<EntitlementDoc, 'locks' | 'overrides'>, permissions: readonly string[]): SettingsProblem[] {
  const problems: SettingsProblem[] = [];
  for (const [key, value] of Object.entries(changes)) {
    if (!(key in SETTINGS_META)) problems.push({ key, message: tx('That setting does not exist.') });
    else if (settingOwner(key) === 'tangent') problems.push({ key, message: tx('Tangent sets this for your school. Ask Tangent to change it.') });
    else if (!maySetting(key, permissions)) problems.push({ key, message: tx('You are not allowed to change this setting.') });
    else if (entitlement.locks.includes(key)) {
      const floor = entitlement.overrides[key];
      if (!TIGHTEN[key as keyof typeof TIGHTEN]) problems.push({ key, message: tx('Tangent has fixed this setting for your school.') });
      else if (value !== null && JSON.stringify(stricter(key, value, floor)) !== JSON.stringify(value)) problems.push({ key, message: TIGHTEN[key as keyof typeof TIGHTEN] === 'on' ? tx('Tangent requires this to stay on.') : TIGHTEN[key as keyof typeof TIGHTEN] === 'min' ? tx('Tangent requires at least {n} here.', { n: String(floor) }) : tx('Tangent requires at most {n} here.', { n: String(floor) }) });
    }
  }
  return problems;
}

/** What the school calls a student, a class… in its default language, one and many. */
export function vocabulary(values: Record<string, unknown>): Record<string, string> {
  return wordsFor(String(values['school.language'] ?? 'en'), values['vocab.words'] as Vocabulary | undefined);
}

export interface SettingsProblem {
  key: string;
  message: string;
}

/** Checks a patch against the schema and the locks. Returns the clean values or the problems, never a half-applied change. */
export function validateSettingsChanges(
  changes: Record<string, unknown>,
  locked: readonly string[],
  /** The school's country: a phone, an email or a tax registration must have its shape there (SETTINGS_META `format`). */
  country = '',
  /** The fields of its own the school has now: its own numbers are checked by them, unless the change sets them too. */
  own: CustomFieldsSetting = {},
): { ok: true; values: Record<string, unknown> } | { ok: false; problems: SettingsProblem[] } {
  // A change that also sets the country is checked against the country it sets.
  const where = typeof changes['school.country'] === 'string' && changes['school.country'] ? String(changes['school.country']) : country;
  const problems: SettingsProblem[] = [];
  const values: Record<string, unknown> = {};
  const shape = SchoolSettingsSchema.shape as Record<string, { safeParse: (v: unknown) => { success: boolean; data?: unknown; error?: { issues: { message: string }[] } } }>;
  for (const [key, raw] of Object.entries(changes)) {
    const field = shape[key];
    if (!field) {
      problems.push({ key, message: tx('That setting does not exist.') });
      continue;
    }
    if (locked.includes(key)) {
      problems.push({ key, message: tx('Tangent has fixed this setting for your school.') });
      continue;
    }
    const res = field.safeParse(raw);
    const format = SETTINGS_META[key as keyof typeof SETTINGS_META]?.format;
    const shape2 = res.success && format && typeof res.data === 'string' ? formatProblem(format, res.data, where) : null;
    if (!res.success) problems.push({ key, message: res.error?.issues[0]?.message ?? tx('That value is not allowed.') });
    else if (shape2) problems.push({ key, message: shape2 });
    // A school's fields keep its country's standard ones (taking one out hides it).
    else if (key === 'school.numbers') {
      // The country's own numbers (a UDISE code, a URN) and the school's must have their shape.
      const defs = keepStandardFields((changes['fields.custom'] ?? own) as CustomFieldsSetting, where).school ?? [];
      const { errors, values: kept } = checkCustom(defs, res.data as Record<string, unknown>, false, where);
      const bad = Object.keys(errors)[0];
      if (bad) problems.push({ key, message: `${defs.find((f) => f.key === bad)?.label ?? bad}: ${errors[bad]}` });
      else values[key] = { ...(res.data as CustomValues), ...kept };
    } else if (format === 'phone') values[key] = fullPhone(res.data as string, where);
    else values[key] = key === 'fields.custom' ? keepStandardFields(res.data as CustomFieldsSetting, where) : res.data;
  }
  return problems.length ? { ok: false, problems } : { ok: true, values };
}

