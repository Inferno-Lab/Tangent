import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Req, Res } from '@nestjs/common';
import { catalogue } from '@tangent/tenancy';
import { tx, ownWords, readLists, APP_ROLE_KEYS, CodeRequest, ContactFinish, ContactStart, type SessionRow, DEFAULT_BRAND, appTokens, hueOf, LoginRequest, PasswordChange, readableOn, PinSet, USER_PREFS, UserPrefPut, RefreshRequest, ResetFinish, ResetStart, VerifyRequest, type EffectiveConfig, type LoginChallenge, type SchoolBrand, type SplashGround, type LoginResponse, type SessionUser, type TokenPair } from '@tangent/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ApiError, Limiter, ZodPipe } from '@tangent/nest-kit';
import { z } from 'zod';

const AppRoles = z.array(z.enum(APP_ROLE_KEYS));
import { FilesService } from '../school/files.service.js';
import { HubService } from '../school/hub.service.js';
import { SettingsService } from '../school/support.js';
import { NoTenant, Tenant, TenantService, type AuthedUser, type TenantCtx } from '../tenancy/tenant.js';
import { AuthService } from './auth.service.js';
import { Core, CurrentUser, Public } from './guards.js';

const loginLimit = new Limiter(process.env.NODE_ENV === 'test' ? 10_000 : 30, 60_000);
// A refresh token is 32 random bytes, so there is nothing to guess: its own, much higher cap only stops a flood. Every page
// load refreshes, and a school's office sits behind one address, so the sign-in cap signed a busy office out.
const refreshLimit = new Limiter(process.env.NODE_ENV === 'test' ? 10_000 : 600, 60_000);

@Controller('v1/auth')
@Core()
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public() @Post('login') @HttpCode(200)
  login(
    @Tenant() t: TenantCtx,
    @Body(new ZodPipe(LoginRequest)) body: LoginRequest,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<LoginResponse> {
    loginLimit.check(`${t.info.slug}|${req.ip}`);
    return this.auth.login(t, body, req.headers['user-agent'], reply, req.ip);
  }

  @Public() @Post('verify') @HttpCode(200)
  verify(
    @Tenant() t: TenantCtx,
    @Body(new ZodPipe(VerifyRequest)) body: VerifyRequest,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<TokenPair> {
    loginLimit.check(`${t.info.slug}|${req.ip}|v`);
    return this.auth.verify(t, body.challengeId, body.code, req.headers['user-agent'], body.client, reply);
  }

  @Public() @Post('code') @HttpCode(200)
  code(@Tenant() t: TenantCtx, @Body(new ZodPipe(CodeRequest)) body: CodeRequest, @Req() req: FastifyRequest): Promise<LoginChallenge> {
    loginLimit.check(`${t.info.slug}|${req.ip}|c`);
    return this.auth.requestCode(t, body.identifier);
  }

  @Public() @Post('reset/start') @HttpCode(200)
  resetStart(@Tenant() t: TenantCtx, @Body(new ZodPipe(ResetStart)) body: ResetStart, @Req() req: FastifyRequest): Promise<LoginChallenge> {
    loginLimit.check(`${t.info.slug}|${req.ip}|rs`);
    return this.auth.resetStart(t, body.identifier);
  }

  @Public() @Post('reset/finish') @HttpCode(204)
  async resetFinish(@Tenant() t: TenantCtx, @Body(new ZodPipe(ResetFinish)) body: ResetFinish, @Req() req: FastifyRequest): Promise<void> {
    loginLimit.check(`${t.info.slug}|${req.ip}|rf`);
    await this.auth.resetFinish(t, body.challengeId, body.code, body);
  }

  @Public() @Post('refresh') @HttpCode(200)
  refresh(
    @Tenant() t: TenantCtx,
    @Body(new ZodPipe(RefreshRequest)) body: RefreshRequest,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<TokenPair> {
    refreshLimit.check(`${t.info.slug}|${req.ip}`);
    return this.auth.refresh(t, body.refreshToken, req, reply);
  }

  @Post('password') @HttpCode(204)
  async password(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(PasswordChange)) body: PasswordChange, @Req() req: FastifyRequest): Promise<void> {
    loginLimit.check(`${t.info.slug}|${req.ip}|pw`);
    await this.auth.changePassword(t, u, body.current, body.next);
  }

  @Post('logout') @HttpCode(204)
  async logout(
    @Tenant() t: TenantCtx,
    @CurrentUser() u: AuthedUser,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    await this.auth.logout(t, u.sid, req, reply);
  }

  @Post('logout-all') @HttpCode(204)
  async logoutAll(
    @Tenant() t: TenantCtx,
    @CurrentUser() u: AuthedUser,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    await this.auth.logoutAll(t, u.id, req, reply);
  }
}

@Controller('v1')
@Core()
export class MeController {
  constructor(
    private readonly auth: AuthService,
    private readonly settings: SettingsService,
    private readonly files: FilesService,
    private readonly hubs: HubService,
    private readonly tenants: TenantService,
  ) {}

  @Get('me')
  async me(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser): Promise<SessionUser> {
    // A console support session has no account in the school: describe it as what it is.
    if (u.id.startsWith('support:')) return { id: u.id, name: u.name, email: null, phone: null, initials: 'GS', roles: ['support'], roleNames: [tx('Tangent support')], permissions: u.permissions as SessionUser['permissions'] };
    return this.auth.me(t, u.id);
  }

  /** A new phone number or email for one's own account: a code goes to it, and the code confirms it. */
  @Post('me/contact') @HttpCode(200)
  contactStart(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(ContactStart)) b: ContactStart): Promise<LoginChallenge> {
    if (u.id.startsWith('support:')) throw new ApiError('forbidden', 'A support session cannot change a person’s account.');
    return this.auth.startContact(t, u.id, b);
  }

  @Post('me/contact/confirm') @HttpCode(204)
  contactFinish(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(ContactFinish)) b: ContactFinish): Promise<void> {
    return this.auth.finishContact(t, u.id, b);
  }

  /** Where the person is signed in, and signing one of those out. */
  @Get('me/sessions')
  sessions(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser): Promise<SessionRow[]> { return this.auth.sessions(t, u.id, u.sid); }

  @Delete('me/sessions/:id') @HttpCode(204)
  endSession(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<void> { return this.auth.endSession(t, u.id, id, u.sid); }

  /** The person's own choices, saved to their account. */
  @Get('me/prefs')
  async prefs(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser): Promise<Record<string, unknown>> {
    const { rows } = await t.pool.query<{ key: string; value: unknown }>('select key, value from user_prefs where user_id = $1', [u.id]);
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }

  @Put('me/prefs') @HttpCode(204)
  async setPref(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(UserPrefPut)) b: z.infer<typeof UserPrefPut>): Promise<void> {
    if (u.id.startsWith('support:')) throw new ApiError('forbidden', 'A support session cannot change a person’s choices.');
    const parsed = USER_PREFS[b.key].safeParse(b.value);
    if (!parsed.success) throw new ApiError('validation', parsed.error.issues[0]?.message ?? 'That value is not allowed.');
    await t.pool.query('insert into user_prefs (user_id, key, value, updated_at) values ($1,$2,$3,now()) on conflict (user_id, key) do update set value = excluded.value, updated_at = now()', [u.id, b.key, JSON.stringify(parsed.data)]);
  }

  /** The settings the apps and admin start from: platform defaults, plan, locks and school choices, cut to this user. */
  @Get('config')
  async config(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser): Promise<EffectiveConfig> {
    const subjects = (await t.pool.query<{ id: string; name: string }>('select id, name from subjects')).rows;
    const year = (await t.pool.query<{ label: string }>('select label from academic_years where current limit 1')).rows[0]?.label ?? '';
    const cfg = await this.settings.effective(t, u.permissions);
    // A family is offered a Pay button only once the school's payments are connected: before that it could only fail. The
    // office keeps the feature (its Online payments page shows what came in earlier).
    if (cfg.features.includes('fees.onlinePayment')) {
      const pay = await this.hubs.hub.resolve('payments', t.info.id, t.info.slug).then((r) => r.adapter.payments, () => undefined);
      if (pay) cfg.payBy = pay.direct ? 'upi' : 'page';
      else if (!u.permissions.includes('fees.read')) cfg.features = cfg.features.filter((f) => f !== 'fees.onlinePayment');
    }
    const words = Object.fromEntries(Object.keys(cfg.vocab).map((l) => [l, ownWords(l, cfg.vocab, l === 'en' ? {} : catalogue('ui', l).messages)]));
    return { ...cfg, words, settings: readLists(cfg.settings), timetable: await this.settings.timetableDays(t), closed: await this.settings.closedDates(t), year, subjects: Object.fromEntries(subjects.map((s) => [s.id.replace(/^sub_/, ''), s.name])) };
  }

  /** The school's logo as a browser's tab shows it: on a white tile, or its letters on its colour while it has none. */
  @Public() @NoTenant() @Get('brand/icon/:school')
  async icon(@Param('school') name: string, @Res() reply: FastifyReply): Promise<void> {
    const t = await this.tenants.resolve(name.toLowerCase());
    const { school } = await this.settings.effective(t);
    const logo = await this.files.logoBytes(t);
    const mime = logo?.[0] === 0x89 ? 'png' : 'jpeg';
    const colour = /^#[0-9a-f]{6}$/i.test(school.color) ? school.color : DEFAULT_BRAND;
    const letters = (school.logoText || school.shortName.slice(0, 1)).toUpperCase().slice(0, 3).replace(/[&<>"]/g, '');
    const inside = logo ? `<rect width="64" height="64" fill="#fff"/><image width="64" height="64" href="data:image/${mime};base64,${logo.toString('base64')}"/>`
      : `<rect width="64" height="64" fill="${colour}"/><text x="32" y="33" fill="${readableOn(colour)}" font-family="system-ui,sans-serif" font-weight="800" font-size="${[40, 40, 30, 23][letters.length]}" text-anchor="middle" dominant-baseline="central">${letters}</text>`;
    reply.header('cache-control', 'public, max-age=600').type('image/svg+xml')
      .send(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64"><clipPath id="c"><rect width="64" height="64" rx="14"/></clipPath><g clip-path="url(#c)">${inside}</g></svg>`);
  }

  /** Branding for the sign-in page, before anyone has signed in. */
  @Public() @Get('brand')
  async brand(@Tenant() t: TenantCtx): Promise<SchoolBrand> {
    const cfg = await this.settings.effective(t);
    const hue = hueOf(cfg.school.color || DEFAULT_BRAND);
    // The children's age decides the picture; a school that has not made its classes yet is told by what it uses.
    const { small } = (await t.pool.query<{ small: boolean | null }>('select bool_and(c.grade <= 0) small from classes c join academic_years y on y.id = c.year_id and y.current')).rows[0]!;
    return {
      ...cfg.school, logoUrl: await this.files.logoUrl(t), logoId: await this.settings.value<string>(t, 'brand.logoFileId', ''),
      splash: { ground: await this.settings.value<SplashGround>(t, 'app.splashGround', 'school'), tagline: await this.settings.value<boolean>(t, 'app.splashTagline', true), poweredBy: await this.settings.value<boolean>(t, 'app.splashPoweredBy', true) }, hue, palette: { light: appTokens(hue, 'light'), dark: appTokens(hue, 'dark'), amoled: appTokens(hue, 'amoled') },
      privacy: cfg.privacy, scene: small ?? (cfg.modules.includes('daily') && !cfg.modules.includes('timetable')) ? 'blocks' : 'day',
      signIn: await this.settings.signInRules(t),
      roles: AppRoles.safeParse(await this.settings.value<unknown>(t, 'app.roles', undefined)).data ?? ['parent', 'teacher'],
      askRole: await this.settings.value<boolean>(t, 'app.askRole', false),
    };
  }
}

/** The same account pieces for the app (families and students reach only /v1/f): a new phone or email, and devices. */
@Controller('v1/f/me')
@Core()
export class FamilyAccountController {
  constructor(private readonly auth: AuthService) {}

  @Post('contact') @HttpCode(200)
  contactStart(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(ContactStart)) b: ContactStart): Promise<LoginChallenge> { return this.auth.startContact(t, u.id, b); }

  @Post('contact/confirm') @HttpCode(204)
  contactFinish(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(ContactFinish)) b: ContactFinish): Promise<void> { return this.auth.finishContact(t, u.id, b); }

  @Get('sessions')
  sessions(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser): Promise<SessionRow[]> { return this.auth.sessions(t, u.id, u.sid); }

  @Delete('sessions/:id') @HttpCode(204)
  endSession(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string): Promise<void> { return this.auth.endSession(t, u.id, id, u.sid); }

  /** The app PIN: set after the first sign-in with a code, changed in Settings. */
  @Put('pin') @HttpCode(204)
  setPin(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(PinSet)) b: PinSet, @Req() req: FastifyRequest): Promise<void> {
    loginLimit.check(`${t.info.slug}|${req.ip}|pin`);
    if (u.id.startsWith('support:')) throw new ApiError('forbidden', 'A support session cannot change a person’s PIN.');
    return this.auth.setPin(t, u, b.pin, b.current);
  }
}
