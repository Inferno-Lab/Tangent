import { useContext } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouteContext, useRouter } from '@tanstack/react-router';
import type { ShellData } from '@tangent/contracts';
import { PagesNotFound, closest, useHue, useTheme } from '@tangent/web-ui';
import { AppContext } from '../../app/context';

/** A page that does not exist: the school's pages as a departures board, the address asked for NOT FOUND, the closest ones OPEN. */
export function NotFoundPage() {
  const app = useContext(AppContext);
  const { slug, client } = useRouteContext({ from: '__root__' });
  const router = useRouter();
  const qc = useQueryClient();
  const theme = useTheme(); // this page is outside the shell, so it takes the theme itself
  const brand = useQuery({ queryKey: ['brand', slug], queryFn: client.api.brand, staleTime: 5 * 60_000, retry: false });
  useHue(brand.data?.hue);
  // The person's own menu (only what they can open), from this visit or their last one; none before they sign in.
  const shell = qc.getQueryData<ShellData>(['shell']) ?? (() => { try { return JSON.parse(localStorage.getItem(`tangent.admin.${slug}.shell`) ?? 'null') as ShellData | null; } catch { return null; } })();
  const base = router.basepath === '/' ? '' : router.basepath;
  const go = (path: string) => (app ? app.go(path) : void router.navigate({ to: path as never }));
  const menu = (shell?.menu ?? []).flatMap((g) => g.pages).filter((p) => p.href !== '/').map((p) => ({ label: p.label, path: p.href }));
  const pages = closest(window.location.pathname.slice(base.length), menu).map((p) => ({ ...p, href: `${base}${p.path}`, onOpen: () => go(p.path) }));
  const school = shell?.school ?? brand.data;
  return (
    <div className={`nest nf ${theme.cls}`}>
      <PagesNotFound path={window.location.pathname} pages={pages} home={base || '/'} onHome={() => go('/')} onSearch={() => go('/?search=1')}
        school={{ name: school?.name ?? '', logo: school?.logoText ?? '', logoUrl: school?.logoUrl, color: school?.color }} />
    </div>
  );
}
