import { z } from 'zod';
import { localized } from './i18n.js';

/**
 * The vault (docs/console-vault-and-cockpit-plan.md, Part A): every password, key, code and secret file Tangent depends on, for
 * super admins only. Each kind says which of the common fields it shows (address, username, the secret, an authenticator) and
 * the extra fields a new item of that kind starts with.
 */
export const VAULT_KINDS = ['login', 'key', 'database', 'server', 'certificate', 'signing', 'bank', 'recovery', 'bundle', 'document', 'note'] as const;
export type VaultKind = (typeof VAULT_KINDS)[number];

export interface VaultKindInfo {
  label: string;
  help: string;
  /** What the main secret is called for this kind; absent: the kind has none. */
  secret?: string;
  url?: boolean;
  username?: boolean;
  totp?: boolean;
  /** The extra fields a new item of this kind starts with. */
  fields: { label: string; secret?: boolean; multiline?: boolean }[];
}

export const VAULT_KIND_INFO: Record<VaultKind, VaultKindInfo> = localized({
  login: { label: 'Account sign-in', help: 'A service the team signs in to: Render, Neon, GitHub, the app stores, the registrar.', secret: 'Password', url: true, username: true, totp: true, fields: [] },
  key: { label: 'Key or token', help: 'A key a service gave you: payments, messaging, the AI provider.', secret: 'Key or token', url: true, fields: [{ label: 'Environment' }, { label: 'What it may do' }] },
  database: { label: 'Database', help: 'A database login.', secret: 'Password', username: true, fields: [{ label: 'Host' }, { label: 'Port' }, { label: 'Database name' }, { label: 'Connection string', secret: true }] },
  server: { label: 'Server and SSH', help: 'A machine and the key that opens it.', username: true, fields: [{ label: 'Host' }, { label: 'Private key', secret: true, multiline: true }, { label: 'Passphrase', secret: true }] },
  certificate: { label: 'Certificate', help: 'A certificate and its private key.', fields: [{ label: 'Certificate', multiline: true }, { label: 'Private key', secret: true, multiline: true }] },
  signing: { label: 'App signing', help: 'The keys every school app is signed with.', secret: 'Key password', fields: [{ label: 'Key alias' }, { label: 'Store password', secret: true }] },
  bank: { label: 'Bank and payments', help: 'A bank or payment dashboard, and the details you give others.', secret: 'Password', url: true, username: true, totp: true, fields: [{ label: 'Account name' }, { label: 'Account number', secret: true }, { label: 'Branch or routing code' }] },
  recovery: { label: 'Recovery codes', help: 'The one-time codes an account gives you to get back in.', fields: [{ label: 'Codes', secret: true, multiline: true }] },
  bundle: { label: 'Settings bundle', help: 'Many named values together, like a server’s environment settings.', fields: [] },
  document: { label: 'Document', help: 'Papers and files: contracts, registrations, insurance.', fields: [] },
  note: { label: 'Secure note', help: 'Anything else to keep safe, in words.', fields: [] },
});

export const VaultField = z.object({
  label: z.string().trim().min(1, 'Name the field').max(60),
  value: z.string().max(8_000).default(''),
  secret: z.boolean().default(false),
  multiline: z.boolean().default(false),
});
export type VaultField = z.infer<typeof VaultField>;

/** An authenticator key as people paste it: the base32 key, spaced or not, or the whole otpauth:// link. Empty: none. */
export function totpSecretOf(input: string): string | null {
  const raw = input.trim();
  if (!raw) return '';
  let key = raw;
  if (/^otpauth:\/\//i.test(raw)) {
    const m = /[?&]secret=([^&#]*)/i.exec(raw);
    if (!m) return null;
    try { key = decodeURIComponent(m[1]!); } catch { return null; }
  }
  key = key.replace(/[\s-]/g, '').replace(/=+$/, '').toUpperCase();
  return /^[A-Z2-7]{16,128}$/.test(key) ? key : null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const VaultItemInput = z.object({
  kind: z.enum(VAULT_KINDS),
  title: z.string().trim().min(1, 'Give it a name').max(120),
  folder: z.string().trim().max(60).default(''),
  url: z.string().trim().max(500).default(''),
  username: z.string().trim().max(200).default(''),
  password: z.string().max(10_000).default(''),
  totp: z.string().max(300).default('').refine((v) => totpSecretOf(v) !== null, 'That is not an authenticator key: paste the key or the otpauth:// link it came with').transform((v) => totpSecretOf(v) ?? ''),
  notes: z.string().max(20_000).default(''),
  fields: z.array(VaultField).max(24).default([]),
  expiresOn: z.string().regex(DAY, 'Pick a day').nullable().default(null),
  rotateDays: z.number().int().min(1, 'At least one day').max(3650).nullable().default(null),
  ownerId: z.string().max(40).nullable().default(null),
  favorite: z.boolean().default(false),
});
export type VaultItemInput = z.input<typeof VaultItemInput>;
export type VaultItemData = z.output<typeof VaultItemInput>;
export const VaultItemSave = VaultItemInput.extend({ expectedVersion: z.number().int().min(1) });
export type VaultItemSave = z.input<typeof VaultItemSave>;

/** One item in the list: everything but its secrets. */
export interface VaultRow {
  id: string;
  kind: VaultKind;
  title: string;
  folder: string;
  url: string;
  username: string;
  hasSecret: boolean;
  hasTotp: boolean;
  files: number;
  expiresOn: string | null;
  /** When it is due to change (its last change plus how often it should), or null. */
  rotateDue: string | null;
  ownerId: string | null;
  ownerName: string | null;
  favorite: boolean;
  version: number;
  updatedAt: string;
  updatedBy: string;
  deletedAt: string | null;
}

/** One item opened: its secrets, files, earlier versions and history. */
export interface VaultItem extends VaultRow {
  password: string;
  totp: string;
  notes: string;
  fields: VaultField[];
  rotateDays: number | null;
  secretChangedAt: string;
  createdAt: string;
  createdBy: string;
  attachments: { id: string; name: string; mime: string; size: number; createdAt: string; createdBy: string }[];
  versions: { id: string; version: number; changedBy: string; at: string }[];
  /** Who opened, copied or changed it, newest first. */
  activity: { at: string; actor: string; action: string; detail: string }[];
  /** How often it was opened this calendar month, this opening included. */
  openedThisMonth: number;
}

/** What needs a look: weak, reused or old secrets, what expires or is due to change, what nobody looks after. */
export interface VaultHealth {
  weak: string[];
  reused: string[][];
  old: string[];
  due: string[];
  expiring: string[];
  expired: string[];
  noOwner: string[];
  noAuthenticator: string[];
}

export interface VaultView { items: VaultRow[]; bin: VaultRow[]; owners: { id: string; name: string }[]; health: VaultHealth; folders: string[] }

/** The largest file the vault keeps (sealed as it is, in the console's own database). */
export const VAULT_FILE_MAX = 10 * 1024 * 1024;
export const VaultFileUpload = z.object({
  name: z.string().trim().min(1).max(160),
  mime: z.string().trim().min(1).max(120),
  /** The file, base64. */
  data: z.string().min(1).max(Math.ceil((VAULT_FILE_MAX * 4) / 3) + 8),
});
export type VaultFileUpload = z.infer<typeof VaultFileUpload>;

/** A passphrase that locks a downloaded copy of the vault, kept off Tangent's servers. */
export const VaultPassphrase = z.object({ passphrase: z.string().min(12, 'Use at least 12 characters').max(200) });
export const VaultRestore = VaultPassphrase.extend({ file: z.string().min(10).max(25_000_000) });
export const VaultImport = z.object({ csv: z.string().min(1, 'Choose a file').max(5_000_000), folder: z.string().trim().max(60).default('') });

/** A password that reads as weak: short, or made of one or two kinds of character. */
export function weakPassword(p: string): boolean {
  if (!p) return false;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length;
  return p.length < 12 || (p.length < 20 && kinds < 3);
}
