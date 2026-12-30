import { useLayoutEffect, useRef, useState } from 'react';
import type { BusRouteRow } from '@tangent/contracts';
import { t as tr } from '@tangent/web-ui';
import { Ico } from '../../app/kit';

// The one place that names where the street map comes from (docs/integrations.md): free and without a key, by OpenStreetMap's
// rules for its tiles: its credit always in sight, and the browser says which site is asking (the pages otherwise do not).
// shortcut: their server promises commercial sites nothing; move to a paid tile service when many schools watch at once.
const TILES = 'https://tile.openstreetmap.org';
const TILE = 256;
const HEIGHT = 280;

/** Where a place is on the whole world's map at a zoom, in pixels (web mercator). */
export function pixel(lat: number, lng: number, zoom: number): [number, number] {
  const world = TILE * 2 ** zoom;
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return [((lng + 180) / 360) * world, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * world];
}

/** A street map that follows the bus, with the route's stops that have a place and fit whole; before a trip, the stops alone. */
export function BusMap({ stops, bus }: { stops: BusRouteRow['stops']; bus: BusRouteRow['bus'] }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [zoom, setZoom] = useState(15);
  const placed = stops.flatMap((s) => (s.lat != null && s.lng != null ? [{ ...s, lat: s.lat, lng: s.lng }] : []));
  const mid = (of: (s: (typeof placed)[number]) => number) => placed.reduce((n, s) => n + of(s), 0) / placed.length;
  const at = bus ?? (placed.length ? { lat: mid((s) => s.lat), lng: mid((s) => s.lng) } : null);
  const shown = !!at;
  useLayoutEffect(() => {
    if (!box.current) return;
    const seen = new ResizeObserver(([e]) => setWidth(e!.contentRect.width));
    seen.observe(box.current);
    return () => seen.disconnect();
  }, [shown]);
  if (!at) return null;
  const [cx, cy] = pixel(at.lat, at.lng, zoom);
  const x0 = cx - width / 2;
  const y0 = cy - HEIGHT / 2;
  const place = (lat: number, lng: number) => { const [x, y] = pixel(lat, lng, zoom); return { left: x - x0, top: y - y0 }; };
  const across = 2 ** zoom;
  const tiles: [number, number][] = [];
  if (width) for (let x = Math.floor(x0 / TILE); x * TILE < x0 + width; x++) for (let y = Math.max(0, Math.floor(y0 / TILE)); y < across && y * TILE < y0 + HEIGHT; y++) tiles.push([x, y]);
  return (
    <div ref={box} className="busmap" style={{ height: HEIGHT }}>
      <div role="img" aria-label={tr('admin.transport_page.the_route_on_a_map')}>
        {tiles.map(([x, y]) => (
          <img key={`${zoom}/${x}/${y}`} src={`${TILES}/${zoom}/${((x % across) + across) % across}/${y}.png`} alt="" width={TILE} height={TILE} loading="lazy" draggable={false} referrerPolicy="strict-origin-when-cross-origin"
            onError={(e) => { e.currentTarget.hidden = true; }} style={{ left: Math.round(x * TILE - x0), top: Math.round(y * TILE - y0) }} />
        ))}
        {placed.map((s) => ({ s, at: place(s.lat, s.lng) })).filter(({ at }) => at.left >= 12 && at.left <= width - 12 && at.top >= 12 && at.top <= HEIGHT - 12)
          .map(({ s, at }) => <span key={s.id} className="stop" data-tip={s.name} style={at}>{s.position}</span>)}
        {bus && <span className="bus" style={place(bus.lat, bus.lng)}><Ico d="transport" /></span>}
      </div>
      <div className="zoom">
        <button type="button" className="btn sm ico" aria-label={tr('admin.transport_page.zoom_in')} disabled={zoom >= 18} onClick={() => setZoom(zoom + 1)}><Ico d="plus" /></button>
        <button type="button" className="btn sm ico" aria-label={tr('admin.transport_page.zoom_out')} disabled={zoom <= 9} onClick={() => setZoom(zoom - 1)}><Ico d="minus" /></button>
      </div>
      <a className="credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">{tr('admin.transport_page.map_credit')}</a>
    </div>
  );
}
