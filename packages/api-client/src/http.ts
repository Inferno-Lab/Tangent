import type { ApiErrorBody, ErrorCode } from '@tangent/contracts';

/** A failed call, with what the server said. `message` is always safe to show a person. */
export class HttpError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly fields: Record<string, string>;
  readonly attemptsLeft?: number;
  readonly retryAfter?: number;

  constructor(status: number, body: Partial<ApiErrorBody>) {
    // The server's own words when it has them; a bare "Unauthorized" says what happened in a person's terms.
    super(body.message && body.message !== 'Unauthorized' ? body.message : status === 401 ? 'Your session has ended. Sign in again.' : 'Something went wrong. Try again in a moment.');
    this.status = status;
    this.code = body.code ?? 'internal';
    this.fields = body.fields ?? {};
    this.attemptsLeft = body.attemptsLeft;
    this.retryAfter = body.retryAfter;
  }
}

export interface Tokens {
  accessToken: string;
  refreshToken?: string;
  /** Who the person is now (roles, permissions), as sign-in and every refresh say, so a changed role shows without signing out. */
  user?: unknown;
}

export interface HttpOptions {
  baseUrl: string;
  /** Headers sent with every call, such as X-School. */
  headers?: () => Record<string, string>;
  tokens: { get: () => Tokens | null; set: (t: Tokens | null) => void };
  /** Where a refresh goes. A 401 triggers one refresh and one retry. */
  refreshPath: string;
  onSignedOut?: () => void;
  /**
   * A change refused because the screen is out of date: the thing is gone (404) or someone got there first (409: already
   * decided, paid, there). The app reloads what it shows, as after a change that worked, so the stale row goes. Not for a
   * read, a form's own error (400) or signing in.
   */
  onStale?: () => void;
  fetch?: typeof fetch;
  /** Browser clients: send cookies, CSRF, and `client: web` on sign-in and refresh. */
  cookieRefresh?: boolean;
}

export type Query = Record<string, string | number | boolean | undefined | null>;

export interface Http {
  get<T>(path: string, query?: Query): Promise<T>;
  post<T>(path: string, body?: unknown): Promise<T>;
  put<T>(path: string, body?: unknown): Promise<T>;
  patch<T>(path: string, body?: unknown): Promise<T>;
  del<T>(path: string): Promise<T>;
  text(path: string, query?: Query): Promise<string>;
  /** A file to save, such as a ZIP export. */
  blob(path: string, query?: Query): Promise<Blob>;
  /** A file made from what is sent (a preview of a document being edited). */
  postBlob(path: string, body: unknown): Promise<Blob>;
  /**
   * Opens the live line (a WebSocket) and passes on what it is sent; it comes back by itself when it drops, with a renewed
   * sign-in when that ran out, and stays closed once the server says this person may not have it. Returns what closes it.
   */
  live(path: string, hello: object, on: (m: { type: string; data?: Record<string, unknown> }) => void): () => void;
  /** Reload the access token from the refresh cookie after a page load. */
  restore(): Promise<boolean>;
}

const CSRF_COOKIE = 'gd_csrf';
const CSRF_HEADER = 'x-csrf';

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const m = document.cookie.match(new RegExp(`(?:^|; )${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}=([^;]*)`));
  return m ? decodeURIComponent(m[1]!) : null;
}

export function createHttp(opts: HttpOptions): Http {
  const doFetch = opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  let refreshing: Promise<boolean> | null = null;
  let access = opts.tokens.get()?.accessToken ?? null;

  const url = (path: string, query?: Query) => {
    const q = Object.entries(query ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&');
    return `${opts.baseUrl.replace(/\/$/, '')}${path}${q ? `?${q}` : ''}`;
  };

  const write = (t: Tokens | null) => {
    access = t?.accessToken ?? null;
    opts.tokens.set(t);
  };

  async function refresh(): Promise<boolean> {
    const t = opts.tokens.get();
    if (!opts.cookieRefresh && !t?.refreshToken && !access) return false;
    refreshing ??= (async () => {
      try {
        const headers: Record<string, string> = { 'content-type': 'application/json', ...opts.headers?.() };
        if (opts.cookieRefresh) {
          const csrf = readCookie(CSRF_COOKIE);
          if (csrf) headers[CSRF_HEADER] = csrf;
        }
        const body = opts.cookieRefresh ? { client: 'web' } : { refreshToken: t?.refreshToken };
        const once = () => doFetch(url(opts.refreshPath), { method: 'POST', headers, body: JSON.stringify(body), credentials: opts.cookieRefresh ? 'include' : 'same-origin' });
        // Only the server saying the session is over (4xx) ends it; a busy or unreachable server is asked again, twice, so a
        // passing hiccup never signs anyone out.
        let res: Response | null = null;
        for (const wait of [0, 600, 2000]) {
          if (wait) await new Promise((ok) => setTimeout(ok, wait));
          res = await once().catch(() => null);
          if (res && (res.ok || (res.status < 500 && res.status !== 429))) break;
        }
        if (!res?.ok) return false;
        const next = (await res.json()) as Tokens;
        write({ accessToken: next.accessToken, refreshToken: next.refreshToken ?? t?.refreshToken, user: next.user });
        return true;
      } catch {
        return false;
      } finally {
        setTimeout(() => { refreshing = null; }, 0);
      }
    })();
    return refreshing;
  }

  async function send(method: string, path: string, body: unknown, query: Query | undefined, retry: boolean): Promise<Response> {
    const t = opts.tokens.get();
    const token = access ?? t?.accessToken;
    let res: Response;
    const headers: Record<string, string> = {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token && !path.includes('/auth/login') && !path.includes('/auth/verify') && !path.includes('/auth/refresh') ? { authorization: `Bearer ${token}` } : {}),
      // The reader's language (web-ui i18n sets it on <html>), so the server answers in it.
      ...(typeof document !== 'undefined' && document.documentElement?.lang ? { 'accept-language': document.documentElement.lang } : {}),
      ...opts.headers?.(),
    };
    if (opts.cookieRefresh && (path.includes('/auth/refresh') || path.includes('/auth/logout'))) {
      const csrf = readCookie(CSRF_COOKIE);
      if (csrf) headers[CSRF_HEADER] = csrf;
    }
    let payload = body;
    if (opts.cookieRefresh && payload && typeof payload === 'object' && (path.endsWith('/auth/login') || path.endsWith('/auth/verify') || path.endsWith('/auth/refresh'))) {
      payload = { ...(payload as Record<string, unknown>), client: 'web' };
    }
    try {
      res = await doFetch(url(path, query), {
        method,
        headers,
        body: payload !== undefined ? JSON.stringify(payload) : undefined,
        credentials: opts.cookieRefresh ? 'include' : 'same-origin',
      });
    } catch {
      throw new HttpError(0, { code: 'school_unavailable', message: 'We cannot reach the server. Check your connection and try again.' });
    }
    if (res.status === 401 && retry && (token || opts.cookieRefresh) && !path.includes('/auth/')) {
      if (await refresh()) return send(method, path, body, query, false);
      write(null);
      opts.onSignedOut?.();
    }
    if (!res.ok) {
      if ((res.status === 404 || res.status === 409) && method !== 'GET' && !path.includes('/auth/')) opts.onStale?.();
      const errBody = (await res.json().catch(() => ({}))) as Partial<ApiErrorBody>;
      throw new HttpError(res.status, errBody);
    }
    return res;
  }

  const json = async <T>(method: string, path: string, body?: unknown, query?: Query): Promise<T> => {
    const res = await send(method, path, body, query, true);
    if (res.status === 204) return undefined as T;
    const data = (await res.json()) as T;
    if (data && typeof data === 'object' && 'accessToken' in data) {
      const pair = data as Tokens;
      write({ accessToken: pair.accessToken, refreshToken: pair.refreshToken ?? opts.tokens.get()?.refreshToken, user: pair.user });
    }
    if (data && typeof data === 'object' && 'step' in data && (data as { step?: string }).step === 'done' && 'tokens' in data) {
      const pair = (data as { tokens: Tokens }).tokens;
      write({ accessToken: pair.accessToken, refreshToken: pair.refreshToken ?? opts.tokens.get()?.refreshToken, user: pair.user });
    }
    return data;
  };

  return {
    get: (path, query) => json('GET', path, undefined, query),
    post: (path, body) => json('POST', path, body ?? {}),
    put: (path, body) => json('PUT', path, body ?? {}),
    patch: (path, body) => json('PATCH', path, body ?? {}),
    del: (path) => json('DELETE', path),
    text: async (path, query) => (await send('GET', path, undefined, query, true)).text(),
    blob: async (path, query) => (await send('GET', path, undefined, query, true)).blob(),
    postBlob: async (path, body) => (await send('POST', path, body, undefined, true)).blob(),
    live: (path, hello, on) => {
      let ws: WebSocket;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let closed = false;
      let wait = 2000;
      const open = () => {
        const to = new URL(url(path), location.href);
        to.protocol = to.protocol.replace('http', 'ws');
        const own = ws = new WebSocket(to);
        let over = false;
        const ended = async (status: number) => {
          if (over) return;
          over = true;
          // Not yours (403, 423) stays closed.
          if (status === 403 || status === 423) return;
          if (status === 401) await refresh();
          if (closed) return;
          timer = setTimeout(open, wait);
          wait = Math.min(wait * 2, 60_000);
        };
        // Who is calling goes in the first message: a browser sends no headers with a WebSocket, and an address is logged.
        ws.onopen = () => (closed ? ws.close() : ws.send(JSON.stringify({ type: 'hello', school: opts.headers?.()['x-school'], token: access ?? opts.tokens.get()?.accessToken ?? '-', ...hello })));
        ws.onmessage = (e) => {
          const m = JSON.parse(String(e.data));
          // Why it ends comes as a message: a proxy may drop the closing code, and the closing itself for a while.
          if (m.type === 'refused') { own.close(); return void ended(m.status); }
          wait = 2000;
          if (!closed) on(m);
        };
        ws.onclose = (e) => ended(e.code - 4000);
      };
      open();
      return () => {
        closed = true;
        clearTimeout(timer);
        // One still connecting closes as it opens: closing it now is an error in the browser's console.
        if (ws.readyState !== WebSocket.CONNECTING) ws.close();
      };
    },
    restore: () => (access ? Promise.resolve(true) : refresh()),
  };
}
