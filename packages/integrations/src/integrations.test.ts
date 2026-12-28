import { createHmac, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { brevo } from './providers/email.js';
import { fcm } from './providers/fcm.js';
import { customHttp } from './providers/generic.js';
import { googleMaps } from './providers/maps.js';
import { razorpay, upi } from './providers/payments.js';
import { readPunches } from './providers/platform.js';
import { checkoutCom, gocardless, nagerDate, stripe, vonage } from './providers/regional.js';
import { s3 } from './providers/s3.js';
import { keepsValues } from './providers/translation.js';
import { metaCloud } from './providers/whatsapp.js';
import { readLink, signLink } from './token.js';
import { e164, fill, segments, type Ctx } from './types.js';

const ctx = (settings: Record<string, unknown> = {}, secrets: Record<string, string> = {}): Ctx =>
  ({ connectionId: 'con_1', settings, secrets, route: {}, pool: { query: async () => ({ rows: [], rowCount: 0 }) }, schoolSlug: 'greenfield', baseUrl: 'http://x', siteUrl: 'https://school.example', signKey: 'k'.repeat(32) });
const req = (body: string, headers: Record<string, string> = {}, query: Record<string, string> = {}) => ({ raw: Buffer.from(body), headers, query });

describe('message helpers', () => {
  it('counts SMS parts the way carriers bill them', () => {
    expect(segments('a'.repeat(160))).toBe(1);
    expect(segments('a'.repeat(161))).toBe(2);
    expect(segments('क'.repeat(70))).toBe(1);
    expect(segments('क'.repeat(71))).toBe(2);
  });
  it('fills placeholders, escaping for JSON bodies', () => {
    expect(fill('Hi {name}, {vars.code}', { name: 'Asha', code: '42' })).toBe('Hi Asha, 42');
    expect(fill('{"t":"{text}"}', { text: 'say "hi"' }, true)).toBe('{"t":"say \\"hi\\""}');
    expect(fill('{missing}', {})).toBe('{missing}');
    expect(e164('+91 98220 11002')).toBe('919822011002');
  });
  it('signs links that expire and cannot be forged', () => {
    const t = signLink('key', { p: 'get', key: 'a' }, 60);
    expect(readLink('key', t)).toMatchObject({ p: 'get', key: 'a' });
    expect(readLink('other', t)).toBeNull();
    expect(readLink('key', `${t.split('.')[0]}x.${t.split('.')[1]}`)).toBeNull();
    expect(readLink('key', signLink('key', { p: 'get' }, -1))).toBeNull();
  });
});

describe('webhooks', () => {
  it('accepts a Razorpay payment only with the right signature', async () => {
    const body = JSON.stringify({ event: 'payment_link.paid', payload: { payment: { entity: { id: 'pay_1', amount: 120000, method: 'upi' } }, payment_link: { entity: { reference_id: 'greenfield:ord_1' } } } });
    const c = ctx({}, { webhookSecret: 'whsec' });
    const bad = await razorpay.inbound!(c, req(body, { 'x-razorpay-signature': 'nope' }));
    expect(bad.ok).toBe(false);
    expect(bad.reply?.status).toBe(401);
    const good = await razorpay.inbound!(c, req(body, { 'x-razorpay-signature': createHmac('sha256', 'whsec').update(body).digest('hex') }));
    expect(good.payments).toEqual([{ kind: 'paid', reference: 'greenfield:ord_1', providerPaymentId: 'pay_1', amountMinor: 120000, method: 'upi' }]);
  });
  it('writes a UPI link every UPI app reads: the exact rupees, plain letters, and the school’s own ID', async () => {
    const link = (extra: Record<string, unknown> = {}) => upi.payments!.createLink(ctx({ vpa: 'school@bank', payee: 'St. Mary & Co', merchantCode: '8211' }),
      { amountMinor: 123450, currency: 'INR', reference: 'greenfield:ord_a-1', description: 'फ़ीस Term 1 · Aarav', customer: { name: 'A' }, callbackUrl: 'x', expiresAt: new Date(), ...extra });
    expect(await link()).toEqual({ linkId: 'orda1', url: 'upi://pay?pa=school%40bank&pn=St.%20Mary%20%26%20Co&mc=8211&tr=orda1&tn=Term%201%20Aarav&am=1234.50&cu=INR' });
    expect((await link({ description: 'फ़ीस' })).url).toContain('&tn=School%20fee&');
    await expect(link({ currency: 'USD' })).rejects.toThrow(/rupees/);
    expect((await upi.test!(ctx({ vpa: 'school@bank' }))).ok).toBe(true);
    for (const vpa of ['', 'school', 'school bank', 'a@b&pa=thief@bank']) expect((await upi.test!(ctx({ vpa }))).ok).toBe(false);
  });
  it('answers Meta’s verify challenge and checks its signature', async () => {
    const c = ctx({ verifyToken: 'vt' }, { appSecret: 'app' });
    expect((await metaCloud.inbound!(c, req('', {}, { 'hub.mode': 'subscribe', 'hub.verify_token': 'vt', 'hub.challenge': '123' }))).reply).toEqual({ status: 200, body: '123' });
    expect((await metaCloud.inbound!(c, req('', {}, { 'hub.mode': 'subscribe', 'hub.verify_token': 'no', 'hub.challenge': '123' }))).reply?.status).toBe(403);
    const body = JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id: 'wamid.1', status: 'read' }] } }] }] });
    expect((await metaCloud.inbound!(c, req(body, { 'x-hub-signature-256': 'sha256=bad' }))).ok).toBe(false);
    const ok = await metaCloud.inbound!(c, req(body, { 'x-hub-signature-256': `sha256=${createHmac('sha256', 'app').update(body).digest('hex')}` }));
    expect(ok.deliveries).toEqual([{ providerId: 'wamid.1', status: 'read', error: undefined }]);
  });
  it('reads a custom provider’s delivery reports through its mapping', async () => {
    const c = ctx({ statusWebhook: true, statusIdPath: 'msg.id', statusPath: 'state', statusMap: '{"DELIVRD":"delivered","UNDELIV":"failed"}' });
    const r = await customHttp.inbound!(c, req(JSON.stringify([{ msg: { id: 'a' }, state: 'DELIVRD' }, { msg: { id: 'b' }, state: 'UNDELIV' }, { msg: { id: 'c' }, state: 'WEIRD' }])));
    expect(r.deliveries).toEqual([{ providerId: 'a', status: 'delivered' }, { providerId: 'b', status: 'failed' }]);
  });
});

describe('translation drafts', () => {
  it('keeps a draft only when its values and words are all still there', () => {
    expect(keepsValues('Add {name} to {@class}', 'Ajouter {name} à {@class}')).toBe(true);
    expect(keepsValues('Add {name} to {@class}', 'Ajouter {nom} à {@class}')).toBe(false);
    expect(keepsValues('{n, plural, one {# book} other {# books}}', '{n, plural, one {# livre} many {# livres} other {# livres}}')).toBe(true);
    expect(keepsValues('Save', '')).toBe(false);
    // The app's own placeholders.
    expect(keepsValues('@n files from @name', '@name के @n फ़ाइल')).toBe(true);
    expect(keepsValues('@n files from @name', '@n फ़ाइल')).toBe(false);
  });
});

describe('regional providers', () => {
  it('accepts a Stripe payment only when signed in the last five minutes', async () => {
    const body = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_1', client_reference_id: 'greenfield:ord_1', payment_intent: 'pi_1', amount_total: 4500, payment_status: 'paid', payment_method_types: ['card'] } } });
    const c = ctx({}, { webhookSecret: 'whsec_x' });
    const sign = (t: number) => `t=${t},v1=${createHmac('sha256', 'whsec_x').update(`${t}.${body}`).digest('hex')}`;
    const now = Math.floor(Date.now() / 1000);
    expect((await stripe.inbound!(c, req(body, { 'stripe-signature': sign(now - 600) }))).ok).toBe(false);
    expect((await stripe.inbound!(c, req(body, { 'stripe-signature': 't=1,v1=nope' }))).ok).toBe(false);
    const good = await stripe.inbound!(c, req(body, { 'stripe-signature': sign(now) }));
    expect(good.payments).toEqual([{ kind: 'paid', reference: 'greenfield:ord_1', providerPaymentId: 'pi_1', amountMinor: 4500, method: 'card' }]);
    // An unpaid session (a bank debit still clearing) is not a payment yet.
    const pending = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_2', payment_status: 'unpaid', amount_total: 100 } } });
    const t = now;
    expect((await stripe.inbound!(c, req(pending, { 'stripe-signature': `t=${t},v1=${createHmac('sha256', 'whsec_x').update(`${t}.${pending}`).digest('hex')}` }))).payments).toEqual([]);
  });
  it('checks Checkout.com and GoCardless signatures', async () => {
    const body = JSON.stringify({ type: 'payment_captured', data: { id: 'pay_1', reference: 'greenfield:ord_2', amount: 12500 } });
    const c = ctx({}, { webhookSecret: 'sec' });
    expect((await checkoutCom.inbound!(c, req(body, { 'cko-signature': 'nope' }))).ok).toBe(false);
    expect((await checkoutCom.inbound!(c, req(body, { 'cko-signature': createHmac('sha256', 'sec').update(body).digest('hex') }))).payments)
      .toEqual([{ kind: 'paid', reference: 'greenfield:ord_2', providerPaymentId: 'pay_1', amountMinor: 12500, method: 'card' }]);
    const gc = JSON.stringify({ events: [] });
    expect((await gocardless.inbound!(c, req(gc, { 'webhook-signature': 'nope' }))).ok).toBe(false);
    expect((await gocardless.inbound!(c, req(gc, { 'webhook-signature': createHmac('sha256', 'sec').update(gc).digest('hex') }))).ok).toBe(true);
  });
  it('reads a Vonage delivery receipt', async () => {
    const r = await vonage.inbound!(ctx(), req('', {}, { messageId: 'm1', status: 'delivered', 'err-code': '0' }));
    expect(r.deliveries).toEqual([{ providerId: 'm1', status: 'delivered', error: undefined }]);
  });
});

describe('public holidays', () => {
  it('keeps the nationwide ones and treats an unknown country as none', async () => {
    const reply = (body: unknown, status = 200) => vi.fn(async () => new Response(body === null ? '' : JSON.stringify(body), { status }));
    vi.stubGlobal('fetch', reply([{ date: '2026-12-25', name: 'Christmas Day', global: true }, { date: '2026-03-17', name: 'Saint Patrick’s Day', global: false, counties: ['GB-NIR'] }]));
    expect(await nagerDate.holidays!(ctx(), 'GB', 2026)).toEqual([{ date: '2026-12-25', name: 'Christmas Day' }]);
    vi.stubGlobal('fetch', reply({ title: 'Not Found' }, 404));
    expect(await nagerDate.holidays!(ctx(), 'ZZ', 2026)).toEqual([]);
    vi.unstubAllGlobals();
  });
});

describe('Brevo', () => {
  it('sends with the key in its header and the sender named as the From says', async () => {
    const sent = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ messageId: '<m1@brevo>' }), { status: 201 }));
    vi.stubGlobal('fetch', sent);
    const c = ctx({ from: 'Sunrise Valley <office@sunrisevalley.example>' }, { apiKey: 'xkeysib-abc' });
    const r = await brevo.email!(c, { to: 'parent@example.org', subject: 'Fees', text: 'A fee is due.', vars: {}, messageKey: 'fees.reminder' });
    expect(r.providerId).toBe('<m1@brevo>');
    const [url, init] = sent.mock.calls[0]!;
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect((init!.headers as Record<string, string>)['api-key']).toBe('xkeysib-abc');
    expect(JSON.parse(String(init!.body))).toMatchObject({ sender: { name: 'Sunrise Valley', email: 'office@sunrisevalley.example' }, to: [{ email: 'parent@example.org' }], subject: 'Fees', textContent: 'A fee is due.' });
    vi.unstubAllGlobals();
  });
});

describe('attendance machines', () => {
  it('reads punches as lines or JSON, and leaves out what names no one or no time', () => {
    const lines = readPunches({ format: 'lines' }, '1042\t2026-11-20 08:02:11\r\nE-7,2026-11-20T17:30:00+05:30\n\n\t2026-11-20 08:00\nbad id!\t2026-11-20 08:00\n1043\tyesterday');
    expect(lines).toEqual([{ person: '1042', at: '2026-11-20 08:02:11' }, { person: 'E-7', at: '2026-11-20T17:30:00+05:30' }]);
    const json = readPunches({ format: 'json', listPath: 'data.logs', personPath: 'pin', timePath: 'at' }, JSON.stringify({ data: { logs: [{ pin: 7, at: '2026-11-20 08:00:00' }, { pin: 8 }] } }));
    expect(json).toEqual([{ person: '7', at: '2026-11-20 08:00:00' }]);
    expect(() => readPunches({ format: 'json', listPath: 'nope' }, '{}')).toThrow(/list of punches/);
    expect(() => readPunches({ format: 'json' }, 'not json')).toThrow(/not JSON/);
  });
});

// What only a real provider refuses: the test track accepts it all, so each is played here as the provider answers it.
describe('what the test track cannot show', () => {
  const answers = (fn: (url: string, init: RequestInit) => Response) => { const f = vi.fn(async (u: string | URL, i: RequestInit = {}) => fn(String(u), i)); vi.stubGlobal('fetch', f); return f; };
  const store = ctx({ endpoint: 'https://acc.r2.cloudflarestorage.com', region: 'auto', bucket: 'files', accessKeyId: 'a' }, { secretAccessKey: 'b' });

  it('passes a bucket only when a browser on the school’s site may upload to it', async () => {
    let cors: Record<string, string> = {};
    const f = answers((_u, i) => (i.method === 'OPTIONS' ? new Response(null, { status: cors['access-control-allow-origin'] ? 204 : 403, headers: cors }) : new Response('ok')));
    const refused = await s3.test(store, {});
    expect(refused.ok).toBe(false);
    expect(refused.detail).toContain('"AllowedOrigins":["https://school.example"]');
    const asked = f.mock.calls.find(([, i]) => i?.method === 'OPTIONS')!;
    expect(asked[1]!.headers).toMatchObject({ origin: 'https://school.example', 'access-control-request-method': 'PUT' });
    cors = { 'access-control-allow-origin': 'https://other.example', 'access-control-allow-methods': 'PUT', 'access-control-allow-headers': 'content-type' };
    expect((await s3.test(store, {})).ok).toBe(false);
    cors['access-control-allow-origin'] = 'https://school.example';
    expect((await s3.test(store, {})).ok).toBe(true);
    cors['access-control-allow-methods'] = 'GET';
    expect((await s3.test(store, {})).ok).toBe(false);
    cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, PUT', 'access-control-allow-headers': 'Content-Type' };
    expect((await s3.test(store, {})).ok).toBe(true);
    vi.unstubAllGlobals();
  });
  it('names a download in any script with only the letters a header may carry', async () => {
    const u = new URL(await s3.storage!.presignGet(store, 'k', 60, 'હોમવર્ક "1".pdf'));
    const name = u.searchParams.get('response-content-disposition')!;
    expect(name).toMatch(/^[\x20-\x7e]+$/);
    expect(decodeURIComponent(name)).toContain('હોમવર્ક');
  });
  it('keeps a Razorpay reference within its 40 letters for the longest school address, and reads it back', async () => {
    const reference = `${'a'.repeat(32)}:ord_0123456789`;
    const f = answers(() => new Response(JSON.stringify({ id: 'plink_1', short_url: 'https://rzp.io/x' })));
    await razorpay.payments!.createLink(ctx({ keyId: 'k' }, { keySecret: 's' }), { amountMinor: 100, currency: 'INR', reference, description: 'Fee', customer: { name: 'A' }, callbackUrl: 'https://x' });
    const sent = JSON.parse(String(f.mock.calls[0]![1]!.body));
    expect(sent.reference_id.length).toBeLessThanOrEqual(40);
    vi.unstubAllGlobals();
    const body = JSON.stringify({ event: 'payment_link.paid', payload: { payment: { entity: { id: 'pay_1', amount: 100, method: 'upi' } }, payment_link: { entity: { reference_id: sent.reference_id, notes: sent.notes } } } });
    const got = await razorpay.inbound!(ctx({}, { webhookSecret: 'w' }), req(body, { 'x-razorpay-signature': createHmac('sha256', 'w').update(body).digest('hex') }));
    expect(got.payments![0]!.reference).toBe(reference);
  });
  it('fails the Google Maps test while the key cannot find a place or draw a map', async () => {
    let off = 'geocode';
    answers((u) => (u.includes('distancematrix') ? new Response(JSON.stringify({ status: 'OK', rows: [{ elements: [{ status: 'OK', distance: { value: 4000 }, duration: { value: 600 } }] }] }))
      : u.includes('geocode') ? new Response(JSON.stringify(off === 'geocode' ? { status: 'REQUEST_DENIED', error_message: 'This API is not activated' } : { status: 'OK', results: [] }))
      : new Response('', { status: off === 'staticmap' ? 403 : 200 })));
    const c = ctx({}, { apiKey: 'AIza' });
    expect((await googleMaps.test(c, {})).ok).toBe(false);
    off = 'staticmap';
    expect((await googleMaps.test(c, {})).ok).toBe(false);
    off = '';
    expect((await googleMaps.test(c, {})).ok).toBe(true);
    vi.unstubAllGlobals();
  });
  it('forgets a phone only when Google says the app is gone, and still reaches the others', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
    const c = { ...ctx({ projectId: 'p' }, { serviceAccount: JSON.stringify({ client_email: 'x@p', private_key: privateKey }) }), connectionId: 'con_fcm' };
    const codes: Record<string, number> = { gone: 404, wrong: 403, busy: 429, good: 200 };
    answers((u, i) => {
      if (u.includes('oauth2')) return new Response(JSON.stringify({ access_token: 't' }));
      return new Response(JSON.stringify({ error: { message: 'x' } }), { status: codes[JSON.parse(String(i.body)).message.token]! });
    });
    const send = (tokens: string[]) => fcm.push!(c, { tokens, title: 'a', body: 'b', data: {} });
    expect(await send(['gone', 'wrong', 'busy', 'good'])).toEqual({ sent: 1, failedTokens: ['gone'] });
    await expect(send(['wrong'])).rejects.toThrow(/403/);
    // Too many at once is tried again later, not given up on.
    await expect(send(['busy'])).rejects.toMatchObject({ permanent: false });
    vi.unstubAllGlobals();
  });
});
