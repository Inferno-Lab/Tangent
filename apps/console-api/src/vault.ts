import { Body, Controller, Delete, Get, HttpCode, Inject, Injectable, Param, Post, Put, Res, type OnModuleInit } from '@nestjs/common';
import { VAULT_FILE_MAX, VAULT_KIND_INFO, VaultFileUpload, VaultImport, VaultItemInput, VaultItemSave, VaultPassphrase, VaultRestore, totpSecretOf, weakPassword, tx,
  type VaultHealth, type VaultItem, type VaultItemData, type VaultKind, type VaultRow, type VaultView } from '@tangent/contracts';
import { newId, parseCsv, scheduleJob } from '@tangent/db';
import { ApiError, ZodPipe, alert, disposition, notFound } from '@tangent/nest-kit';
import { seal, totp, unseal } from '@tangent/security';
import type { FastifyReply } from 'fastify';
import { createCipheriv, createDecipheriv, randomBytes, scrypt as scryptCb } from 'node:crypto';
import { promisify } from 'node:util';
import { z } from 'zod';
import { Db, Me, Needs, type ConsoleUser } from './core.js';
import { ENV, type Env } from './env.js';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, o: { N: number; r: number; p: number; maxmem: number }) => Promise<Buffer>;
const EXPORT_KDF = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const BIN_DAYS = 30;
const VERSIONS_KEPT = 50;
const FILES_PER_ITEM = 20;
/** Reminders before an item expires or is due to change (days left); each goes once. */
const REMIND_AT = [0, 1, 7, 30];

/** What is sealed in an item: everything a person reads in it, apart from its dates, folder and owner. */
type Sealed = Pick<VaultItemData, 'title' | 'url' | 'username' | 'password' | 'totp' | 'notes' | 'fields'>;
type Raw = { id: string; kind: VaultKind; folder: string; sealed: string; expires_on: string | null; rotate_days: number | null; owner_id: string | null; owner_name: string | null; favorite: boolean;
  version: number; secret_changed_at: Date; reminded_days: number | null; created_by: string; updated_by: string; created_at: Date; updated_at: Date; deleted_at: Date | null; files: string };
const SELECT = `select i.*, i.expires_on::text expires_on, u.name owner_name, (select count(*) from vault_files f where f.item_id = i.id) files
  from vault_items i left join console_users u on u.id = i.owner_id`;

const dayOf = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => dayOf(new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000));
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
/** The values a change of which is a change of the secret (for "changed when" and rotation). */
const secretsOf = (s: Sealed) => JSON.stringify([s.password, s.totp, s.fields.filter((f) => f.secret).map((f) => f.value)]);

/**
 * The vault: every super admin opens it as they open any console page (no second password, by the founders' choice); every item
 * is sealed with SECRETS_KEY before it is stored, so the database alone never shows one, and the school API's registry login
 * cannot read its tables. Every open, copy and change is in the console's history; earlier versions are kept; deleted items
 * wait in the bin for 30 days.
 */
@Injectable()
export class Vault implements OnModuleInit {
  constructor(private readonly db: Db, @Inject(ENV) private readonly env: Env) {}

  onModuleInit(): void {
    if (this.env.NODE_ENV === 'test') return;
    scheduleJob(this.db.pool, 'vault-daily', 24 * 60 * 60 * 1000, () => this.daily(), () => undefined);
  }

  private open(sealed: string): Sealed {
    return JSON.parse(unseal(sealed, this.env.SECRETS_KEY)) as Sealed;
  }

  private close(s: Sealed): string {
    const kept: Sealed = { title: s.title, url: s.url, username: s.username, password: s.password, totp: s.totp, notes: s.notes, fields: s.fields };
    return seal(JSON.stringify(kept), this.env.SECRETS_KEY);
  }

  private row(r: Raw, s: Sealed): VaultRow {
    return {
      id: r.id, kind: r.kind, title: s.title, folder: r.folder, url: s.url, username: s.username, hasSecret: !!s.password || s.fields.some((f) => f.secret && f.value), hasTotp: !!s.totp,
      files: Number(r.files), expiresOn: r.expires_on, rotateDue: r.rotate_days ? addDays(dayOf(r.secret_changed_at), r.rotate_days) : null, ownerId: r.owner_id, ownerName: r.owner_name,
      favorite: r.favorite, version: r.version, updatedAt: r.updated_at.toISOString(), updatedBy: r.updated_by, deletedAt: r.deleted_at?.toISOString() ?? null,
    };
  }

  private async raw(id: string): Promise<Raw> {
    const r = (await this.db.pool.query<Raw>(`${SELECT} where i.id = $1`, [id])).rows[0];
    if (!r) throw notFound('That item');
    return r;
  }

  /** The people who may look after an item: every super admin who can sign in. */
  private async owners(): Promise<{ id: string; name: string }[]> {
    return (await this.db.pool.query<{ id: string; name: string }>("select id, name from console_users where status = 'active' and roles ? 'super_admin' order by name")).rows;
  }

  private async checkOwner(ownerId: string | null): Promise<void> {
    if (ownerId && !(await this.owners()).some((o) => o.id === ownerId)) throw new ApiError('validation', tx('Choose a super admin to look after it.'), { fields: { ownerId: tx('Choose a super admin.') } });
  }

  async view(): Promise<VaultView> {
    const rows = (await this.db.pool.query<Raw>(`${SELECT} order by i.updated_at desc`)).rows;
    const opened = rows.map((r) => ({ r, s: this.open(r.sealed) }));
    const live = opened.filter((x) => !x.r.deleted_at);
    const today = dayOf(new Date());
    const health: VaultHealth = { weak: [], reused: [], old: [], due: [], expiring: [], expired: [], noOwner: [], noAuthenticator: [] };
    const byPassword = new Map<string, string[]>();
    for (const { r, s } of live) {
      const info = VAULT_KIND_INFO[r.kind];
      if (info.secret && s.password) {
        if (weakPassword(s.password)) health.weak.push(r.id);
        byPassword.set(s.password, [...(byPassword.get(s.password) ?? []), r.id]);
        if (!r.rotate_days && daysBetween(dayOf(r.secret_changed_at), today) > 365) health.old.push(r.id);
      }
      if (r.rotate_days && addDays(dayOf(r.secret_changed_at), r.rotate_days) <= today) health.due.push(r.id);
      if (r.expires_on && r.expires_on < today) health.expired.push(r.id);
      else if (r.expires_on && daysBetween(today, r.expires_on) <= 30) health.expiring.push(r.id);
      if (!r.owner_id) health.noOwner.push(r.id);
      if (info.totp && !s.totp) health.noAuthenticator.push(r.id);
    }
    health.reused = [...byPassword.values()].filter((ids) => ids.length > 1);
    return {
      items: live.map(({ r, s }) => this.row(r, s)), bin: opened.filter((x) => x.r.deleted_at).map(({ r, s }) => this.row(r, s)),
      owners: await this.owners(), health, folders: [...new Set(live.map((x) => x.r.folder).filter(Boolean))].sort(),
    };
  }

  async get(me: ConsoleUser, id: string): Promise<VaultItem> {
    const r = await this.raw(id);
    const s = this.open(r.sealed);
    const [files, versions, activity, opened, team] = await Promise.all([
      this.db.pool.query<{ id: string; name: string; mime: string; size: number; created_at: Date; created_by: string }>('select id, name, mime, size, created_at, created_by from vault_files where item_id = $1 order by created_at', [id]),
      this.db.pool.query<{ id: string; version: number; changed_by: string; at: Date }>('select id, version, changed_by, at from vault_versions where item_id = $1 order by version desc', [id]),
      this.db.pool.query<{ at: Date; actor: string; action: string; detail: Record<string, unknown> }>("select at, actor, action, detail from console_audit where entity = 'vault' and entity_id = $1 order by seq desc limit 40", [id]),
      this.db.pool.query<{ n: number }>("select count(*)::int n from console_audit where entity = 'vault' and entity_id = $1 and action = 'vault.opened' and at >= date_trunc('month', now())", [id]),
      this.db.pool.query<{ email: string; name: string }>("select lower(email) email, name from console_users where name <> ''"),
    ]);
    // the history keeps who by email; the vault shows each by their name on the team
    const names = new Map(team.rows.map((u) => [u.email, u.name]));
    const who = (email: string) => names.get(email.toLowerCase()) ?? email;
    await this.db.audit(me.email, 'vault.opened', 'vault', id);
    return {
      ...this.row(r, s), updatedBy: who(r.updated_by), password: s.password, totp: s.totp, notes: s.notes, fields: s.fields, rotateDays: r.rotate_days, secretChangedAt: r.secret_changed_at.toISOString(),
      createdAt: r.created_at.toISOString(), createdBy: who(r.created_by),
      attachments: files.rows.map((f) => ({ id: f.id, name: f.name, mime: f.mime, size: f.size, createdAt: f.created_at.toISOString(), createdBy: who(f.created_by) })),
      versions: versions.rows.map((v) => ({ id: v.id, version: v.version, changedBy: who(v.changed_by), at: v.at.toISOString() })),
      // This opening is in the history too; it is shown from the next one.
      activity: activity.rows.map((a) => ({ at: a.at.toISOString(), actor: who(a.actor), action: a.action, detail: String(a.detail?.field ?? a.detail?.name ?? '') })),
      openedThisMonth: opened.rows[0]!.n + 1,
    };
  }

  async create(me: ConsoleUser, input: VaultItemData, how = 'vault.added'): Promise<{ id: string }> {
    await this.checkOwner(input.ownerId);
    const id = newId('vlt');
    await this.db.pool.query(
      `insert into vault_items (id, kind, folder, sealed, expires_on, rotate_days, owner_id, favorite, created_by, updated_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9)`,
      [id, input.kind, input.folder, this.close(input), input.expiresOn, input.rotateDays, input.ownerId, input.favorite, me.email]);
    await this.db.audit(me.email, how, 'vault', id, { kind: input.kind });
    return { id };
  }

  /**
   * Saves a change against the version the person opened: a second founder's change in between is never overwritten (they
   * are told, and open it again). The version before is kept; a changed secret restarts its "changed" date and reminders.
   */
  async update(me: ConsoleUser, id: string, input: VaultItemData & { expectedVersion: number }, how = 'vault.changed'): Promise<VaultRow> {
    await this.checkOwner(input.ownerId);
    const c = await this.db.pool.connect();
    try {
      await c.query('begin');
      const r = (await c.query<Pick<Raw, 'version' | 'deleted_at' | 'sealed' | 'expires_on' | 'rotate_days'>>('select version, deleted_at, sealed, expires_on::text expires_on, rotate_days from vault_items where id = $1 for update', [id])).rows[0];
      if (!r) throw notFound('That item');
      if (r.deleted_at) throw new ApiError('conflict', tx('That item is in the bin. Restore it first.'));
      if (r.version !== input.expectedVersion) throw new ApiError('conflict', tx('Someone changed this item after you opened it. Open it again to see their change, then make yours.'));
      const before = this.open(r.sealed);
      const secretChanged = secretsOf(before) !== secretsOf(input);
      const datesChanged = r.expires_on !== input.expiresOn || r.rotate_days !== input.rotateDays;
      await c.query('insert into vault_versions (id, item_id, version, sealed, changed_by) values ($1,$2,$3,$4,$5)', [newId('vlv'), id, r.version, r.sealed, me.email]);
      await c.query(`delete from vault_versions where item_id = $1 and id not in (select id from vault_versions where item_id = $1 order by version desc limit ${VERSIONS_KEPT})`, [id]);
      await c.query(
        `update vault_items set kind = $2, folder = $3, sealed = $4, expires_on = $5, rotate_days = $6, owner_id = $7, favorite = $8, version = version + 1, updated_by = $9, updated_at = now(),
           secret_changed_at = case when $10 then now() else secret_changed_at end, reminded_days = case when $10 or $11 then null else reminded_days end where id = $1`,
        [id, input.kind, input.folder, this.close(input), input.expiresOn, input.rotateDays, input.ownerId, input.favorite, me.email, secretChanged, datesChanged]);
      await c.query('commit');
    } catch (e) {
      await c.query('rollback').catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
    await this.db.audit(me.email, how, 'vault', id, { kind: input.kind });
    const r = await this.raw(id);
    return this.row(r, this.open(r.sealed));
  }

  async favorite(id: string, on: boolean): Promise<void> {
    const r = await this.db.pool.query('update vault_items set favorite = $2 where id = $1 and deleted_at is null', [id, on]);
    if (!r.rowCount) throw notFound('That item');
  }

  async bin(me: ConsoleUser, id: string, back: boolean): Promise<void> {
    const r = await this.db.pool.query(back ? 'update vault_items set deleted_at = null where id = $1 and deleted_at is not null' : 'update vault_items set deleted_at = now() where id = $1 and deleted_at is null', [id]);
    if (!r.rowCount) throw new ApiError('conflict', back ? tx('That item is not in the bin.') : tx('That item is in the bin already.'));
    await this.db.audit(me.email, back ? 'vault.restored' : 'vault.binned', 'vault', id);
  }

  /** For good, from the bin only: its versions and files go with it. */
  async purge(me: ConsoleUser, id: string): Promise<void> {
    const r = await this.db.pool.query('delete from vault_items where id = $1 and deleted_at is not null', [id]);
    if (!r.rowCount) throw new ApiError('conflict', tx('Only an item in the bin can be deleted for good.'));
    await this.db.audit(me.email, 'vault.purged', 'vault', id);
  }

  async version(me: ConsoleUser, id: string, versionId: string): Promise<Sealed & { version: number; changedBy: string; at: string }> {
    const v = (await this.db.pool.query<{ version: number; sealed: string; changed_by: string; at: Date }>('select version, sealed, changed_by, at from vault_versions where id = $1 and item_id = $2', [versionId, id])).rows[0];
    if (!v) throw notFound('That version');
    await this.db.audit(me.email, 'vault.version_opened', 'vault', id, { version: v.version });
    return { ...this.open(v.sealed), version: v.version, changedBy: v.changed_by, at: v.at.toISOString() };
  }

  /** Puts an earlier version back as the newest one (the one it replaces is kept too). */
  async restoreVersion(me: ConsoleUser, id: string, versionId: string, expectedVersion: number): Promise<VaultRow> {
    const old = await this.version(me, id, versionId);
    const r = await this.raw(id);
    return this.update(me, id, { kind: r.kind, folder: r.folder, title: old.title, url: old.url, username: old.username, password: old.password, totp: old.totp, notes: old.notes, fields: old.fields,
      expiresOn: r.expires_on, rotateDays: r.rotate_days, ownerId: r.owner_id, favorite: r.favorite, expectedVersion }, 'vault.version_restored');
  }

  /** The account's current authenticator code, worked out here so the key never needs to leave the vault. */
  async code(id: string): Promise<{ code: string; secondsLeft: number }> {
    const s = this.open((await this.raw(id)).sealed);
    if (!s.totp) throw new ApiError('validation', tx('This item has no authenticator key.'));
    return { code: totp(s.totp), secondsLeft: 30 - (Math.floor(Date.now() / 1000) % 30) };
  }

  async copied(me: ConsoleUser, id: string, field: string): Promise<void> {
    await this.raw(id);
    await this.db.audit(me.email, 'vault.copied', 'vault', id, { field: field.slice(0, 60) });
  }

  async addFile(me: ConsoleUser, id: string, f: VaultFileUpload): Promise<{ id: string }> {
    const r = await this.raw(id);
    if (r.deleted_at) throw new ApiError('conflict', tx('That item is in the bin. Restore it first.'));
    const bytes = Buffer.from(f.data, 'base64');
    if (!bytes.length) throw new ApiError('validation', tx('That file is empty.'));
    if (bytes.length > VAULT_FILE_MAX) throw new ApiError('validation', tx('A file can be at most {mb} MB.', { mb: VAULT_FILE_MAX / 1024 / 1024 }));
    if (Number(r.files) >= FILES_PER_ITEM) throw new ApiError('validation', tx('An item keeps at most {n, plural, one {# file} other {# files}}.', { n: FILES_PER_ITEM }));
    const fid = newId('vlf');
    await this.db.pool.query('insert into vault_files (id, item_id, name, mime, size, sealed, created_by) values ($1,$2,$3,$4,$5,$6,$7)',
      [fid, id, f.name.replace(/[\\/\r\n]/g, '_'), f.mime, bytes.length, seal(bytes.toString('base64'), this.env.SECRETS_KEY), me.email]);
    await this.db.pool.query('update vault_items set updated_at = now(), updated_by = $2 where id = $1', [id, me.email]);
    await this.db.audit(me.email, 'vault.file_added', 'vault', id, { name: f.name.slice(0, 160) });
    return { id: fid };
  }

  async file(me: ConsoleUser, fileId: string): Promise<{ name: string; mime: string; bytes: Buffer }> {
    const f = (await this.db.pool.query<{ item_id: string; name: string; mime: string; sealed: string }>('select item_id, name, mime, sealed from vault_files where id = $1', [fileId])).rows[0];
    if (!f) throw notFound('That file');
    await this.db.audit(me.email, 'vault.file_opened', 'vault', f.item_id, { name: f.name });
    return { name: f.name, mime: f.mime, bytes: Buffer.from(unseal(f.sealed, this.env.SECRETS_KEY), 'base64') };
  }

  async removeFile(me: ConsoleUser, fileId: string): Promise<void> {
    const f = (await this.db.pool.query<{ item_id: string; name: string }>('delete from vault_files where id = $1 returning item_id, name', [fileId])).rows[0];
    if (!f) throw notFound('That file');
    await this.db.audit(me.email, 'vault.file_removed', 'vault', f.item_id, { name: f.name });
  }

  /**
   * A list exported from a spreadsheet, 1Password, Bitwarden or a browser: its columns are matched by their usual names. Each
   * row becomes an account sign-in (or a note when it has no password); a key that is not an authenticator key is left out.
   */
  async importCsv(me: ConsoleUser, csv: string, folder: string): Promise<{ added: number; skipped: number; totpDropped: number }> {
    const rows = parseCsv(csv);
    if (rows.length < 2) throw new ApiError('validation', tx('That file has no rows under its header.'));
    if (rows.length > 2001) throw new ApiError('validation', tx('Import at most 2,000 items at a time.'));
    const head = rows[0]!.map((h) => h.trim().toLowerCase());
    const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
    const at = { title: col('name', 'title'), url: col('url', 'login_uri', 'website', 'uri', 'web site'), username: col('username', 'login_username', 'user', 'login', 'email'),
      password: col('password', 'login_password'), totp: col('totp', 'otpauth', 'login_totp', 'one-time password', 'otp'), notes: col('notes', 'note', 'extra'), folder: col('folder', 'group', 'vault', 'grouping') };
    if (at.title < 0 && at.url < 0) throw new ApiError('validation', tx('The file needs a name or a web address column.'));
    let added = 0, skipped = 0, totpDropped = 0;
    for (const cells of rows.slice(1)) {
      const v = (i: number) => (i >= 0 ? (cells[i] ?? '').trim() : '');
      const url = v(at.url);
      const title = (v(at.title) || url.replace(/^https?:\/\//, '').split('/')[0] || '').slice(0, 120);
      if (!title) { skipped++; continue; }
      const key = totpSecretOf(v(at.totp));
      if (v(at.totp) && key === null) totpDropped++;
      const password = (at.password >= 0 ? cells[at.password] ?? '' : '').slice(0, 10_000);
      const parsed = VaultItemInput.safeParse({ kind: password ? 'login' : 'note', title, folder: (v(at.folder) || folder).slice(0, 60), url: url.slice(0, 500), username: v(at.username).slice(0, 200),
        password, totp: key ?? '', notes: v(at.notes).slice(0, 20_000) });
      if (!parsed.success) { skipped++; continue; }
      await this.create(me, parsed.data, 'vault.imported');
      added++;
    }
    alert(`Console vault: ${me.name} imported ${added} items from a file.`);
    return { added, skipped, totpDropped };
  }

  /**
   * Every item and file, locked with a passphrase the person chooses (scrypt, then AES-256-GCM): a copy to keep off Tangent's
   * servers. `node tools/vault-open.mjs <file>` opens it anywhere, and Restore brings it back into a vault.
   */
  async exportAll(me: ConsoleUser, passphrase: string): Promise<{ name: string; file: string }> {
    const rows = (await this.db.pool.query<Raw>(`${SELECT} where i.deleted_at is null order by i.created_at`)).rows;
    const items = [];
    for (const r of rows) {
      const files = (await this.db.pool.query<{ name: string; mime: string; sealed: string }>('select name, mime, sealed from vault_files where item_id = $1 order by created_at', [r.id])).rows;
      items.push({ kind: r.kind, folder: r.folder, expiresOn: r.expires_on, rotateDays: r.rotate_days, favorite: r.favorite, ...this.open(r.sealed),
        files: files.map((f) => ({ name: f.name, mime: f.mime, data: unseal(f.sealed, this.env.SECRETS_KEY) })) });
    }
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const key = await scrypt(passphrase, salt, 32, EXPORT_KDF);
    const c = createCipheriv('aes-256-gcm', key, iv);
    const data = Buffer.concat([c.update(JSON.stringify({ exportedAt: new Date().toISOString(), by: me.email, items }), 'utf8'), c.final()]);
    const file = JSON.stringify({ tangentVault: 1, kdf: 'scrypt', N: EXPORT_KDF.N, r: EXPORT_KDF.r, p: EXPORT_KDF.p, salt: salt.toString('base64'), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') });
    await this.db.audit(me.email, 'vault.exported', 'vault', null, { items: items.length });
    alert(`Console vault: ${me.name} (${me.email}) downloaded a locked copy of the whole vault (${items.length} items).`);
    return { name: `tangent-vault-${dayOf(new Date())}.tangentvault`, file };
  }

  /** A locked copy back into the vault: items it already has (same kind, name, username and folder) are left as they are. */
  async restore(me: ConsoleUser, file: string, passphrase: string): Promise<{ added: number; skipped: number }> {
    let doc: { items: (Sealed & { kind: VaultKind; folder: string; expiresOn: string | null; rotateDays: number | null; favorite: boolean; files?: { name: string; mime: string; data: string }[] })[] };
    try {
      const f = JSON.parse(file) as { tangentVault: number; N: number; r: number; p: number; salt: string; iv: string; tag: string; data: string };
      if (f.tangentVault !== 1) throw new Error('version');
      const key = await scrypt(passphrase, Buffer.from(f.salt, 'base64'), 32, { N: f.N, r: f.r, p: f.p, maxmem: EXPORT_KDF.maxmem });
      const d = createDecipheriv('aes-256-gcm', key, Buffer.from(f.iv, 'base64'));
      d.setAuthTag(Buffer.from(f.tag, 'base64'));
      doc = JSON.parse(Buffer.concat([d.update(Buffer.from(f.data, 'base64')), d.final()]).toString('utf8'));
    } catch {
      throw new ApiError('validation', tx('That passphrase does not open this file, or it is not a copy of a Tangent vault.'), { fields: { passphrase: tx('That passphrase does not open this file.') } });
    }
    const have = new Set((await this.view()).items.map((i) => `${i.kind}|${i.title}|${i.username}|${i.folder}`));
    let added = 0, skipped = 0;
    for (const it of doc.items ?? []) {
      const parsed = VaultItemInput.safeParse({ ...it, ownerId: null });
      if (!parsed.success || have.has(`${parsed.data.kind}|${parsed.data.title}|${parsed.data.username}|${parsed.data.folder}`)) { skipped++; continue; }
      const { id } = await this.create(me, parsed.data, 'vault.restored_from_copy');
      for (const f of (it.files ?? []).slice(0, FILES_PER_ITEM)) {
        await this.addFile(me, id, { name: f.name, mime: f.mime, data: f.data }).catch(() => undefined);
      }
      added++;
    }
    alert(`Console vault: ${me.name} restored ${added} items from a locked copy.`);
    return { added, skipped };
  }

  /** Once a day: reminders before an item expires or is due to change (each once), and the bin emptied after 30 days. */
  async daily(): Promise<void> {
    await this.db.pool.query(`delete from vault_items where deleted_at < now() - interval '${BIN_DAYS} days'`);
    const today = dayOf(new Date());
    const rows = (await this.db.pool.query<Raw>(`${SELECT} where i.deleted_at is null and (i.expires_on is not null or i.rotate_days is not null)`)).rows;
    for (const r of rows) {
      const dates = [r.expires_on, r.rotate_days ? addDays(dayOf(r.secret_changed_at), r.rotate_days) : null].filter((d): d is string => !!d).sort();
      const left = daysBetween(today, dates[0]!);
      const at = REMIND_AT.find((t) => left <= t);
      if (at === undefined || (r.reminded_days !== null && at >= r.reminded_days)) continue;
      const title = this.open(r.sealed).title;
      const what = r.expires_on === dates[0] ? 'expires' : 'is due to be changed';
      alert(`Console vault: “${title}” ${what} ${left < 0 ? `${-left} days ago` : left === 0 ? 'today' : `in ${left} days`}${r.owner_name ? ` (looked after by ${r.owner_name})` : ''}.`);
      await this.db.pool.query('update vault_items set reminded_days = $2 where id = $1', [r.id, at]);
    }
  }
}

const Fav = z.object({ favorite: z.boolean() });
const Copied = z.object({ field: z.string().trim().min(1).max(60) });
const Expected = z.object({ expectedVersion: z.number().int().min(1) });

@Controller('console/v1/vault')
export class VaultController {
  constructor(private readonly vault: Vault) {}

  @Get() @Needs('vault.use')
  view(): Promise<VaultView> { return this.vault.view(); }

  @Post('items') @HttpCode(200) @Needs('vault.use')
  create(@Me() me: ConsoleUser, @Body(new ZodPipe(VaultItemInput)) b: VaultItemData): Promise<{ id: string }> { return this.vault.create(me, b); }

  @Get('items/:id') @Needs('vault.use')
  get(@Me() me: ConsoleUser, @Param('id') id: string): Promise<VaultItem> { return this.vault.get(me, id); }

  @Put('items/:id') @Needs('vault.use')
  update(@Me() me: ConsoleUser, @Param('id') id: string, @Body(new ZodPipe(VaultItemSave)) b: VaultItemData & { expectedVersion: number }): Promise<VaultRow> { return this.vault.update(me, id, b); }

  @Post('items/:id/favorite') @HttpCode(204) @Needs('vault.use')
  async favorite(@Param('id') id: string, @Body(new ZodPipe(Fav)) b: { favorite: boolean }): Promise<void> { await this.vault.favorite(id, b.favorite); }

  @Delete('items/:id') @HttpCode(204) @Needs('vault.use')
  async binIt(@Me() me: ConsoleUser, @Param('id') id: string): Promise<void> { await this.vault.bin(me, id, false); }

  @Post('items/:id/restore') @HttpCode(204) @Needs('vault.use')
  async restoreIt(@Me() me: ConsoleUser, @Param('id') id: string): Promise<void> { await this.vault.bin(me, id, true); }

  @Delete('items/:id/purge') @HttpCode(204) @Needs('vault.use')
  async purge(@Me() me: ConsoleUser, @Param('id') id: string): Promise<void> { await this.vault.purge(me, id); }

  @Get('items/:id/versions/:vid') @Needs('vault.use')
  version(@Me() me: ConsoleUser, @Param('id') id: string, @Param('vid') vid: string) { return this.vault.version(me, id, vid); }

  @Post('items/:id/versions/:vid/restore') @HttpCode(200) @Needs('vault.use')
  restoreVersion(@Me() me: ConsoleUser, @Param('id') id: string, @Param('vid') vid: string, @Body(new ZodPipe(Expected)) b: { expectedVersion: number }): Promise<VaultRow> {
    return this.vault.restoreVersion(me, id, vid, b.expectedVersion);
  }

  @Get('items/:id/code') @Needs('vault.use')
  code(@Param('id') id: string): Promise<{ code: string; secondsLeft: number }> { return this.vault.code(id); }

  @Post('items/:id/copied') @HttpCode(204) @Needs('vault.use')
  async copied(@Me() me: ConsoleUser, @Param('id') id: string, @Body(new ZodPipe(Copied)) b: { field: string }): Promise<void> { await this.vault.copied(me, id, b.field); }

  @Post('items/:id/files') @HttpCode(200) @Needs('vault.use')
  addFile(@Me() me: ConsoleUser, @Param('id') id: string, @Body(new ZodPipe(VaultFileUpload)) b: VaultFileUpload): Promise<{ id: string }> { return this.vault.addFile(me, id, b); }

  @Get('files/:id') @Needs('vault.use')
  async file(@Me() me: ConsoleUser, @Param('id') id: string, @Res() reply: FastifyReply): Promise<void> {
    const f = await this.vault.file(me, id);
    // Always a download, never shown in the console's own page (a file could be a page that runs).
    await reply.header('content-type', 'application/octet-stream').header('content-disposition', disposition(f.name))
      .header('x-content-type-options', 'nosniff').header('x-file-type', f.mime).send(f.bytes);
  }

  @Delete('files/:id') @HttpCode(204) @Needs('vault.use')
  async removeFile(@Me() me: ConsoleUser, @Param('id') id: string): Promise<void> { await this.vault.removeFile(me, id); }

  @Post('import') @HttpCode(200) @Needs('vault.use')
  importCsv(@Me() me: ConsoleUser, @Body(new ZodPipe(VaultImport)) b: { csv: string; folder: string }) { return this.vault.importCsv(me, b.csv, b.folder); }

  @Post('export') @HttpCode(200) @Needs('vault.use')
  exportAll(@Me() me: ConsoleUser, @Body(new ZodPipe(VaultPassphrase)) b: { passphrase: string }) { return this.vault.exportAll(me, b.passphrase); }

  @Post('restore') @HttpCode(200) @Needs('vault.use')
  restore(@Me() me: ConsoleUser, @Body(new ZodPipe(VaultRestore)) b: { passphrase: string; file: string }) { return this.vault.restore(me, b.file, b.passphrase); }
}
