import { Fragment, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Icon } from '../Icon';
import { t } from '../i18n';
import { LogoImage, markStyle } from '../shell/Sidebar';
import { MARK_PATH, MARK_VIEW_BOX } from '../tangent-mark';
import './notfound.css';

/*
 * The 404 pages, as the approved boards (design canvas, NfAdmin / NfConsole / NfSchool): a split-flap board whose tiles fall
 * through characters until they land on 404, one board per page, each with its own story.
 */

const AL = 'ABCDEFGHIJKLMNOPRSTUVWXY0123456789';
type Kind = 'big' | 's' | 'm';

// The characters a tile passes through before its own: picked from the text, so a board draws the same on every render.
const passing = (text: string, at: number, steps: number) => {
  let h = 7;
  for (const c of text) h = (h * 31 + c.charCodeAt(0)) % 233280;
  return Array.from({ length: steps }, (_, k) => AL[(h + at * 9301 + k * 49297) % AL.length]!);
};

/** Whole characters (a Hindi or Gujarati letter with its marks is one tile). */
const chars = (s: string) => [...new Intl.Segmenter().segment(s)].map((x) => x.segment);

/** One tile: each layer's top half falls away to show the next character, whose bottom half falls into place. */
// A letter of another script (a Hindi or Gujarati syllable with its marks) is wider than a Latin one: it takes a smaller size to fit its tile.
const wide = (ch: string) => (/[^\u0000-\u024f]/.test(ch) ? 'w' : undefined);

function Flap({ seq, t0, step, kind }: { seq: string[]; t0: number; step: number; kind: Kind }) {
  const n = seq.length - 1;
  return (
    <span className={`nfa-c ${kind}`}>
      {seq.map((ch, k) => (
        <span className="nfa-l" key={k}>
          <i className={k < n ? 'nfa-t f' : 'nfa-t'} style={{ zIndex: 100 - k, animationDelay: k < n ? `${t0 + (k + 1) * step}ms` : undefined }}><b className={wide(ch)}>{ch}</b></i>
          <i className={k > 0 ? 'nfa-b f' : 'nfa-b'} style={{ zIndex: k + 1, animationDelay: k > 0 ? `${t0 + k * step + 70}ms` : undefined }}><b className={wide(ch)}>{ch}</b></i>
        </span>
      ))}
    </span>
  );
}

const SPACE = ' ';

/** A word on the board, padded with blank tiles to `width`, its tiles landing one after another. */
function Word({ text, width, t0, kind = 's' }: { text: string; width: number; t0: number; kind?: Kind }) {
  const cs = chars(text.toLocaleUpperCase());
  while (cs.length < width) cs.push(' ');
  return (
    <span className="nfa-wd">
      {cs.map((c, i) => <Flap key={i} kind={kind} step={90} t0={t0 + i * 26} seq={c.trim() ? [...passing(text, i, 3), c] : [SPACE]} />)}
    </span>
  );
}

/** The big 404, each digit falling through its own run of characters. */
function Big({ t0, seqs }: { t0: number; seqs?: string[][] }) {
  return (
    <div className="nfa-digs">
      {[...'404'].map((c, i) => <Flap key={i} kind="big" step={80} t0={t0 + i * 160} seq={seqs?.[i] ?? [...passing('404', i, 5 + i * 2), c]} />)}
    </div>
  );
}

const width = (words: string[], least: number) => Math.max(least, ...words.map((w) => chars(w).length));

/**
 * Shrinks the board to the room it has (a phone, or a long page name): it is a picture, so it scales as one. `own`: the
 * element fills its column and its content overflows it; otherwise it overflows its parent.
 */
function useFit<T extends HTMLElement>(own = false) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current, box = el?.parentElement;
    if (!el || !box) return;
    const fit = () => {
      el.style.zoom = '';
      const pad = getComputedStyle(box);
      const room = own ? el.clientWidth : box.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight);
      const need = Math.max(el.scrollWidth, own ? 0 : el.offsetWidth);
      if (room > 0 && need > room + 1) el.style.zoom = String(room / need);
    };
    fit();
    // Only a new width refits, and in the next frame: a zoom set inside the observer's own callback changes what it watches
    // and the browser reports a ResizeObserver loop.
    // The page's frame is watched, not the board's own box: that box shrinks with the board and would never grow back.
    const page = el.closest('.nf-pg') ?? box;
    let width = page.clientWidth, frame = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { if (page.clientWidth !== width) { width = page.clientWidth; fit(); } });
    });
    ro.observe(page);
    return () => { ro.disconnect(); cancelAnimationFrame(frame); };
  }, [own]);
  return ref;
}

/** A translated sentence with its values set in bold. */
function bold(key: string, values: Record<string, string>): ReactNode {
  const names = Object.keys(values);
  const marked = t(key, Object.fromEntries(names.map((n, i) => [n, `\u0002${i}\u0003`])));
  return marked.split(/\u0002(\d+)\u0003/).map((part, i) => (i % 2 ? <b key={i}>{values[names[Number(part)]!]}</b> : <Fragment key={i}>{part}</Fragment>));
}

function Frame({ brand, children }: { brand: ReactNode; children: ReactNode }) {
  return (
    <div className="nf-pg">
      {brand}
      {children}
    </div>
  );
}

function Acts({ home, homeLabel, onHome, onSearch }: { home: string; homeLabel: string; onHome: () => void; onSearch: () => void }) {
  return (
    <div className="nf-acts">
      <a className="btn pri" href={home} onClick={(e) => { e.preventDefault(); onHome(); }}><Icon name="caretLeft" />{homeLabel}</a>
      <button type="button" className="btn" onClick={onSearch}><Icon name="search" />{t('ui.not_found.search')}<span className="kbd">{t('ui.not_found.ctrl_k')}</span></button>
    </div>
  );
}

function TangentBrand({ env, home }: { env?: ReactNode; home: string }) {
  return (
    <a className="nf-brand" href={home}>
      <span className="nf-crest nf-ink"><svg width="24" height="24" viewBox={MARK_VIEW_BOX} aria-hidden="true"><path d={MARK_PATH} fill="currentColor" fillRule="evenodd" /></svg></span>
      <span className="nf-bn">{t('ui.sidebar.tangent')}</span>
      {env}
    </a>
  );
}

/** Letters to change to turn one word into another. */
const edits = (a: string, b: string) => {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
};

/** The pages whose address or name is nearest to any part of what was asked for (`/fleeet/x` → `fleeet`), nearest first. */
export function closest<T extends { label: string; path: string }>(asked: string, pages: T[], n = 3): T[] {
  // Words of two letters or fewer (`/s/` of a shared address) say nothing about the page.
  const words = asked.toLowerCase().split(/[/?#]/).filter((w) => w.length > 2);
  const score = (p: T) => Math.min(...words.map((w) => Math.min(edits(w, p.path.split('/').filter(Boolean).pop() ?? p.label.toLowerCase()), edits(w, p.label.toLowerCase()))), Infinity);
  return pages.map((p, i) => ({ p, i, s: score(p) })).sort((a, b) => a.s - b.s || a.i - b.i).slice(0, n).map((x) => x.p);
}

export interface BoardPage {
  label: string;
  /** The page's own path (`/fleet`), shown on the console's log. */
  path: string;
  href: string;
  onOpen: () => void;
}

/** The school admin's 404: a departures board of the school's pages, the one asked for NOT FOUND, the closest ones OPEN. */
export function PagesNotFound({ path, school, pages, home, onHome, onSearch }: {
  /** The address that was asked for, as the person sees it (`/s/sunrise-valley/feees`). */
  path: string;
  school: { name: string; logo: string; logoUrl?: string | null; color?: string };
  /** The closest pages this person can open, closest first (at most three). */
  pages: BoardPage[];
  home: string;
  onHome: () => void;
  onSearch: () => void;
}) {
  const fit = useFit<HTMLDivElement>();
  const asked = `/${path.split('/').filter(Boolean).pop() ?? ''}`;
  const open = t('ui.not_found.open'), missing = t('ui.not_found.not_found');
  const pw = width([asked, ...pages.map((p) => p.label)], 12), sw = width([open, missing], 9);
  return (
    <Frame brand={
      <a className="nf-brand" href={home} onClick={(e) => { e.preventDefault(); onHome(); }}>
        <span className="nf-crest nf-mark" style={markStyle(school.color)}><LogoImage className="nf-logo" src={school.logoUrl} fallback={school.logo} /></span>
        <span className="nf-bn">{school.name}</span>
      </a>
    }>
      <main className="nf-body nf-pages" aria-labelledby="nf-h">
        <div className="nf-artw nf-up">
          <div className="nfa-board nfa-pages" ref={fit}>
            <div className="nfa-bh" aria-hidden="true"><span className="nfa-lbl">{t('ui.not_found.pages_board', { school: school.name.toLocaleUpperCase() })}</span><span className="nfa-lbl">{t('ui.not_found.status')}</span></div>
            <div aria-hidden="true" className="nfa-centre"><Big t0={200} /></div>
            <nav className="nfa-rows" aria-label={t('ui.not_found.pages_like_this')}>
              <div className="nfa-row bad" aria-hidden="true"><Word text={asked} width={pw} t0={900} /><Word text={missing} width={sw} t0={1020} /></div>
              {pages.map((p, i) => (
                <a key={p.href} className="nfa-row" href={p.href} aria-label={t('ui.not_found.open_page', { page: p.label })} onClick={(e) => { e.preventDefault(); p.onOpen(); }}>
                  <Word text={p.label} width={pw} t0={1120 + i * 220} /><Word text={open} width={sw} t0={1240 + i * 220} />
                </a>
              ))}
            </nav>
          </div>
        </div>
        <div className="nf-words nf-up" style={{ animationDelay: '80ms' }}>
          <span className="nf-eb">{t('ui.not_found.error_404')}</span>
          <h1 className="nf-h1" id="nf-h">{t('ui.not_found.this_page_isn_t_here')}</h1>
          <p className="nf-lede">{pages[0] ? bold('ui.not_found.nothing_is_at_closest', { path, page: pages[0].label }) : bold('ui.not_found.nothing_is_at', { path })}</p>
          <Acts home={home} homeLabel={t('ui.not_found.back_to_the_dashboard')} onHome={onHome} onSearch={onSearch} />
        </div>
      </main>
    </Frame>
  );
}

// The console's code falls from 200 to 404.
const FROM_200 = [['2', '3', '1', '7', '4'], ['0', '5', '9', '2', '0'], ['0', '8', '6', '1', '3', '4']];
const ENV_TONE: Record<string, string> = { Production: 'r', 'Test track': 'o', Local: 'g' };

/** The console's 404: a status board whose code flips from 200 to 404, beside a log of the closest routes that answer. */
export function RouteNotFound({ path, env, routes, home, homeLabel, onHome, onSearch }: {
  path: string;
  env?: string;
  /** The closest routes this person can open, closest first (at most three). */
  routes: BoardPage[];
  home: string;
  homeLabel: string;
  onHome: () => void;
  onSearch: () => void;
}) {
  const side = useFit<HTMLDivElement>(true), log = useFit<HTMLElement>(true);
  const asked = path.toLocaleUpperCase();
  const rw = width([asked, ...routes.map((r) => r.path)], 16);
  return (
    <Frame brand={<TangentBrand home={home} env={env ? <span className={`env ${ENV_TONE[env] ?? 'r'}`}>{env}</span> : undefined} />}>
      <section className="nfa-board nfa-status nf-up" aria-label={t('ui.not_found.status_board')}>
        <div className="nfa-side" ref={side} aria-hidden="true">
          <span className="nfa-lbl">{t('ui.not_found.status')}</span>
          <Big t0={600} seqs={FROM_200} />
          <span className="nfa-lbl">{t('ui.not_found.path_not_found', { path: asked })}</span>
        </div>
        <nav className="nfa-log" ref={log} aria-label={t('ui.not_found.pages_like_this')}>
          <div className="nfa-lgh" aria-hidden="true"><span className="nfa-lbl">{t('ui.not_found.route')}</span><span className="nfa-lbl">{t('ui.not_found.code')}</span></div>
          {routes.map((r, i) => (
            <a key={r.href} className="nfa-row" href={r.href} aria-label={t('ui.not_found.open_page', { page: r.label })} onClick={(e) => { e.preventDefault(); r.onOpen(); }}>
              <Word kind="m" text={r.path} width={rw} t0={1500 + i * 260} /><Word kind="m" text="200" width={3} t0={1700 + i * 260} />
            </a>
          ))}
          <div className="nfa-row bad" aria-hidden="true"><Word kind="m" text={asked} width={rw} t0={1500 + routes.length * 260} /><Word kind="m" text="404" width={3} t0={1700 + routes.length * 260} /></div>
        </nav>
      </section>
      <div className="nf-foot nf-up" style={{ animationDelay: '80ms' }}>
        <div className="nf-min">
          <span className="nf-eb">{t('ui.not_found.error_404')}</span>
          <h1 className="nf-h1">{t('ui.not_found.this_page_isn_t_here')}</h1>
          <p className="nf-lede">{routes[0] ? bold('ui.not_found.nothing_in_the_console_closest', { path, page: routes[0].label }) : bold('ui.not_found.nothing_in_the_console', { path })}</p>
        </div>
        <Acts home={home} homeLabel={homeLabel} onHome={onHome} onSearch={onSearch} />
      </div>
    </Frame>
  );
}

const SLUG = /^[a-z][a-z0-9-]{2,30}[a-z0-9]$/;

/**
 * No school at this address: the board spells the address as it is typed and settles on NOT ON TANGENT, with a field to
 * type the right one.
 */
export function SchoolNotFound({ slug, host, onGo }: {
  /** The school address that was asked for. */
  slug: string;
  /** What stands around a school's name in its address: `tangent.uno/s/` before it, or `.tangent.uno` after it. */
  host: { before: string; after: string };
  onGo: (slug: string) => void;
}) {
  const [v, setV] = useState(slug);
  const [err, setErr] = useState('');
  const fit = useFit<HTMLDivElement>();
  const shown = chars(v.trim().toLocaleUpperCase()).slice(0, 18);
  while (shown.length < 18) shown.push(' ');
  const first = useRef(true);
  useLayoutEffect(() => { first.current = false; }, []);
  const send = (e: FormEvent) => {
    e.preventDefault();
    const s = v.trim().toLowerCase();
    if (!s) return setErr(t('ui.not_found.type_your_school_address'));
    if (!SLUG.test(s)) return setErr(t('ui.not_found.address_shape'));
    onGo(s);
  };
  return (
    <Frame brand={<TangentBrand home="/" />}>
      <main className="nf-body nf-school" aria-labelledby="nf-h">
        <div className="nfa-board nfa-school nf-up" ref={fit} aria-hidden="true">
          <span className="nfa-lbl">{t('ui.not_found.schools_board')}</span>
          <Big t0={200} />
          <div className="nfa-addr">
            {shown.map((c, i) => (
              // A tile whose character changes is drawn again, so it flips in as the address is typed.
              <span key={`${i}${c}`} className={`nfa-c m${first.current ? ' first' : ''}`}>
                <span className="nfa-l"><i className="nfa-t"><b className={wide(c)}>{c.trim() ? c : SPACE}</b></i><i className="nfa-b"><b className={wide(c)}>{c.trim() ? c : SPACE}</b></i></span>
              </span>
            ))}
          </div>
          <div className="nfa-row bad nfa-flat"><Word kind="m" text={t('ui.not_found.not_on_tangent')} width={14} t0={1600} /></div>
        </div>
        <div className="nf-words nf-up" style={{ animationDelay: '80ms' }}>
          <span className="nf-eb">{t('ui.not_found.error_404')}</span>
          <h1 className="nf-h1" id="nf-h">{t('ui.not_found.no_school_here')}</h1>
          <p className="nf-lede">{bold('ui.not_found.isn_t_a_school', { address: `${host.before}${v.trim() || slug}${host.after}` })}</p>
          <form className="nf-form" onSubmit={send} noValidate>
            <label className="nf-lab" htmlFor="nf-addr">{t('ui.not_found.your_school_address')}</label>
            <div className="nf-frow">
              <div className="nf-fld" data-bad={err ? 1 : 0}>
                {host.before && <span>{host.before}</span>}
                <input id="nf-addr" value={v} onChange={(e) => { setV(e.target.value); setErr(''); }} autoCapitalize="none" autoComplete="off" spellCheck={false} aria-invalid={!!err} aria-describedby="nf-addr-note" />
                {host.after && <span>{host.after}</span>}
              </div>
              <button type="submit" className="btn pri">{t('ui.not_found.go')}<Icon name="next" /></button>
            </div>
            {err ? <span className="nf-err" id="nf-addr-note" role="alert">{err}</span> : <span className="nf-help" id="nf-addr-note">{t('ui.not_found.lost_the_link')}</span>}
          </form>
        </div>
      </main>
    </Frame>
  );
}
