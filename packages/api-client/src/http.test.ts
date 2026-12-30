import { describe, expect, it, vi } from 'vitest';
import { HttpError, createHttp, type Tokens } from './http';

const json = (status: number, body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function setup(handler: (url: string, init: RequestInit) => Response) {
  let tokens: Tokens | null = { accessToken: 'old', refreshToken: 'r1' };
  const calls: string[] = [];
  const onSignedOut = vi.fn();
  const onStale = vi.fn();
  const http = createHttp({
    baseUrl: 'http://api.test/', refreshPath: '/v1/auth/refresh', headers: () => ({ 'x-school': 'greenfield' }), onSignedOut, onStale,
    tokens: { get: () => tokens, set: (t) => { tokens = t; } },
    fetch: (async (url: string, init: RequestInit) => { calls.push(`${init.method} ${url.replace('http://api.test', '')} ${(init.headers as Record<string, string>)?.authorization ?? ''}`); return handler(url, init); }) as typeof fetch,
  });
  return { http, calls, onSignedOut, onStale, tokens: () => tokens };
}

describe('createHttp', () => {
  it('sends the token and the school header, and drops empty query values', async () => {
    const s = setup(() => json(200, { ok: true }));
    await s.http.get('/v1/students', { q: 'aarav', page: 2, house: '', none: undefined });
    expect(s.calls[0]).toBe('GET /v1/students?q=aarav&page=2 Bearer old');
  });

  it('refreshes once on a 401, retries with the new token, and keeps the new tokens', async () => {
    let first = true;
    const s = setup((url) => {
      if (url.endsWith('/auth/refresh')) return json(200, { accessToken: 'new', refreshToken: 'r2' });
      if (first) { first = false; return json(401, { code: 'unauthenticated', message: 'expired' }); }
      return json(200, { n: 1 });
    });
    expect(await s.http.get('/v1/me')).toEqual({ n: 1 });
    expect(s.calls.map((c) => c.split(' ').slice(0, 2).join(' '))).toEqual(['GET /v1/me', 'POST /v1/auth/refresh', 'GET /v1/me']);
    expect(s.calls[2]).toContain('Bearer new');
    expect(s.tokens()).toEqual({ accessToken: 'new', refreshToken: 'r2' });
  });

  it('hands on who the person is now with each refresh, so a role given since sign-in shows at once', async () => {
    let first = true;
    const user = { id: 'u1', permissions: ['vault.use'] };
    const s = setup((url) => {
      if (url.endsWith('/auth/refresh')) return json(200, { accessToken: 'new', user });
      if (first) { first = false; return json(401, { code: 'unauthenticated', message: 'expired' }); }
      return json(200, { n: 1 });
    });
    await s.http.get('/v1/me');
    expect(s.tokens()?.user).toEqual(user);
  });

  it('asks again when the refresh is turned away for a moment (busy, rate-limited), instead of signing out', async () => {
    let refreshes = 0, first = true;
    const s = setup((url) => {
      if (url.endsWith('/auth/refresh')) return ++refreshes === 1 ? json(429, { code: 'rate_limited' }) : json(200, { accessToken: 'new', refreshToken: 'r2' });
      if (first) { first = false; return json(401, { code: 'unauthenticated', message: 'expired' }); }
      return json(200, { n: 1 });
    });
    expect(await s.http.get('/v1/me')).toEqual({ n: 1 });
    expect(refreshes).toBe(2);
    expect(s.onSignedOut).not.toHaveBeenCalled();
  });

  it('says the screen is out of date when a change is refused as gone (404) or taken first (409), and only then', async () => {
    const s = setup((url) => json(Number(url.split('/').pop()), { code: 'x', message: 'Someone has already decided this request.' }));
    for (const write of [() => s.http.post('/v1/approvals/a/409'), () => s.http.patch('/v1/students/s/404'), () => s.http.del('/v1/things/404'), () => s.http.put('/v1/x/409')]) {
      await expect(write()).rejects.toBeInstanceOf(HttpError);
    }
    expect(s.onStale).toHaveBeenCalledTimes(4);
    s.onStale.mockClear();
    // A form's own error, a read of something missing, and signing in change nothing on screen.
    await expect(s.http.post('/v1/leave/400')).rejects.toBeInstanceOf(HttpError);
    await expect(s.http.get('/v1/notices/404')).rejects.toBeInstanceOf(HttpError);
    await expect(s.http.post('/v1/auth/login/409')).rejects.toBeInstanceOf(HttpError);
    expect(s.onStale).not.toHaveBeenCalled();
  });

  it('signs out when the refresh is refused', async () => {
    const s = setup((url) => (url.endsWith('/auth/refresh') ? json(401, {}) : json(401, { code: 'unauthenticated', message: 'expired' })));
    await expect(s.http.get('/v1/me')).rejects.toBeInstanceOf(HttpError);
    expect(s.onSignedOut).toHaveBeenCalledOnce();
    expect(s.tokens()).toBeNull();
  });

  it('does not try to refresh a failed sign-in', async () => {
    const s = setup(() => json(401, { code: 'unauthenticated', message: 'Wrong password', attemptsLeft: 2, fields: { password: 'No.' } }));
    const err = (await s.http.post('/v1/auth/login', { identifier: 'a', password: 'b' }).catch((e: unknown) => e)) as HttpError;
    expect(err).toBeInstanceOf(HttpError);
    expect(err.attemptsLeft).toBe(2);
    expect(err.fields.password).toBe('No.');
    expect(s.calls).toHaveLength(1);
    expect(s.onSignedOut).not.toHaveBeenCalled();
  });

  it('turns a network failure into a plain message', async () => {
    const http = createHttp({ baseUrl: 'http://x', refreshPath: '/r', tokens: { get: () => null, set: () => undefined }, fetch: (async () => { throw new TypeError('failed'); }) as typeof fetch });
    await expect(http.get('/v1/x')).rejects.toMatchObject({ status: 0, message: expect.stringContaining('cannot reach') });
  });

  it('returns nothing for 204', async () => {
    const s = setup(() => json(204, null));
    expect(await s.http.del('/v1/x')).toBeUndefined();
  });

  it('sends cookies, CSRF, and client=web when cookieRefresh is on', async () => {
    vi.stubGlobal('document', { cookie: 'gd_csrf=tok' });
    let init: RequestInit | undefined;
    const http = createHttp({
      baseUrl: 'http://api.test', refreshPath: '/v1/auth/refresh', cookieRefresh: true,
      tokens: { get: () => ({ accessToken: 'a' }), set: () => undefined },
      fetch: (async (_url: string, i?: RequestInit) => { init = i; return json(200, { ok: true }); }) as typeof fetch,
    });
    await http.post('/v1/auth/refresh', {});
    expect(init?.credentials).toBe('include');
    expect((init?.headers as Record<string, string>)['x-csrf']).toBe('tok');
    expect(JSON.parse(String(init?.body)).client).toBe('web');
    vi.unstubAllGlobals();
  });
});

describe('live', () => {
  it('says who is calling, comes back when it drops, renews a sign-in that ran out, and stays closed when it is refused', async () => {
    vi.useFakeTimers();
    class Line {
      static CONNECTING = 0;
      static all: Line[] = [];
      readyState = 1;
      sent: string[] = [];
      closed = false;
      onopen?: () => void; onmessage?: (e: { data: string }) => void; onclose?: (e: { code: number }) => Promise<void>;
      constructor(readonly to: URL) { Line.all.push(this); }
      send(m: string) { this.sent.push(m); }
      close() { this.closed = true; }
    }
    vi.stubGlobal('WebSocket', Line);
    vi.stubGlobal('location', { href: 'https://school.test/s/greenfield/transport' });
    try {
      const s = setup(() => json(200, { accessToken: 'new', refreshToken: 'r2' }));
      const got: unknown[] = [];
      const stop = s.http.live('/v1/live', { watch: 'buses' }, (m) => got.push(m));
      const last = () => Line.all.at(-1)!;
      const drop = async (code: number, ms: number) => { await last().onclose!({ code }); await vi.advanceTimersByTimeAsync(ms); };
      last().onopen!();
      expect([String(last().to), JSON.parse(last().sent[0]!)]).toEqual(['ws://api.test/v1/live', { type: 'hello', school: 'greenfield', token: 'old', watch: 'buses' }]);
      last().onmessage!({ data: '{"type":"ready"}' });
      expect(got).toEqual([{ type: 'ready' }]);
      // Each try waits longer than the one before, until something is heard again.
      await drop(1006, 2000);
      expect(Line.all).toHaveLength(2);
      await drop(1006, 2000);
      expect(Line.all).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(2000);
      expect(Line.all).toHaveLength(3);
      await drop(4401, 8000);
      last().onopen!();
      expect(JSON.parse(last().sent[0]!).token).toBe('new');
      await drop(4403, 120_000);
      expect(Line.all).toHaveLength(4);
      stop();
      expect(last().closed).toBe(true);
      // Tangent's own host passes messages on and drops the code a socket is closed with: the refusal comes as a message first.
      const stopped = s.http.live('/v1/live', {}, (m) => got.push(m));
      last().onmessage!({ data: '{"type":"refused","status":401}' });
      expect(last().closed).toBe(true);
      await last().onclose!({ code: 1006 });
      await vi.advanceTimersByTimeAsync(2000);
      expect(Line.all).toHaveLength(6);
      last().onmessage!({ data: '{"type":"refused","status":403}' });
      await vi.advanceTimersByTimeAsync(120_000);
      expect([Line.all.length, got.length]).toEqual([6, 1]);
      stopped();
      // Left while it was still connecting: it closes as it opens, and says nothing.
      const leave = s.http.live('/v1/live', {}, () => undefined);
      last().readyState = Line.CONNECTING;
      leave();
      last().onopen!();
      expect([last().closed, last().sent]).toEqual([true, []]);
    } finally { vi.unstubAllGlobals(); vi.useRealTimers(); }
  });
});
