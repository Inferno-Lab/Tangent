import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Post, Put } from '@nestjs/common';
import { CommitteeMeetingPut, CommitteeMemberPut, fmtDate, itemName, schoolInstant, schoolToday, tx, type CommitteeMeeting, type CommitteeMember, type CommitteePage, type ListItem } from '@tangent/contracts';
import { newId } from '@tangent/db';
import { ApiError, ZodPipe, notFound } from '@tangent/nest-kit';
import type { z } from 'zod';
import { CurrentUser, Require, RequireModule } from '../auth/guards.js';
import { Tenant, type AuthedUser, type TenantCtx } from '../tenancy/tenant.js';
import { filesOf, filesThere } from './early-years.js';
import { AuditService, Messenger, SettingsService } from './support.js';

type MemberRaw = { id: string; name: string; role: string; side: CommitteeMember['side']; woman: boolean; phone: string; from_date: string; to_date: string | null };
type MeetRaw = { id: string; on_date: string; at: string | null; place: string; agenda: string; minutes: string; came: string[]; file_ids: string[] };

/** The parent committee (preschool plan §7.1): who sits on it, whether its make-up meets the school's own rule, and its meetings. */
@Injectable()
export class CommitteeService {
  constructor(private readonly settings: SettingsService, private readonly audit: AuditService, private readonly messenger: Messenger) {}

  private roles(t: TenantCtx): Promise<ListItem[]> { return this.settings.value(t, 'ptm.committeeRoles', []); }

  async page(t: TenantCtx): Promise<CommitteePage> {
    const roles = await this.roles(t), today = schoolToday(), every = await this.settings.value<number>(t, 'ptm.committeeEvery', 1);
    const raw = (await t.pool.query<MemberRaw>('select id, name, role, side, woman, phone, from_date::text, to_date::text from committee_members order by coalesce(to_date, $1) >= $1 desc, created_at', [today])).rows;
    const members = raw.map((r): CommitteeMember => { const k = roles.find((x) => x.key === r.role); return { id: r.id, name: r.name, role: r.role, roleName: k ? itemName(k) : r.role, side: r.side, woman: r.woman, phone: r.phone, from: r.from_date, to: r.to_date }; });
    const meets = (await t.pool.query<MeetRaw>('select id, on_date::text, at, place, agenda, minutes, came, file_ids from committee_meetings order by on_date desc limit 120')).rows, files = await filesOf(t, meets.flatMap((m) => m.file_ids));
    const now = members.filter((m) => m.from <= today && (!m.to || m.to >= today)), parents = now.filter((m) => m.side === 'parent');
    const due = every && now.length ? (await t.pool.query<{ d: string }>(`select greatest(max(on_date) + make_interval(months => $1), min(on_date))::date::text d from committee_meetings`, [every])).rows[0]?.d ?? today : null;
    return { members, meetings: meets.map((m): CommitteeMeeting => ({ id: m.id, on: m.on_date, at: m.at, place: m.place, agenda: m.agenda, minutes: m.minutes, came: m.came, files: files(m.file_ids) })), dueOn: due,
      mix: { parents: parents.length, staff: now.filter((m) => m.side === 'staff').length, women: parents.filter((m) => m.woman).length,
        needParents: Math.ceil((now.length * (await this.settings.value<number>(t, 'ptm.committeeParents', 0))) / 100), needWomen: Math.ceil((parents.length * (await this.settings.value<number>(t, 'ptm.committeeWomen', 0))) / 100) } };
  }

  async saveMember(t: TenantCtx, who: AuthedUser, b: z.output<typeof CommitteeMemberPut>, id?: string): Promise<CommitteePage> {
    if (b.role && !(await this.roles(t)).some((r) => r.key === b.role)) throw new ApiError('validation', tx('Choose one of the school’s roles.'), { fields: { role: tx('Choose from the list.') } });
    if (b.to && b.to < b.from) throw new ApiError('validation', tx('It ends before it starts'), { fields: { to: tx('It ends before it starts') } });
    const phone = b.phone ? this.settings.phone(t, b.phone) : '';
    const r = id ? await t.pool.query('update committee_members set name = $2, role = $3, side = $4, woman = $5, phone = $6, from_date = $7, to_date = $8 where id = $1', [id, b.name, b.role, b.side, b.woman, phone, b.from, b.to])
      : await t.pool.query('insert into committee_members (id, name, role, side, woman, phone, from_date, to_date) values ($1,$2,$3,$4,$5,$6,$7,$8)', [newId('cmm'), b.name, b.role, b.side, b.woman, phone, b.from, b.to]);
    if (!r.rowCount) throw notFound(tx('That person'));
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'committee.member_saved', entity: 'committee', detail: { name: b.name } });
    return this.page(t);
  }

  async removeMember(t: TenantCtx, who: AuthedUser, id: string): Promise<void> {
    if ((await t.pool.query('select 1 from committee_meetings where came ? $1', [id])).rowCount) throw new ApiError('conflict', tx('They are in a meeting’s record. Write the day they left instead.'));
    const r = (await t.pool.query<{ name: string }>('delete from committee_members where id = $1 returning name', [id])).rows[0];
    if (!r) throw notFound(tx('That person'));
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'committee.member_removed', entity: 'committee', detail: { name: r.name } });
  }

  async saveMeeting(t: TenantCtx, who: AuthedUser, b: z.output<typeof CommitteeMeetingPut>, id?: string): Promise<CommitteePage> {
    const had = id ? (await t.pool.query<{ file_ids: string[] }>('select file_ids from committee_meetings where id = $1', [id])).rows[0] : null;
    if (id && !had) throw notFound(tx('That meeting'));
    if (b.came.length && b.on > schoolToday()) throw new ApiError('validation', tx('Mark who came once the meeting has been held.'), { fields: { came: tx('Mark who came once the meeting has been held.') } });
    if (Number((await t.pool.query<{ n: string }>('select count(*) n from committee_members where id = any($1)', [b.came])).rows[0]!.n) !== new Set(b.came).size) throw notFound(tx('That person'));
    await filesThere(t, who, 'committee_paper', b.fileIds, had?.file_ids ?? []);
    const args = [id ?? newId('cme'), b.on, b.at, b.place, b.agenda, b.minutes, JSON.stringify([...new Set(b.came)]), JSON.stringify(b.fileIds)];
    await t.pool.query(id ? 'update committee_meetings set on_date = $2, at = $3, place = $4, agenda = $5, minutes = $6, came = $7, file_ids = $8 where id = $1'
      : 'insert into committee_meetings (id, on_date, at, place, agenda, minutes, came, file_ids) values ($1,$2,$3,$4,$5,$6,$7,$8)', args);
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'committee.meeting_saved', entity: 'committee', entityId: String(args[0]), detail: { on: b.on } });
    if (b.tell && b.on >= schoolToday()) {
      const members = (await t.pool.query<{ phone: string }>("select distinct phone from committee_members where phone <> '' and from_date <= $1 and coalesce(to_date, 'infinity') >= $1::date", [b.on])).rows;
      const school = (await this.settings.effective(t)).school.name;
      await this.messenger.notify(t, 'committee.meeting', members.map((m) => ({ to: m.phone, vars: { school, place: b.place, date: () => fmtDate(b.on, 'day'), time: () => (b.at ? fmtDate(schoolInstant(b.on, b.at), 'time') : '') } })));
    }
    return this.page(t);
  }

  async removeMeeting(t: TenantCtx, who: AuthedUser, id: string): Promise<void> {
    const r = (await t.pool.query<{ on: string }>('delete from committee_meetings where id = $1 returning on_date::text "on"', [id])).rows[0];
    if (!r) throw notFound(tx('That meeting'));
    await this.audit.record(t, { actorId: who.id, actorName: who.name, action: 'committee.meeting_removed', entity: 'committee', detail: { on: r.on } });
  }
}

@Controller('v1/committee')
@RequireModule('ptm.committee')
export class CommitteeController {
  constructor(private readonly s: CommitteeService) {}

  @Get() @Require('meetings.read')
  page(@Tenant() t: TenantCtx) { return this.s.page(t); }

  @Post('members') @HttpCode(200) @Require('meetings.manage')
  add(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(CommitteeMemberPut)) b: z.output<typeof CommitteeMemberPut>) { return this.s.saveMember(t, u, b); }

  @Put('members/:id') @Require('meetings.manage')
  save(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(CommitteeMemberPut)) b: z.output<typeof CommitteeMemberPut>) { return this.s.saveMember(t, u, b, id); }

  @Delete('members/:id') @HttpCode(204) @Require('meetings.manage')
  remove(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string) { return this.s.removeMember(t, u, id); }

  @Post('meetings') @HttpCode(200) @Require('meetings.manage')
  meet(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Body(new ZodPipe(CommitteeMeetingPut)) b: z.output<typeof CommitteeMeetingPut>) { return this.s.saveMeeting(t, u, b); }

  @Put('meetings/:id') @Require('meetings.manage')
  saveMeet(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string, @Body(new ZodPipe(CommitteeMeetingPut)) b: z.output<typeof CommitteeMeetingPut>) { return this.s.saveMeeting(t, u, b, id); }

  @Delete('meetings/:id') @HttpCode(204) @Require('meetings.manage')
  removeMeet(@Tenant() t: TenantCtx, @CurrentUser() u: AuthedUser, @Param('id') id: string) { return this.s.removeMeeting(t, u, id); }
}
