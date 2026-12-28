import { Body, Controller, Get, HttpCode, Injectable, Put, Query } from '@nestjs/common';
import { featureByKey, moduleByKey, validateSettingsChanges } from '@tangent/config-engine';
import { ACTIONS, ACTION_LABELS, ALWAYS_SECOND_PERSON, CONSOLE_ROLE_INFO, DEFAULT_SCHOOL_TYPE, ROLE_TEMPLATES, RoleTemplatesPut, SCHOOL_TYPES, SETTINGS_META, SchoolTypesPut, TYPE_ROLES,
  type ConsoleRole, type PolicyDoc, type RoleTemplate, type SchoolType, tx } from '@tangent/contracts';
import { ApiError, ZodPipe, alert, notFound } from '@tangent/nest-kit';
import { Db, Me, Needs, type ConsoleUser } from './core.js';

export const DEFAULT_POLICY: PolicyDoc = {
  approvals: Object.fromEntries(ACTIONS.map((a) => [a, { needed: ['school.erase', 'school.move', 'backup.restore', 'config.apply', 'integration.live', 'integration.mode', 'retention.erase',
    'school.export', 'staff.authenticator', ...ALWAYS_SECOND_PERSON].includes(a), roles: ['super_admin'] as ConsoleRole[] }])),
  waves: [
    { name: 'Internal', matches: 'internal', batch: 1 },
    { name: 'Pilot', matches: 'pilot', batch: 5 },
    { name: 'Everyone else', matches: 'rest', batch: 10 },
  ],
  halt: { errorRatePct: 2, p95Ms: 1500 },
  freeze: false,
  freezeReason: '',
  naming: { slugPattern: '^[a-z][a-z0-9-]{2,30}[a-z0-9]$', bundlePrefix: 'com.tangent.' },
  maintenanceWindow: 'Sun 19:30–21:30 UTC',
};

/** Rules the console runs on: which actions need a second person, how a release rolls, and the freeze switch. All data, all editable. */
@Injectable()
export class Policy {
  constructor(private readonly db: Db) {}

  async get(): Promise<PolicyDoc> {
    const { rows } = await this.db.pool.query<{ value: PolicyDoc }>("select value from console_settings where key = 'policy'");
    const stored = rows[0]?.value;
    // What is always a second person's reads so, whatever was saved before it was.
    const forced = Object.fromEntries(ALWAYS_SECOND_PERSON.map((a) => [a, DEFAULT_POLICY.approvals[a]!]));
    return stored ? { ...DEFAULT_POLICY, ...stored, approvals: { ...DEFAULT_POLICY.approvals, ...stored.approvals, ...forced } } : DEFAULT_POLICY;
  }

  /** When the rules were last saved (null before the first save): a loosening is applied only to the rules it was asked against. */
  async savedAt(): Promise<string | null> {
    const { rows } = await this.db.pool.query<{ at: Date }>("select updated_at at from console_settings where key = 'policy'");
    return rows[0]?.at.toISOString() ?? null;
  }

  /** The rules as they would be saved, checked; what is always a second person's stays so whatever was sent. */
  check(doc: PolicyDoc): PolicyDoc {
    if (doc.waves.at(-1)!.matches !== 'rest') throw new ApiError('validation', 'The last wave must be “Everyone else”, so no school is left out of a release.');
    if (doc.freeze && (doc.freezeReason ?? '').trim().length < 5) throw new ApiError('validation', 'Say why changes are frozen.');
    if (Object.values(doc.approvals).some((r) => r.needed && !r.roles.length)) throw new ApiError('validation', 'Each rule needs at least one role that may approve it.');
    try { new RegExp(doc.naming.slugPattern); } catch { throw new ApiError('validation', 'The school address pattern is not a valid pattern.'); }
    const approvals = Object.fromEntries(ACTIONS.map((a) => [a, ALWAYS_SECOND_PERSON.includes(a) ? { needed: true, roles: ['super_admin'] as ConsoleRole[] } : (doc.approvals[a] ?? DEFAULT_POLICY.approvals[a]!)]));
    return { ...doc, freezeReason: doc.freeze ? doc.freezeReason.trim() : '', approvals };
  }

  async set(user: string, doc: PolicyDoc): Promise<PolicyDoc> {
    const before = await this.get();
    const next = this.check(doc);
    await this.db.pool.query("insert into console_settings (key, value, updated_by) values ('policy', $1, $2) on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()", [JSON.stringify(next), user]);
    await this.db.audit(user, 'policy.changed', 'policy', 'policy', { freeze: next.freeze, reason: next.freezeReason, changes: changesOf(before, next).map((c) => c.key) });
    if (before.freeze !== next.freeze) alert(next.freeze ? `Console: ${user} froze changes (${next.freezeReason}).` : `Console: ${user} lifted the freeze.`);
    else if (loosens(before, next).length) alert(`Console: ${user} loosened the rules for risky changes: ${loosens(before, next).join('; ')}.`);
    return this.get();
  }
}

/** Each rule that differs between two sets of rules, in words a person reads in Approvals. */
export function changesOf(a: PolicyDoc, b: PolicyDoc): { key: string; before: unknown; after: unknown }[] {
  const out: { key: string; before: unknown; after: unknown }[] = [];
  const words = (r: PolicyDoc['approvals'][string] | undefined) => (r?.needed ? `needs ${r.roles.map((x) => CONSOLE_ROLE_INFO[x].label).join(' or ')}` : 'one person');
  for (const k of ACTIONS) if (words(a.approvals[k]) !== words(b.approvals[k])) out.push({ key: ACTION_LABELS[k], before: words(a.approvals[k]), after: words(b.approvals[k]) });
  if (a.freeze !== b.freeze) out.push({ key: 'Freeze', before: a.freeze ? 'on' : 'off', after: b.freeze ? 'on' : 'off' });
  if (a.halt.errorRatePct !== b.halt.errorRatePct) out.push({ key: 'Releases stop at an error rate of', before: `${a.halt.errorRatePct}%`, after: `${b.halt.errorRatePct}%` });
  if (a.halt.p95Ms !== b.halt.p95Ms) out.push({ key: 'Releases stop when answers take', before: `${a.halt.p95Ms} ms`, after: `${b.halt.p95Ms} ms` });
  return out;
}

/**
 * What a change of rules loosens, in words (empty when it only tightens or changes nothing that guards anything): a rule that
 * no longer needs a second person, more roles that may approve, the freeze lifted, releases that stop later.
 */
export function loosens(a: PolicyDoc, b: PolicyDoc): string[] {
  const out: string[] = [];
  for (const k of ACTIONS) {
    if (ALWAYS_SECOND_PERSON.includes(k)) continue;
    const x = a.approvals[k];
    const y = b.approvals[k];
    if (x?.needed && !y?.needed) out.push(`${ACTION_LABELS[k]} no longer needs a second person`);
    else if (x?.needed && y?.needed && y.roles.some((r) => !x.roles.includes(r))) out.push(`more roles may approve: ${ACTION_LABELS[k]}`);
  }
  if (a.freeze && !b.freeze) out.push('the freeze is lifted');
  if (b.halt.errorRatePct > a.halt.errorRatePct || b.halt.p95Ms > a.halt.p95Ms) out.push('releases stop later');
  return out;
}

/** The roles a new school starts with (decision D6): data the console edits, the built-in ones until it does. */
@Injectable()
export class RoleTemplates {
  constructor(private readonly db: Db) {}

  /** Each kind of school has its own list; a school's is kept under the key it always had. */
  private key(type: string): string { return type === DEFAULT_SCHOOL_TYPE ? 'role_templates' : `role_templates:${type}`; }

  async get(type = DEFAULT_SCHOOL_TYPE): Promise<RoleTemplate[]> {
    const { rows } = await this.db.pool.query<{ value: RoleTemplate[] }>('select value from console_settings where key = $1', [this.key(type)]);
    return rows[0]?.value?.length ? rows[0].value : TYPE_ROLES[type] ?? ROLE_TEMPLATES;
  }

  async set(user: string, list: RoleTemplate[], type = DEFAULT_SCHOOL_TYPE): Promise<RoleTemplate[]> {
    const keys = list.map((r) => r.key);
    if (new Set(keys).size !== keys.length) throw new ApiError('validation', 'Two starting roles have the same key.');
    // Every school is set up with the principal's role (the one that keeps the keys to the school); the others are the pack's to change.
    const missing = ROLE_TEMPLATES.filter((t) => t.key === 'principal' && !keys.includes(t.key));
    if (missing.length) throw new ApiError('validation', tx('{p0} cannot be removed; change what it can do instead.', { p0: missing.map((t) => t.name).join(', ') }));
    await this.db.pool.query("insert into console_settings (key, value, updated_by) values ($3, $1, $2) on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()", [JSON.stringify(list), user, this.key(type)]);
    await this.db.audit(user, 'role_templates.changed', 'policy', this.key(type), { roles: list.length });
    return this.get(type);
  }
}

/** The kinds of school a new one can be (Blueprints → School types): Tangent's own until the console saves its list. */
@Injectable()
export class SchoolTypes {
  constructor(private readonly db: Db) {}

  async list(): Promise<SchoolType[]> {
    const saved = SchoolTypesPut.safeParse((await this.db.pool.query<{ value: unknown }>("select value from console_settings where key = 'school_types'")).rows[0]?.value);
    return saved.success ? saved.data : SCHOOL_TYPES;
  }

  /** One type by its key; none given: the School type. */
  async get(key?: string | null): Promise<SchoolType> {
    const t = (await this.list()).find((x) => x.key === (key || DEFAULT_SCHOOL_TYPE));
    if (!t) throw notFound('That kind of school');
    return t;
  }

  async set(user: string, list: SchoolType[]): Promise<SchoolType[]> {
    const used = (await this.db.pool.query<{ school_type: string; n: string }>('select school_type, count(*) n from schools where deleted_at is null group by 1')).rows;
    const gone = used.find((u) => !list.some((t) => t.key === u.school_type));
    if (gone) throw new ApiError('conflict', tx('{n} {n, plural, one {school is} other {schools are}} of the type “{key}”, so it stays.', { n: Number(gone.n), key: gone.school_type }));
    for (const t of list) {
      const what = (key: string) => tx('{type}: {what} does not exist.', { type: t.name, what: key });
      const lost = [...t.modules.filter((m) => !moduleByKey(m)), ...Object.keys(t.features).filter((f) => !featureByKey(f)), ...t.without.filter((k) => !(k in SETTINGS_META))][0];
      if (lost) throw new ApiError('validation', what(lost));
      for (const [country, values] of [['', t.settings], ...Object.entries(t.countries)] as [string, Record<string, unknown>][]) {
        const r = validateSettingsChanges(values, [], country);
        if (!r.ok) throw new ApiError('validation', `${t.name}: ${SETTINGS_META[r.problems[0]!.key as keyof typeof SETTINGS_META]?.label ?? r.problems[0]!.key}. ${r.problems[0]!.message}`);
      }
    }
    await this.db.pool.query("insert into console_settings (key, value, updated_by) values ('school_types', $1, $2) on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()", [JSON.stringify(list), user]);
    await this.db.audit(user, 'school_types.changed', 'policy', 'school_types', { types: list.length });
    return this.list();
  }
}

@Controller('console/v1/role-templates')
export class RoleTemplatesController {
  constructor(private readonly roles: RoleTemplates, private readonly types: SchoolTypes) {}

  @Get() @Needs('schools.read')
  async get(@Query('type') type?: string): Promise<RoleTemplate[]> {
    return this.roles.get((await this.types.get(type)).key);
  }

  @Put() @HttpCode(200) @Needs('blueprints.write')
  async set(@Me() me: ConsoleUser, @Body(new ZodPipe(RoleTemplatesPut)) body: RoleTemplate[], @Query('type') type?: string): Promise<RoleTemplate[]> {
    return this.roles.set(me.email, body, (await this.types.get(type)).key);
  }
}

@Controller('console/v1/school-types')
export class SchoolTypesController {
  constructor(private readonly types: SchoolTypes) {}

  @Get() @Needs('schools.read')
  list(): Promise<SchoolType[]> {
    return this.types.list();
  }

  @Put() @HttpCode(200) @Needs('blueprints.write')
  set(@Me() me: ConsoleUser, @Body(new ZodPipe(SchoolTypesPut)) body: SchoolType[]): Promise<SchoolType[]> {
    return this.types.set(me.email, body);
  }
}
