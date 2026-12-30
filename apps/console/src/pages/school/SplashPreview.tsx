import { appTokens, DEFAULT_BRAND, hueOf, type HueMode, type SplashGround } from '@tangent/contracts';
import { LogoImage, t as tr } from '@tangent/web-ui';

/**
 * The app's splash screen as the school's phones draw it (lib/features/auth/screens/splash_view.dart): the logo, or the
 * letters without one, the name, the tagline and who made the app on the chosen ground, in the school's own colours.
 */
export function SplashPreview({ ground, name, tagline, poweredBy, letters, colour, logoUrl }: { ground: SplashGround; name: string; tagline: string; poweredBy: boolean; letters: string; colour: string; logoUrl: string | null }) {
  const hue = hueOf(/^#[0-9a-fA-F]{6}$/.test(colour) ? colour : DEFAULT_BRAND);
  const phone = (mode: HueMode, on: 'brand' | 'bg', caption: string) => {
    const c = appTokens(hue, mode);
    const look = on === 'brand' ? { ground: c.brand, ink: c['on-brand'], soft: c['on-brand'], tile: c['on-brand'], onTile: c.brand } : { ground: c.bg, ink: c.t1, soft: c.t2, tile: c.brand, onTile: c['on-brand'] };
    return (
      <figure key={mode} className="spl">
        <div className="spl-p" style={{ background: look.ground, color: look.ink }}>
          <div className="spl-m">
            <span className="spl-r"><LogoImage className="spl-l" style={ground === 'night' ? undefined : { background: appTokens(hue, 'light').s1 }} src={logoUrl} fallback={<span className="spl-l" style={{ background: look.tile, color: look.onTile }}>{letters}</span>} /></span>
            <b>{name}</b>
          </div>
          <small style={{ color: look.soft }}>{tagline}</small>
          {poweredBy && <small style={{ color: look.soft, fontWeight: 700 }}>{tr('console.config_tab.powered_by')}</small>}
        </div>
        {caption && <figcaption className="help">{caption}</figcaption>}
      </figure>
    );
  };
  return (
    <div className="spls" role="group" aria-label={tr('console.config_tab.splash_preview')}>
      {ground === 'school' ? phone('light', 'brand', '') : ground === 'night' ? phone('amoled', 'bg', '') : [phone('light', 'bg', tr('console.config_tab.splash_light')), phone('amoled', 'bg', tr('console.config_tab.splash_dark'))]}
    </div>
  );
}
