import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { CSRF_HEADER } from './cookies.js';
import { requestLanguage, schoolContext } from '@tangent/tenancy';

/** Routes that take a school's files (a whole student list, a year of attendance as CSV): everything else keeps the small limit. */
// Files sent inside JSON as base64: the wizard's logo (2 MB) in its drafts, review and launch, a signed agreement (5 MB), and
// a connection's key file (512 KB, the Integrations page). The test track's storage takes a gallery video of the usual size.
const BIG_BODIES = /^\/v1\/(students\/import|moving-in\/uploads)$|^\/console\/v1\/schools\/:id\/(import\/(preview|commit)|logo)$|^\/console\/v1\/wizard\/(drafts(\/:id)?|review|launch)$|^\/console\/v1\/compliance\/:id$|^\/console\/v1\/integrations\/connections(\/:id)?$|^\/console\/v1\/vault\/(items\/:id\/files|import|restore)$/;

export interface HttpEnv {
  NODE_ENV: 'development' | 'test' | 'production';
  CORS_ORIGINS: string;
}

/** Per request: the storage's and the server's own addresses, which its page may show pictures from and send files to. */
const reach = new WeakMap<object, string[]>();
const storage = (req: unknown) => (reach.get(req as object) ?? []).join(' ');
/** The console holds the vault and uploads nothing straight to storage: its pages talk to their own address alone. */
const uploads = (req: unknown) => (/^\/console(\/|\?|$)/.test((req as { url: string }).url) ? '' : storage(req));

const CSP = {
  defaultSrc: ["'self'"],
  scriptSrc: ["'self'"],
  // The admin's and the console's two typefaces come from Google Fonts: their stylesheet and the font files.
  styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
  // The school's storage, wherever the console connected it (`uploadsTo`): a page shows its photos (storage on a school's own network
  // may be plain http) and sends files straight to it.
  imgSrc: ["'self'", 'data:', 'blob:', 'https:', storage],
  // A gallery video plays from the same storage; its picture is made from the file still in the browser.
  mediaSrc: ["'self'", 'blob:', 'https:', storage],
  connectSrc: ["'self'", uploads],
  fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
  objectSrc: ["'none'"],
  frameAncestors: ["'none'"],
  baseUri: ["'self'"],
  formAction: ["'self'"],
};

/**
 * Which proxies in front of the server may say who the client is (TRUST_PROXY): how many sit in front (1 for one load balancer, the
 * default), their addresses or ranges ("10.0.0.0/8,127.0.0.1"), or "false" when clients connect straight to the server. Never every
 * proxy: a client writes the left-most X-Forwarded-For itself, and every per-device limit would take its word for its address.
 */
export function trustProxy(value = process.env.TRUST_PROXY): string | false | ((addr: string, hop: number) => boolean) {
  const v = (value ?? '1').trim();
  if (v === 'true') throw new Error('TRUST_PROXY=true lets any client choose its own address. Set the number of proxies in front of the server, or their addresses.');
  if (v === 'false' || v === '0' || v === '') return false;
  if (!/^\d+$/.test(v)) return v;
  // Fastify takes a bare hop count as "trust no one"; this trusts exactly that many hops back from the server, so the client is the
  // address the nearest of them saw, whatever the client wrote further left.
  const hops = Number(v);
  return (_addr: string, hop: number) => hop < hops;
}

/** The Fastify options every server here starts with. */
/** Who a limit counts: an IPv4 address, or an IPv6 one's /64, which one home or phone holds whole and could take a new address from for every try. */
function visitor(ip: string): string {
  if (!ip.includes(':') || /^::ffff:/i.test(ip)) return ip.replace(/^::ffff:/i, '');
  const [head, tail] = ip.split('::').map((x) => x.split(':').filter(Boolean));
  const groups = tail ? [...head!, ...Array<string>(8 - head!.length - tail.length).fill('0'), ...tail] : head!;
  return `${groups.slice(0, 4).join(':')}::/64`;
}

export const fastifyOptions = () => ({ trustProxy: trustProxy(), bodyLimit: 256_000, routerOptions: { maxParamLength: 2048 } });

/**
 * Cookies, security headers, CORS, and a process-wide rate limit. Call once per Fastify instance. `uploadsTo` says where the school
 * admin's pages may send files besides this server (Hub.storageOrigins); the console's pages send none.
 */
export async function registerHttp(app: NestFastifyApplication, env: HttpEnv, uploadsTo?: () => Promise<string[]>): Promise<void> {
  const fastify = app.getHttpAdapter().getInstance();
  await fastify.register(cookie as never);
  // Before any limit reads it, for each of them and the address kept with a sign-in.
  fastify.addHook('onRequest', async (req) => { Object.defineProperty(req, 'ip', { value: visitor(req.ip) }); });
  fastify.addHook('onRequest', async (req) => {
    if (uploadsTo && !/^\/(v1|hooks|health|metrics)(\/|\?|$)/.test(req.url)) reach.set(req.raw, await uploadsTo());
  });
  await fastify.register(helmet as never, {
    contentSecurityPolicy: { directives: CSP },
    hsts: { maxAge: 15_552_000, includeSubDomains: true },
    referrerPolicy: { policy: 'no-referrer' },
    permittedCrossDomainPolicies: false,
    crossOriginEmbedderPolicy: false,
  });
  // Each request runs in its own school context, in the reader's language; the tenant guard adds the school's zone and money.
  // The console is read in English only (AGENTS.md), whatever the browser asks for.
  fastify.addHook('onRequest', (req, _reply, done) => schoolContext.run({ lang: req.url.startsWith('/console/') ? 'en' : requestLanguage(req.headers['accept-language']) }, done));
  fastify.addHook('onRequest', async (_req, reply) => {
    // The library scans barcodes with the camera, and a place is filled in from the device's own position.
    reply.header('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(self), payment=(), usb=()');
  });
  const listed = env.CORS_ORIGINS === '*' ? true : env.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
  const shared = {
    // The plugin's own default is reading and POST only.
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['content-type', 'authorization', 'x-school', CSRF_HEADER],
    exposedHeaders: ['content-disposition', 'retry-after'],
    maxAge: 86400,
  };
  // The test storage is a bucket to a school's page, which may be at an address of its own (schoolSite): its signed link is the
  // whole permission, and no cookie goes with it.
  await fastify.register(cors as never, () => (req: { url: string }, done: (e: null, o: object) => void) => done(null,
    req.url.startsWith('/hooks/sandbox-storage/') ? { ...shared, origin: true, credentials: false } : { ...shared, origin: listed, credentials: env.CORS_ORIGINS !== '*' }));
  await fastify.register(rateLimit as never, {
    global: true,
    // This only stops a flood: a school's whole staff share one address, so do a town's phones, and a provider reports on a whole
    // school's messages from a few. What one person may try (a password, a code, a form) has its own limit on its route.
    // Local runs load every page at four widths from one machine; the limit guards real servers.
    max: env.NODE_ENV !== 'production' ? 10_000 : 3000,
    timeWindow: '1 minute',
    // Pages, their files and the checks that the server is up are not counted: a page without its script is blank.
    allowList: (req: { url: string }) => !/^\/(v1|console\/v1|hooks)\//.test(req.url),
    errorResponseBuilder: () => ({ statusCode: 429, code: 'rate_limited', message: 'Too many tries from this device. Wait a moment and try again.' }),
  });
  // Files uploaded to the test track's storage arrive as whatever they are (images, PDFs): kept as bytes, never parsed.
  fastify.addContentTypeParser('*', { parseAs: 'buffer' }, (_req: unknown, body: Buffer, done: (err: Error | null, body?: Buffer) => void) => done(null, body));
  fastify.addHook('onRoute', (route: { url?: string; bodyLimit?: number }) => {
    // A school's files: a whole student list or a year of attendance as CSV.
    if (route.url && BIG_BODIES.test(route.url)) route.bodyLimit = 26_000_000;
    if (route.url === '/hooks/sandbox-storage/:token') route.bodyLimit = 105_000_000;
  });
}
