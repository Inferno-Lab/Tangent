/**
 * The console on an address of its own (CONSOLE_HOST, e.g. console.tangent.app pointed at this same server): its pages, its API
 * and its sign-in cookies then live only there, so a script that got into a school's admin (which shows text schools write) has no
 * way to the console's session. Without CONSOLE_HOST everything is served on every address, as on the free test track.
 * The build workflow's kit and report (`/console/v1/builds/…`) carry their own one-time code and are reached on any address.
 */
export type GateAnswer = { pass: true } | { redirect: string } | { missing: true };

export function hostGate(host: string | undefined, url: string, consoleHost: string | undefined): GateAnswer {
  if (!consoleHost) return { pass: true };
  const onConsole = (host ?? '').toLowerCase().replace(/:\d+$/, '') === consoleHost.toLowerCase();
  const path = url.split('?')[0]!;
  const consolePath = path === '/console' || path.startsWith('/console/');
  if (path.startsWith('/console/v1/builds/') || path === '/health' || path.startsWith('/health/')) return { pass: true };
  if (onConsole) {
    if (consolePath) return { pass: true };
    // The console's address opens the console; the school API and the admin are not served there.
    return path === '/' ? { redirect: '/console/' } : { missing: true };
  }
  if (!consolePath) return { pass: true };
  // Anywhere else, a console page moves to the console's own address and the console API is not there.
  return path.startsWith('/console/v1/') ? { missing: true } : { redirect: `https://${consoleHost}${url}` };
}
