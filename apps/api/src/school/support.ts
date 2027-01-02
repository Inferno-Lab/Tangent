import { Inject, Injectable } from '@nestjs/common';
import { ListInUse, StaleSettings, newId, recordSettingsVersion, writeSettings } from '@tangent/db';
import { checkSchoolChanges, maySetting, resolveConfig, validateSettingsChanges } from '@tangent/config-engine';
import { ApiError, forbidden } from '@tangent/nest-kit';
import type { Registry } from '@tangent/tenancy';
import { inOwnWords, ownWords, type Vocabulary, signInSteps, taxRateOn, AppSignIn, DEFAULT_APP_SIGN_IN, type AppRoleKey, type SignInRuleNow, formatMessage, tx, type ApprovalKind, TimetableCycle, closedByWeek, closedRules, slotDayOf, slotDays, slotKey, schoolToday, addDays, schoolZone, checkCustom, roundToCurrency, type CustomEntity, type CustomFieldsSetting, type CustomValues, rawOf, toE164, phoneProblem, MESSAGE_EVENTS, SETTINGS_META, auditDetail, schoolMinutes, type AuditRow, type EffectiveConfig, type GradingScale, type GradingScheme, gradeIn, schemeFor, type SchoolSettingsPatch, type SchoolSettingsView, type SettingsDoc, shownFields } from '@tangent/contracts';
import { approvalText, keep, said } from './approval-text.js';
import { REGISTRY, type TenantCtx } from '../tenancy/tenant.js';
import { HubService } from './hub.service.js';
import { StreamService } from './stream.service.js';
import { catalogue, schoolContext, schoolSite, serverCatalogue } from '@tangent/tenancy';

/** The school's day of a time in a query: the database's own clock is UTC, so a bare `::date` before 5:30 in India is yesterday. */
export const daySql = (at: string): string => `(${at} at time zone '${schoolZone().replace(/'/g, '')}')::date`;

@Injectable()
export class AuditService {
  async record(t: TenantCtx, e: { actorId?: string | null; actorName?: string; action: string; entity: string; entityId?: string; detail?: Record<string, unknown> }): Promise<void> {
    await t.pool.query(
      'insert into audit_log (id, actor_id, actor_name, action, entity, entity_id, detail) values ($1,$2,$3,$4,$5,$6,$7)',
      [newId('aud'), e.actorId ?? null, e.actorName ?? 'System', e.action, e.entity, e.entityId ?? null, JSON.stringify(e.detail ?? {})],
    );
  }

  async list(t: TenantCtx, limit = 300): Promise<AuditRow[]> {
    const { rows } = await t.pool.query<{ id: string; at: Date; actor_id: string; actor_name: string; action: string; entity: string; detail: Record<string, unknown> }>(
      // Only what the school's own people did: Tangent's set-up, console changes and its jobs have no user of this school.
      "select a.id, a.at, a.actor_id, case when a.actor_name = 'self' then u.name else a.actor_name end actor_name, a.action, a.entity, a.detail from audit_log a join users u on u.id = a.actor_id where a.action <> 'school.created' order by a.at desc limit $1", [limit]);
    return rows.map((r) => ({ id: r.id, at: r.at.toISOString(), actorId: r.actor_id, actor: r.actor_name, action: r.action, entity: r.entity, detail: auditDetail(r.action.startsWith('approval.') ? { ...r.detail, title: approvalText({ kind: r.entity as ApprovalKind, title: String(r.detail?.title ?? ''), subtitle: '', payload: null }).title } : { ...r.detail, ...(typeof r.detail?.note === 'string' ? { note: said(r.detail.note) } : {}) }) }));
  }
}

@Injectable()
export class SettingsService {
  private readonly cache = new Map<string, { at: number; doc: SettingsDoc }>();

  constructor(@Inject(REGISTRY) private readonly registry: Registry) {}

  /** Drops a school's cached settings (after a write that did not come through [apply], like the console's or a test's). */
  forget(slug: string): void {
    this.cache.delete(slug);
    this.resolved.delete(slug);
  }

  /** What the school's admin edits: every setting in force, Tangent's locks and the lists the editors pick from. */
  async view(t: TenantCtx): Promise<SchoolSettingsView> {
    const [cfg, doc, classes, heads, roles, staff, subjects] = await Promise.all([
      this.effective(t), this.doc(t),
      t.pool.query<{ id: string; name: string }>('select id, name from classes order by grade, section'),
      t.pool.query<{ key: string; name: string }>('select key, name from fee_heads order by sort, name'),
      t.pool.query<{ key: string; name: string }>('select key, name from roles order by name'),
      t.pool.query<{ id: string; name: string }>("select u.id, u.name from users u join staff s on s.user_id = u.id where u.status = 'active' order by u.name"),
      t.pool.query<{ id: string; name: string }>('select id, name from subjects order by name'),
    ]);
    const ent = t.info.entitlement;
    return {
      version: doc.version, values: cfg.settings, entitled: cfg.modules, features: cfg.features, classes: classes.rows, feeHeads: heads.rows.map((h) => ({ ...h, name: tx(h.name) })), roles: roles.rows.map((r) => ({ ...r, name: tx(r.name) })), staff: staff.rows, subjects: subjects.rows,
      locks: (ent.locks ?? []).map((key) => ({ key, value: ent.overrides?.[key] ?? null, note: ent.lockNotes?.[key] ?? '' })),
    };
  }

  /**
   * A change the school makes to its own settings: checked against who owns each one, Tangent's locks and floors, the person's
   * permissions and the schema. A risky one becomes a request for a second person; the rest apply at once.
   */
  async change(t: TenantCtx, user: { id: string; name: string; permissions: readonly string[] }, patch: SchoolSettingsPatch): Promise<{ pending: true; approvalId: string } | { version: number }> {
    if (user.id.startsWith('support:')) throw new ApiError('forbidden', 'A support session cannot change the school’s settings.');
    // Someone who may change none of these settings is refused outright; a mix is answered setting by setting below.
    if (!Object.keys(patch.changes).some((k) => maySetting(k, user.permissions))) throw forbidden(tx('You are not allowed to change these settings.'));
    const ent = t.info.entitlement;
    const own = checkSchoolChanges(patch.changes, { locks: ent.locks ?? [], overrides: ent.overrides ?? {} }, user.permissions);
    if (own.length) throw new ApiError('validation', own[0]!.message, { fields: Object.fromEntries(own.map((p) => [p.key, p.message])) });
    const sets = Object.fromEntries(Object.entries(patch.changes).filter(([, v]) => v !== null));
    const now = (await this.effective(t)).settings as Record<string, unknown>;
    const checked = validateSettingsChanges(sets, [], t.info.country, now['fields.custom'] as CustomFieldsSetting | undefined);
    if (!checked.ok) throw new ApiError('validation', checked.problems[0]!.message, { fields: Object.fromEntries(checked.problems.map((p) => [p.key, p.message])) });
    const changes = { ...checked.values, ...Object.fromEntries(Object.keys(patch.changes).filter((k) => patch.changes[k] === null).map((k) => [k, null])) };
    const risky = Object.keys(changes).filter((k) => SETTINGS_META[k as keyof typeof SETTINGS_META]?.risky);
    if (risky.length) {
      // The same change asked again while it waits is that request, not a second one in Approvals.
      const same = (await t.pool.query<{ id: string }>("select id from approvals where kind = 'settings' and status = 'pending' and payload->'changes' = $1::jsonb limit 1", [JSON.stringify(changes)])).rows[0];
      if (same) return { pending: true, approvalId: same.id };
      const id = newId('apr');
      const labels = risky.map((k) => rawOf(SETTINGS_META)[k as keyof typeof SETTINGS_META].label).join(', ');
      // As each setting is now, so the person who decides sees what changes (the change itself is checked again then).
      const before = Object.fromEntries(Object.keys(changes).map((k) => [k, now[k] ?? null]));
      await t.pool.query(
        "insert into approvals (id, kind, title, subtitle, requester_name, requested_by, payload, status) values ($1,'settings',$2,$3,$4,$5,$6,'pending')",
        [id, keep('setting', { labels }), patch.note || keep('second'), user.name, user.id, JSON.stringify({ changes, before, note: patch.note })]);
      await announceApproval(t, id);
      return { pending: true, approvalId: id };
    }
    return { version: (await this.apply(t, { id: user.id, name: user.name }, changes, patch.note, patch.expectedVersion)).version };
  }

  /** Writes checked changes (the school's, or an approved request): the school's audit log, the console's history, the apps told. */
  async apply(t: TenantCtx, actor: { id: string; name: string }, changes: Record<string, unknown>, note: string, expectedVersion?: number): Promise<{ version: number }> {
    const after = await writeSettings(t.pool, { changes, note, expectedVersion, actorId: actor.id, actorName: actor.name })
      .catch((e) => {
        if (e instanceof ListInUse) {
          const m = tx('{names} is still used by {count, plural, one {# record} other {# records}}. Keep it, or change those records first.', { names: e.names.join(', '), count: e.count });
          throw new ApiError('validation', m, { fields: { [e.key]: m } });
        }
        throw e instanceof StaleSettings ? new ApiError('conflict', e.message) : e;
      });
    this.cache.delete(t.info.slug);
    this.resolved.delete(t.info.slug);
    await recordSettingsVersion(this.registry.pool, t.info.id, after, note, `${actor.name} (school)`);
    this.registry.invalidate(t.info.slug);
    return { version: after.version };
  }

  async doc(t: TenantCtx): Promise<SettingsDoc> {
    const hit = this.cache.get(t.info.slug);
    if (hit && Date.now() - hit.at < 5000) return hit.doc;
    const [rows, meta] = await Promise.all([
      t.pool.query<{ key: string; value: unknown; updated_at: Date }>('select key, value, updated_at from settings'),
      t.pool.query<{ value: number }>("select value from meta where key = 'settings.version'"),
    ]);
    const values: Record<string, unknown> = {};
    let updated: Date | null = null;
    for (const r of rows.rows) {
      values[r.key] = r.value;
      if (!updated || r.updated_at > updated) updated = r.updated_at;
    }
    const doc: SettingsDoc = { version: meta.rows[0]?.value ?? 1, values, locked: t.info.entitlement.locks, updatedAt: updated?.toISOString() ?? null };
    this.cache.set(t.info.slug, { at: Date.now(), doc });
    return doc;
  }

  /** Whose file a download is: the school's name and colour, for a spreadsheet or a PDF. */
  async look(t: TenantCtx): Promise<{ school: string; color: string }> {
    const v = (await this.doc(t)).values;
    return { school: String(v['school.name'] ?? t.info.name), color: String(v['brand.color'] ?? '') };
  }

  /** The weekdays (0 is Sunday) the school is closed every week (console: Academic year → Closed every week on). */
  async offDays(t: TenantCtx): Promise<number[]> {
    const names = await this.value<string[]>(t, 'calendar.weeklyOff', ['sun']);
    return names.map((n) => ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(n)).filter((i) => i >= 0);
  }

  /** How the school's timetable repeats (timetable.cycle), read through the setting's own rules. */
  async cycle(t: TenantCtx): Promise<TimetableCycle> {
    const read = TimetableCycle.safeParse(await this.value<unknown>(t, 'timetable.cycle', undefined));
    return read.success ? read.data : { kind: 'week', length: 6 };
  }

  /**
   * Why the school is closed on a date, or null when it is open: '' for its week's rules (a weekly day off, the 2nd Saturday),
   * else the calendar's day that closes it (a holiday; for students also a staff day or another kind they stay home on).
   * Every count of school days reads this one rule.
   */
  async closedWhy(t: TenantCtx, who: 'students' | 'staff' = 'students'): Promise<(date: string) => string | null> {
    const v = await this.settingsOf(t);
    const rules = closedRules(v);
    const kinds = ['holiday', ...(who === 'students' ? ((v['calendar.studentsAway'] as string[] | undefined) ?? ['staff']) : [])];
    const { rows } = await t.pool.query<{ s: string; e: string; title: string }>(
      'select (starts_at at time zone $1)::date::text s, (coalesce(ends_at, starts_at) at time zone $1)::date::text e, title from events where kind = any($2)', [schoolZone(), kinds]);
    const days = new Map<string, string>();
    for (const r of rows) for (let d = r.s; d <= r.e && days.size < 5000; d = addDays(d, 1)) if (!days.has(d)) days.set(d, r.title);
    return (date) => (closedByWeek(rules, date) ? '' : days.get(date) ?? null);
  }

  /** Whether the school is closed on a date for students (or for staff): closedWhy as a yes or no. */
  async closed(t: TenantCtx, who: 'students' | 'staff' = 'students'): Promise<(date: string) => boolean> {
    const why = await this.closedWhy(t, who);
    return (date) => why(date) !== null;
  }

  /** The first day a family's attendance goes back to: the school year's, and early in a new year the last four months. */
  async attendanceFrom(t: TenantCtx): Promise<string> {
    const began = (await t.pool.query<{ d: string }>('select starts_on::text d from academic_years where current limit 1')).rows[0]?.d;
    const back = addDays(schoolToday(), -120);
    return began && began < back ? began : back;
  }

  /** The dates the school is closed for students, as far back as attendance goes and two months ahead, for the apps' calendars and Home. */
  async closedDates(t: TenantCtx): Promise<string[]> {
    const closed = await this.closed(t);
    const out: string[] = [];
    for (let d = await this.attendanceFrom(t); d <= addDays(schoolToday(), 60); d = addDays(d, 1)) if (closed(d)) out.push(d);
    return out;
  }

  /**
   * The latest day the school is open (`from` itself when it is) and the `count` open days ending on it: weekly off days and
   * holidays on its calendar are left out, so nothing counts a closed day as one where attendance or fees were missing.
   */
  async openDays(t: TenantCtx, count = 0, from = schoolToday()): Promise<{ last: string; days: string[] }> {
    const closed = await this.closed(t);
    let last = from;
    for (let i = 0; i < 400 && closed(last); i++) last = addDays(last, -1);
    const days: string[] = [];
    for (let d = last, i = 0; days.length < count && i < 800; d = addDays(d, -1), i++) if (!closed(d)) days.unshift(d);
    return { last, days };
  }

  /** The timetable day a date uses (the weekday, week B's weekday + 7, or the day of a cycle), or null when the school is closed. */
  async slotDay(t: TenantCtx, date: string): Promise<number | null> {
    return slotDayOf(await this.cycle(t), date, await this.closed(t));
  }

  /** The school's grading scale and pass mark (console: Exams and results), with the function that turns a percentage into a grade. */
  /**
   * How a mark is graded (§3.6.6): the scheme for a subject and year group (`at`), else the school's scale. `grade` gives the
   * grade; `of` the grade, points, descriptor and pass for a subject of its own.
   */
  async grading(t: TenantCtx, at: { grade?: number | null; subject?: string | null } = {}): Promise<{
    pass: number; scheme: GradingScheme; grade: (pct: number) => string; of: (pct: number, subject?: string | null) => ReturnType<typeof gradeIn>;
    schemeOf: (subject: string) => GradingScheme;
  }> {
    const v = await this.settingsOf(t);
    const scale = v['grading.scale'] as GradingScale;
    const fallback: GradingScheme = { key: 'school', name: tx('Grades'), kind: 'bands', passPct: v['grading.passPct'] as number, bands: scale };
    const schemes = v['grading.schemes'] as GradingScheme[] | undefined;
    const scheme = schemeFor(schemes, fallback, at);
    return {
      pass: scheme.passPct, scheme, grade: (pct) => gradeIn(scheme, pct).grade,
      of: (pct, subject) => gradeIn(subject ? schemeFor(schemes, fallback, { ...at, subject }) : scheme, pct),
      schemeOf: (subject) => schemeFor(schemes, fallback, { ...at, subject }),
    };
  }

  private readonly resolved = new Map<string, { at: string; values: Record<string, unknown> }>();

  /** Every setting as it applies: the platform default, the school's choice and Tangent's lock together (resolveConfig). */
  async settingsOf(t: TenantCtx): Promise<Record<string, unknown>> {
    const doc = await this.doc(t);
    const at = `${doc.version}|${t.info.entitlement.version}|${JSON.stringify(t.info.entitlement.locks ?? [])}`;
    const hit = this.resolved.get(t.info.slug);
    if (hit?.at === at) return hit.values;
    const values = resolveConfig({ settings: doc, entitlement: t.info.entitlement }).settings;
    this.resolved.set(t.info.slug, { at, values });
    return values;
  }

  /**
   * A phone number as the school keeps every one: international form (E.164), a local number taking the school's country.
   * Throws the field's problem when it cannot be a number there.
   */
  phone(t: TenantCtx, raw: string, field = 'phone'): string {
    const e164 = toE164(raw, t.info.country);
    if (!e164) throw new ApiError('validation', phoneProblem(raw, t.info.country)!, { fields: { [field]: phoneProblem(raw, t.info.country)! } });
    return e164;
  }

  /** What a fee is billed at: with the tax added when the school's fees do not include it and the head carries tax (§3.4.2). */
  async billed(t: TenantCtx, head: string, amount: number): Promise<number> {
    const cfg = await this.effective(t);
    const v = cfg.settings;
    if (!cfg.features.includes('fees.taxReceipts') || v['tax.inclusive'] !== false || !v['tax.number']) return amount;
    return amount + roundToCurrency((amount * taxRateOn(v, head)) / 100);
  }

  /** A record's custom-field values checked against the school's fields (§3.6.3); `whole` for a new record (required ones needed). */
  async custom(t: TenantCtx, entity: CustomEntity, input: Record<string, unknown>, whole: boolean): Promise<CustomValues> {
    const defs = shownFields((await this.value<CustomFieldsSetting>(t, 'fields.custom', {}))[entity]);
    const { values, errors } = checkCustom(defs, input, whole);
    if (Object.keys(errors).length) {
      throw new ApiError('validation', 'Check the school’s own fields.', { fields: Object.fromEntries(Object.entries(errors).map(([k, m]) => [`custom.${k}`, m])) });
    }
    return values;
  }

  /**
   * Whether nobody but these people may do what needs all of these permissions: a school with one admin, whose own requests
   * would wait for ever. They may then decide one alone, with their password (approvals.alone turns that off).
   */
  async nobodyElse(t: TenantCtx, permissions: readonly string[], but: readonly (string | null | undefined)[]): Promise<boolean> {
    if (!(await this.value<boolean>(t, 'approvals.alone', true))) return false;
    return !(await t.pool.query(`select 1 from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id, jsonb_array_elements_text(r.permissions) p
      where u.status = 'active' and u.kind = 'staff' and not u.id = any($2) and p = any($1) group by u.id having count(distinct p) = $3 limit 1`, [permissions, but.filter(Boolean), new Set(permissions).size])).rowCount;
  }

  /** One setting as it applies (a lock wins); the fallback only when the setting does not exist at all. */
  async value<T>(t: TenantCtx, key: string, fallback: T): Promise<T> {
    const v = (await this.settingsOf(t))[key];
    return (v === undefined ? fallback : v) as T;
  }

  /** How each role signs in to the app (app.signIn), as the console set it: the sign-in, the app's sign-in page and the invites read this one. */
  async signInRules(t: TenantCtx): Promise<Record<AppRoleKey, SignInRuleNow>> {
    const rules = AppSignIn.safeParse(await this.value<unknown>(t, 'app.signIn', undefined)).data ?? DEFAULT_APP_SIGN_IN;
    if (!(await this.givesSecrets(t))) return rules;
    return Object.fromEntries(Object.entries(rules).map(([role, r]) => [role, { ...r, codeAfter: false, codeInstead: false, given: true }])) as Record<AppRoleKey, SignInRuleNow>;
  }

  /** Whether the school makes and hands out everyone's password and PIN itself: no code is sent and nobody changes their own. */
  givesSecrets(t: TenantCtx): Promise<boolean> {
    return this.value<boolean>(t, 'security.schoolGivesSecrets', false);
  }

  /**
   * The timetable days the apps keep lessons under, in order, and (for A/B weeks and cycles of days, which a phone cannot work
   * out alone: holidays move a cycle on) the day each date from two weeks back to two months ahead uses.
   */
  async timetableDays(t: TenantCtx): Promise<NonNullable<EffectiveConfig['timetable']>> {
    const cycle = await this.cycle(t);
    const keys = slotDays(cycle, (await this.offDays(t)).map((d) => d || 7)).map((d) => d.key);
    if (cycle.kind === 'week') return { keys, dates: null };
    const closed = await this.closed(t);
    const dates: Record<string, string> = {};
    for (let d = addDays(schoolToday(), -14); d <= addDays(schoolToday(), 60); d = addDays(d, 1)) {
      const day = slotDayOf(cycle, d, closed);
      if (day !== null) dates[d] = slotKey(cycle, day);
    }
    return { keys, dates };
  }

  async effective(t: TenantCtx, permissions?: string[]): Promise<EffectiveConfig> {
    return resolveConfig({ settings: await this.doc(t), entitlement: t.info.entitlement, audience: permissions ? { permissions } : undefined, flags: t.info.flags, live: t.info.wentLive });
  }
}

type Channel = 'sms' | 'email' | 'whatsapp' | 'push';
/** What a message fills in. A date, an amount or a word is given as a function: it is written in each reader's own language. */
export type MessageVars = Record<string, string | number | (() => string)>;
/** How a request ended, as a message says it. */
export const statusWord = (status: string): string => (status === 'approved' ? tx('approved') : status === 'cancelled' ? tx('cancelled') : tx('declined'));
export interface OutMsg { channel: Channel; to: string; subject?: string; body: string; key?: string; vars?: Record<string, string>; /** The reader's language, which `body` is in. */ lang?: string; sendAfter?: Date | null; now?: boolean }

/** Sign-in codes and a staff member's temporary password: sent like any message, but secrets, not news. */
export const SECRET_MESSAGE = /^(auth\.|staff\.invite$)/;

// Where a notification opens in the app: each message says so (MESSAGE_EVENTS).
const OPENS: Record<string, string> = Object.fromEntries(MESSAGE_EVENTS.filter((e) => e.opens).map((e) => [e.key, e.opens!]));


/**
 * Refuses leave that overlaps leave already asked for or given (a family asking twice, the office recording what a parent
 * already sent). Half days of the same date only clash when they are the same half.
 */
/**
 * Who works with which class, as (user_id, class_id) pairs: its class teacher, a teacher in its timetable, whoever covers a period of
 * it (a day's cover, for two weeks) and whoever looks after it or its wing. `today` is the query's parameter with the school's date.
 * The one copy of the rule: classScope reads it for a person, classStaff for a class.
 */
export const classReach = (today: string) => `select class_teacher_id user_id, id class_id from classes where class_teacher_id is not null
  union select teacher_id, class_id from live_slots where teacher_id is not null
  union select cover_teacher_id, class_id from live_slots where cover_teacher_id is not null
  union select user_id, unnest(looks_after) from staff
  union select s.user_id, c.id from staff s join settings k on k.key = 'classes.wings' cross join jsonb_array_elements(k.value) w join classes c on w->'grades' @> to_jsonb(c.grade)
    where 'wing:' || (w->>'key') = any(s.looks_after)
  union select s.teacher_id, x.class_id from substitutions s join live_slots x on x.id = s.slot_id where s.date between ${today}::date - 14 and ${today}::date`;

/**
 * The classes a person sees the students and work of, and acts on (marks its attendance, enters its marks, sets or grades its
 * homework): null (every class) with `classes.all`, else the ones they work with, as above. A teacher sees their own classes'
 * students, attendance, homework, marks and diary, never another teacher's.
 */
export async function classScope(t: TenantCtx, user: { id: string; permissions: readonly string[] }): Promise<string[] | null> {
  if (user.permissions.includes('classes.all')) return null;
  const { rows } = await t.pool.query<{ id: string }>(`select r.class_id id from (${classReach('$2')}) r join classes c on c.id = r.class_id where r.user_id = $1 order by c.grade, c.section`, [user.id, schoolToday()]);
  return rows.map((r) => r.id);
}

/** The classes a person works with as a list: classScope, with every class of the year named where it is all of them. */
export async function classesOf(t: TenantCtx, user: { id: string; permissions: readonly string[] }): Promise<string[]> {
  return (await classScope(t, user)) ?? (await t.pool.query<{ id: string }>('select id from classes order by grade, section')).rows.map((r) => r.id);
}

/**
 * The active staff who work with each of these classes and whose role has `permission`: classScope the other way round. `every`: they
 * reach the class only through a role with every class (`classes.all`), not as its own teacher.
 */
export async function classStaff(t: TenantCtx, classIds: string[], permission: string): Promise<{ class_id: string; id: string; name: string; every: boolean }[]> {
  const { rows } = await t.pool.query<{ class_id: string; id: string; name: string; every: boolean }>(
    `with able as (select u.id, u.name, bool_or(r.permissions ? 'classes.all') every from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id
       where u.kind = 'staff' and u.status = 'active' group by u.id, u.name having bool_or(r.permissions ? $3)),
     reach as (${classReach('$2')})
     select c.id class_id, a.id, a.name, not exists (select 1 from reach r where r.user_id = a.id and r.class_id = c.id) every
     from classes c cross join able a where c.id = any($1) and (a.every or exists (select 1 from reach r where r.user_id = a.id and r.class_id = c.id)) order by a.name`,
    [classIds, schoolToday(), permission]);
  return rows;
}

/** Refuses a class outside the person's scope, as if it were not there (no hint that it exists). */
export async function maySee(t: TenantCtx, user: { id: string; permissions: readonly string[] }, classId: string | null | undefined): Promise<void> {
  const scope = await classScope(t, user);
  if (scope && (!classId || !scope.includes(classId))) throw forbidden(tx('You can see this only for the classes you teach.'));
}

export async function mayTeach(t: TenantCtx, user: { id: string; permissions: readonly string[] }, classId: string): Promise<void> {
  const scope = await classScope(t, user);
  if (scope && !scope.includes(classId)) throw forbidden(tx('You can do this only for the classes you teach.'));
}

/**
 * The subjects of a class a person may work on where the school keeps a subject to its own teacher (exams.marksBy,
 * homework.setBy): every one (null) for someone who acts on every class or is its class teacher, else those they take or cover there.
 */
export async function ownSubjects(t: TenantCtx, user: { id: string; permissions: readonly string[] }, classId: string): Promise<string[] | null> {
  if (user.permissions.includes('classes.all')) return null;
  if ((await t.pool.query('select 1 from classes where id = $1 and class_teacher_id = $2', [classId, user.id])).rowCount) return null;
  // With no lessons for the class (a school that keeps no timetable), their subjects are the ones on their own record.
  return (await t.pool.query<{ subject_id: string }>(`select distinct subject_id from live_slots where class_id = $1 and $2 in (teacher_id, cover_teacher_id) and subject_id is not null
    union select subject_id from staff_subjects where user_id = $2 and not exists (select 1 from live_slots where class_id = $1)`, [classId, user.id])).rows.map((r) => r.subject_id);
}

/** Refuses a subject the class is not taught (the view class_takes: its own, its grade's, or every subject where nobody said); `had` is what the record already has. */
export async function mustTake(t: TenantCtx, classId: string, subjectId: string, had?: string | null): Promise<void> {
  if (subjectId === had || (await t.pool.query('select 1 from class_takes where class_id = $1 and subject_id = $2', [classId, subjectId])).rowCount) return;
  throw new ApiError('validation', tx('This class is not taught that subject.'), { fields: { subjectId: tx('Choose from the list.') } });
}

export async function checkLeaveClash(q: { query: TenantCtx['pool']['query'] }, studentId: string, from: string, to: string, halfDay: string | null | undefined, except?: string): Promise<void> {
  const r = await q.query(
    `select 1 from approvals where kind = 'leave' and status in ('pending','approved') and payload->>'studentId' = $1
       and (payload->>'from')::date <= $3::date and (payload->>'to')::date >= $2::date
       and not ($4::text is not null and payload->>'halfDay' is not null and payload->>'halfDay' <> $4) and id <> $5`, [studentId, from, to, halfDay ?? null, except ?? '']);
  if (r.rowCount) throw new ApiError('conflict', tx('There is already leave for some of these days.'), { fields: { from: tx('Overlaps other leave.') } });
}

/** Someone on a bus's crew: its driver, or its attendant who does not teach. `id`: the column or parameter that is their id. */
export const busCrew = (id: string) => `select 1 from transport_routes where driver_user_id = ${id} or (attendant_user_id = ${id}
  and not exists (select 1 from classes where class_teacher_id = ${id}) and not exists (select 1 from live_slots where teacher_id = ${id})) limit 1`;

// Staff messages that ask for something in the admin carry a button to it.
const IN_ADMIN: Record<string, string> = { 'staff.invite': '', 'approval.new': '/approvals', 'approval.waiting': '/approvals', 'report.scheduled': '/reports' };

/**
 * Sends messages through the Integrations Hub: every message is a row in message_log, routed to the school's connection (or the
 * Test inbox on the test track), held in quiet hours, retried when a provider fails, and refused past the plan's SMS limit.
 */
@Injectable()
export class Messenger {
  constructor(
    private readonly hubs: HubService,
    private readonly settings: SettingsService,
    private readonly stream: StreamService,
  ) {}

  async send(t: TenantCtx, m: OutMsg): Promise<void> {
    await this.sendMany(t, [m]);
  }

  /** Texts (parts) sent by one school since the start of this month, for the plan card. */
  smsThisMonth(slug: string): Promise<number> {
    return this.hubs.hub.smsThisMonth(slug);
  }

  /**
   * Invites staff to sign in: with their first password where their role uses the admin on the web, with the app's own steps
   * where it works in the app only (web.use).
   */
  async inviteStaff(t: TenantCtx, people: { name: string; phone: string | null; email: string | null; password: string }[]): Promise<void> {
    const appOnly = await this.appOnly(t, people.map((p) => p.email));
    const rules = await this.settings.signInRules(t);
    for (const p of people) {
      const who = { to: p.phone ?? p.email ?? '', email: p.email };
      const name = p.name.split(' ')[0]!;
      const role = appOnly.get(p.email?.toLowerCase() ?? '');
      await (role ? this.notify(t, 'staff.inviteApp', [{ ...who, vars: { name, signIn: () => signInSteps(rules[role], (p.phone ?? '').replace(/\D/g, '').slice(-4)) } }])
        : this.notify(t, 'staff.invite', [{ ...who, vars: { name, password: p.password } }]));
    }
  }

  /** Which of these emails are staff whose roles all work in the app only, and what they are in it. */
  private async appOnly(t: TenantCtx, emails: (string | null)[]): Promise<Map<string, 'teacher' | 'driver'>> {
    const { rows } = await t.pool.query<{ email: string; driver: boolean }>(
      `select lower(u.email) email, exists (${busCrew('u.id')}) driver from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id
       where u.kind = 'staff' and lower(u.email) = any($1) group by u.id, u.email having not bool_or(r.permissions ? 'web.use')`, [emails.filter(Boolean).map((e) => e!.toLowerCase())]);
    return new Map(rows.map((r) => [r.email, r.driver ? 'driver' as const : 'teacher' as const]));
  }

  /** Many messages at once (a notice to every family): the plan's text limit counted across them, then recorded in bulk. */
  async sendMany(t: TenantCtx, list: OutMsg[]): Promise<void> {
    if (!list.length) return;
    const limit = t.info.entitlement.limits.smsPerMonth;
    // Sign-in codes are never refused: a family locked out of the app is worse than a text over the plan.
    const counted = (m: OutMsg) => m.channel === 'sms' && limit > 0 && !m.key?.startsWith('auth.');
    let used = list.some(counted) ? await this.hubs.hub.smsThisMonth(t.info.slug) : 0;
    const doc = list.some((m) => m.channel === 'email') ? (await this.settings.doc(t)).values : {};
    // No button to the admin for staff who cannot open it.
    const toAdmin = list.filter((m) => m.channel === 'email' && m.key && m.key in IN_ADMIN).map((m) => m.to);
    const appOnly = toAdmin.length ? await this.appOnly(t, toAdmin) : new Map();
    const out = list.map((m) => {
      const refuse = counted(m) && used++ >= limit ? `This month's ${limit} texts are used up. Tangent can raise the limit in the console.` : undefined;
      const said = (text: string, p?: Record<string, string>) => formatMessage(serverCatalogue(m.lang ?? 'en')[text] ?? text, p, m.lang ?? 'en');
      const name = String(doc['school.name'] ?? t.info.name);
      const at = m.key === undefined || appOnly.has(m.to.toLowerCase()) ? undefined : IN_ADMIN[m.key];
      const mail = m.channel !== 'email' ? undefined : {
        name, mark: String(doc['brand.logoText'] ?? ''), color: String(doc['brand.color'] ?? ''), lang: m.lang ?? 'en', sent: said('Sent by {name} with Tangent.', { name }), open: said('Open'),
        contact: [doc['school.address'], doc['school.phone']].map((x) => String(x ?? '').trim()).filter(Boolean),
        code: m.key?.startsWith('auth.') || m.key === 'visitor.pass' ? m.vars?.code : m.key === 'staff.invite' ? m.vars?.password : undefined,
        ...(at === undefined ? {} : { action: { label: at ? said('Open') : said('Sign in'), url: `${schoolSite(this.hubs.baseUrl, t.info)}${at}` } }),
      };
      return {
        schoolId: t.info.id, schoolSlug: t.info.slug, channel: m.channel, to: m.to, body: m.body, subject: m.subject, mail, language: m.lang, messageKey: m.key,
        vars: { ...(m.key && OPENS[m.key] ? { route: OPENS[m.key]! } : {}), ...(m.vars ?? {}) }, sendAfter: m.sendAfter, now: m.now, refuse,
      };
    });
    // A sign-in code goes alone and at once, and its failure reaches the person waiting for it.
    if (out.length === 1 && out[0]!.now) await this.hubs.hub.send(out[0]!);
    else await this.hubs.hub.sendMany(out);
  }

  /**
   * Sends one of the school's own messages: the wording comes from Message templates, the channels from Notifications, and outside
   * quiet hours only: in quiet hours a message is held until they end, then the dispatcher sends it.
   * Returns how many recipients were reached on at least one channel.
   */
  async notify(t: TenantCtx, key: string, who: { to: string; email?: string | null; vars: MessageVars }[]): Promise<number> {
    const ev = MESSAGE_EVENTS.find((e) => e.key === key);
    if (!ev) throw new Error(`Unknown message ${key}`);
    // A school without the module or feature a message belongs to never gets it (fee reminders without Fees, and so on).
    if (ev.needs) {
      const cfg = await this.settings.effective(t);
      if (!cfg.modules.includes(ev.needs) && !cfg.features.includes(ev.needs)) return 0;
    }
    const doc = (await this.settings.doc(t)).values;
    const rule: { push: boolean; sms: boolean; email: boolean; whatsapp?: boolean } = ((doc['notify.rules'] as Record<string, { push: boolean; sms: boolean; email: boolean; whatsapp?: boolean }> | undefined) ?? {})[key] ?? ev.defaults;
    // Each person reads the message in their own language: the school's wording in it, else the usual wording translated, else
    // the school's wording as written, else English.
    const custom = ((doc['templates.messages'] as Record<string, string | Record<string, string>> | undefined) ?? {})[key];
    const schoolLang = String(doc['school.language'] ?? 'en');
    const english = rawOf(ev);
    // Tangent's wording is read in the school's words (its bus is a van); wording the school wrote stays as written.
    const inWords = (text: string, lang: string) => inOwnWords(text, ownWords(lang, doc['vocab.words'] as Vocabulary | undefined, lang === 'en' ? {} : catalogue('ui', lang).messages), lang);
    const textIn = (lang: string) => {
      const own = typeof custom === 'string' ? (lang === schoolLang ? custom : '') : custom?.[lang] ?? '';
      const anyOwn = typeof custom === 'string' ? custom : custom?.[schoolLang] ?? '';
      const translated = lang === 'en' ? undefined : serverCatalogue(lang)[english.text];
      return own.trim() || (translated && inWords(translated, lang)) || anyOwn.trim() || inWords(english.text, 'en');
    };
    const [qf, qt] = [String(doc['notify.quietFrom'] ?? '21:00'), String(doc['notify.quietTo'] ?? '07:00')];
    const mins = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
    const now = schoolMinutes();
    const quiet = !ev.urgent && (mins(qf) > mins(qt) ? now >= mins(qf) || now < mins(qt) : now >= mins(qf) && now < mins(qt));
    const school = String(doc['school.shortName'] ?? t.info.shortName);
    const sendAfter = quiet ? new Date(Date.now() + (((mins(qt) - now + 1440) % 1440) || 1440) * 60_000) : null;
    // A person who turned this message off in the app (Settings → Notifications) does not get it; urgent ones cannot be turned off.
    const off = ev.urgent || !who.length ? new Set<string>() : new Set((await t.pool.query<{ phone: string }>(
      `select u.phone from users u join user_prefs p on p.user_id = u.id and p.key = 'notify.off'
       where p.value ? $1 and u.phone is not null`, [key])).rows.map((r) => r.phone));
    // Phones are kept in international form, so the same number compares equal however it reached here.
    const digits = (s: string) => toE164(s, t.info.country) ?? s;
    const langs = !who.length ? new Map<string, string>() : new Map((await t.pool.query<{ phone: string; lang: string }>(
      // The family's own choice in the app first, else what the office set on the guardian's record.
      `select g.phone, coalesce(p.value #>> '{}', g.language) lang from guardians g left join user_prefs p on p.user_id = g.user_id and p.key = 'language'
        where g.phone = any($1) and coalesce(p.value #>> '{}', g.language) is not null
       union all select u.phone, p.value #>> '{}' from users u join user_prefs p on p.user_id = u.id and p.key = 'language' where u.phone = any($1)`,
      [who.map((w) => digits(w.to))])).rows.map((r) => [r.phone, r.lang]));
    // Channels a guardian asked the office not to use (urgent messages go on every channel the school chose).
    const offChannels = ev.urgent || !who.length ? new Map<string, string[]>() : new Map((await t.pool.query<{ phone: string; off: string[] }>(
      "select phone, channels_off off from guardians where phone = any($1) and jsonb_array_length(channels_off) > 0", [who.map((w) => digits(w.to))])).rows.map((r) => [r.phone, r.off]));
    // The app's list reads a message in the language picked later too: it is kept in each one the school offers. Never a password.
    const others = SECRET_MESSAGE.test(key) ? [] : (doc['app.languages'] as string[] | undefined) ?? [];
    let reached = 0;
    const out: OutMsg[] = [];
    for (const w of who.filter((x) => !off.has(digits(x.to)))) {
      const lang = langs.get(digits(w.to)) ?? schoolLang;
      const written = (l: string) => {
        const vars = schoolContext.run({ ...schoolContext.getStore(), lang: l }, () => Object.fromEntries(Object.entries({ ...w.vars, school: w.vars.school ?? school, app: w.vars.app ?? t.info.appName }).map(([k, v]) => [k, String(typeof v === 'function' ? v() : v)])));
        return { vars, body: textIn(l).replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '') };
      };
      const { vars, body } = written(lang);
      const said = JSON.stringify(Object.fromEntries(others.filter((l) => l !== lang).map((l) => [l, written(l).body])));
      const m = { key, vars: said === '{}' ? vars : { ...vars, __said: said }, body, sendAfter, lang };
      const before = out.length;
      // What the school sends on, less what this person turned off; never nothing: then the school's first channel stays.
      // A family with only an email (or only a phone) is reached on what it has: never a text to an empty number.
      const school4 = (['push', 'sms', 'whatsapp', 'email'] as const).filter((c) => rule[c] && (c === 'email' ? !!w.email : !!w.to.trim()));
      const off = offChannels.get(digits(w.to)) ?? [];
      const use = school4.filter((c) => !off.includes(c));
      // Nothing the school chose reaches them (no phone, and email is off): their email still does, rather than nothing.
      const send = new Set(use.length ? use : school4.length ? school4.slice(0, 1) : w.email ? ['email' as const] : []);
      if (send.has('push')) out.push({ ...m, channel: 'push', to: w.to, subject: school });
      if (send.has('sms')) out.push({ ...m, channel: 'sms', to: w.to });
      if (send.has('whatsapp')) out.push({ ...m, channel: 'whatsapp', to: w.to });
      if (send.has('email') && w.email) out.push({ ...m, channel: 'email', to: w.email, subject: inWords((lang !== 'en' && serverCatalogue(lang)[english.title ?? english.label]) || (english.title ?? english.label), lang) });
      if (out.length > before) reached++;
    }
    await this.sendMany(t, out);
    // Their app's bell and list update at once (it only did for notices); the message itself still waits for quiet hours to end.
    const phones = [...new Set(out.filter((m) => m.channel !== 'email' && m.to).map((m) => digits(m.to)))];
    const emails = [...new Set(out.filter((m) => m.channel === 'email').map((m) => m.to.toLowerCase()))];
    if (phones.length || emails.length) {
      const ids = (await t.pool.query<{ id: string }>('select id from users where phone = any($1) or lower(email) = any($2)', [phones, emails])).rows.map((r) => r.id);
      if (ids.length) await this.stream.emit(t, ids, { type: 'notification', data: { key } });
    }
    return reached;
  }
}

/**
 * Tells whoever takes a new request's first step (or its next one) that it waits for them. ApprovalsService fills it in as it
 * starts, so the services that make requests need not depend on it (approvals already depends on several of them).
 */
export const approvalHooks: { announce?: (t: TenantCtx, id: string) => Promise<void> } = {};
export const announceApproval = (t: TenantCtx, id: string): Promise<void> => (approvalHooks.announce?.(t, id) ?? Promise.resolve()).catch(() => undefined);
