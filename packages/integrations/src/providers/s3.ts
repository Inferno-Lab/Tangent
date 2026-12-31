import { disposition } from '@tangent/contracts';
import { call } from '../http.js';
import { presign, signHeaders, type AwsCreds } from '../sigv4.js';
import type { Adapter, Ctx } from '../types.js';

const creds = (c: Ctx): AwsCreds => ({ accessKeyId: String(c.settings.accessKeyId), secretAccessKey: c.secrets.secretAccessKey!, region: String(c.settings.region || 'us-east-1') });
const prefix = (c: Ctx) => String(c.route.prefix ?? '');

/** The bucket's address: virtual-hosted on AWS, path-style when asked (MinIO, some providers). */
function root(settings: Ctx['settings']): string {
  const bucket = String(settings.bucket);
  const endpoint = String(settings.endpoint || `https://s3.${String(settings.region || 'us-east-1')}.amazonaws.com`).replace(/\/$/, '');
  if (settings.pathStyle) return `${endpoint}/${bucket}`;
  const e = new URL(endpoint);
  return `${e.protocol}//${bucket}.${e.host}`;
}
const url = (c: Ctx, key = '') => new URL(`${root(c.settings)}/${prefix(c)}${key}`);

/** A backup or a zip of photos is many megabytes: at least 10 seconds, and as long as it takes at 100 KB a second. */
const timeFor = (bytes: number) => 10_000 + Math.ceil(bytes / 100);

async function signed(c: Ctx, method: string, u: URL, body: Buffer | string = '', headers: Record<string, string> = {}) {
  return call(u.toString(), { method, timeout: timeFor(body.length), headers: signHeaders(creds(c), 's3', method, u, body, headers), body: method === 'GET' || method === 'DELETE' ? undefined : typeof body === 'string' ? body : new Uint8Array(body) });
}

/**
 * What stops a browser on the school's site from uploading here, or null. Uploads go straight from the browser to the bucket, which
 * answers them only when its own CORS rules name the site: something no request from this server can show.
 */
async function browserRefused(c: Ctx, key: string): Promise<string | null> {
  // With a name for each school under our domain (SCHOOL_DOMAIN), one of those is asked for, and the rule names them all.
  const site = new URL(c.siteUrl);
  const names = process.env.SCHOOL_DOMAIN ? `${site.protocol}//*.${process.env.SCHOOL_DOMAIN}` : null;
  const origin = names?.replace('*', 'school') ?? site.origin;
  const { url: to } = await s3.storage!.presignPut(c, key, 'text/plain', 2);
  const res = await fetch(to, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'PUT', 'access-control-request-headers': 'content-type' }, signal: AbortSignal.timeout(10_000) });
  const lists = (name: string, want: string) => (res.headers.get(name) ?? '').toLowerCase().split(',').map((x) => x.trim()).some((x) => x === want || x === '*');
  if (res.ok && lists('access-control-allow-origin', origin.toLowerCase()) && lists('access-control-allow-methods', 'put') && lists('access-control-allow-headers', 'content-type')) return null;
  const rule = [{ AllowedOrigins: names ? [site.origin, names] : [origin], AllowedMethods: ['GET', 'PUT'], AllowedHeaders: ['content-type'], MaxAgeSeconds: 3600 }];
  return `The keys work, but the bucket refuses uploads from ${origin}, so no photo or paper would arrive. Add this to the bucket’s CORS policy, wait half a minute and Test again: ${JSON.stringify(rule)}`;
}

/** Any S3-compatible bucket (AWS, Cloudflare R2, MinIO, DigitalOcean Spaces), signed by hand. */
export const s3: Adapter = {
  storage: {
    origin: (settings) => new URL(root(settings)).origin,
    async presignPut(c, key, mime) {
      return { url: presign(creds(c), 's3', 'PUT', url(c, key), 600), method: 'PUT', headers: { 'content-type': mime } };
    },
    async presignGet(c, key, seconds, filename) {
      const u = url(c, key);
      if (filename) u.searchParams.set('response-content-disposition', disposition(filename));
      return presign(creds(c), 's3', 'GET', u, seconds);
    },
    async put(c, key, body, mime) { await signed(c, 'PUT', url(c, key), body, { 'content-type': mime }); },
    async get(c, key) {
      const u = url(c, key);
      const res = await fetch(u, { headers: signHeaders(creds(c), 's3', 'GET', u, ''), signal: AbortSignal.timeout(300_000) });
      if (!res.ok) throw new Error(`Storage said ${res.status} for that file.`);
      return Buffer.from(await res.arrayBuffer());
    },
    async peek(c, key) {
      const u = url(c, key);
      const res = await fetch(u, { headers: signHeaders(creds(c), 's3', 'GET', u, '', { range: 'bytes=0-63' }), signal: AbortSignal.timeout(30_000) });
      // Every S3 store answers 206 with the whole size; one that ignored the range would send the file, so it is refused unread.
      const bytes = Number(/\/(\d+)$/.exec(res.headers.get('content-range') ?? '')?.[1]);
      if (res.status !== 206 || !bytes) { await res.body?.cancel(); throw new Error(`Storage said ${res.status} for that file.`); }
      return { bytes, start: Buffer.from(await res.arrayBuffer()) };
    },
    async remove(c, key) { await signed(c, 'DELETE', url(c, key)); },
    async usage(c, p) {
      let total = 0;
      let token: string | undefined;
      do {
        const u = url(c);
        u.searchParams.set('list-type', '2');
        u.searchParams.set('prefix', `${prefix(c)}${p}`);
        if (token) u.searchParams.set('continuation-token', token);
        const r = await signed(c, 'GET', u);
        for (const m of r.text.matchAll(/<Size>(\d+)<\/Size>/g)) total += Number(m[1]);
        token = /<IsTruncated>true<\/IsTruncated>/.test(r.text) ? /<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(r.text)?.[1] : undefined;
      } while (token);
      return total;
    },
  },
  async test(c) {
    const key = `.tangent-test-${Date.now()}`;
    try {
      await s3.storage!.put(c, key, Buffer.from('ok'), 'text/plain');
      const back = (await s3.storage!.get(c, key)).toString();
      await s3.storage!.remove(c, key);
      if (back === 'ok') {
        const refused = await browserRefused(c, key);
        if (refused) return { ok: false, detail: refused };
      }
      return back === 'ok' ? { ok: true, detail: `Wrote, read and deleted a file in “${String(c.settings.bucket)}”, and it takes uploads from ${new URL(c.siteUrl).origin}.` } : { ok: false, detail: 'The file read back differently.' };
    } catch (e) {
      return { ok: false, detail: (e as Error).message };
    }
  },
};
