import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, scrypt as scryptCb, timingSafeEqual, randomInt } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: { N: number; r: number; p: number; maxmem: number }) => Promise<Buffer>;
/** ~32 MiB, about 80 ms. Older hashes (N=16384) are accepted and rewritten on the next sign-in. Node's default maxmem is 32 MiB, which is exactly this cost, so we allow a little more. */
export const SCRYPT = { N: 32768, r: 8, p: 1 } as const;
const SCRYPT_MEM = 64 * 1024 * 1024;

export const JWT_ISSUER = 'tangent';

/** scrypt hash in the form `scrypt$N$r$p$salt$hash` (all base64url). */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 32, { ...SCRYPT, maxmem: SCRYPT_MEM });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) return false;
  const [kind, n, r, p, salt, hash] = stored.split('$');
  if (kind !== 'scrypt' || !n || !r || !p || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64url');
  const actual = await scrypt(password, Buffer.from(salt, 'base64url'), expected.length, { N: Number(n), r: Number(r), p: Number(p), maxmem: SCRYPT_MEM });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** True when the stored hash uses older scrypt parameters than we write today. */
export function passwordNeedsRehash(stored: string | null | undefined): boolean {
  if (!stored) return false;
  const [kind, n, r, p] = stored.split('$');
  return kind !== 'scrypt' || Number(n) !== SCRYPT.N || Number(r) !== SCRYPT.r || Number(p) !== SCRYPT.p;
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** A random URL-safe token, `bytes` of entropy. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** A password to read off paper and type: lower-case letters and digits that do not look alike, in fours, `min` characters at least. */
export function readablePassword(min = 8): string {
  const from = 'abcdefghjkmnpqrstuvwxyz23456789';
  const chars = Array.from({ length: Math.max(12, min) }, () => from[randomInt(from.length)]).join('');
  return chars.replace(/(.{4})(?=.)/g, '$1-');
}

/** A random numeric code of `digits` length, without modulo bias. */
export function randomCode(digits = 6): string {
  let out = '';
  while (out.length < digits) {
    const b = randomBytes(1)[0]!;
    if (b < 250) out += String(b % 10);
  }
  return out;
}

export function constantTimeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function keyFrom(secret: string): Buffer {
  return createHash('sha256').update(secret).digest();
}

/** Signing key bound to one audience, so a school token cannot be checked as a console token. */
export function jwtKey(secret: string, aud: string): Buffer {
  return createHmac('sha256', secret).update(`aud:${aud}`).digest();
}

/** AES-256-GCM seal: used for database connection strings and other secrets at rest. Format `v1.iv.tag.data`. */
export function seal(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', keyFrom(secret), iv);
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

function open(sealed: string, secret: string): string {
  const [v, iv, tag, data] = sealed.split('.');
  if (v !== 'v1' || !iv || !tag || !data) throw new Error('Sealed value is not in a known format.');
  const d = createDecipheriv('aes-256-gcm', keyFrom(secret), Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8');
}

const previousKeys: string[] = [];
/**
 * Keys values may still be sealed with after SECRETS_KEY was rotated (SECRETS_KEY_PREVIOUS): read with, never sealed with. The
 * console re-seals every stored value with the current key at start-up, after which the previous key can be removed.
 */
export function rememberPreviousSealKey(secret: string | undefined): void {
  if (secret && !previousKeys.includes(secret)) previousKeys.push(secret);
}
export const previousSealKeys = (): readonly string[] => previousKeys;

export function unseal(sealed: string, secret: string): string {
  try {
    return open(sealed, secret);
  } catch (err) {
    for (const k of previousKeys) {
      if (k === secret) continue;
      try { return open(sealed, k); } catch { /* the next one */ }
    }
    throw err;
  }
}

/** Whether a stored value opens with this key alone (false: it is still sealed with a previous key, or opens with none). */
export function sealedWith(sealed: string, secret: string): boolean {
  try { open(sealed, secret); return true; } catch { return false; }
}

/** A key of its own for one purpose, from a secret kept for another (HKDF): signing links never uses the key that seals secrets. */
export function deriveKey(secret: string, purpose: string): Buffer {
  return Buffer.from(hkdfSync('sha256', secret, '', `tangent:${purpose}`, 32));
}

const SEALED = Buffer.from('TGS1');

/** AES-256-GCM over bytes too large for a string (a school's backup): `TGS1`, the nonce, the tag, then the data. */
export function sealBytes(plain: Buffer, key: Buffer): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([SEALED, iv, c.getAuthTag(), data]);
}

/** Whether bytes were sealed by `sealBytes` (older backups were kept as they were). */
export function isSealedBytes(b: Buffer): boolean {
  return b.length > 32 && b.subarray(0, 4).equals(SEALED);
}

/** Opens bytes sealed by `sealBytes`; throws if they were changed or the key is not the one they were sealed with. */
export function unsealBytes(b: Buffer, key: Buffer): Buffer {
  const d = createDecipheriv('aes-256-gcm', key, b.subarray(4, 16));
  d.setAuthTag(b.subarray(16, 32));
  return Buffer.concat([d.update(b.subarray(32)), d.final()]);
}

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');

export function signJwt(claims: Record<string, unknown>, secret: string, ttlSeconds: number): string {
  const aud = claims.aud;
  if (typeof aud !== 'string' || !aud) throw new Error('JWT claims must include aud');
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const body = b64({ iss: JWT_ISSUER, ...claims, iat: now, exp: now + ttlSeconds });
  const sig = createHmac('sha256', jwtKey(secret, aud)).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}

export function verifyJwt<T extends Record<string, unknown>>(
  token: string,
  secret: string,
  previous?: string | null,
): (T & { exp: number; iat: number; iss: string; aud: string }) | null {
  const [head, body, sig] = token.split('.');
  if (!head || !body || !sig) return null;
  let header: { alg?: unknown; typ?: unknown };
  try {
    header = JSON.parse(Buffer.from(head, 'base64url').toString('utf8')) as { alg?: unknown; typ?: unknown };
  } catch {
    return null;
  }
  if (header.alg !== 'HS256' || header.typ !== 'JWT') return null;
  let claims: T & { exp: number; iat: number; iss?: unknown; aud?: unknown };
  try {
    claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T & { exp: number; iat: number; iss?: unknown; aud?: unknown };
  } catch {
    return null;
  }
  if (claims.iss !== JWT_ISSUER || typeof claims.aud !== 'string' || !claims.aud) return null;
  if (typeof claims.exp !== 'number' || claims.exp <= Math.floor(Date.now() / 1000)) return null;
  const secrets = [secret, previous].filter((s): s is string => !!s);
  for (const s of secrets) {
    const expected = createHmac('sha256', jwtKey(s, claims.aud)).update(`${head}.${body}`).digest('base64url');
    if (constantTimeEqual(sig, expected)) return claims as T & { exp: number; iat: number; iss: string; aud: string };
  }
  return null;
}

export function maskPhone(phone: string): string {
  const d = phone.replace(/\D/g, '');
  return d.length < 6 ? '••••' : `+${d.slice(0, 2)} ${d.slice(2, 4)}••• ••${d.slice(-3)}`;
}

export function maskEmail(email: string): string {
  const [u, d] = email.split('@');
  return u && d ? `${u.slice(0, 2)}••••@${d}` : '••••';
}

// Authenticator-app codes (RFC 6238 TOTP: SHA-1, 6 digits, 30-second steps), so console staff need no SMS or email provider.
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function newTotpSecret(): string {
  let bits = '';
  for (const b of randomBytes(20)) bits += b.toString(2).padStart(8, '0');
  return bits.match(/.{5}/g)!.map((c) => B32[parseInt(c, 2)]).join('');
}

function base32(secret: string): Buffer {
  const bits = secret.replace(/[\s=-]/g, '').toUpperCase().split('').map((c) => {
    const i = B32.indexOf(c);
    if (i < 0) throw new Error('Not a base32 secret');
    return i.toString(2).padStart(5, '0');
  }).join('');
  return Buffer.from(bits.match(/.{8}/g)?.map((b) => parseInt(b, 2)) ?? []);
}

export function totp(secret: string, at = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = createHmac('sha1', base32(secret)).update(counter).digest();
  const o = h[h.length - 1]! & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** Accepts the current code and the ones either side of it, for clocks a little out. */
export function verifyTotp(secret: string, code: string, at = Date.now()): boolean {
  return [-30_000, 0, 30_000].some((d) => constantTimeEqual(totp(secret, at + d), code));
}

export function totpUri(secret: string, account: string, issuer = 'Tangent'): string {
  return `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}`;
}
