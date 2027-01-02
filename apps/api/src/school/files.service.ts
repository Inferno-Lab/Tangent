import { createHash } from 'node:crypto';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { enqueue, newId, type Job } from '@tangent/db';
import type { FileKind, FileRow, FileStart, FileUpload } from '@tangent/contracts';
import { ApiError, forbidden, notFound } from '@tangent/nest-kit';
import type { AuthedUser, TenantCtx } from '../tenancy/tenant.js';
import { HubService } from './hub.service.js';
import { SettingsService, classScope, classesOf, maySee } from './support.js';
import { reachSql } from './notice-reach.js';
import { tx } from '@tangent/contracts';

const IMAGES = ['image/jpeg', 'image/png', 'image/webp'];
const VIDEOS = ['video/mp4', 'video/quicktime', 'video/webm'];
const DOCS = [...IMAGES, 'application/pdf'];
const MB = 1024 * 1024;

/** A person's own picture: one of a kind for each of them. */
const PORTRAITS: FileKind[] = ['student_photo', 'staff_photo', 'guardian_photo'];

/** What each kind of file may be, how big, which module it belongs to, and the permission that may add one (families: their own). */
const RULES: Record<FileKind, { mimes: string[]; max: number; module: string; write: string | 'family' | 'console' | 'participant' | 'self' }> = {
  homework_submission: { mimes: DOCS, max: 15 * MB, module: 'homework.onlineSubmission', write: 'family' },
  homework_attachment: { mimes: DOCS, max: 15 * MB, module: 'homework', write: 'homework.write' },
  notice_attachment: { mimes: DOCS, max: 15 * MB, module: 'notices.attachments', write: 'notices.write' },
  chat: { mimes: DOCS, max: 10 * MB, module: 'chat', write: 'participant' },
  student_photo: { mimes: IMAGES, max: 5 * MB, module: 'people', write: 'students.write' },
  // Many students' photos at once, named by admission number (Moving in).
  photo_zip: { mimes: ['application/zip'], max: 300 * MB, module: 'people', write: 'setup.write' },
  student_document: { mimes: DOCS, max: 15 * MB, module: 'people', write: 'students.write' },
  logo: { mimes: ['image/png', 'image/jpeg'], max: 2 * MB, module: 'people', write: 'console' },
  gallery: { mimes: [...IMAGES, ...VIDEOS], max: 15 * MB, module: 'gallery', write: 'gallery.write' },
  receipt: { mimes: ['application/pdf'], max: 2 * MB, module: 'fees', write: 'console' },
  report_card: { mimes: ['application/pdf'], max: 5 * MB, module: 'exams', write: 'console' },
  staff_photo: { mimes: IMAGES, max: 5 * MB, module: 'people', write: 'staff.write' },
  // A parent's own, from the app.
  guardian_photo: { mimes: IMAGES, max: 5 * MB, module: 'people', write: 'self' },
  visitor_photo: { mimes: IMAGES, max: 5 * MB, module: 'visitors', write: 'visitors.manage' },
  // A photo of someone who collects a child: the family adds it (owner "pickup:<student>"), or the front desk.
  pickup_photo: { mimes: IMAGES, max: 5 * MB, module: 'visitors', write: 'family' },
  // Owned by the class the entry is for (it is attached before the entry is saved).
  diary_attachment: { mimes: DOCS, max: 15 * MB, module: 'diary', write: 'diary.write' },
  syllabus_attachment: { mimes: DOCS, max: 15 * MB, module: 'syllabus', write: 'syllabus.mark' },
  // The class (daily report) or the child it is about, attached before the record is saved.
  daily_photo: { mimes: IMAGES, max: 5 * MB, module: 'daily', write: 'daily.write' },
  observation_photo: { mimes: IMAGES, max: 5 * MB, module: 'progress.observations', write: 'progress.write' },
  health_photo: { mimes: IMAGES, max: 5 * MB, module: 'health.accidents', write: 'health.write' },
  centre_paper: { mimes: DOCS, max: 15 * MB, module: 'inspection', write: 'inspection.manage' },
  committee_paper: { mimes: DOCS, max: 15 * MB, module: 'ptm.committee', write: 'meetings.manage' },
  // A doctor's note with a leave request: the family adds it for their child (owner "leave:<student>").
  leave_attachment: { mimes: DOCS, max: 10 * MB, module: 'attendance', write: 'family' },
};

/** The first bytes of each type we accept: a file must be what it says it is. */
function sniff(b: Buffer): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) return 'application/zip';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (b.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return 'video/webm';
  // One container for MP4 and the iPhone's MOV; the same box also starts HEIC photos and sound files, which are not taken.
  if (b.subarray(4, 8).toString('latin1') === 'ftyp' && !/^(hei|hev|mif|msf|avi|M4A|M4B)/.test(b.subarray(8, 12).toString('latin1'))) return 'video/mp4';
  return null;
}

/** Width and height from a PNG, JPEG or WebP header, without decoding the image. */
export function dimensions(b: Buffer): { width: number; height: number } | null {
  const t = sniff(b);
  if (t === 'image/png') return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (t === 'image/webp' && b.subarray(12, 16).toString('latin1') === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
  if (t === 'image/webp' && b.subarray(12, 16).toString('latin1') === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  if (t === 'image/jpeg') {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1]!;
      const len = b.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
      i += 2 + len;
    }
  }
  return null;
}

/** Whether this person's work reaches a class; an album or a plan for the whole school (null) is for those whose work does. */
export async function inReach(t: TenantCtx, user: { id: string; permissions: readonly string[] }, classId: string | null): Promise<boolean> {
  const scope = await classScope(t, user);
  return !scope || (!!classId && scope.includes(classId));
}

/**
 * Files uploaded ahead for a notice or a homework (owner `new:<uploader>`) become its own when it is saved; a file is claimed
 * only by whoever uploaded it, and only while it belongs to nothing else, so no one moves another notice's file onto theirs.
 */
export async function claimFiles(q: { query: (sql: string, params: unknown[]) => Promise<unknown> }, kind: FileKind, ownerId: string, userId: string, fileIds: string[]): Promise<void> {
  if (fileIds.length) await q.query("update files set owner_id = $1 where id = any($2) and kind = $3 and created_by = $4 and owner_id in ($1, 'new:' || $4)", [ownerId, fileIds, kind, userId]);
}

/**
 * Files in the school's storage through the Hub. The client asks for an upload address, uploads straight to storage, then says
 * done: the file is checked (size, type by its first bytes), scanned, and only then readable. Reading is a presigned address valid
 * five minutes, given only to someone allowed to see the file.
 */
@Injectable()
export class FilesService implements OnModuleInit {
  constructor(
    private readonly hubs: HubService,
    private readonly settings: SettingsService,
  ) {}

  onModuleInit(): void {
    this.hubs.handle('files.scan', (job) => this.scanJob(job));
  }

  private async storage(t: { info: { id: string; slug: string } }) {
    const r = await this.hubs.hub.resolve('storage', t.info.id, t.info.slug).catch((e: Error) => { throw new ApiError('school_unavailable', e.message); });
    if (!r.adapter.storage) throw new ApiError('school_unavailable', 'File storage is not set up for this school yet.');
    return { s: r.adapter.storage, ctx: r.ctx };
  }

  private async children(t: TenantCtx, userId: string): Promise<string[]> {
    // A parent's children, or a student's own record.
    const { rows } = await t.pool.query<{ student_id: string }>(
      "select distinct sg.student_id from student_guardians sg join guardians g on g.id = sg.guardian_id where g.user_id = $1 union select id from students where user_id = $1 and status = 'active'", [userId]);
    return rows.map((r) => r.student_id);
  }

  private async isStaff(t: TenantCtx, userId: string): Promise<boolean> {
    return (await t.pool.query("select 1 from users where id = $1 and kind = 'staff'", [userId])).rowCount === 1;
  }

  /** Whether this person may add a file of this kind to this owner. */
  private async mayWrite(t: TenantCtx, user: AuthedUser, kind: FileKind, ownerId: string): Promise<void> {
    const rule = RULES[kind];
    const cfg = await this.settings.effective(t);
    if (!cfg.modules.includes(rule.module) && !cfg.features.includes(rule.module)) throw new ApiError('locked', 'This feature is not part of your school’s plan.');
    if (rule.write === 'console') throw forbidden('Only Tangent adds these files.');
    // Everyone sets their own photo: staff and parents at once, a student's (like a parent's of their child) after the office looks.
    if ((kind === 'staff_photo' || kind === 'guardian_photo') && ownerId === user.id && (await this.isStaff(t, user.id)) === (kind === 'staff_photo')) return;
    if (rule.write === 'self') throw forbidden(tx('You can change only your own photo.'));
    // A family's new photo of their own child waits for the office ("pending:<student>") before it is used.
    if (kind === 'student_photo' && ownerId.startsWith('pending:')) {
      if (!(await this.children(t, user.id)).includes(ownerId.slice(8))) throw forbidden('You can send a photo only of your own child.');
      return;
    }
    if (kind === 'pickup_photo' && user.permissions.includes('visitors.manage') && (await this.isStaff(t, user.id))) return;
    // Uploaded ahead for a child being added or enrolled (`new:<their id>`), and claimed when the record is made.
    if ((kind === 'student_document' || kind === 'student_photo') && ownerId.startsWith('new:')) {
      if (ownerId === `new:${user.id}` && ['students.write', 'admissions.write'].some((p) => user.permissions.includes(p))) return;
      throw forbidden('You do not have access to this. Ask your principal to change your role.');
    }
    // An application's papers are the admissions office's, kept until the child is enrolled.
    if (kind === 'student_document' && ownerId.startsWith('enq_')) {
      if (!user.permissions.includes('admissions.write')) throw forbidden('You do not have access to this. Ask your principal to change your role.');
      if (!(await t.pool.query('select 1 from enquiries where id = $1', [ownerId])).rowCount) throw notFound('That application');
      return;
    }
    if (rule.write === 'family') {
      const [, studentId] = ownerId.split(':');
      if (!studentId || !(await this.children(t, user.id)).includes(studentId)) throw forbidden('You can hand in work only for your own children.');
      return;
    }
    if (rule.write === 'participant') {
      const th = (await t.pool.query<{ staff_id: string | null; guardian_user: string | null; student_user: string | null }>(
        'select th.assigned_to staff_id, g.user_id guardian_user, th.student_user_id student_user from threads th left join guardians g on g.id = th.guardian_id where th.id = $1', [ownerId])).rows[0];
      if (!th) throw notFound('That conversation');
      if (th.guardian_user === user.id || th.student_user === user.id || th.staff_id === user.id || user.permissions.includes('messages.write')) return;
      throw forbidden('That conversation is not yours.');
    }
    if (!user.permissions.includes(rule.write)) throw forbidden('You do not have access to this. Ask your principal to change your role.');
    // An album takes photos from whoever runs the gallery, and from a teacher for the classes they work with, until it is
    // shared: what families already see changes only through someone who may share it.
    if (kind === 'gallery') {
      const album = (await t.pool.query<{ class_id: string | null; published: boolean }>('select class_id, published from gallery_albums where id = $1', [ownerId])).rows[0];
      if (!album) throw notFound('That album');
      if (album.published && !user.permissions.includes('gallery.publish')) throw forbidden(tx('This album is already shared. Ask someone who shares albums to add to it.'));
      if (!user.permissions.includes('gallery.publish') && !(await inReach(t, user, album.class_id))) throw forbidden(tx('You can add photos for the classes you work with.'));
      return;
    }
    // A notice's or a homework's files go only on one this person may change, or are uploaded ahead (`new:<their id>`) and
    // claimed when it is saved (claimFiles): never onto someone else's notice.
    if (kind === 'notice_attachment' || kind === 'homework_attachment') {
      if (ownerId === `new:${user.id}`) return;
      const mine = kind === 'notice_attachment'
        ? await t.pool.query("select 1 from notices where id = $1 and ((author_id = $2 and status = 'draft') or $3)", [ownerId, user.id, user.permissions.includes('notices.publish')])
        : await t.pool.query('select 1 from homework h where h.id = $1 and (h.created_by = $2 or h.class_id = any($3))', [ownerId, user.id, await classesOf(t, user)]);
      if (!mine.rowCount) throw forbidden('You can attach files only to what you wrote or teach.');
    }
  }

  /** Whether this person may read a file. */
  private async mayRead(t: TenantCtx, user: AuthedUser, f: { id: string; kind: FileKind; owner_id: string | null }): Promise<void> {
    if ((f.kind === 'staff_photo' || f.kind === 'guardian_photo') && f.owner_id === user.id) return;
    if (await this.isStaff(t, user.id)) {
      const need: Partial<Record<FileKind, string>> = {
        student_photo: 'students.read', student_document: 'students.read', homework_submission: 'homework.read', gallery: 'gallery.read', chat: 'messages.read',
        visitor_photo: 'visitors.read', pickup_photo: 'visitors.read', receipt: 'fees.read', report_card: 'exams.read', staff_photo: 'staff.read', guardian_photo: 'students.read',
        leave_attachment: 'attendance.read', daily_photo: 'daily.read', observation_photo: 'progress.read', health_photo: 'health.read', centre_paper: 'inspection.read', committee_paper: 'meetings.read',
      };
      // Someone who hands children over at the gate checks the faces of who may collect them.
      if (f.kind === 'pickup_photo' && user.permissions.includes('visitors.handover')) return;
      // An application's papers: read by whoever reads applications.
      if (f.kind === 'student_document' && f.owner_id?.startsWith('enq_')) { if (!user.permissions.includes('admissions.read')) throw forbidden('You do not have access to this file.'); return; }
      const p = need[f.kind];
      const whole = user.permissions.includes('classes.all') || user.id.startsWith('support:');
      // A teacher reads the files in their own conversations without the office's inbox permission (and, without whole-school
      // access, only those: the inbox shows them no other conversation either).
      if (f.kind === 'chat' && (!p || !user.permissions.includes(p) || !whole)) {
        if ((await t.pool.query('select 1 from threads where id = $1 and assigned_to = $2', [f.owner_id, user.id])).rowCount) return;
        throw forbidden('You do not have access to this file.');
      }
      // A shared album is for the staff of its class too (or for everyone), as it is for the families there.
      if (f.kind === 'gallery' && !user.permissions.includes(p!)) {
        const album = (await t.pool.query<{ class_id: string | null }>('select class_id from gallery_albums where id = $1 and published', [f.owner_id])).rows[0];
        if (album && (!album.class_id || (await inReach(t, user, album.class_id)))) return;
      }
      if (p && !user.permissions.includes(p)) throw forbidden('You do not have access to this file.');
      // Many classes' cards made at once are the office's, who made them: not one class's teacher's.
      if (f.kind === 'report_card' && f.owner_id?.startsWith('batch:')) { if (!user.permissions.includes('exams.publish')) throw forbidden('You do not have access to this file.'); return; }
      // A child's own files follow their class: staff without whole-school access open them only for the classes they teach.
      const student = f.kind === 'homework_submission' || f.kind === 'leave_attachment' ? f.owner_id?.split(':')[1] : ['student_photo', 'student_document', 'report_card', 'observation_photo', 'health_photo'].includes(f.kind) ? f.owner_id?.replace(/^pending:/, '') : null;
      if (f.kind === 'daily_photo' && !whole) await maySee(t, user, f.owner_id).catch(() => { throw forbidden('You do not have access to this file.'); });
      if (student && !whole) {
        const cls = (await t.pool.query<{ class_id: string | null }>('select class_id from students where id = $1', [student])).rows[0]?.class_id;
        await maySee(t, user, cls ?? null).catch(() => { throw forbidden('You do not have access to this file.'); });
      }
      return;
    }
    const kids = await this.children(t, user.id);
    const owner = f.owner_id ?? '';
    const ok = await (async () => {
      switch (f.kind) {
        case 'homework_submission': case 'pickup_photo': case 'leave_attachment': return kids.includes(owner.split(':')[1] ?? '');
        case 'syllabus_attachment': return (await this.settings.value<boolean>(t, 'syllabus.families', false)) && (await t.pool.query('select 1 from syllabus_topics x join students s on s.class_id = x.class_id where x.file_ids ? $1 and s.id = any($2)', [f.id, kids])).rowCount! > 0;
        case 'diary_attachment': return (await t.pool.query('select 1 from diary_entries e join students s on s.class_id = e.class_id where e.file_ids ? $1 and s.id = any($2)', [f.id, kids])).rowCount! > 0;
        case 'student_photo': return kids.includes(owner.replace(/^pending:/, ''));
        case 'student_document': return kids.includes(owner);
        // A child's own day, notes and accidents, once the school shows them to the family.
        case 'daily_photo': return (await t.pool.query('select 1 from daily_reports where file_ids ? $1 and sent_at is not null and student_id = any($2)', [f.id, kids])).rowCount! > 0;
        case 'observation_photo': return kids.includes(owner) && ((await this.settings.value<string>(t, 'progress.notes', 'card')) === 'now'
          ? (await t.pool.query('select 1 from progress_notes where file_ids ? $1 and student_id = any($2)', [f.id, kids])).rowCount! > 0
          : (await t.pool.query(`select 1 from progress_cards c, jsonb_array_elements(coalesce(c.card->'observations', '[]')) o, jsonb_array_elements(o->'files') x where c.sent_at is not null and c.student_id = any($2) and x->>'id' = $1`, [f.id, kids])).rowCount! > 0);
        case 'health_photo': return (await this.settings.value<string[]>(t, 'health.families', ['accidents'])).includes('accidents') && (await t.pool.query('select 1 from health_accidents where file_ids ? $1 and student_id = any($2)', [f.id, kids])).rowCount! > 0;
        case 'homework_attachment': return (await t.pool.query('select 1 from homework h join students s on s.class_id = h.class_id where h.id = $1 and s.id = any($2)', [owner, kids])).rowCount! > 0;
        // Only a notice that reaches this person: one for another class's families is not theirs to open.
        case 'notice_attachment': return (await t.pool.query(`select 1 from notices n where n.id = $1 and n.status = 'published' and exists (select 1 from (${reachSql('n.audience', 'n.class_id', 'n.targets')}) r where r.id = $2)`, [owner, user.id])).rowCount! > 0;
        case 'chat': return (await t.pool.query('select 1 from threads th left join guardians g on g.id = th.guardian_id where th.id = $1 and (g.user_id = $2 or th.student_user_id = $2)', [owner, user.id])).rowCount! > 0;
        case 'gallery': return (await t.pool.query('select 1 from gallery_albums where id = $1 and published', [owner])).rowCount! > 0;
        case 'logo': return true;
        default: return false;
      }
    })();
    if (!ok) throw forbidden('You do not have access to this file.');
  }

  /** Bytes the school keeps in storage (files not deleted). */
  async usage(t: TenantCtx): Promise<number> {
    return Number((await t.pool.query<{ n: string }>('select coalesce(sum(bytes), 0) n from files where deleted_at is null')).rows[0]!.n);
  }

  /** The biggest file of this type the school takes: videos are the gallery's own setting. */
  private async limit(t: TenantCtx, kind: FileKind, mime: string): Promise<number> {
    return mime.startsWith('video/') ? (await this.settings.value<number>(t, 'gallery.videoMb', 100)) * MB : RULES[kind].max;
  }

  async start(t: TenantCtx, user: AuthedUser, b: FileStart): Promise<FileUpload> {
    const videos = b.kind !== 'gallery' || (await this.settings.effective(t)).features.includes('gallery.videos');
    const rule = { ...RULES[b.kind], ...(videos ? {} : { mimes: IMAGES }), max: await this.limit(t, b.kind, b.mime) };
    if (!rule.mimes.includes(b.mime)) throw new ApiError('validation', tx('That kind of file is not accepted here. Use {p0}.', { p0: rule.mimes.map((m) => m.split('/')[1]!.toUpperCase()).join(', ') }), { fields: { file: 'This type is not accepted.' } });
    if (b.bytes > rule.max) throw new ApiError('validation', tx('The file is too large: at most {p0} MB.', { p0: rule.max / MB }), { fields: { file: 'Too large.' } });
    await this.mayWrite(t, user, b.kind, b.ownerId);
    return this.reserve(t, user.id, b);
  }

  /**
   * A paper a family uploads with its online application, before anyone signs in: kept as `apply:<their address>` until the
   * application claims it. shortcut: papers never claimed stay in storage, until a clean-up job removes old `apply:` files.
   */
  async startApplication(t: TenantCtx, owner: string, b: { name: string; mime: string; bytes: number; doc?: string }): Promise<FileUpload> {
    const rule = RULES.student_document;
    if (!rule.mimes.includes(b.mime)) throw new ApiError('validation', tx('That kind of file is not accepted here. Use {p0}.', { p0: rule.mimes.map((m) => m.split('/')[1]!.toUpperCase()).join(', ') }), { fields: { file: 'This type is not accepted.' } });
    if (b.bytes > rule.max) throw new ApiError('validation', tx('The file is too large: at most {p0} MB.', { p0: rule.max / MB }), { fields: { file: 'Too large.' } });
    return this.reserve(t, null, { kind: 'student_document', ownerId: owner, ...b });
  }

  /** Records an upload and returns its address. Also used by the console for the school's logo. */
  async reserve(t: TenantCtx, userId: string | null, b: FileStart): Promise<FileUpload> {
    const { s, ctx } = await this.storage(t);
    // An upload whose address ran out long ago never arrived: cleared here, so it takes none of the school's space.
    const lost = await t.pool.query<{ storage_key: string }>("update files set deleted_at = now() where status = 'uploading' and deleted_at is null and created_at < now() - interval '1 day' returning storage_key");
    for (const f of lost.rows) void s.remove(ctx, f.storage_key).catch(() => undefined);
    const limitGb = t.info.entitlement.limits.storageGb;
    if (limitGb > 0 && (await this.usage(t)) + b.bytes > limitGb * 1024 * MB) throw new ApiError('locked', tx('The school\'s {limitGb} GB of storage is full. Tangent can raise the limit.', { limitGb }));
    const id = newId('fil');
    const key = `schools/${t.info.slug}/${b.kind}/${id}/${b.name.replace(/[^\w.-]+/g, '_').slice(-80)}`;
    const upload = await s.presignPut(ctx, key, b.mime, await this.limit(t, b.kind, b.mime));
    await t.pool.query('insert into files (id, kind, owner_id, name, mime, bytes, storage_key, created_by, doc) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [id, b.kind, b.ownerId, b.name, b.mime, b.bytes, key, userId, b.doc ?? '']);
    return { fileId: id, upload };
  }

  /** The client finished uploading: the bytes are checked against what was promised, then the file waits for its scan. */
  async done(t: TenantCtx, userId: string | null, id: string): Promise<FileRow> {
    const f = (await t.pool.query('select * from files where id = $1 and deleted_at is null', [id])).rows[0];
    if (!f) throw notFound('That file');
    if (userId && f.created_by !== userId) throw forbidden('That upload is not yours.');
    if (f.status !== 'uploading') return this.row(f);
    const { s, ctx } = await this.storage(t);
    // A video is checked by its size and first bytes: it is never held whole.
    const video = String(f.mime).startsWith('video/');
    const data = await (video ? s.peek(ctx, f.storage_key) : s.get(ctx, f.storage_key).then((d) => ({ bytes: d.length, start: d }))).catch(() => null);
    if (!data) throw new ApiError('validation', 'The upload did not arrive. Try again.');
    const type = sniff(data.start);
    if (data.bytes > (await this.limit(t, f.kind, f.mime)) || !type || type !== (f.mime === 'video/quicktime' ? 'video/mp4' : f.mime)) {
      await s.remove(ctx, f.storage_key).catch(() => undefined);
      await t.pool.query('update files set deleted_at = now() where id = $1', [id]);
      throw new ApiError('validation', 'That file is not what it says it is, or is too large. It was not kept.');
    }
    const dim = dimensions(data.start);
    await t.pool.query("update files set status = 'pending', bytes = $2, sha256 = $3, width = $4, height = $5 where id = $1",
      [id, data.bytes, video ? null : createHash('sha256').update(data.start).digest('hex'), dim?.width ?? null, dim?.height ?? null]);
    // Every upload is scanned by the Virus scanning connection. Without one, the test track takes the type check alone (the file is
    // usable at once); in live mode nothing unscanned is kept, so families never receive an unchecked file.
    if (!(await this.hubs.hub.platform('scanning'))) {
      if ((await this.hubs.hub.mode()) === 'live') {
        await s.remove(ctx, f.storage_key).catch(() => undefined);
        await t.pool.query('update files set deleted_at = now() where id = $1', [id]);
        throw new ApiError('locked', 'Uploads are paused while Tangent sets up the virus check. Try again later.');
      }
      await this.markScanned(t.pool, id, null);
    } else await this.scanNow(t, id);
    const now = (await t.pool.query('select * from files where id = $1', [id])).rows[0];
    // One photo a person: the new one takes the old one's place once it is checked.
    if (now.status === 'clean' && PORTRAITS.includes(now.kind)) await t.pool.query('update files set deleted_at = now() where kind = $1 and owner_id = $2 and id <> $3 and created_at <= $4 and deleted_at is null', [now.kind, now.owner_id, id, now.created_at]);
    if (now.status === 'infected') throw new ApiError('locked', 'This file failed the virus check and was removed.');
    return this.row(now);
  }

  /** Scanned while the person waits, since what they do next (send it, share the album) needs the file; a scanner that is slow or away gets it from the queue. */
  private async scanNow(t: TenantCtx, id: string): Promise<void> {
    const late = new Promise<never>((_, no) => { setTimeout(() => no(new Error('late')), 8000).unref(); });
    await Promise.race([this.scan(t.pool, t.info.id, t.info.slug, id), late])
      .catch(() => enqueue(this.hubs.hub.o.pool as never, 'files.scan', t.info.id, { fileId: id }));
  }

  private async markScanned(pool: TenantCtx['pool'], id: string, virus: string | null): Promise<void> {
    await pool.query("update files set status = $2 where id = $1 and status = 'pending'", [id, virus ? 'infected' : 'clean']);
  }

  private async scanJob(job: Job): Promise<string> {
    const s = await this.hubs.schoolPool(job.schoolId ?? '');
    if (!s) return 'School not found.';
    return this.scan(s.pool, s.id, s.slug, String(job.payload.fileId));
  }

  private async scan(pool: TenantCtx['pool'], schoolId: string, slug: string, id: string): Promise<string> {
    const f = (await pool.query('select * from files where id = $1', [id])).rows[0];
    if (!f || f.status !== 'pending') return 'Nothing to scan.';
    const r = await this.hubs.hub.resolve('storage', schoolId, slug);
    const data = await r.adapter.storage!.get(r.ctx, f.storage_key);
    const result = await this.hubs.hub.scan(data);
    if (!result) throw new Error('The virus scanning connection is gone: the file waits until one is set up.');
    const virus = result.clean ? null : result.found ?? 'unknown';
    await this.markScanned(pool, f.id, virus);
    if (virus) await r.adapter.storage!.remove(r.ctx, f.storage_key).catch(() => undefined);
    return virus ? `Infected (${virus}): removed.` : 'Clean.';
  }

  /**
   * A photo's small copy (or a video's picture), made where it was chosen (the browser or the phone; the server has no image tools): an image of at
   * most 400 KB and 1024 px, checked and scanned like any upload, kept beside the photo and shown in lists instead of it.
   */
  async thumb(t: TenantCtx, user: AuthedUser, id: string, dataUrl: string): Promise<FileRow> {
    const f = (await t.pool.query('select * from files where id = $1 and deleted_at is null', [id])).rows[0];
    if (!f) throw notFound('That file');
    if (f.created_by !== user.id) throw forbidden('That photo is not yours.');
    if (![...IMAGES, ...VIDEOS].includes(f.mime)) throw new ApiError('validation', tx('Only a photo has a small copy.'));
    const data = Buffer.from(dataUrl.replace(/^data:[^,]*,/, ''), 'base64');
    const mime = sniff(data);
    const dim = dimensions(data);
    if (!mime || !IMAGES.includes(mime) || data.length > 400 * 1024 || (dim && Math.max(dim.width, dim.height) > 1024)) throw new ApiError('validation', tx('The small copy must be a photo of at most 400 KB and 1024 pixels.'));
    const thumbId = newId('fil');
    const key = `${f.storage_key.replace(/\/[^/]*$/, '')}/thumb-${thumbId}.${mime.split('/')[1]}`;
    const { s, ctx } = await this.storage(t);
    await s.put(ctx, key, data, mime);
    // Owned by the photo, so it is never listed as a photo of its own.
    await t.pool.query("insert into files (id, kind, owner_id, name, mime, bytes, storage_key, created_by, status, width, height) values ($1,$2,$3,$4,$5,$6,$7,$8,'pending',$9,$10)",
      [thumbId, f.kind, `thumb:${id}`, `thumb-${f.name.replace(/\.[^.]+$/, '')}.${mime.split('/')[1]}`, mime, data.length, key, user.id, dim?.width ?? null, dim?.height ?? null]);
    const old = (await t.pool.query<{ thumb_id: string | null }>('update files set thumb_id = $2 where id = $1 returning (select thumb_id from files where id = $1) thumb_id', [id, thumbId])).rows[0]?.thumb_id;
    if (old) await t.pool.query('update files set deleted_at = now() where id = $1', [old]);
    if (await this.hubs.hub.platform('scanning')) await this.scanNow(t, thumbId);
    else await this.markScanned(t.pool, thumbId, null);
    return this.row((await t.pool.query('select * from files where id = $1', [id])).rows[0]);
  }

  /** A link to a photo's small copy when it has a clean one, else to the photo; '' for a video without a picture. */
  async thumbUrl(t: TenantCtx, user: AuthedUser | null, f: { id: string; mime?: string; thumbId?: string | null }): Promise<string> {
    const full = await this.url(t, user, f.id);
    // Whoever may see the photo may see its copy (checked on the photo above).
    const th = f.thumbId ? (await t.pool.query<{ storage_key: string }>("select storage_key from files where id = $1 and status = 'clean' and deleted_at is null", [f.thumbId])).rows[0] : undefined;
    if (!th) return f.mime?.startsWith('video/') ? '' : full;
    const { s, ctx } = await this.storage(t);
    return s.presignGet(ctx, th.storage_key, 300);
  }

  async small(t: TenantCtx, user: AuthedUser, id: string): Promise<string> {
    const f = (await t.pool.query('select * from files where id = $1 and deleted_at is null', [id])).rows[0];
    if (!f) throw notFound('That file');
    return this.thumbUrl(t, user, this.row(f));
  }

  row(f: Record<string, any>): FileRow {
    return { id: f.id, kind: f.kind, ownerId: f.owner_id, thumbId: f.thumb_id ?? null, doc: f.doc ?? '', name: f.name, mime: f.mime, bytes: Number(f.bytes), status: f.status, width: f.width, height: f.height, createdAt: new Date(f.created_at).toISOString() };
  }

  /** A link to read the file, valid five minutes. */
  /** A clean file's bytes (a photo printed on a card), or null when it is missing or cannot be read. */
  async bytes(t: TenantCtx, id: string | null): Promise<Buffer | null> {
    const f = id ? (await t.pool.query("select storage_key from files where id = $1 and deleted_at is null and status = 'clean'", [id])).rows[0] : null;
    if (!f) return null;
    const { s, ctx } = await this.storage(t);
    return s.get(ctx, f.storage_key).catch(() => null);
  }

  /** A student's or member of staff's current photo, for their card. */
  async photoOf(t: TenantCtx, kind: 'student_photo' | 'staff_photo', ownerId: string): Promise<Buffer | null> {
    const f = (await t.pool.query<{ id: string }>("select id from files where kind = $1 and owner_id = $2 and deleted_at is null and status = 'clean' order by created_at desc limit 1", [kind, ownerId])).rows[0];
    return this.bytes(t, f?.id ?? null);
  }

  /**
   * Each person's current photo (its small copy when it has one), by the id asked for: a student, an account or a guardian. Links
   * last an hour, for lists that stay open. Who may see whom is the caller's to decide (`facesFor` does, for the admin).
   */
  async faces(t: TenantCtx, ids: string[]): Promise<Map<string, string>> {
    if (!ids.length) return new Map();
    const { rows } = await t.pool.query<{ id: string; key: string }>(
      `select distinct on (p.id) p.id, coalesce(th.storage_key, f.storage_key) key from unnest($1::text[]) p(id)
         left join guardians g on g.id = p.id left join students s on s.user_id = p.id
         join files f on f.kind = any($2) and f.owner_id = coalesce(g.user_id, s.id, p.id) and f.status = 'clean' and f.deleted_at is null
         left join files th on th.id = f.thumb_id and th.status = 'clean' and th.deleted_at is null
       order by p.id, f.created_at desc`, [ids, PORTRAITS]);
    if (!rows.length) return new Map();
    const { s, ctx } = await this.storage(t);
    return new Map(await Promise.all(rows.map(async (r) => [r.id, await s.presignGet(ctx, r.key, 3600)] as const)));
  }

  /** The photos of the people this member of staff may see: colleagues, the families they read, and students of their classes. */
  async facesFor(t: TenantCtx, user: AuthedUser, ids: string[]): Promise<Record<string, string>> {
    const support = user.id.startsWith('support:');
    if (!support && !(await this.isStaff(t, user.id))) throw forbidden('You do not have access to this file.');
    const reads = (...p: string[]) => support || p.some((x) => user.permissions.includes(x));
    const scope = support ? null : await classScope(t, user);
    const { rows } = await t.pool.query<{ id: string }>(
      `select p.id from unnest($1::text[]) p(id) where exists (select 1 from users u where u.id = p.id and u.kind = 'staff')
         or ($2 and exists (select 1 from guardians g where p.id in (g.id, g.user_id)))
         or ($3 and exists (select 1 from students s where p.id in (s.id, s.user_id) and ($4::text[] is null or s.class_id = any($4))))`,
      [ids, reads('students.read', 'messages.read', 'approvals.read'), reads('students.read'), scope]);
    return Object.fromEntries(await this.faces(t, rows.map((r) => r.id)));
  }

  /** The school's logo image itself (for printed receipts and report cards), or null while it has only letters. */
  async logoBytes(t: TenantCtx, setting: 'brand.logoFileId' | 'documents.signatureFileId' = 'brand.logoFileId'): Promise<Buffer | null> {
    const id = await this.settings.value<string>(t, setting, '');
    const f = id ? (await t.pool.query("select storage_key from files where id = $1 and deleted_at is null and status = 'clean'", [id])).rows[0] : null;
    if (!f) return null;
    const r = await this.hubs.hub.resolve('storage', t.info.id, t.info.slug);
    return r.adapter.storage!.get(r.ctx, f.storage_key).catch(() => null);
  }

  /** The school's logo, for its sign-in pages and menus: a link valid an hour, or null while there is none (or it cannot be read). */
  async logoUrl(t: TenantCtx): Promise<string | null> {
    const id = await this.settings.value<string>(t, 'brand.logoFileId', '');
    return id ? this.url(t, null, id, false, 3600).catch(() => null) : null;
  }

  async url(t: TenantCtx, user: AuthedUser | null, id: string, download = false, seconds = 300): Promise<string> {
    const f = (await t.pool.query('select * from files where id = $1 and deleted_at is null', [id])).rows[0];
    if (!f) throw notFound('That file');
    if (user) await this.mayRead(t, user, f);
    else if (f.kind !== 'logo') throw forbidden('Sign in to see this file.');
    if (f.status === 'infected') throw new ApiError('locked', 'This file failed the virus check and was removed.');
    if (f.status !== 'clean') throw new ApiError('conflict', 'This file is still being checked. Try again in a moment.');
    const { s, ctx } = await this.storage(t);
    // A video is read bit by bit while it plays, so its link outlasts it.
    return s.presignGet(ctx, f.storage_key, String(f.mime).startsWith('video/') ? Math.max(seconds, 3600) : seconds, download ? f.name : undefined);
  }

  /** An answer for the app with each file's address (a few minutes long) beside its id, for those this person may open. */
  async shown<T>(t: TenantCtx, user: AuthedUser, answer: T): Promise<T> {
    const link = (id: string) => this.url(t, user, id).catch(() => '');
    const walk = async (x: unknown): Promise<unknown> => {
      if (Array.isArray(x)) return Promise.all(x.map(walk));
      if (!x || typeof x !== 'object') return x;
      const out = Object.fromEntries(await Promise.all(Object.entries(x).map(async ([k, v]) => [k, k === 'files' && Array.isArray(v) ? await Promise.all(v.map(async (f: { id: string }) => ({ ...f, url: await link(f.id) }))) : await walk(v)] as const)));
      return typeof out.photoFileId === 'string' ? { ...out, photoUrl: await link(out.photoFileId) } : out;
    };
    return await walk(answer) as T;
  }

  /** The files of these owners, those still being checked too; never one whose upload has not arrived. */
  async list(t: TenantCtx, kind: FileKind, ownerIds: string[]): Promise<FileRow[]> {
    if (!ownerIds.length) return [];
    const { rows } = await t.pool.query("select * from files where kind = $1 and owner_id = any($2) and deleted_at is null and status not in ('infected', 'uploading') order by created_at", [kind, ownerIds]);
    return rows.map((r) => this.row(r));
  }

  async remove(t: TenantCtx, user: AuthedUser, id: string): Promise<void> {
    const f = (await t.pool.query('select * from files where id = $1 and deleted_at is null', [id])).rows[0];
    if (!f) throw notFound('That file');
    if (f.created_by !== user.id) await this.mayWrite(t, user, f.kind, f.owner_id ?? '');
    const gone = (await t.pool.query<{ storage_key: string }>('update files set deleted_at = now() where id = $1 or owner_id = $2 returning storage_key', [id, `thumb:${id}`])).rows;
    const { s, ctx } = await this.storage(t);
    await Promise.all(gone.map((g) => s.remove(ctx, g.storage_key).catch(() => undefined)));
  }
}
