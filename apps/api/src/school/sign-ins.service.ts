import { randomInt } from 'node:crypto';
import { Body, Controller, Get, HttpCode, Injectable, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { SIGN_IN_WHO, SignInsGive, easyPin, tx, type AppRoleKey, type SignInGiven, type SignInPerson, type SignInRuleNow, type SignInWho } from '@tangent/contracts';
import { hashPassword, readablePassword } from '@tangent/security';
import { ApiError, ZodPipe, forbidden } from '@tangent/nest-kit';
import { Core, CurrentUser } from '../auth/guards.js';
import { AuthService, PIN_TRIES } from '../auth/auth.service.js';
import { Tenant, type AuthedUser, type TenantCtx } from '../tenancy/tenant.js';
import { familyLogins } from './moving-in.js';
import { PeopleService } from './people.service.js';
import { AuditService, SettingsService, busCrew } from './support.js';

/** A person as the list and the making of a secret both see them. */
interface Row extends SignInPerson { userId: string | null; phone: string | null; password: boolean; pin: boolean }

const ListQuery = z.object({ who: z.enum(SIGN_IN_WHO), classId: z.string().max(60).optional() });

/**
 * Where the school has no text messages (security.schoolGivesSecrets), the office makes everyone's password or PIN and hands
 * it over. Each is said once, on the screen that made it, to print or save; the school keeps only its hash.
 */
@Injectable()
export class SignInsService {
  constructor(private readonly settings: SettingsService, private readonly auth: AuthService, private readonly people: PeopleService, private readonly audit: AuditService) {}

  async list(t: TenantCtx, user: AuthedUser, who: SignInWho, classId?: string): Promise<SignInPerson[]> {
    await this.allowed(t, user, who);
    return (await this.rows(t, user, who, { classId })).map(({ id, name, about, signsInWith, has, signedIn, why }) => ({ id, name, about, signsInWith, has, signedIn, why }));
  }

  /** Makes a new password or PIN for each, the one their role signs in with; whoever was signed in with the old one is signed out. */
  async give(t: TenantCtx, user: AuthedUser, b: SignInsGive): Promise<SignInGiven[]> {
    await this.allowed(t, user, b.who);
    const rows = await this.rows(t, user, b.who, { ids: b.ids });
    if (rows.length < new Set(b.ids).size) throw new ApiError('not_found', tx('Someone on this list is no longer at the school. Open it again.'));
    const cannot = rows.find((r) => r.why);
    if (cannot) throw new ApiError('validation', `${cannot.name}: ${cannot.why}`);
    if (b.who === 'family') {
      // A parent may have a record for each child: all of those under their phone get the one login.
      const loose = await t.pool.query<{ id: string; name: string; phone: string; existing: string | null }>(
        `select g.id, g.name, g.phone, (select u.id from users u where u.phone = g.phone limit 1) existing from guardians g
         where g.user_id is null and g.phone in (select phone from guardians where id = any($1) and phone is not null)`, [rows.map((r) => r.id)]);
      await familyLogins(t, loose.rows);
      const made = await t.pool.query<{ id: string; user_id: string }>('select id, user_id from guardians where id = any($1)', [rows.map((r) => r.id)]);
      for (const m of made.rows) rows.find((r) => r.id === m.id)!.userId = m.user_id;
    }
    const min = await this.settings.value<number>(t, 'security.passwordMinLength', 8);
    const out = await Promise.all(rows.map(async (r): Promise<SignInGiven> => {
      const password = r.password ? readablePassword(min) : null, pin = r.pin ? newPin() : null;
      await t.pool.query(
        `update users set password_hash = coalesce($2, password_hash), pin_hash = coalesce($3, pin_hash), pin_failed = 0, failed_logins = 0, locked_until = null,
           secret_given_at = now(), invited_at = coalesce(invited_at, now()) where id = $1`,
        [r.userId, password && await hashPassword(password), pin && await hashPassword(pin)]);
      return { id: r.id, name: r.name, about: r.about, signsInWith: r.signsInWith, password, pin };
    }));
    const ids = rows.map((r) => r.userId!);
    await t.pool.query('update sessions set revoked_at = now() where user_id = any($1) and revoked_at is null', [ids]);
    for (const id of ids) await this.auth.bumpVersion(t, id);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'auth.given', entity: b.who === 'staff' ? 'staff' : 'student', ...(rows.length === 1 ? { entityId: rows[0]!.id } : {}), detail: { people: rows.length, names: rows.map((r) => r.name).join(', ').slice(0, 400) } });
    return out;
  }

  private async allowed(t: TenantCtx, user: AuthedUser, who: SignInWho): Promise<void> {
    if (!user.permissions.includes(who === 'staff' ? 'staff.write' : 'students.write')) throw forbidden();
    if (!(await this.settings.givesSecrets(t))) throw new ApiError('conflict', tx('People at your school set their own password or PIN with a code. Ask Tangent if the school should give them out instead.'));
  }

  private async rows(t: TenantCtx, user: AuthedUser, who: SignInWho, f: { classId?: string; ids?: string[] }): Promise<Row[]> {
    const rules = await this.settings.signInRules(t), used = await this.settings.value<string[]>(t, 'app.roles', []);
    if (who === 'staff') return this.staff(t, user, rules, used, f.ids);
    const role: AppRoleKey = who === 'family' ? 'parent' : 'student', rule = rules[role];
    const { rows } = await t.pool.query<{ id: string; name: string; phone: string | null; email: string | null; user_id: string | null; kind: string | null; status: string | null; pw: boolean; pin: boolean; seen: boolean; given: boolean; about: string }>(who === 'family'
      // A parent with a record for each child, under one phone, is one person with one login.
      ? `select g.id, g.name, g.phone, g.email, u.id user_id, u.kind, u.status, u.password_hash is not null pw, u.pin_hash is not null and u.pin_failed < $3 pin, u.last_login_at is not null seen, u.secret_given_at is not null given,
           string_agg(s.name || coalesce(' · ' || c.name, ''), '; ' order by s.name) about
         from guardians g join student_guardians sg on sg.guardian_id = g.id and sg.gets_messages join students s on s.id = sg.student_id and s.status = 'active' left join classes c on c.id = s.class_id
         left join users u on u.id = coalesce(g.user_id, (select x.id from users x where x.phone = g.phone limit 1))
         where ($1::text is null or exists (select 1 from student_guardians y join students z on z.id = y.student_id where y.guardian_id = g.id and y.gets_messages and z.status = 'active' and z.class_id = $1))
           and ($2::text[] is null or g.id = any($2)) group by g.id, u.id order by min(c.grade), min(c.section), min(s.name), g.name`
      : `select s.id, s.name, u.phone, u.email, u.id user_id, u.kind, u.status, u.password_hash is not null pw, u.pin_hash is not null and u.pin_failed < $3 pin, u.last_login_at is not null seen, u.secret_given_at is not null given, coalesce(c.name, '') about
         from students s left join classes c on c.id = s.class_id left join users u on u.id = s.user_id
         where s.status = 'active' and ($1::text is null or s.class_id = $1) and ($2::text[] is null or s.id = any($2)) order by c.grade, c.section, s.roll_no, s.name`,
      [f.classId ?? null, f.ids ?? null, PIN_TRIES]);
    const seen = new Map<string, Row>();
    for (const r of rows) {
      const key = r.user_id ?? r.phone ?? r.id, same = f.ids ? undefined : seen.get(key);
      if (same) { same.about = `${same.about}; ${r.about}`; continue; }
      const why = !used.includes(role) ? (who === 'family' ? tx('The school does not use the app for families yet.') : tx('The school does not use the app for students.'))
        : r.kind === 'staff' ? tx('Signs in as staff: their password or PIN is made on the Staff page.')
          : r.status && r.status !== 'active' ? tx('Their account is switched off.')
            : !r.user_id && !r.phone ? (who === 'family' ? tx('Add their phone number first.') : tx('Give them the app first, on their record.')) : '';
      seen.set(f.ids ? r.id : key, {
        id: r.id, name: r.name, about: r.about, signsInWith: idFor(rule, r), signedIn: r.seen, why,
        has: (r.given || r.seen) && (rule.secret === 'pin' ? r.pin : r.pw), userId: r.user_id, phone: r.phone, password: rule.secret === 'password', pin: rule.secret === 'pin',
      });
    }
    return [...seen.values()];
  }

  /** Staff: a password where their role opens the admin on the web, and what their role signs in to the app with. */
  private async staff(t: TenantCtx, user: AuthedUser, rules: Record<AppRoleKey, SignInRuleNow>, used: string[], ids?: string[]): Promise<Row[]> {
    const above = await this.people.reach(t, user);
    const { rows } = await t.pool.query<{ id: string; name: string; phone: string | null; email: string | null; designation: string; pw: boolean; has_pin: boolean; seen: boolean; given: boolean; driver: boolean; perms: string[] | null }>(
      `select u.id, u.name, u.phone, u.email, s.designation, u.password_hash is not null pw, u.pin_hash is not null and u.pin_failed < $2 has_pin, u.last_login_at is not null seen, u.secret_given_at is not null given,
         exists (${busCrew('u.id')}) driver, (select array_agg(distinct p) from user_roles ur join roles r on r.id = ur.role_id, jsonb_array_elements_text(r.permissions) p where ur.user_id = u.id) perms
       from users u join staff s on s.user_id = u.id where u.kind = 'staff' and u.status = 'active' and ($1::text[] is null or u.id = any($1)) order by u.name`, [ids ?? null, PIN_TRIES]);
    return rows.map((r) => {
      const role: AppRoleKey = r.driver ? 'driver' : 'teacher', rule = rules[role], app = used.includes(role);
      // Someone with no role yet still opens their own page on the web (AuthService.mayUseWeb).
      const web = !r.perms || r.perms.includes('web.use');
      const password = web || (app && rule.secret === 'password'), pin = app && rule.secret === 'pin';
      const why = r.id === user.id ? tx('Someone else makes yours.')
        : above(r.perms ?? []) ? tx('This person has more access than you. Someone with at least as much access changes them.')
          : !password && !pin ? tx('Their role uses neither the app nor the admin yet.')
            : !r.phone && !r.email ? tx('Add their phone number or email first.') : '';
      return {
        id: r.id, name: r.name, about: r.designation, signsInWith: app ? idFor(rule, r) : r.email ?? r.phone ?? '', signedIn: r.seen, why,
        has: (r.given || r.seen) && (!password || r.pw) && (!pin || r.has_pin), userId: r.id, phone: r.phone, password, pin,
      };
    });
  }
}

/** What someone types to sign in, by their role's rule; the other one where they lack it (signInTakes). */
const idFor = (rule: SignInRuleNow, r: { phone: string | null; email: string | null }): string =>
  rule.with === 'both' ? [r.phone, r.email].filter(Boolean).join(' · ') : (rule.with === 'email' ? r.email ?? r.phone : r.phone ?? r.email) ?? '';

function newPin(): string {
  for (;;) { const pin = String(randomInt(1_000_000)).padStart(6, '0'); if (!easyPin(pin)) return pin; }
}

@Controller('v1/sign-ins')
@Core()
export class SignInsController {
  constructor(private readonly signIns: SignInsService) {}

  // Who may see each list is the service's: families and students take students.write, staff take staff.write.
  @Get()
  list(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Query(new ZodPipe(ListQuery)) q: z.infer<typeof ListQuery>): Promise<SignInPerson[]> {
    return this.signIns.list(t, u, q.who, q.classId);
  }

  @Post() @HttpCode(200)
  give(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(SignInsGive)) b: SignInsGive): Promise<SignInGiven[]> {
    return this.signIns.give(t, u, b);
  }
}
