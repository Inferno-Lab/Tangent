import { once } from 'node:events';
import { connect } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { StreamService, type LiveEvent } from '../src/school/stream.service.js';
import { alongRoute } from '../src/school/transport.service.js';
import { TenantService } from '../src/tenancy/tenant.js';
import { startHarness, type Harness } from './harness.js';

let h: Harness;
let admin: string;
let driver: string;
let parent: string;
let port: number;
let route: { id: string; sessions: string[] };
beforeAll(async () => {
  h = await startHarness();
  [admin, driver, parent] = [await h.login(), await h.login(h.people.driver.email), await h.login(h.people.parentOfTwo.phone)];
  await h.app.listen(0, '127.0.0.1');
  port = (h.app.getHttpServer().address() as { port: number }).port;
  const mine = await h.userId(h.people.driver.email);
  route = (await view()).find((r: any) => r.driverUserId === mine && r.riders);
}, 240_000);
afterAll(async () => { await h?.close(); });

const HERE = { lat: 18.5204, lng: 73.8567 };
const view = async () => (await h.call('GET', '/v1/transport', { token: admin })).json.routes;
const start = async () => (await h.call('POST', '/v1/f/driver/trips', { token: driver, body: { routeId: route.id, kind: route.sessions[0] ?? 'morning' } })).json.id as string;
const end = (id: string) => h.call('POST', `/v1/f/driver/trips/${id}/end`, { token: driver, body: {} });
const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 50)); };

/** A live socket as the admin page or the driver's phone opens it: what it was sent, and the code it was closed with. */
async function socket(first?: object) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/live`);
  const s = { got: [] as any[], code: 0, send: (m: unknown) => ws.send(typeof m === 'string' ? m : JSON.stringify(m)), close: () => ws.close() };
  ws.onmessage = (e) => { s.got.push(JSON.parse(String(e.data))); };
  ws.onclose = (e) => { s.code = e.code; };
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  if (first) s.send({ type: 'hello', school: h.slug, ...first });
  return s;
}
const refused = async (first: object) => {
  const s = await socket(first);
  await until(() => !!s.code);
  // Said as a message too: a proxy in front may drop the closing code.
  expect(s.got.at(-1)).toEqual({ type: 'refused', status: s.code - 4000 });
  return s.code;
};
/** What one person's app is sent on its live stream while `run` runs. */
async function hears(userId: string, run: () => Promise<unknown>): Promise<LiveEvent[]> {
  const got: LiveEvent[] = [];
  const t = await h.app.get(TenantService).resolve(h.slug);
  const stream = h.app.get(StreamService);
  const off = stream.subscribe(t, userId, (e) => got.push(e), () => undefined);
  // Listening is on once a message to this person arrives.
  for (let i = 0; i < 40 && !got.length; i++) { await stream.emit(t, [userId], { type: 'config', data: {} }); await new Promise((r) => setTimeout(r, 50)); }
  await run();
  await new Promise((r) => setTimeout(r, 300));
  off();
  return got.filter((e) => e.type !== 'config');
}

describe('how far along its stops the bus is', () => {
  // Four stops a kilometre or so apart on one road; the third has no place yet.
  const stops = [73.8, 73.81, null, 73.83].map((lng, i) => ({ id: `s${i}`, lat: lng && 18.5, lng }));
  const reached = (lng: number) => [...alongRoute(stops, { lat: 18.5001, lng })!.reached];
  it('counts the stops behind it, and those with no place between them', () => {
    expect(reached(73.795), 'on its way to the first').toEqual([]);
    expect(reached(73.8)).toEqual(['s0']);
    expect(reached(73.805)).toEqual(['s0']);
    expect(reached(73.81)).toEqual(['s0', 's1']);
    expect(reached(73.82)).toEqual(['s0', 's1']);
    expect(reached(73.83)).toEqual(['s0', 's1', 's2', 's3']);
    expect(alongRoute(stops, { lat: 18.5, lng: 73.805 })!.progress).toBeCloseTo(0.25);
    expect(alongRoute(stops.slice(0, 1), HERE), 'one stop is no road').toBeNull();
  });
});

describe('the live bus over a WebSocket', () => {
  it('sends the office every move the driver’s phone sends, and the trip starting and ending', async () => {
    const office = await socket({ token: admin, watch: 'buses' });
    await until(() => office.got.length > 0);
    expect(office.got).toEqual([{ type: 'ready' }]);
    const trip = await start();
    const phone = await socket({ token: driver });
    for (const lat of [HERE.lat, HERE.lat + 0.001]) phone.send({ type: 'position', trip, lat, lng: HERE.lng });
    await until(() => phone.got.length === 2);
    expect(phone.got).toEqual([{ type: 'sent', status: 200 }, { type: 'sent', status: 200 }]);
    await until(() => office.got.length >= 4);
    expect(office.got.filter((e) => e.type === 'bus.position').map((e) => e.data)).toMatchObject([{ routeId: route.id, ...HERE }, { routeId: route.id, lat: HERE.lat + 0.001 }]);
    expect((await view()).find((r: any) => r.id === route.id).bus).toMatchObject({ lat: HERE.lat + 0.001 });
    // An app from before the socket still sends each position as a call, and the office sees it move too.
    await h.call('POST', `/v1/f/driver/trips/${trip}/position`, { token: driver, body: { lat: 18.53, lng: HERE.lng } });
    await end(trip);
    await until(() => office.got.length >= 6);
    expect(office.got.slice(-2)).toMatchObject([{ type: 'bus.position', data: { lat: 18.53 } }, { type: 'bus.trip', data: { running: false } }]);
    phone.send({ type: 'position', trip, ...HERE });
    await until(() => phone.got.length === 3);
    expect(phone.got[2], 'the trip has ended').toEqual({ type: 'sent', status: 409 });
    office.close(); phone.close();
  });

  it('is only for who may see Transport, and only the route’s crew says where its bus is', async () => {
    expect(await refused({ token: parent, watch: 'buses' })).toBe(4403);
    expect(await refused({ token: driver, watch: 'buses' })).toBe(4403);
    expect(await refused({ token: 'no-such-token', watch: 'buses' })).toBe(4401);
    expect(await refused({ token: admin, watch: 'buses', school: 'no-such-school' })).toBe(4404);
    const rude = await socket();
    rude.send('not json');
    await until(() => !!rude.code);
    expect(rude.code).toBe(4400);
    const early = await socket();
    early.send({ type: 'position', trip: 'trp_x', ...HERE });
    await until(() => !!early.code);
    expect(early.code, 'nothing before it says who it is').toBe(4401);
    const trip = await start();
    const family = await socket({ token: parent });
    family.send({ type: 'position', trip, ...HERE });
    await until(() => family.got.length > 0);
    expect(family.got).toEqual([{ type: 'sent', status: 403 }]);
    family.close();
    await end(trip);
    // Any other address does not open a socket.
    const raw = connect(port, '127.0.0.1');
    raw.write('GET /v1/other HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n');
    await once(raw, 'close');
  });

  it('shows the office no bus while the school’s setting is off, and keeps none that nobody may see', async () => {
    const trip = await start();
    const office = await socket({ token: admin, watch: 'buses' });
    await until(() => office.got.length > 0);
    const drive = (lat: number) => h.call('POST', `/v1/f/driver/trips/${trip}/position`, { token: driver, body: { lat, lng: HERE.lng } });
    const kept = async () => (await h.schoolSql('select lat from bus_positions where route_id = $1', [route.id]))[0].lat;
    try {
      await h.setSettings({ 'transport.officeLive': false });
      expect((await drive(18.6)).status).toBe(200);
      expect((await view()).every((r: any) => r.bus === null)).toBe(true);
      expect(await kept(), 'families still see it live').toBe(18.6);
      expect(await refused({ token: admin, watch: 'buses' })).toBe(4403);
      await h.setSettings({ 'transport.families': 'none' });
      expect((await drive(18.7)).status).toBe(200);
      expect(await kept(), 'nobody may see it').toBe(18.6);
      expect(office.got.filter((e) => e.type === 'bus.position'), 'a page already open hears no more').toEqual([]);
      await h.setSettings({ 'transport.officeLive': true });
      await drive(18.8);
      await until(() => office.got.some((e) => e.type === 'bus.position'));
      expect(office.got.at(-1)).toMatchObject({ type: 'bus.position', data: { lat: 18.8 } });
    } finally {
      await h.setSettings({ 'transport.officeLive': true, 'transport.families': 'live' });
      office.close();
      await end(trip);
    }
  });
});

describe('a live message meant for nobody', () => {
  it('reaches nobody: with families seeing nothing of the bus, no phone hears of a trip or a child', async () => {
    const child = (await h.schoolSql('select student_id id from transport_assignments where route_id = $1 limit 1', [route.id]))[0].id;
    const teacher = await h.userId(h.people.classTeacher.email);
    try {
      await h.setSettings({ 'transport.families': 'none' });
      const got = await hears(teacher, async () => {
        const trip = await start();
        await h.call('POST', `/v1/f/driver/trips/${trip}/position`, { token: driver, body: HERE });
        await h.call('POST', `/v1/f/driver/trips/${trip}/marks`, { token: driver, body: { studentId: child, event: 'boarded' } });
        await end(trip);
        await h.app.get(StreamService).emit(await h.app.get(TenantService).resolve(h.slug), [], { type: 'chat.typing', data: { name: 'Someone' } });
      });
      expect(got).toEqual([]);
    } finally {
      await h.setSettings({ 'transport.families': 'live' });
    }
  });
});
