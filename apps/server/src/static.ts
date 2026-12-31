import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import { Catch, NotFoundException, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { schoolSite, type Registry, type schoolOfHost } from '@tangent/tenancy';

const here = path.dirname(fileURLToPath(import.meta.url));
const API_PREFIXES = ['/v1/', '/console/v1/', '/health', '/metrics'];

/**
 * The test track serves the school admin at the root and the console under /console/ from the same process, so there is one address
 * to open and nothing to wire between sites. Each is a single-page app: any other path gets its index.html. Returns what it serves.
 */
export async function serveFrontends(app: NestFastifyApplication, pages: SchoolPages): Promise<string[]> {
  const admin = process.env.ADMIN_DIST ?? path.resolve(here, '../../admin/dist');
  const console_ = process.env.CONSOLE_DIST ?? path.resolve(here, '../../console/dist');
  const served: string[] = [];
  const fastify = app.getHttpAdapter().getInstance();
  // @fastify/static 9+ passes Fastify's reply here, not Node's response (the old res.setHeader crashed every page).
  const setHeaders = (reply: { header: (k: string, v: string) => unknown }, file: string) => {
    // Hashed files never change; the page that points at them must be fetched fresh.
    reply.header('cache-control', /[\\/]assets[\\/]/.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache');
  };
  let first = true;
  for (const [root, prefix] of [[console_, '/console/'], [admin, '/']] as const) {
    if (!existsSync(path.join(root, 'index.html'))) continue;
    await fastify.register(fastifyStatic as never, { root, prefix, index: false, wildcard: false, decorateReply: first, setHeaders });
    first = false;
    served.push(prefix);
  }
  if (served.length) app.useGlobalFilters(new SpaFallback(served, { '/console/': console_, '/': admin }, pages));
  return served;
}

/** An address no route knows: a page address gets the app's index.html so its own router can answer, anything else gets the API's plain 404. */
@Catch(NotFoundException)
class SpaFallback implements ExceptionFilter {
  constructor(private readonly served: string[], private readonly roots: Record<string, string>, private readonly pages: SchoolPages) {}

  async catch(_: NotFoundException, host: ArgumentsHost): Promise<void> {
    const http = host.switchToHttp();
    const req = http.getRequest<{ method: string; url: string; host: string }>();
    const reply = http.getResponse<{ code: (n: number) => { send: (b: unknown) => void }; header: (k: string, v: string) => unknown }>();
    const url = req.url.split('?')[0]!;
    const wantsPage = (req.method === 'GET' || req.method === 'HEAD') && !API_PREFIXES.some((p) => url.startsWith(p)) && !/\.[a-z0-9]{2,5}$/i.test(url);
    const spa = url.startsWith('/console') && this.served.includes('/console/') ? '/console/' : this.served.includes('/') ? '/' : null;
    const own = wantsPage && spa === '/' ? await this.pages.page(path.join(this.roots[spa]!, 'index.html'), req.host, url).catch(() => null) : null;
    if (own) {
      reply.header('cache-control', 'no-cache');
      reply.header('content-type', 'text/html; charset=utf-8');
      reply.code(200).send(own);
      return;
    }
    if (wantsPage && spa) {
      (reply.header('cache-control', 'no-cache') as { sendFile: (f: string, root: string) => unknown }).sendFile('index.html', this.roots[spa]!);
      return;
    }
    reply.code(404).send({ code: 'not_found', message: 'That address does not exist.' });
  }
}

export type SchoolPages = ReturnType<typeof schoolPages>;
const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const PATH = /^\/s\/([a-z][a-z0-9-]{2,30}[a-z0-9])(?=[/?]|$)/i;

/**
 * The admin's page as a school's own: its name and logo on the tab from the first paint, and which school it is when the address
 * is the school's (the page reads `meta[name=school]`: apps/admin/src/app/school.ts).
 */
export function schoolPages(registry: Pick<Registry, 'school'>, base: string, atSchool: (host: string) => ReturnType<typeof schoolOfHost>) {
  return {
    /** The index.html for this address, or null: the plain one. A name that is no school keeps its place, so its page can say so. */
    async page(index: string, host: string, url: string): Promise<string | null> {
      const at = atSchool(host);
      const name = at?.name ?? PATH.exec(url)?.[1]?.toLowerCase();
      if (!name) return null;
      const school = await registry.school(name);
      if (!school && (!at || at.own)) return null;
      const html = readFileSync(index, 'utf8');
      const head = at ? `<meta name="school" content="${attr(school?.slug ?? name)}" />` : '';
      if (school?.status !== 'live') return html.replace('<title>', () => `${head}<title>`);
      return html.replace(/<title>[^<]*<\/title>/, () => `${head}<title>${attr(school.name)}</title>`)
        .replace(/<link rel="icon"[^>]*>/, () => `<link rel="icon" href="/v1/brand/icon/${school.slug}" />`);
    },
    /** With names under our domain, a page at /s/<name> moves to that school's own address: older links and printed codes go on working. */
    async moved(url: string): Promise<string | null> {
      const m = process.env.SCHOOL_DOMAIN ? PATH.exec(url) : null;
      const school = m && await registry.school(m[1]!.toLowerCase());
      const site = school && schoolSite(base, { webAddress: school.webAddress });
      return !site || PATH.test(new URL(site).pathname) ? null : `${site}${url.slice(m[0].length) || '/'}`;
    },
  };
}
