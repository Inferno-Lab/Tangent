import { Inject, Injectable, SetMetadata, createParamDecorator, type CanActivate, type ExecutionContext, type OnApplicationShutdown } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import * as reg from '@tangent/db/registry';
import { newId, pg } from '@tangent/db';
import { consolePermissions, type AuditCheck, type ConsolePermission, type ConsoleRole } from '@tangent/contracts';
export type { AuditCheck };
import { ApiError } from '@tangent/nest-kit';
import { verifyJwt } from '@tangent/security';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { FastifyRequest } from 'fastify';
import { ENV, type Env } from './env.js';

export type RegistryDb = NodePgDatabase<typeof reg>;
export { reg };

export interface ConsoleUser {
  id: string;
  name: string;
  email: string;
  roles: ConsoleRole[];
  permissions: ConsolePermission[];
  sid: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    cuser?: ConsoleUser;
  }
}

/** The registry database, with full rights. The school API only reads it. */
@Injectable()
export class Db implements OnApplicationShutdown {
  readonly pool: pg.Pool;
  readonly db: RegistryDb;

  constructor(@Inject(ENV) env: Env) {
    this.pool = new pg.Pool({
      connectionString: env.REGISTRY_DATABASE_URL,
      max: 8,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      application_name: 'tangent-console',
      options: '-c statement_timeout=15000 -c idle_in_transaction_session_timeout=10000',
    });
    this.pool.on('error', () => undefined);
    this.pool.on('connect', (c) => c.on('error', () => undefined));
    this.db = drizzle(this.pool, { schema: reg });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }

  /** Runs a query and turns snake_case column names into camelCase, so rows match the Drizzle table types. */
  async query<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<{ rows: T[]; rowCount: number }> {
    const res = await this.pool.query(text, params);
    const camel = (k: string) => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
    return { rows: res.rows.map((r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [camel(k), v]))) as T[], rowCount: res.rowCount ?? 0 };
  }

  /**
   * Writes a line to the console's history, chained to the line before it: its fingerprint covers the earlier fingerprint and
   * everything in this line, so a line changed or taken out later breaks the chain (verifyAudit). One writer at a time.
   */
  async audit(actor: string, action: string, entity: string, entityId?: string | null, detail: Record<string, unknown> = {}): Promise<void> {
    const c = await this.pool.connect();
    try {
      await c.query('begin');
      await c.query("select pg_advisory_xact_lock(hashtext('console_audit'))");
      await c.query(
        `with prev as (select coalesce((select hash from console_audit where hash is not null order by seq desc limit 1), '') h),
              row as (select $1::text id, $2::text actor, $3::text action, $4::text entity, $5::text entity_id, $6::jsonb detail, clock_timestamp() at)
         insert into console_audit (id, actor, action, entity, entity_id, detail, at, prev_hash, hash)
         select r.id, r.actor, r.action, r.entity, r.entity_id, r.detail, r.at, p.h, ${AUDIT_HASH} from row r, prev p`,
        [newId('cau'), actor, action, entity, entityId ?? null, JSON.stringify(detail)]);
      await c.query('commit');
    } catch (e) {
      await c.query('rollback').catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }

  /**
   * Whether another super admin who can sign in exists. While one does, loosening the rules and changing who is a super admin
   * wait for them; a console with a single super admin (a new install, or after a break-glass) cannot ask anyone, so it goes.
   */
  async anotherSuperAdmin(userId: string): Promise<boolean> {
    return !!(await this.pool.query("select 1 from console_users where id <> $1 and status = 'active' and roles ? 'super_admin' limit 1", [userId])).rowCount;
  }

  /** Walks the chain: every chained line's fingerprint is what its contents give, and each names the one before it. */
  async verifyAudit(): Promise<AuditCheck> {
    const { rows } = await this.pool.query<{ seq: string; id: string; at: Date; ok: boolean; linked: boolean; hash: string }>(
      `select r.seq, r.id, r.at, r.hash = ${AUDIT_HASH.replaceAll('p.h', 'r.prev_hash')} ok,
              r.prev_hash = coalesce(lag(r.hash) over (order by r.seq), '') linked, r.hash
         from console_audit r where r.hash is not null order by r.seq`);
    const bad = rows.find((r) => !r.ok || !r.linked);
    const head = rows.at(-1);
    return { ok: !bad, entries: rows.length, head: head?.hash ?? null, headAt: head?.at.toISOString() ?? null, brokenAt: bad ? { id: bad.id, at: bad.at.toISOString(), why: bad.ok ? 'missing-before' : 'changed' } : null };
  }
}

/** The fingerprint of a history line (`r`) after the one whose fingerprint is `p.h`: the same expression writes and checks it. */
const AUDIT_HASH = `encode(sha256(convert_to(concat_ws('|', p.h, r.id, r.actor, r.action, r.entity, coalesce(r.entity_id, ''), r.detail::text,
  to_char(r.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')), 'UTF8')), 'hex')`;


export const Public = () => SetMetadata('public', true);
export const Needs = (...perms: ConsolePermission[]) => SetMetadata('cperms', perms);
export const Me = createParamDecorator((_: unknown, ctx: ExecutionContext): ConsoleUser => ctx.switchToHttp().getRequest<FastifyRequest>().cuser!);

@Injectable()
export class ConsoleAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(ENV) private readonly env: Env,
    private readonly db: Db,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    const req = ctx.switchToHttp().getRequest<FastifyRequest>();
    if (!req.url.startsWith('/console/') || this.reflector.getAllAndOverride<boolean>('public', targets)) return true;
    const header = req.headers.authorization;
    // Only in the header: a token in an address ends up in logs and the browser's history.
    const token = header?.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw new ApiError('unauthenticated', 'Sign in to continue.');
    const claims = verifyJwt<{ sub: string; aud: string; sid: string; name: string; email: string; roles: ConsoleRole[]; ver?: number }>(token, this.env.JWT_SECRET, this.env.JWT_SECRET_PREVIOUS);
    if (!claims || claims.aud !== 'console') throw new ApiError('unauthenticated', 'Your session has ended. Sign in again.');
    // Every token belongs to a session that is still open, of a person still switched on, signed in since their last change.
    const { rows } = await this.db.pool.query<{ revoked_at: Date | null; token_version: number; status: string }>(
      'select s.revoked_at, u.token_version, u.status from console_sessions s join console_users u on u.id = s.user_id where s.id = $1 and u.id = $2',
      [claims.sid, claims.sub],
    );
    const row = rows[0];
    if (!row || row.revoked_at || row.status !== 'active' || row.token_version !== (claims.ver ?? 0)) {
      throw new ApiError('unauthenticated', 'Your session has ended. Sign in again.');
    }
    req.cuser = { id: claims.sub, name: claims.name, email: claims.email, roles: claims.roles, permissions: consolePermissions(claims.roles), sid: claims.sid };
    const needed = this.reflector.getAllAndOverride<ConsolePermission[] | undefined>('cperms', targets);
    if (needed?.length && !needed.every((p) => req.cuser!.permissions.includes(p))) {
      throw new ApiError('forbidden', 'Your console role does not allow this. Ask a super admin.');
    }
    return true;
  }
}
