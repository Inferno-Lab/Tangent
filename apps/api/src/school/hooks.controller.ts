import { All, Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query, Req, Res } from '@nestjs/common';
import { textLang, tx, CONSOLE_HUE, WEB_NEUTRALS, hueTokens, type HueMode, fmtMoney, currencyDigits, appIdFor } from '@tangent/contracts';
import { MAIL_LOGO, readLink, sandboxLink } from '@tangent/integrations';
import { schoolContext } from '@tangent/tenancy';
import { ApiError, disposition, forbidden } from '@tangent/nest-kit';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Public } from '../auth/guards.js';
import { ENV, type Env } from '../env.js';
import { NoTenant, TenantService } from '../tenancy/tenant.js';
import { HubService } from './hub.service.js';
import { StaffTimeService } from './staff-time.js';
import { PaymentsService } from './payments.service.js';
import { DocumentsService } from './documents.service.js';
import { FamilyService } from './family.service.js';
import { YearResultsService } from './year-results.service.js';
import { CertificatesService } from './certificates.service.js';
import { PayrollService } from './payroll.js';
import { ProgressService } from './progress.service.js';
import { sendPdf } from './pdf.js';
import { calendarFile, type CalEvent } from './ics.js';

/** A document a family opens outside the app (docLink): the school, which document, whose children it may show, the reader's language. */
export type DocLink = { p: 'doc'; slug: string; kind: 'receipt' | 'report' | 'certificate' | 'yearCard' | 'feeStatement' | 'admitCard' | 'progressCard'; id: string; exam?: string; year?: number; kids: string[] | null; lang: string }
  | { p: 'doc'; slug: string; kind: 'ics'; events: CalEvent[]; zone: string }
  // A member of staff's own paid payslip.
  | { p: 'doc'; slug: string; kind: 'payslip'; id: string; own: string; lang: string }
  // A week of lessons, built when it is opened (the link only says whose).
  | { p: 'doc'; slug: string; kind: 'lessons'; classId?: string; teacherId?: string; kids?: string[] };

const LOGO = Buffer.from(MAIL_LOGO, 'base64');

type Raw = FastifyRequest & { rawBody?: Buffer };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A page for a browser outside the app (the test checkout, the page after paying), in Tangent's look. Server-rendered: no admin styles here. */
function page(title: string, body: string): string {
  const vars = (m: HueMode) => { const c = { ...hueTokens(CONSOLE_HUE, m), ...WEB_NEUTRALS[m] }; return `--bg:${c.bg};--s1:${c.s1};--s2:${c.s2};--line:${c.line2};--ink:${c.t1};--ink2:${c.t2};--brand:${c.brand};--on:${c['on-brand']}`; };
  return `<!doctype html><html lang="${textLang()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>${esc(title)}</title>
<style>:root{${vars('light')}}@media screen and (prefers-color-scheme:dark){:root{${vars('dark')}}}
body{margin:0;font:16px/1.55 Manrope,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--ink);display:grid;place-content:center;justify-items:center;gap:20px;min-height:100vh;padding:20px;box-sizing:border-box}
main{width:min(420px,100%);padding:32px;box-sizing:border-box;background:var(--s1);border-radius:24px}h1{font-size:24px;line-height:1.25;letter-spacing:-.02em;margin:0 0 8px}p{margin:0 0 20px;color:var(--ink2)}p:last-child{margin:0}.amt{font-size:34px;font-weight:700;letter-spacing:-.03em;margin:8px 0 16px}
.note{font-size:13px;padding:12px 16px;border-radius:14px;background:var(--s2);color:var(--ink2);margin-bottom:20px}
form{display:flex;flex-wrap:wrap;gap:10px}button,a.btn{flex:1;font:700 15px/1.2 inherit;font-family:inherit;min-height:46px;padding:12px 18px;box-sizing:border-box;border-radius:999px;border:1.5px solid var(--line);background:var(--s1);color:var(--ink);cursor:pointer;text-align:center;text-decoration:none}
button.go{background:var(--brand);border-color:var(--brand);color:var(--on)}footer{display:flex;align-items:center;gap:10px;font-weight:700;font-size:14px}footer img{width:32px;height:32px}</style></head><body><main>${body}</main><footer><img src="/hooks/mail/tangent.gif" alt="">Tangent</footer></body></html>`;
}

/**
 * Everything a third party or a family's browser calls without signing in: provider webhooks (each address carries a secret token
 * and the provider's own signature is checked), the test track's checkout and file links (signed, short-lived), and the page a
 * family lands on after paying.
 */
/** A page with a heading and a line of text (both escaped), and whatever goes under them. */
function card(title: string, text: string, more = ''): string {
  return page(title, `<h1>${esc(title)}</h1><p>${esc(text)}</p>${more}`);
}

@Controller('hooks')
@Public()
@NoTenant()
export class HooksController {
  constructor(
    private readonly hubs: HubService,
    private readonly payments: PaymentsService,
    private readonly progress: ProgressService,
    private readonly tenants: TenantService,
    private readonly docs: DocumentsService,
    private readonly family: FamilyService,
    private readonly certificates: CertificatesService,
    private readonly staffTime: StaffTimeService,
    private readonly yearResults: YearResultsService,
    private readonly payroll: PayrollService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** The animated logo in every email's signature (and on these pages). */
  @Get('mail/tangent.gif')
  mailLogo(@Res() reply: FastifyReply): void {
    void reply.type('image/gif').header('cache-control', 'public, max-age=31536000').header('cross-origin-resource-policy', 'cross-origin').send(LOGO);
  }

  /** A receipt or report card opened outside the app from a signed, ten-minute link the app asked for (FamilyController.docLink). */
  @Get('doc/:token')
  async doc(@Param('token') token: string, @Res() reply: FastifyReply): Promise<void> {
    const d = readLink<DocLink>(this.env.SECRETS_KEY, token);
    if (!d || d.p !== 'doc') { void reply.code(410).type('text/html').send(card(tx('This link has expired'), tx('Go back to the app and open it again.'))); return; }
    // A calendar file the phone opens in its own calendar app.
    const ics = (events: CalEvent[], zone: string) => void reply.type('text/calendar; charset=utf-8').header('content-disposition', 'attachment; filename="school.ics"').send(calendarFile(events, zone, token.slice(-12)));
    if (d.kind === 'ics') return ics(d.events, d.zone);
    const t = await this.tenants.resolve(d.slug);
    if (d.kind === 'lessons') return ics(await this.family.lessonEvents(t, d), t.info.timezone);
    const store = schoolContext.getStore();
    if (store) store.lang = d.lang;
    if (d.kind === 'payslip') return sendPdf(reply, await this.payroll.payslipPdf(t, d.id, d.own));
    sendPdf(reply, d.kind === 'receipt' ? await this.docs.receipt(t, d.id, d.kids) : d.kind === 'feeStatement' ? await this.docs.feeStatement(t, d.id, d.year!, d.kids) : d.kind === 'yearCard' ? await this.yearResults.card(t, d.id, d.exam!) : d.kind === 'certificate' ? await this.certificates.pdf(t, d.id, d.kids) : d.kind === 'progressCard' ? await this.progress.familyPdf(t, d.kids ?? [], d.id, d.exam ?? '') : d.kind === 'admitCard' ? await this.docs.admitCards(t, d.exam!, d.id, d.kids) : await this.docs.reportCard(t, d.exam!, d.id, d.kids ?? [d.id]));
  }

  // ── The school's app, from the QR code on a welcome letter ─────────────────

  /**
   * Sends a phone to the school's app in its own store (Google Play by the package name, the App Store by the link the last iPhone
   * build reported); a computer, or a phone whose store has no listing yet, gets a page with what there is.
   */
  @Get('app/:slug')
  async app(@Param('slug') slug: string, @Req() req: FastifyRequest, @Res() res: FastifyReply) {
    const info = await this.tenants.registry.school(slug);
    if (!info) return res.status(404).type('text/html').send(card(tx('We could not find that school'), tx('Check the letter and try again.')));
    const builds = (await this.tenants.registry.pool.query<{ platform: string; url: string | null; store: string | null }>(
      "select distinct on (b.platform) b.platform, b.url, b.store from builds b where b.school_id = $1 and b.status = 'done' order by b.platform, b.created_at desc", [info.id])).rows;
    const played = builds.find((b) => b.platform === 'android');
    const android = played ? `https://play.google.com/store/apps/details?id=${played.store || appIdFor(slug)}` : null;
    const ios = builds.find((b) => b.platform === 'ios' && b.url?.startsWith('https://'))?.url ?? null;
    const ua = String(req.headers['user-agent'] ?? '');
    const go = /android/i.test(ua) ? android : /iphone|ipad|ipod/i.test(ua) ? ios : null;
    if (go) return res.redirect(go, 302);
    const links = [android && `<a class="btn" href="${esc(android)}">Google Play</a>`, ios && `<a class="btn" href="${esc(ios)}">App Store</a>`].filter(Boolean).join('');
    return res.type('text/html').send(links
      ? card(info.name, tx('Get the school’s app on your phone.'), `<form>${links}</form>`)
      : card(info.name, tx('The school’s app is not in the stores yet. The school will tell you when it is.')));
  }

  // ── The test track's checkout ──────────────────────────────────────────────

  @Get('sandbox-pay/:token')
  sandboxPay(@Param('token') token: string, @Res() reply: FastifyReply): void {
    const d = sandboxLink<{ amount: number; cur?: string; desc: string }>(this.env.SECRETS_KEY, token);
    if (!d) { void reply.code(410).type('text/html').send(card(tx('This payment link has expired'), tx('Go back to the app and try again.'))); return; }
    void reply.type('text/html').send(card(tx('Test payment'), d.desc, `<div class="amt">${esc(fmtMoney(d.amount / 10 ** currencyDigits(d.cur ?? 'USD'), d.cur ?? 'USD'))}</div>
<div class="note">${esc(tx('This is Tangent’s test checkout. No money moves: choose what the bank would say.'))}</div>
<form method="post"><button name="outcome" value="failed">${esc(tx('Payment fails'))}</button><button class="go" name="outcome" value="paid">${esc(tx('Pay'))}</button></form>`));
  }

  @Post('sandbox-pay/:token') @HttpCode(303)
  async sandboxPaid(@Param('token') token: string, @Body() body: { outcome?: string }, @Res() reply: FastifyReply): Promise<void> {
    const d = sandboxLink<{ linkId: string; ref: string; amount: number; back: string }>(this.env.SECRETS_KEY, token);
    if (!d) { void reply.code(410).type('text/html').send(card(tx('This payment link has expired'), tx('Go back to the app and try again.'))); return; }
    await this.payments.apply({ kind: body?.outcome === 'paid' ? 'paid' : 'failed', reference: d.ref, providerPaymentId: `sbp_${d.linkId}`, amountMinor: d.amount, method: 'upi' });
    void reply.redirect(d.back, 303);
  }

  /** Where the provider sends the family after paying. The app is polling the order; this page says what happened. */
  @Get('paid/:school/:order')
  async paid(@Param('school') slug: string, @Param('order') orderId: string, @Res() reply: FastifyReply): Promise<void> {
    const o = await this.tenants.resolve(slug).then((t) => t.pool.query<{ status: string; enquiry_id: string | null }>('select status, enquiry_id from payment_orders where id = $1', [orderId])).then((r) => r.rows[0]).catch(() => undefined);
    const status = o?.status;
    // An application's fee: the family has no app yet, so the page is the whole answer.
    if (o?.enquiry_id) {
      const [title, text] = status === 'paid' ? [tx('Payment received'), tx('Thank you. The school has your application fee and will be in touch.')]
        : status === 'failed' ? [tx('Payment did not go through'), tx('No money was taken. Open the payment link again to try once more, or pay at the school office.')]
        : [tx('Checking your payment'), tx('This takes a few seconds. Reload this page to see whether it went through.')];
      void reply.type('text/html').send(card(title, text));
      return;
    }
    const [title, text] = status === 'paid' ? [tx('Payment received'), tx('Thank you. The receipt is in the app.')]
      : status === 'failed' ? [tx('Payment did not go through'), tx('No money was taken. Go back to the app to try again.')]
      : status === 'review' ? [tx('Payment received'), tx('This fee had already been settled, so the school office will refund the payment or put it towards another fee.')]
      : [tx('Checking your payment'), tx('This takes a few seconds. The app shows the receipt as soon as the bank confirms.')];
    void reply.type('text/html').send(card(title!, text!, `<form><a class="btn" href="tangent://open/fees">${esc(tx('Back to the app'))}</a></form>`));
  }

  // ── The test track's file storage ──────────────────────────────────────────

  @Get('sandbox-storage/:token')
  async sandboxGet(@Param('token') token: string, @Req() req: Raw, @Res() reply: FastifyReply): Promise<void> {
    const d = sandboxLink<{ p: string; key: string; name: string | null }>(this.env.SECRETS_KEY, token);
    if (!d || d.p !== 'get') { void reply.code(403).send('This link has expired.'); return; }
    const { rows } = await this.hubs.hub.o.pool.query('select mime, data from sandbox_files where key = $1', [d.key]);
    if (!rows[0]) { void reply.code(404).send('Not found'); return; }
    if (d.name) void reply.header('content-disposition', disposition(d.name));
    // A signed link is its own permission: the admin, the app and a printed page may show it from another address.
    void reply.header('cross-origin-resource-policy', 'cross-origin').header('access-control-allow-origin', '*').header('cache-control', 'private, max-age=300').header('accept-ranges', 'bytes').type(rows[0].mime);
    // A video plays by asking for its parts (an iPhone plays none without them), as every real storage answers.
    const data = rows[0].data as Buffer;
    const m = /^bytes=(\d+)-(\d*)$/.exec(String(req.headers.range ?? ''));
    const from = Number(m?.[1]);
    const to = m?.[2] ? Math.min(Number(m[2]), data.length - 1) : data.length - 1;
    if (m && from <= to) void reply.code(206).header('content-range', `bytes ${from}-${to}/${data.length}`).send(data.subarray(from, to + 1));
    else void reply.send(data);
  }

  @Put('sandbox-storage/:token') @HttpCode(200)
  async sandboxPut(@Param('token') token: string, @Req() req: Raw): Promise<{ ok: true }> {
    const d = sandboxLink<{ p: string; key: string; mime: string; max: number }>(this.env.SECRETS_KEY, token);
    const body = req.rawBody ?? (Buffer.isBuffer(req.body) ? req.body : null);
    if (!d || d.p !== 'put') throw forbidden('This upload link has expired. Start the upload again.');
    if (!body || body.length > d.max) throw new ApiError('validation', 'The file is larger than allowed.');
    await this.hubs.hub.o.pool.query('insert into sandbox_files (key, mime, data) values ($1,$2,$3) on conflict (key) do update set mime = excluded.mime, data = excluded.data, at = now()', [d.key, d.mime, body]);
    return { ok: true };
  }

  /** An attendance machine is one school's: its connection names the school, and the punches go into its staff attendance. */
  private async punches(schoolId: string | null, list: { person: string; at: string }[]): Promise<string> {
    const s = schoolId ? await this.hubs.schoolPool(schoolId) : null;
    if (!s) return 'An attendance machine is connected for one school: connect it for the school.';
    const r = await this.staffTime.punches(await this.tenants.resolve(s.slug), list);
    return `${r.applied} applied${r.unknown.length ? ` · not on the machine list: ${r.unknown.join(', ')}` : ''}${r.future ? ` · ${r.future} timed after now, left: check the machine's clock` : ''}`;
  }

  // ── Provider webhooks ──────────────────────────────────────────────────────

  @All(':connection/:token')
  async inbound(@Param('connection') conn: string, @Param('token') token: string, @Query() query: Record<string, string>, @Req() req: Raw, @Res() reply: FastifyReply): Promise<void> {
    const raw = req.rawBody ?? (Buffer.isBuffer(req.body) ? req.body : Buffer.from(typeof req.body === 'string' ? req.body : req.body ? JSON.stringify(req.body) : ''));
    const res = await this.hubs.hub.inbound(conn, token, { headers: req.headers, raw, query });
    const notes: string[] = [];
    for (const ev of res.payments ?? []) notes.push(await this.payments.apply(ev, res.connection?.schoolId ?? null).catch((e: Error) => `Could not apply: ${e.message}`));
    if (res.punches?.length) notes.push(await this.punches(res.connection?.schoolId ?? null, res.punches).catch((e: Error) => `Could not apply: ${e.message}`));
    if (notes.length) await this.hubs.hub.o.pool.query("update integration_hook_events set summary = left(summary || ' · ' || $2, 300) where id = (select id from integration_hook_events where connection_id = $1 order by at desc limit 1)", [conn, notes.join(' · ')]);
    if (res.reply) { void reply.code(res.reply.status).type('text/plain').send(res.reply.body); return; }
    void reply.code(res.ok ? 200 : 400).send({ ok: res.ok });
  }
}
