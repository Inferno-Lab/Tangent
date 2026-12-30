import { RESERVED_SLUGS, SLUG_RE } from '@tangent/contracts';

/** The domain each school's admin has a name under (SCHOOL_DOMAIN=tangent.uno: sunrisevalley.tangent.uno), or '' while they open at /s/<name>. */
const domain = () => process.env.SCHOOL_DOMAIN?.trim().toLowerCase() ?? '';
const free = (name: string) => SLUG_RE.test(name) && !(RESERVED_SLUGS as readonly string[]).includes(name);

/** Where a school's admin opens: its own domain, its name under ours, or a path on the shared site (`base`). Every link the server writes starts here. */
export function schoolSite(base: string, school: { webAddress: string; customDomain?: string }): string {
  if (school.customDomain) return `https://${school.customDomain}`;
  return domain() && free(school.webAddress) ? `${new URL(base).protocol}//${school.webAddress}.${domain()}` : `${base.replace(/\/$/, '')}/s/${school.webAddress}`;
}

/** What a request's host names: a school under our domain, a name that could be a school's own domain, or null for the shared site. */
export function schoolOfHost(host: string | undefined, shared: readonly (string | undefined)[]): { name: string; own: boolean } | null {
  const h = (host ?? '').toLowerCase();
  const d = domain();
  if (d && h.endsWith(`.${d}`)) {
    const name = h.slice(0, -(d.length + 1));
    return free(name) ? { name, own: false } : null;
  }
  const bare = h.replace(/:\d+$/, '');
  const ours = shared.some((u) => u && (URL.parse(u.includes('://') ? u : `https://${u}`)?.hostname === bare));
  return h === d || ours || !/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(bare) ? null : { name: bare, own: true };
}
