import { Controller, Get, Inject, Injectable, Query } from '@nestjs/common';
import { emailHtml, type Mail } from '@tangent/integrations';
import { newId } from '@tangent/db';
import type { SandboxMessage } from '@tangent/contracts';
import { ENV, type Env } from './env.js';
import { Db, Me, Needs, type ConsoleUser } from './core.js';

/** The message sandbox: SMS, email and WhatsApp land here instead of being sent. */
@Injectable()
export class Sandbox {
  constructor(private readonly db: Db, @Inject(ENV) private readonly env: Env) {}

  async put(m: { schoolSlug: string; channel: SandboxMessage['channel']; to: string; subject?: string; body: string }): Promise<void> {
    await this.db.pool.query('insert into sandbox_messages (id, school_slug, channel, to_addr, subject, body) values ($1,$2,$3,$4,$5,$6)', [newId('msg'), m.schoolSlug, m.channel, m.to, m.subject ?? null, m.body]);
  }

  /**
   * The Test inbox. The console's own messages (invitations, password codes, sign-in alerts) are read only by super admins: a
   * console invitation's link opens the account it was made for, so anyone else reading it could join as that person.
   */
  async list(school?: string, limit = 100, own = false): Promise<SandboxMessage[]> {
    const { rows } = await this.db.pool.query<{ id: string; school_slug: string; channel: SandboxMessage['channel']; to_addr: string; subject: string | null; body: string; mail: Mail | null; created_at: Date }>(
      "select * from sandbox_messages where ($1::text is null or school_slug = $1) and ($3 or school_slug <> 'console') order by created_at desc limit $2", [school ?? null, limit, own]);
    return rows.map((r) => ({ id: r.id, schoolSlug: r.school_slug, channel: r.channel, to: r.to_addr, subject: r.subject, body: r.body, ...(r.channel === 'email' ? { html: emailHtml(r.subject ?? 'Tangent', r.body, this.env.API_BASE_URL, r.mail ?? {}) } : {}), createdAt: r.created_at.toISOString() }));
  }
}

@Controller('console/v1/sandbox')
export class SandboxController {
  constructor(private readonly sandbox: Sandbox) {}

  @Get() @Needs('sandbox.read')
  list(@Me() me: ConsoleUser, @Query('school') school?: string): Promise<SandboxMessage[]> {
    return this.sandbox.list(school || undefined, 100, me.roles.includes('super_admin'));
  }
}
