import { Inject, Injectable, SetMetadata, createParamDecorator, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PoolManager, Registry, enterSchool, type TenantInfo } from '@tangent/tenancy';
import type { Pool } from 'pg';
import { tx, type Vocabulary } from '@tangent/contracts';
import type { FastifyRequest } from 'fastify';
import { ApiError } from '@tangent/nest-kit';

export interface TenantCtx {
  info: TenantInfo;
  pool: Pool;
}

export interface AuthedUser {
  id: string;
  sid: string;
  name: string;
  permissions: string[];
  /** When the access token ends (seconds since 1970): a live stream opened with it ends then too. */
  exp?: number;
}

declare module 'fastify' {
  interface FastifyRequest {
    tenant?: TenantCtx;
    user?: AuthedUser;
  }
}

export const REGISTRY = Symbol('REGISTRY');
export const POOLS = Symbol('POOLS');

/** Marks a route that does not belong to one school (health checks). */
export const NoTenant = () => SetMetadata('noTenant', true);
export const Tenant = createParamDecorator((_: unknown, ctx: ExecutionContext): TenantCtx => ctx.switchToHttp().getRequest<FastifyRequest>().tenant!);

@Injectable()
export class TenantService {

  constructor(
    @Inject(REGISTRY) readonly registry: Registry,
    @Inject(POOLS) private readonly pools: PoolManager,
  ) {}

  private readonly words = new Map<string, { info: TenantInfo; at: number; v: Vocabulary | undefined }>();
  private async vocab(info: TenantInfo, pool: Pool): Promise<Vocabulary | undefined> {
    const hit = this.words.get(info.slug);
    // Saving settings drops the school's record, so the new words show at once; another server sees them within five seconds.
    if (hit?.info === info && Date.now() - hit.at < 5000) return hit.v;
    const v = (await pool.query<{ value: Vocabulary }>("select value from settings where key = 'vocab.words'").catch(() => ({ rows: [] }))).rows[0]?.value;
    this.words.set(info.slug, { info, at: Date.now(), v });
    return v;
  }

  async resolve(slug: string): Promise<TenantCtx> {
    const info = await this.registry.school(slug);
    if (!info) throw new ApiError('not_found', 'We could not find that school. Check the address and try again.');
    if (info.status !== 'live') {
      const msg = info.status === 'suspended' ? tx('This school’s account is paused. Please contact Tangent support.')
        : info.status === 'moving' ? tx('This school is moving to a new server. It is back in a few minutes.') : tx('This school is still being set up. Try again in a few minutes.');
      throw new ApiError('school_unavailable', msg);
    }
    const pool = this.pools.get(info.slug, info.dbUrl);
    // Whatever runs next in this request or job is for this school: its clock, its currency (locale.ts), its words.
    enterSchool(info, await this.vocab(info, pool));
    return { info, pool };
  }
}

const SLUG = /^[a-z][a-z0-9-]{2,30}[a-z0-9]$/;

/** Reads the school from the `X-School` header and attaches its database to the request. */
@Injectable()
export class TenantGuard implements CanActivate {
  constructor(
    private readonly tenants: TenantService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<FastifyRequest>();
    if (req.url.startsWith('/console/') || this.reflector.getAllAndOverride<boolean>('noTenant', [ctx.getHandler(), ctx.getClass()])) return true;
    const raw = req.headers['x-school'];
    const slug = (Array.isArray(raw) ? raw[0] : raw)?.trim().toLowerCase();
    if (!slug) throw new ApiError('validation', 'Say which school this is for, with the X-School header.');
    if (!SLUG.test(slug)) throw new ApiError('not_found', 'We could not find that school. Check the address and try again.');
    req.tenant = await this.tenants.resolve(slug);
    // Its web address may not be its slug: a failure is reported under the slug (nest-kit filter.ts).
    req.headers['x-school'] = req.tenant.info.slug;
    return true;
  }
}
