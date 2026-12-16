import { Injectable, type OnModuleInit } from '@nestjs/common';
import { enqueue, newId, nextNumber, type Job } from '@tangent/db';
import type { NoticeCreate, NoticeRow, NoticeTargets } from '@tangent/contracts';
import { ApiError, forbidden, notFound } from '@tangent/nest-kit';
import { keep } from './approval-text.js';
import { TenantService, type TenantCtx } from '../tenancy/tenant.js';
import { FilesService, claimFiles } from './files.service.js';
import { HubService } from './hub.service.js';
import { StreamService } from './stream.service.js';
import { AuditService, Messenger, SettingsService, announceApproval } from './support.js';
import { forStaff, forStudent, reachSql } from './notice-reach.js';
import { fmtDate, schoolToday, tx, type NoticeClassReach } from '@tangent/contracts';

type User = { id: string; name: string; permissions: readonly string[] };
type Row = {
  id: string; title: string; body: string; audience: string; class_id: string | null; class_name: string | null; category: string; pinned: boolean; needs_ack: boolean; targets: NoticeTargets | null;
  status: 'draft' | 'pending' | 'published'; number: string | null; author: string | null; author_id: string | null; published_at: Date | null; publish_at: Date | null; edited_at: Date | null; created_at: Date;
};

/**
 * Notices from the office and from teachers: written, scheduled, approved where the school asks, published, corrected and taken
 * down. A notice reaches parents, students, staff or one class; the office sees how many opened it and who has not acknowledged.
 */
@Injectable()
export class NoticesService implements OnModuleInit {
  constructor(
    private readonly audit: AuditService,
    private readonly messenger: Messenger,
    private readonly settings: SettingsService,
    private readonly files: FilesService,
    private readonly hubs: HubService,
    private readonly stream: StreamService,
    private readonly tenants: TenantService,
  ) {}

  onModuleInit(): void {
    this.hubs.handle('notices.publish', (job) => this.publishDue(job));
  }

  private readonly sql = `select n.*, c.name class_name, u.name author from notices n left join classes c on c.id = n.class_id left join users u on u.id = n.author_id where n.deleted_at is null`;

  private async rows(t: TenantCtx, where = '', params: unknown[] = []): Promise<NoticeRow[]> {
    const { rows } = await t.pool.query<Row>(`${this.sql} ${where} order by n.pinned desc, coalesce(n.published_at, n.publish_at, n.created_at) desc limit 200`, params);
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const [files, reach] = await Promise.all([
      this.files.list(t, 'notice_attachment', ids),
      t.pool.query<{ id: string; audience: string; read: string; acked: string }>(
        `select n.id, (select count(*) from (${reachSql()}) x) audience,
           (select count(*) from notice_reads r where r.notice_id = n.id) read, (select count(*) from notice_reads r where r.notice_id = n.id and r.acked_at is not null) acked
         from notices n where n.id = any($1) and n.status = 'published'`, [ids]),
    ]);
    return rows.map((r) => {
      const c = reach.rows.find((x) => x.id === r.id);
      return {
        id: r.id, title: r.title, body: r.body, audience: r.audience, classId: r.class_id, className: r.class_name, targets: r.targets ?? {}, category: r.category, pinned: r.pinned, needsAck: r.needs_ack,
        status: r.status !== 'published' && r.publish_at ? 'scheduled' : r.status, number: r.number ?? null, author: r.author ?? tx('School office'), authorId: r.author_id,
        publishedAt: r.published_at?.toISOString() ?? null, publishAt: r.publish_at?.toISOString() ?? null, editedAt: r.edited_at?.toISOString() ?? null, createdAt: r.created_at.toISOString(),
        files: files.filter((f) => f.ownerId === r.id && f.status === 'clean').map((f) => ({ id: f.id, name: f.name, mime: f.mime, bytes: f.bytes })),
        reach: { audience: Number(c?.audience ?? 0), read: Number(c?.read ?? 0), acked: Number(c?.acked ?? 0) },
      };
    });
  }

  /** The office's list: everything. A teacher's: what they wrote. */
  list(t: TenantCtx, user: User): Promise<NoticeRow[]> {
    return user.permissions.includes('notices.publish') ? this.rows(t) : this.rows(t, 'and n.author_id = $1', [user.id]);
  }

  /**
   * Who may send this, to whom, pinned or not; and which category. Someone who cannot publish to the school (a teacher) writes
   * only to the classes they teach: a whole class (its families and students), or only its families or only its students
   * (audience parents or students narrowed to those classes); never year groups, houses, roles or the whole school.
   */
  private async check(t: TenantCtx, user: User, b: NoticeCreate): Promise<void> {
    const publisher = user.permissions.includes('notices.publish');
    const g = b.targets ?? {};
    if (b.pinned && !user.permissions.includes('notices.pin')) throw forbidden('Your role cannot pin notices.');
    if (!publisher) {
      const own = b.audience === 'class' ? [b.classId ?? ''] : b.audience === 'parents' || b.audience === 'students' ? g.classes ?? [] : [];
      if (!own.length || (g.grades?.length ?? 0) + (g.houses?.length ?? 0) + (g.roles?.length ?? 0) > 0 || (b.audience === 'class' && (g.classes?.length ?? 0) > 0)) {
        throw forbidden('Only someone allowed to publish notices can write to the whole school. Choose one of your classes.');
      }
      const taught = await t.pool.query<{ id: string }>('select c.id from classes c where c.id = any($1) and (c.class_teacher_id = $2 or exists (select 1 from live_slots s where s.class_id = c.id and s.teacher_id = $2))', [own, user.id]);
      if (taught.rowCount !== new Set(own).size) throw forbidden('You can write to the classes you teach.');
    }
    if (g.classes?.length && (await t.pool.query<{ n: string }>('select count(*) n from classes where id = any($1)', [g.classes])).rows[0]!.n !== String(new Set(g.classes).size)) {
      throw new ApiError('validation', tx('Choose classes from the list.'), { fields: { targets: tx('Choose from the list.') } });
    }
    if (g.grades?.length) {
      const have = new Set((await t.pool.query<{ grade: number }>('select distinct grade from classes')).rows.map((r) => r.grade));
      if (g.grades.some((x) => !have.has(x))) throw new ApiError('validation', tx('Choose year groups the school has.'), { fields: { targets: tx('Choose from the list.') } });
    }
    if (g.houses?.length) {
      const houses = (await this.settings.value<{ name: string }[]>(t, 'people.houses', [])).map((h) => h.name.toLowerCase());
      if (g.houses.some((x) => !houses.includes(x.toLowerCase()))) throw new ApiError('validation', tx('Choose the school’s houses.'), { fields: { targets: tx('Choose from the list.') } });
    }
    if (g.roles?.length) {
      if (b.audience !== 'staff' && b.audience !== 'everyone') throw new ApiError('validation', tx('Roles are for notices to staff.'), { fields: { targets: tx('Only for staff.') } });
      const keys = new Set((await t.pool.query<{ key: string }>('select key from roles')).rows.map((r) => r.key));
      if (g.roles.some((x) => !keys.has(x))) throw new ApiError('validation', tx('Choose the school’s roles.'), { fields: { targets: tx('Choose from the list.') } });
    }
    const cats = await this.settings.value<{ key: string; roles?: string[] }[]>(t, 'notices.categories', []);
    const cat = cats.find((c) => c.key === b.category);
    if (cats.length && !cat) throw new ApiError('validation', 'Choose one of the school’s categories.', { fields: { category: 'Choose a category.' } });
    // A category kept to some roles (Notices → Settings) is posted by people holding one of them.
    if (cat?.roles?.length) {
      const mine = (await t.pool.query<{ key: string }>('select r.key from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = $1', [user.id])).rows.map((r) => r.key);
      if (!cat.roles.some((r) => mine.includes(r))) throw new ApiError('validation', tx('Your role does not post this kind of notice.'), { fields: { category: tx('Choose another category.') } });
    }
    if (b.publishAt && new Date(b.publishAt) <= new Date()) throw new ApiError('validation', 'Choose a time that has not passed yet.', { fields: { publishAt: 'That time has passed.' } });
  }

  async create(t: TenantCtx, user: User, b: NoticeCreate): Promise<NoticeRow> {
    await this.check(t, user, b);
    const id = newId('ntc');
    const canPublish = user.permissions.includes('notices.publish');
    const wantsOut = b.publish || !!b.publishAt;
    const needsApproval = wantsOut && !canPublish && (await this.settings.value<string>(t, 'approvals.notice', 'required')) === 'required';
    const now = b.publish && !b.publishAt && !needsApproval;
    const status = !wantsOut ? 'draft' : needsApproval ? 'pending' : now ? 'published' : 'draft';
    await t.pool.query(
      'insert into notices (id, title, body, audience, class_id, status, author_id, published_at, category, pinned, needs_ack, publish_at, targets) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',
      // Sent at once, it is written as a draft and goes out through publish(), which numbers it where the school numbers circulars.
      [id, b.title, b.body, b.audience, b.audience === 'class' ? b.classId : null, now ? 'draft' : status, user.id, null, b.category, b.pinned, b.needsAck, b.publishAt ?? null, JSON.stringify(b.targets ?? {})]);
    await this.attach(t, id, user.id, b.fileIds);
    if (status === 'pending') {
      const aid = newId('apr');
      await t.pool.query("insert into approvals (id, kind, title, subtitle, requester_name, requested_by, subject_ref, payload) values ($1,'notice',$2,$3,$4,$5,$6,$7)",
        [aid, b.title, b.publishAt ? keep('writtenByFor', { name: user.name, when: fmtDate(b.publishAt, 'stamp') }) : keep('writtenBy', { name: user.name }), user.name, user.id, id, JSON.stringify({ noticeId: id })]);
      await announceApproval(t, aid);
    }
    if (b.publishAt && !needsApproval) await enqueue(this.hubs.hub.o.pool as never, 'notices.publish', t.info.id, { noticeId: id }, new Date(b.publishAt));
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: `notice.${b.publishAt && status === 'draft' ? 'scheduled' : status}`, entity: 'notice', entityId: id, detail: { title: b.title } });
    if (status === 'published') await this.publish(t, id);
    return (await this.rows(t, 'and n.id = $1', [id]))[0]!;
  }

  /** Files already uploaded for the notice (kind notice_attachment) become its attachments. */
  private async attach(t: TenantCtx, id: string, userId: string, fileIds: string[]): Promise<void> {
    await claimFiles(t.pool, 'notice_attachment', id, userId, fileIds);
  }

  private async own(t: TenantCtx, user: User, id: string): Promise<Row> {
    const n = (await t.pool.query<Row>(`${this.sql} and n.id = $1`, [id])).rows[0];
    if (!n) throw notFound('That notice');
    if (n.author_id !== user.id && !user.permissions.includes('notices.publish')) throw forbidden('You can change only the notices you wrote.');
    return n;
  }

  /** A correction: the notice keeps its place and says it was edited; families are told again only when asked. */
  async update(t: TenantCtx, user: User, id: string, b: NoticeCreate & { tellAgain?: boolean }): Promise<NoticeRow> {
    const n = await this.own(t, user, id);
    await this.check(t, user, { ...b, publishAt: n.status === 'published' ? null : b.publishAt });
    // Where the school asks for approval, a change by someone who cannot publish goes back for it, published or scheduled alike:
    // what reaches families is always what a second person saw. The notice leaves the apps until it is approved again.
    const needsApproval = !user.permissions.includes('notices.publish') && (await this.settings.value<string>(t, 'approvals.notice', 'required')) === 'required'
      && (n.status === 'published' || n.status === 'pending' || !!b.publishAt || !!b.publish);
    const status = needsApproval ? 'pending' : n.status;
    await t.pool.query(
      `update notices set title = $2, body = $3, audience = $4, class_id = $5, category = $6, pinned = $7, needs_ack = $8, publish_at = $9, edited_at = case when status = 'published' then now() else edited_at end,
         targets = $10, status = $11, published_at = case when $11 = 'pending' then null else published_at end where id = $1`,
      [id, b.title, b.body, b.audience, b.audience === 'class' ? b.classId : null, b.category, b.pinned, b.needsAck, n.status === 'published' ? null : b.publishAt ?? null, JSON.stringify(b.targets ?? {}), status]);
    await this.attach(t, id, user.id, b.fileIds);
    if (needsApproval) {
      const line = n.status === 'published' ? keep('changedBy', { name: user.name }) : b.publishAt ? keep('writtenByFor', { name: user.name, when: fmtDate(b.publishAt, 'stamp') }) : keep('writtenBy', { name: user.name });
      // One request per notice: an open one takes the new words; else a new one, which says whether families hear of it again.
      const open = await t.pool.query("update approvals set title = $2, subtitle = $3, payload = payload || $4 where kind = 'notice' and subject_ref = $1 and status = 'pending'",
        [id, b.title, line, JSON.stringify({ tell: n.status !== 'published' || !!b.tellAgain })]);
      if (!open.rowCount) {
        const aid = newId('apr');
        await t.pool.query("insert into approvals (id, kind, title, subtitle, requester_name, requested_by, subject_ref, payload) values ($1,'notice',$2,$3,$4,$5,$6,$7)",
          [aid, b.title, line, user.name, user.id, id, JSON.stringify({ noticeId: id, tell: n.status !== 'published' || !!b.tellAgain })]);
        await announceApproval(t, aid);
      }
      if (n.status === 'published') await this.stream.emit(t, [], { type: 'notification', data: { notice: id } });
    } else if (n.status !== 'published' && b.publishAt) await enqueue(this.hubs.hub.o.pool as never, 'notices.publish', t.info.id, { noticeId: id }, new Date(b.publishAt));
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: needsApproval ? 'notice.edited_for_approval' : 'notice.edited', entity: 'notice', entityId: id, detail: { title: b.title } });
    if (!needsApproval && n.status === 'published' && b.tellAgain) await this.announce(t, id);
    return (await this.rows(t, 'and n.id = $1', [id]))[0]!;
  }

  /** Taken down: it leaves every app at once; the record stays in the audit log. */
  async remove(t: TenantCtx, user: User, id: string): Promise<void> {
    const n = await this.own(t, user, id);
    await t.pool.query('update notices set deleted_at = now() where id = $1', [id]);
    await t.pool.query("update approvals set status = 'withdrawn', decided_at = now() where kind = 'notice' and subject_ref = $1 and status = 'pending'", [id]);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'notice.deleted', entity: 'notice', entityId: id, detail: { title: n.title } });
    await this.stream.emit(t, [], { type: 'notification', data: { notice: id } });
  }

  /** Approved: out now, or at its time if it was scheduled. */
  async approved(t: TenantCtx, id: string, tell = true): Promise<void> {
    const n = (await t.pool.query<{ publish_at: Date | null }>('select publish_at from notices where id = $1', [id])).rows[0];
    if (n?.publish_at && n.publish_at > new Date()) await enqueue(this.hubs.hub.o.pool as never, 'notices.publish', t.info.id, { noticeId: id }, n.publish_at);
    else await this.publish(t, id, tell);
  }

  /** Publishes a notice now (approved, or its time came) and tells everyone it reaches (a corrected one only when asked). */
  async publish(t: TenantCtx, id: string, tell = true): Promise<void> {
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      const r = await client.query<{ number: string | null }>(
        "update notices set status = 'published', published_at = now(), publish_at = null where id = $1 and status <> 'published' and deleted_at is null returning number", [id]);
      if (!r.rowCount) { await client.query('rollback'); return; }
      // A school that numbers its circulars gives each the next number as it goes out; one sent again keeps its own.
      if (r.rows[0]!.number === null && (await this.settings.effective(t)).features.includes('notices.numbered')) {
        const pattern = await this.settings.value<string>(t, 'notices.number', 'Circular No. {seq}/{ay}');
        const ay = (await client.query<{ label: string }>('select label from academic_years where current limit 1')).rows[0]?.label ?? '';
        const number = await nextNumber(client as never, { pattern, start: 1, day: schoolToday(), ay, table: 'notices', column: 'number' });
        await client.query('update notices set number = $2 where id = $1', [id, number]);
      }
      await client.query('commit');
    } catch (e) {
      await client.query('rollback');
      throw e;
    } finally {
      client.release();
    }
    if (tell) await this.announce(t, id);
    else await this.stream.emit(t, [], { type: 'notification', data: { notice: id } });
  }

  private async publishDue(job: Job): Promise<string> {
    const s = await this.hubs.schoolPool(job.schoolId ?? '');
    if (!s) return 'School not found.';
    const id = String(job.payload.noticeId);
    const n = (await s.pool.query<{ status: string; publish_at: Date | null }>('select status, publish_at from notices where id = $1 and deleted_at is null', [id])).rows[0];
    // Rescheduled, taken down, or still waiting for approval: nothing to do on this run.
    if (!n || n.status === 'pending' || n.status === 'published' || !n.publish_at || n.publish_at > new Date(Date.now() + 30_000)) return 'Not due.';
    await this.publish(await this.tenants.resolve(s.slug), id);
    return 'Published.';
  }

  async announce(t: TenantCtx, id: string): Promise<void> {
    const n = (await t.pool.query<{ title: string; audience: string; class_id: string | null; targets: unknown }>("select title, audience, class_id, targets from notices where id = $1 and status = 'published' and deleted_at is null", [id])).rows[0];
    if (!n) return;
    const people = (await t.pool.query<{ id: string; phone: string | null; email: string | null }>(`select * from (${reachSql('$1::text', '$2::text', '$3::jsonb')}) x`, [n.audience, n.class_id, JSON.stringify(n.targets ?? {})])).rows;
    // Families the school has not yet invited to the app have no account, but they are told as every other message tells them.
    const waiting = ['everyone', 'parents', 'class'].includes(n.audience) ? (await t.pool.query<{ phone: string | null; email: string | null }>(
      `select distinct g.phone, g.email from guardians g join student_guardians sg on sg.guardian_id = g.id and sg.gets_messages join students s on s.id = sg.student_id
       where g.user_id is null and (g.phone is not null or g.email is not null) and s.status = 'active' and ${forStudent('$1::text', '$2::jsonb')}`, [n.class_id, JSON.stringify(n.targets ?? {})])).rows : [];
    // One message a person, by phone or (without one) by email.
    const seen = new Set<string>();
    const who = [...people, ...waiting].filter((p) => (p.phone || p.email) && !seen.has(p.phone || p.email!) && seen.add(p.phone || p.email!));
    await this.messenger.notify(t, 'notice.published', who.map((p) => ({ to: p.phone ?? '', email: p.email, vars: { title: n.title } })));
    await this.stream.emit(t, people.map((p) => p.id), { type: 'notification', data: { notice: id } });
  }

  // The app: what a person reads, marks read and acknowledges.

  async forReader(t: TenantCtx, userId: string, studentIds: string[], kind: 'staff' | 'guardian' | 'student'): Promise<(NoticeRow & { read: boolean; acked: boolean })[]> {
    const audiences = kind === 'staff' ? ['everyone', 'staff'] : kind === 'student' ? ['everyone', 'students', 'class'] : ['everyone', 'parents', 'class'];
    // A family or student reads a notice that is for one of their children (its classes, years, houses); staff, one for their roles.
    const who = kind === 'staff'
      ? `$3::text[] is not null and exists (select 1 from users u where u.id = $2 and ${forStaff('n.class_id', 'n.targets')})`
      : `$2::text is not null and exists (select 1 from students s where s.id = any($3::text[]) and ${forStudent('n.class_id', 'n.targets')})`;
    const list = await this.rows(t, `and n.status = 'published' and n.audience = any($1) and ${who}`, [audiences, userId, studentIds]);
    const reads = (await t.pool.query<{ notice_id: string; acked_at: Date | null }>('select notice_id, acked_at from notice_reads where user_id = $1 and notice_id = any($2)', [userId, list.map((n) => n.id)])).rows;
    return list.map((n) => ({ ...n, read: reads.some((r) => r.notice_id === n.id), acked: reads.some((r) => r.notice_id === n.id && r.acked_at) }));
  }

  async markRead(t: TenantCtx, userId: string, id: string, ack = false): Promise<void> {
    await t.pool.query(
      'insert into notice_reads (notice_id, user_id, acked_at) values ($1,$2,$3) on conflict (notice_id, user_id) do update set acked_at = coalesce(notice_reads.acked_at, excluded.acked_at)',
      [id, userId, ack ? new Date() : null]);
  }

  /** Reminds everyone a notice asked to acknowledge who has not yet (those this person sees). */
  async remindAck(t: TenantCtx, user: User, id: string, scope: string[] | null = null): Promise<{ sent: number }> {
    const n = (await t.pool.query<{ title: string; needs_ack: boolean; status: string }>('select title, needs_ack, status from notices where id = $1 and deleted_at is null', [id])).rows[0];
    if (!n) throw notFound('That notice');
    if (!n.needs_ack || n.status !== 'published') throw new ApiError('conflict', tx('Only a published notice that asks to be acknowledged can be reminded.'));
    const left = await this.notAcked(t, id, scope);
    const emails = new Map((await t.pool.query<{ id: string; email: string | null }>('select id, email from users where id = any($1)', [left.map((p) => p.id)])).rows.map((r) => [r.id, r.email]));
    const sent = await this.messenger.notify(t, 'notice.reminder', left.filter((p) => p.phone || emails.get(p.id)).map((p) => ({ to: p.phone ?? '', email: emails.get(p.id) ?? null, vars: { title: n.title } })));
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'notice.reminded', entity: 'notice', entityId: id, detail: { people: left.length } });
    return { sent };
  }

  /** For the office: the people a notice that asks for acknowledgement has not been acknowledged by yet. */
  /** `scope`: the classes this person sees (null: every one); families of other classes are left out, as everywhere else. */
  /** The families a notice reached in each class (the classes this person sees), and how many of them opened it. */
  async byClass(t: TenantCtx, id: string, scope: string[] | null = null): Promise<NoticeClassReach[]> {
    const { rows } = await t.pool.query<{ class_id: string; class_name: string; families: number; read: number }>(
      `select cl.id class_id, cl.name class_name, count(distinct g.user_id)::int families, count(distinct r.user_id)::int read
         from notices n
         join students s on s.status = 'active' and ${forStudent('n.class_id', 'n.targets')}
         join classes cl on cl.id = s.class_id
         join student_guardians sg on sg.student_id = s.id join guardians g on g.id = sg.guardian_id
         join users u on u.id = g.user_id and u.status = 'active'
         left join notice_reads r on r.notice_id = n.id and r.user_id = g.user_id
        where n.id = $1 and n.deleted_at is null and n.audience in ('everyone', 'parents', 'class') and ($2::text[] is null or cl.id = any($2::text[]))
        group by cl.id, cl.name, cl.grade order by cl.grade, cl.name`, [id, scope]);
    return rows.map((r) => ({ classId: r.class_id, className: r.class_name, families: r.families, read: r.read }));
  }

  async notAcked(t: TenantCtx, id: string, scope: string[] | null = null): Promise<{ id: string; name: string; phone: string | null }[]> {
    const n = (await t.pool.query<{ audience: string; class_id: string | null; targets: unknown }>('select audience, class_id, targets from notices where id = $1', [id])).rows[0];
    if (!n) throw notFound('That notice');
    const sql = `select u.id, u.name, u.phone from users u where u.id in (select x.id from (${reachSql('$1::text', '$2::text', '$4::jsonb')}) x) and u.id not in (select user_id from notice_reads where notice_id = $3 and acked_at is not null)
      and ($5::text[] is null or exists (select 1 from staff sf where sf.user_id = u.id) or exists (select 1 from students st where st.user_id = u.id and st.class_id = any($5::text[]))
        or exists (select 1 from guardians g join student_guardians sg on sg.guardian_id = g.id join students st on st.id = sg.student_id where g.user_id = u.id and st.class_id = any($5::text[])))
      order by u.name`;
    return (await t.pool.query(sql, [n.audience, n.class_id, id, JSON.stringify(n.targets ?? {}), scope])).rows;
  }
}
