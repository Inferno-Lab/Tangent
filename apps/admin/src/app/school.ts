/**
 * Which school this browser tab is for.
 *  - the one the server says this address is (`<name>.<our domain>`, or a school's own domain: apps/server/src/static.ts),
 *  - `/s/<slug>/...` on the shared address,
 *  - or the one a build was made for (`VITE_DEFAULT_SCHOOL`).
 */
export interface SchoolRoute {
  slug: string | null;
  /** The part of the path the router should ignore. */
  basepath: string;
  /** The address is the school's own, so another school is another address. */
  own?: boolean;
}

export function resolveSchool(pathname = window.location.pathname, named = document.querySelector<HTMLMetaElement>('meta[name=school]')?.content, fallback = import.meta.env.VITE_DEFAULT_SCHOOL as string | undefined): SchoolRoute {
  if (named) return { slug: named, basepath: '', own: true };
  const m = /^\/s\/([a-z][a-z0-9-]{2,30}[a-z0-9])(?=\/|$)/i.exec(pathname);
  // Capitals typed in the address open the same school; the router keeps the path as it was typed.
  if (m) return { slug: m[1]!.toLowerCase(), basepath: `/s/${m[1]}` };
  return { slug: fallback ?? null, basepath: '' };
}
