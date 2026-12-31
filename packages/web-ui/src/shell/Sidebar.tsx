import type { IconName, PageIcon } from '../Icon';
import { Icon } from '../Icon';
import { tx, readableOn } from '@tangent/contracts';
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { Menu } from '../Menu';
import { MARK_PATH, MARK_VIEW_BOX } from '../tangent-mark';
import { t } from '../i18n';

export interface NavItem {
  id: string;
  label: string;
  /** SVG path data. */
  icon: PageIcon;
  /** The keyboard shortcut shown beside it, like "G D". */
  keys: string;
  href: string;
  /** A small count beside the label. */
  count?: string;
}
export interface NavGroup {
  name: string;
  items: NavItem[];
}

export interface SidebarProps {
  label: string;
  groups: NavGroup[];
  active: string;
  onNavigate: (href: string) => void;
  /** The card at the top: the school (admin) or the workspace (console). */
  header: ReactNode;
  /** The contextual card under the list, on a tall window. */
  promo?: ReactNode;
  me: { initials: string; /** Their photo, over the letters. */ photo?: ReactNode; name: string; role: string; bg: string; fg: string };
  /** What opens from the person's card. One with `on` is a switch: it stays open and shows its state. */
  meMenu: { label: string; icon: IconName; onPress: () => void; on?: boolean }[];
}

const HAS_MODIFIER = (e: MouseEvent) => e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0;

let placedOnLoad = false;

/** The menu: the school's card, the pages (every one a link, so it works with the keyboard and a new tab) and the person's card. */
export function Sidebar({ label, groups, active, onNavigate, header, promo, me, meMenu }: SidebarProps) {
  const [menu, setMenu] = useState(false);
  const meBtn = useRef<HTMLButtonElement>(null);
  const nav = useRef<HTMLElement>(null);
  // Which ends of the list have more behind them: they fade out. Set on the element, so a scroll draws nothing again.
  const edges = () => {
    const n = nav.current;
    if (!n) return;
    n.toggleAttribute('data-up', n.scrollTop > 4);
    n.toggleAttribute('data-dn', n.scrollTop + n.clientHeight < n.scrollHeight - 4);
  };
  useEffect(() => {
    if (!nav.current) return;
    const seen = new ResizeObserver(edges);
    seen.observe(nav.current);
    return () => seen.disconnect();
  }, []);
  useEffect(edges, [groups, promo]);
  // When the app opens on a page low in the menu, that page is brought into view. Once per load: moving between pages keeps the
  // menu where the person left it.
  useEffect(() => {
    const on = nav.current?.querySelector('.nv.on');
    if (placedOnLoad || !on) return;
    placedOnLoad = true;
    on.scrollIntoView({ block: 'nearest' });
  }, [active, groups]);
  return (
    <aside className="sb" aria-label={label}>
      <div className="sbt">{header}</div>
      <nav ref={nav} className="sbn" aria-label={label} onScroll={edges}>
        {groups.map((g) => (
          <div key={g.name} style={{ display: 'contents' }}>
            <div className="sl">{tx(g.name)}</div>
            {g.items.map((n) => (
              <a
                key={n.id}
                className={`nv ${n.id === active ? 'on' : ''}`}
                href={n.href}
                aria-current={n.id === active ? 'page' : undefined}
                onClick={(e) => {
                  if (HAS_MODIFIER(e)) return;
                  e.preventDefault();
                  onNavigate(n.href);
                }}
              >
                <Icon name={n.icon} on={n.id === active} />
                <span>{n.label}</span>
                {n.count ? <span className="ct">{n.count}</span> : <span className="kb" aria-hidden="true">{n.keys}</span>}
              </a>
            ))}
          </div>
        ))}
        {promo}
      </nav>
      <div className="sbf">
        <Menu open={menu} anchor={meBtn} onClose={() => setMenu(false)} className="acct" label={t('ui.sidebar.account')}>
          {meMenu.map((m) => (
            <button key={m.label} type="button" role={m.on === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={m.on} onClick={() => { if (m.on === undefined) setMenu(false); m.onPress(); }}>
              <Icon name={m.icon} />{m.label}{m.on !== undefined && <span className="tgl"><i /></span>}
            </button>
          ))}
        </Menu>
        <button ref={meBtn} type="button" className="mebtn" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((o) => !o)}>
          <span className="av" style={{ background: me.bg, color: me.fg }}>{me.initials}{me.photo}</span>
          <span className="who"><b>{me.name}</b><small>{me.role}</small></span>
          <Icon name="caretUpDown" size={16} />
        </button>
      </div>
    </aside>
  );
}

/**
 * A school's logo image, or `fallback` (its letters, or nothing) while there is none or it cannot load: an expired link, storage
 * down, a file that is not an image. An image that failed before this mounted (from the cache) is caught too, so a broken
 * picture is never shown.
 */
export function LogoImage({ src, fallback = null, className, style }: { src?: string | null; fallback?: ReactNode; className?: string; style?: CSSProperties }) {
  const [failed, setFailed] = useState('');
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => { const i = ref.current; if (i && src && i.complete && !i.naturalWidth) setFailed(src); }, [src]);
  if (!src || failed === src) return <>{fallback}</>;
  return <img ref={ref} className={className} style={style} src={src} alt="" onError={() => setFailed(src)} />;
}

/** The school's card at the top of the admin menu. */
export function SchoolHeader({ logo, logoUrl, name, place, color }: { logo: string; logoUrl?: string | null; name: string; place: string; color?: string }) {
  // The mark wears the school's colour; a logo that loads covers it, one that cannot leaves the letters.
  return (
    <div className="plate">
      <span className="lg" style={markStyle(color)}><LogoImage className="lgi" src={logoUrl} fallback={logo} /></span>
      <div><b>{name}</b>{place && <small>{place}</small>}</div>
    </div>
  );
}

/** Another school's crest in its own colours (its brand colour's hue), where a page shows many schools. */
export function markStyle(color?: string): CSSProperties | undefined {
  if (!color || !/^#[0-9a-f]{6}$/i.test(color)) return undefined;
  return { background: color, color: readableOn(color) };
}

const ENV_TONE: Record<string, string> = { Production: 'r', 'Test track': 'o', Local: 'g' };

/** The workspace's card at the top of the console menu, with the environment marked: red is the real one. */
export function WorkspaceHeader({ env }: { env: string }) {
  return (
    <div className="plate">
      <span className="lg"><svg width="22" height="22" viewBox={MARK_VIEW_BOX} aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d={MARK_PATH} /></svg></span>
      <div><b>{t('ui.sidebar.tangent')}</b>{env && <div><span className={`env ${ENV_TONE[env] ?? 'r'}`}>{env}</span></div>}</div>
    </div>
  );
}
