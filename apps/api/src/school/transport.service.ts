import { Injectable, type OnModuleInit } from '@nestjs/common';
import { itemName, listLabel, tripWay, roundMoney, type RouteBill, DEFAULT_TRIP_SESSIONS, fmtDate, schoolToday, type TripSession, type BusPosition, type BusRouteInput, type BusRouteRow, type TransportDocType, type TransportDocsPut, type RiderInput, type RiderRow, type TransportView, tx, DEFAULT_GENDERS, type ListItem } from '@tangent/contracts';
import { enqueue, newId, type Job } from '@tangent/db';
import { ApiError, forbidden, notFound } from '@tangent/nest-kit';
import { TenantService, type AuthedUser, type TenantCtx } from '../tenancy/tenant.js';
import { HubService } from './hub.service.js';
import { BUS_OFFICE, StreamService, type LiveEvent } from './stream.service.js';
import { ownHead } from './billing.js';
import { AuditService, Messenger, SettingsService, busCrew } from './support.js';

type User = { id: string; name: string };
const iso = (d: Date | null) => (d ? d.toISOString() : '');

/** How far along its stops the bus is: the stretch between two stops it is nearest to, and the stops behind it. A stop counts as
 * reached within 80 metres; stops with no place are passed over. Null while fewer than two have one.
 * shortcut: goes by where the bus is now, so a road driven both ways may count the wrong stretch; keep the trip's own path if schools see that. */
export function alongRoute(stops: { id: string; lat: number | null; lng: number | null }[], bus: { lat: number; lng: number }): { progress: number; reached: Set<string> } | null {
  const flat = Math.cos((bus.lat * Math.PI) / 180);
  // Metres east and north of the bus.
  const at = stops.flatMap((s, i) => (s.lat != null && s.lng != null ? [{ i, x: (s.lng - bus.lng) * 111_320 * flat, y: (s.lat - bus.lat) * 111_320 }] : []));
  if (at.length < 2) return null;
  let best = { from: 0, t: 0, d: Infinity };
  for (let k = 0; k + 1 < at.length; k++) {
    const a = at[k]!, dx = at[k + 1]!.x - a.x, dy = at[k + 1]!.y - a.y;
    const t = Math.min(1, Math.max(0, -(a.x * dx + a.y * dy) / (dx * dx + dy * dy || 1)));
    const d = Math.hypot(a.x + t * dx, a.y + t * dy);
    // At a stop two stretches are as near: the later one, whose start it is.
    if (d <= best.d) best = { from: k, t, d };
  }
  const near = (s: { x: number; y: number }) => Math.hypot(s.x, s.y) <= 80;
  const first = at[best.from]!, next = at[best.from + 1]!;
  const last = near(next) ? next.i : best.from > 0 || best.t > 0 || near(first) ? first.i : -1;
  return { progress: (best.from + best.t) / (at.length - 1), reached: new Set(stops.slice(0, last + 1).map((s) => s.id)) };
}
// A position older than this is not "live": the app says when the bus was last seen instead.
const STALE_MS = 10 * 60_000;
// Families' apps ask for the bus again at each move (its ETA may be a paid question): they hear of one this often, the office of all.
const FAMILIES_MS = 15_000;

/**
 * Whether a member of staff uses the app as bus crew ($1: their user ID): a route's driver, or its attendant when they teach
 * no class (a teacher on bus duty keeps the teachers' app).
 */
export const BUS_CREW_SQL = busCrew('$1');

/** Routes with their stops and times, who rides which bus to which stop, the route fee, and the bus's live position. */
@Injectable()
export class TransportService implements OnModuleInit {
  /** When "near your stop" was last worked out for a running trip, so a position every few seconds does not ask the maps service each time. */
  private readonly asked = new Map<string, number>();
  /** When families last heard where a route's bus is. */
  private readonly heard = new Map<string, number>();

  constructor(
    private readonly audit: AuditService,
    private readonly hubs: HubService,
    private readonly messenger: Messenger,
    private readonly settings: SettingsService,
    private readonly stream: StreamService,
    private readonly tenants: TenantService,
  ) {}

  onModuleInit(): void {
    // While a trip with a GPS tracker runs, positions are read every 30 seconds; the job stops renewing itself when none runs.
    this.hubs.handle('transport.poll', async (job: Job) => {
      const s = await this.hubs.schoolPool(job.schoolId ?? '');
      if (!s) return 'School not found.';
      const t = await this.tenants.resolve(s.slug);
      const moved = await this.pollTrackers(t);
      const still = (await t.pool.query("select 1 from bus_trips b join transport_routes r on r.id = b.route_id where b.day = $1 and b.ended_at is null and r.tracker_id <> '' limit 1", [schoolToday()])).rowCount;
      if (still) await enqueue(this.hubs.hub.o.pool as never, 'transport.poll', s.id, { at: Date.now() }, new Date(Date.now() + 30_000));
      return `${moved} buses moved.`;
    });
    this.hubs.handle('transport.documents', async (job: Job) => {
      const s = await this.hubs.schoolPool(job.schoolId ?? '');
      return s ? this.remindDocuments(await this.tenants.resolve(s.slug)) : 'School not found.';
    });
  }

  async view(t: TenantCtx): Promise<TransportView> {
    return { routes: await this.forOffice(t), riders: await this.riders(t), maps: !!(await this.maps(t)) };
  }

  /** The office's routes: where each bus is only while the school lets the office see it (transport.officeLive). */
  private async forOffice(t: TenantCtx, ids?: string[]): Promise<BusRouteRow[]> {
    const [rows, sees] = await Promise.all([this.routes(t, ids), this.officeSees(t)]);
    return sees ? rows : rows.map((r) => ({ ...r, bus: null }));
  }

  private officeSees(t: TenantCtx): Promise<boolean> {
    return this.settings.value<boolean>(t, 'transport.officeLive', true);
  }

  /** The office may watch the buses move, or it is told why not. */
  async mayWatch(t: TenantCtx): Promise<void> {
    if (!(await this.officeSees(t))) throw forbidden(tx('Your school does not show where its buses are.'));
  }

  async routes(t: TenantCtx, ids?: string[]): Promise<BusRouteRow[]> {
    const [routes, stops, riders, bus, trips, sessions, docs] = await Promise.all([
      t.pool.query(`select r.*, u.name driver_user_name, u.phone driver_user_phone, au.name attendant_user_name, au.phone attendant_user_phone from transport_routes r
        left join users u on u.id = r.driver_user_id left join users au on au.id = r.attendant_user_id where ($1::text[] is null or r.id = any($1)) order by r.name`, [ids ?? null]),
      // A stop's and a route's riders: whoever is picked up or dropped there.
      t.pool.query(`select s.*, (select count(*) from transport_assignments a where (a.stop_id = s.id and a.ways <> 'from') or (coalesce(a.drop_stop_id, a.stop_id) = s.id and a.ways <> 'to'))::int riders
        from transport_stops s order by route_id, position`),
      t.pool.query(`select r.id route_id, count(distinct s.id)::int n from transport_routes r join transport_assignments a on (a.route_id = r.id and a.ways <> 'from') or (coalesce(a.drop_route_id, a.route_id) = r.id and a.ways <> 'to')
        join students s on s.id = a.student_id and s.status = 'active' group by r.id`),
      t.pool.query('select * from bus_positions'),
      t.pool.query(`select b.*, (select count(*) filter (where m.event = 'boarded') from bus_trip_marks m where m.trip_id = b.id)::int boarded,
        (select count(*) filter (where m.event = 'dropped') from bus_trip_marks m where m.trip_id = b.id)::int dropped,
        (select count(*) filter (where m.event = 'absent') from bus_trip_marks m where m.trip_id = b.id)::int absent from bus_trips b where b.day = $1 order by b.started_at`, [schoolToday()]),
      this.sessions(t),
      t.pool.query<{ route_id: string; type_key: string; number: string; expires_on: string | null }>('select route_id, type_key, number, expires_on::text from transport_documents'),
    ]);
    const tripName = (k: string) => listLabel(sessions, k);
    const n = new Map(riders.rows.map((r) => [r.route_id, r.n]));
    const pos = new Map(bus.rows.map((b) => [b.route_id, b]));
    return routes.rows.map((r) => ({
      id: r.id, name: r.name, vehicle: r.vehicle, driverUserId: r.driver_user_id, driverName: r.driver_user_name ?? r.driver_name, driverPhone: r.driver_user_phone ?? r.driver_phone,
      attendantName: r.attendant_name || (r.attendant_user_name ?? ''), attendantPhone: r.attendant_phone || (r.attendant_user_phone ?? ''), attendantUserId: r.attendant_user_id ?? null, attendantGender: r.attendant_gender ?? '', sessions: r.sessions ?? [], trackerId: r.tracker_id, fee: r.fee, riders: n.get(r.id) ?? 0,
      trips: trips.rows.filter((x) => x.route_id === r.id).map((x) => ({ id: x.id, kind: x.kind, name: tripName(x.kind), startedAt: x.started_at.toISOString(), endedAt: x.ended_at?.toISOString() ?? null, lateMinutes: x.late_minutes, lateReason: x.late_reason, boarded: x.boarded, dropped: x.dropped, absent: x.absent })),
      stops: stops.rows.filter((s) => s.route_id === r.id).map((s) => ({ id: s.id, name: s.name, position: s.position, pickup: s.pickup, dropTime: s.drop_time, lat: s.lat, lng: s.lng, riders: s.riders, slab: s.slab ?? '' })),
      bus: pos.get(r.id) ? { lat: pos.get(r.id).lat, lng: pos.get(r.id).lng, at: iso(pos.get(r.id).at) } : null,
      documents: docs.rows.filter((d) => d.route_id === r.id).map((d) => ({ type: d.type_key, number: d.number, expiresOn: d.expires_on })),
    }));
  }

  /** A route's documents as the office writes them: a kind left with no number and no date is taken away. */
  async putDocuments(t: TenantCtx, user: User, routeId: string, b: TransportDocsPut): Promise<BusRouteRow> {
    const types = await this.settings.value<TransportDocType[]>(t, 'transport.documents', []);
    const route = (await t.pool.query<{ name: string }>('select name from transport_routes where id = $1', [routeId])).rows[0];
    if (!route) throw notFound(tx('That route'));
    if (b.docs.some((d) => !types.some((x) => x.key === d.type))) throw new ApiError('validation', tx('Choose one of the documents the school keeps, in Transport’s settings.'));
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      for (const d of b.docs) {
        if (!d.number && !d.expiresOn) await client.query('delete from transport_documents where route_id = $1 and type_key = $2', [routeId, d.type]);
        else await client.query(`insert into transport_documents (route_id, type_key, number, expires_on, by_name) values ($1,$2,$3,$4,$5)
          on conflict (route_id, type_key) do update set number = excluded.number, expires_on = excluded.expires_on, by_name = excluded.by_name, updated_at = now()`, [routeId, d.type, d.number, d.expiresOn, user.name]);
      }
      await client.query('commit');
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'transport.documents', entity: 'route', entityId: routeId, detail: { name: route.name } });
    return (await this.forOffice(t, [routeId]))[0]!;
  }

  /**
   * Each morning: a document that runs out within its kind's days is told to the transport office and, for the vehicle's and their
   * own, to the route's driver: on the first day it is within them, a week before, and on the day.
   */
  async remindDocuments(t: TenantCtx): Promise<string> {
    const types = await this.settings.value<TransportDocType[]>(t, 'transport.documents', []);
    if (!types.length) return 'No documents kept.';
    const today = schoolToday();
    const rows = (await t.pool.query<{ type_key: string; expires_on: string; route: string; driver_phone: string | null; driver_email: string | null; left: number }>(
      `select d.type_key, d.expires_on::text, r.name route, u.phone driver_phone, u.email driver_email, (d.expires_on - $1::date) "left" from transport_documents d
         join transport_routes r on r.id = d.route_id left join users u on u.id = r.driver_user_id and u.status = 'active' where d.expires_on is not null`, [today])).rows;
    const due = rows.flatMap((r) => {
      const ty = types.find((x) => x.key === r.type_key);
      return ty && r.left >= 0 && r.left <= ty.remindDays && [ty.remindDays, 7, 0].includes(r.left) ? [{ ...r, ty }] : [];
    });
    if (!due.length) return 'Nothing runs out soon.';
    const office = (await t.pool.query<{ phone: string | null; email: string | null }>(`select u.phone, u.email from users u where u.kind = 'staff' and u.status = 'active'
      and exists (select 1 from user_roles ur join roles ro on ro.id = ur.role_id where ur.user_id = u.id and ro.permissions ? 'transport.write')`)).rows;
    const sent = await this.messenger.notify(t, 'transport.documentDue', due.flatMap((d) => {
      const to = [...office, ...(d.ty.of !== 'attendant' && (d.driver_phone || d.driver_email) ? [{ phone: d.driver_phone, email: d.driver_email }] : [])]
        .filter((p, i, all) => (p.phone || p.email) && all.findIndex((q) => (q.phone ?? q.email) === (p.phone ?? p.email)) === i);
      const vars = { document: () => itemName(d.ty), route: d.route, date: () => fmtDate(d.expires_on),
        days: () => (d.left === 0 ? tx('today') : tx('in {n, plural, one {# day} other {# days}}', { n: d.left })) };
      return to.map((p) => ({ to: p.phone ?? '', email: p.email, vars }));
    }));
    return `${due.length} documents run out soon, ${sent} told`;
  }

  async riders(t: TenantCtx): Promise<RiderRow[]> {
    const { rows } = await t.pool.query(
      `select s.id, s.name, c.name class_name, a.route_id, a.stop_id, a.ways, a.drop_route_id, a.drop_stop_id from students s join classes c on c.id = s.class_id left join transport_assignments a on a.student_id = s.id
       where s.status = 'active' order by c.grade, c.section, s.roll_no, s.name`);
    return rows.map((r) => ({ studentId: r.id, student: r.name, className: r.class_name, routeId: r.route_id, stopId: r.stop_id, ways: r.ways ?? 'both', dropRouteId: r.drop_route_id ?? null, dropStopId: r.drop_stop_id ?? null }));
  }

  async saveRoute(t: TenantCtx, user: User, b: BusRouteInput, id?: string): Promise<BusRouteRow> {
    if (b.driverUserId && !(await t.pool.query("select 1 from users where id = $1 and kind = 'staff' and status = 'active'", [b.driverUserId])).rowCount) throw new ApiError('validation', 'Choose the driver from the staff list.', { fields: { driverUserId: 'Choose a member of staff.' } });
    const clash = (await t.pool.query('select id from transport_routes where lower(name) = lower($1) and id <> coalesce($2, \'\')', [b.name, id ?? null])).rows[0];
    if (clash) throw new ApiError('validation', 'Another route has that name.', { fields: { name: 'Choose another name.' } });
    if (b.attendantUserId && !(await t.pool.query("select 1 from users where id = $1 and kind = 'staff' and status = 'active'", [b.attendantUserId])).rowCount) {
      throw new ApiError('validation', tx('Choose the attendant from the staff list.'), { fields: { attendantUserId: tx('Choose from the list.') } });
    }
    if (b.attendantUserId && b.attendantUserId === b.driverUserId) throw new ApiError('validation', tx('The driver cannot also be the attendant.'), { fields: { attendantUserId: tx('Choose someone else.') } });
    if (b.attendantGender && !(await this.settings.value<ListItem[]>(t, 'lists.genders', DEFAULT_GENDERS)).some((g) => g.key === b.attendantGender)) {
      throw new ApiError('validation', tx('Choose from the school’s list.'), { fields: { attendantGender: tx('Choose from the list.') } });
    }
    const known = (await this.sessions(t)).map((s) => s.key);
    if (b.sessions.some((s) => !known.includes(s))) throw new ApiError('validation', tx('Choose the school’s trips.'), { fields: { sessions: tx('Choose from the list.') } });
    const sessions = [...new Set(b.sessions)];
    // Families call the attendant from the app: the number is kept in international form like every other.
    const attendantPhone = b.attendantPhone?.trim() ? this.settings.phone(t, b.attendantPhone, 'attendantPhone') : '';
    const client = await t.pool.connect();
    try {
      await client.query('begin');
      if (id) {
        const r = await client.query('update transport_routes set name = $2, vehicle = $3, driver_user_id = $4, attendant_name = $5, attendant_phone = $6, tracker_id = $7, fee = $8, attendant_user_id = $9, sessions = $10, attendant_gender = $11 where id = $1',
          [id, b.name, b.vehicle, b.driverUserId, b.attendantName, attendantPhone, b.trackerId, b.fee, b.attendantUserId, JSON.stringify(sessions), b.attendantGender]);
        if (!r.rowCount) throw notFound('That route');
      } else {
        id = newId('rte');
        await client.query('insert into transport_routes (id, name, vehicle, driver_user_id, attendant_name, attendant_phone, tracker_id, fee, attendant_user_id, sessions, attendant_gender) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
          [id, b.name, b.vehicle, b.driverUserId, b.attendantName, attendantPhone, b.trackerId, b.fee, b.attendantUserId, JSON.stringify(sessions), b.attendantGender]);
      }
      // Stops are replaced in order; a stop kept by its ID keeps its riders.
      const keep = b.stops.map((s) => s.id).filter((x): x is string => !!x);
      await client.query('delete from transport_stops where route_id = $1 and not (id = any($2))', [id, keep]);
      for (const [i, s] of b.stops.entries()) {
        await client.query(
          `insert into transport_stops (id, route_id, name, position, pickup, drop_time, lat, lng, slab) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
           on conflict (id) do update set name = excluded.name, position = excluded.position, pickup = excluded.pickup, drop_time = excluded.drop_time, lat = excluded.lat, lng = excluded.lng, slab = excluded.slab`,
          [s.id ?? newId('stp'), id, s.name, i + 1, s.pickup, s.dropTime, s.lat, s.lng, s.slab]);
      }
      await client.query('update transport_assignments set route = $2 where route_id = $1', [id, b.name]);
      await client.query('commit');
    } catch (e) {
      await client.query('rollback').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'transport.route.saved', entity: 'route', entityId: id, detail: { name: b.name, stops: b.stops.length } });
    return (await this.forOffice(t, [id!]))[0]!;
  }

  async deleteRoute(t: TenantCtx, user: User, id: string): Promise<void> {
    const n = Number((await t.pool.query<{ n: string }>('select count(*) n from transport_assignments where route_id = $1', [id])).rows[0]!.n);
    if (n) throw new ApiError('conflict', tx('{n, plural, one {# student} other {# students}} ride this route. Move them to another route first.', { n }));
    const r = await t.pool.query('delete from transport_routes where id = $1 returning name', [id]);
    if (!r.rowCount) throw notFound('That route');
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'transport.route.deleted', entity: 'route', entityId: id, detail: { name: r.rows[0].name } });
  }

  /** Puts a student on a route and stop, or takes them off (routeId null). */
  async setRider(t: TenantCtx, user: User, b: RiderInput): Promise<void> {
    if (!b.routeId) {
      await t.pool.query('delete from transport_assignments where student_id = $1', [b.studentId]);
    } else {
      const r = (await t.pool.query<{ name: string }>('select name from transport_routes where id = $1', [b.routeId])).rows[0];
      if (!r) throw notFound('That route');
      const onRoute = async (stop: string | null, route: string) => !stop || !!(await t.pool.query('select 1 from transport_stops where id = $1 and route_id = $2', [stop, route])).rowCount;
      if (!(await onRoute(b.stopId, b.routeId))) throw new ApiError('validation', tx('That stop is not on this route.'), { fields: { stopId: tx('Choose a stop on this route.') } });
      // Only home: picked up nowhere. Only to school: dropped nowhere, so a drop elsewhere means nothing.
      const drop = b.ways === 'to' ? { route: null, stop: null } : { route: b.dropRouteId === b.routeId ? null : b.dropRouteId, stop: b.dropStopId === b.stopId && !b.dropRouteId ? null : b.dropStopId };
      if (drop.route && !(await t.pool.query('select 1 from transport_routes where id = $1', [drop.route])).rowCount) throw notFound(tx('That route'));
      if (!(await onRoute(drop.stop, drop.route ?? b.routeId))) throw new ApiError('validation', tx('That stop is not on the route that drops them.'), { fields: { dropStopId: tx('Choose a stop on that route.') } });
      await t.pool.query(
        `insert into transport_assignments (student_id, route, route_id, stop_id, since, ways, drop_route_id, drop_stop_id) values ($1,$2,$3,$4,$5,$6,$7,$8)
         on conflict (student_id) do update set route = excluded.route, route_id = excluded.route_id, stop_id = excluded.stop_id, ways = excluded.ways,
           drop_route_id = excluded.drop_route_id, drop_stop_id = excluded.drop_stop_id,
           since = case when transport_assignments.route_id is distinct from excluded.route_id then excluded.since else transport_assignments.since end`, [b.studentId, r.name, b.routeId, b.stopId, schoolToday(), b.ways, drop.route, drop.stop]);
    }
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'transport.rider', entity: 'student', entityId: b.studentId, detail: { routeId: b.routeId, stopId: b.stopId } });
  }

  /**
   * The bus's position, from the driver's phone (the teacher app, a staff member who drives the route or may manage transport).
   * Families at stops the bus is now near are told once a day.
   */
  /** The school's maps connection, or null without one (the test track has no real places). */
  private async maps(t: TenantCtx) {
    const maps = await this.hubs.hub.resolve('maps', t.info.id, t.info.slug).catch(() => null);
    return maps?.adapter.maps && !maps.sandbox ? { ctx: maps.ctx, api: maps.adapter.maps } : null;
  }

  /** Places for a stop, from the school's maps connection; none on the test track (stops are placed once maps are set up). */
  async places(t: TenantCtx, q: string): Promise<{ label: string; lat: number; lng: number }[]> {
    const maps = await this.maps(t);
    return maps ? maps.api.geocode(maps.ctx, q) : [];
  }

  /**
   * Bills every rider of a route its fee, as a Transport fee (the route is the one home of what transport costs). A rider who
   * already has a fee with the same name is skipped, so billing twice adds nothing.
   */
  async billRiders(t: TenantCtx, user: { id: string; name: string }, routeId: string, b: RouteBill): Promise<{ created: number; skipped: number; total: number }> {
    const r = (await t.pool.query<{ name: string; fee: number }>('select name, fee::float8 fee from transport_routes where id = $1', [routeId])).rows[0];
    if (!r) throw notFound('That route');
    const [by, per, slabs] = await Promise.all([this.settings.value<string>(t, 'transport.feeBy', 'route'), this.settings.value<string>(t, 'transport.feePer', 'bill'),
      this.settings.value<{ key: string; amount: number }[]>(t, 'transport.slabs', [])]);
    if (per === 'month' && (!b.from || !b.to)) throw new ApiError('validation', tx('Choose the months this bill covers.'), { fields: { [b.from ? 'to' : 'from']: tx('Choose a month') } });
    await ownHead(t.pool, 'transport');
    const riders = (await t.pool.query<{ student_id: string; slab: string | null; since: string | null }>(
      `select a.student_id, sp.slab, to_char(a.since, 'YYYY-MM') since from transport_assignments a join students s on s.id = a.student_id and s.status = 'active'
       left join transport_stops sp on sp.id = a.stop_id where a.route_id = $1`, [routeId])).rows;
    // Each rider's own fee: their stop's band where the school charges by band (a stop with none takes the route's), for each month they rode.
    const owe = riders.map((x) => {
      const each = (by === 'stop' && slabs.find((s) => s.key === x.slab)?.amount) || r.fee;
      if (per !== 'month') return { ...x, amount: each };
      const start = x.since && x.since > b.from! ? x.since : b.from!;
      const months = start > b.to! ? 0 : (Number(b.to!.slice(0, 4)) - Number(start.slice(0, 4))) * 12 + Number(b.to!.slice(5)) - Number(start.slice(5)) + 1;
      return { ...x, amount: roundMoney(each * months) };
    });
    if (!owe.some((x) => x.amount > 0)) throw new ApiError('validation', by === 'stop' ? tx('Neither this route nor its stops’ bands have a fee. Set one first.') : 'This route has no fee. Set it on the route first.');
    let created = 0, total = 0;
    for (const x of owe) {
      if (!(x.amount > 0) || (await t.pool.query('select 1 from fee_invoices where student_id = $1 and title = $2', [x.student_id, b.title])).rowCount) continue;
      const amount = await this.settings.billed(t, 'transport', x.amount);
      await t.pool.query("insert into fee_invoices (id, student_id, head, title, amount, due_on) values ($1,$2,'transport',$3,$4,$5)", [newId('inv'), x.student_id, b.title, amount, b.dueOn]);
      created++;
      total += amount;
    }
    const riders_ = riders.map((x) => x.student_id);
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'transport.billed', entity: 'route', entityId: routeId, detail: { title: b.title, created } });
    return { created, skipped: riders_.length - created, total: roundMoney(total) };
  }

  /** The driver of a route (or someone who may change transport) may run its trips. */
  /** The school's trips a day, in the order they run. */
  async sessions(t: TenantCtx): Promise<TripSession[]> {
    return [...(await this.settings.value<TripSession[]>(t, 'transport.sessions', DEFAULT_TRIP_SESSIONS))].sort((a, b) => a.from.localeCompare(b.from));
  }

  private async mayDrive(t: TenantCtx, user: AuthedUser, routeId: string): Promise<void> {
    const r = (await t.pool.query<{ driver_user_id: string | null; attendant_user_id: string | null }>('select driver_user_id, attendant_user_id from transport_routes where id = $1', [routeId])).rows[0];
    if (!r) throw notFound('That route');
    if (r.driver_user_id !== user.id && r.attendant_user_id !== user.id && !user.permissions.includes('transport.write')) throw forbidden(tx('Only the route’s driver or attendant can run its trips.'));
  }

  /** What families see of the bus: live on the map, its route and times, or nothing (transport.families). */
  private shows(t: TenantCtx): Promise<'live' | 'route' | 'none'> {
    return this.settings.value<'live' | 'route' | 'none'>(t, 'transport.families', 'live');
  }

  /** The families of the children who ride a route: their accounts (for the live stream) and phones (for messages). */
  private async families(t: TenantCtx, routeId: string, studentId?: string): Promise<{ user_id: string | null; phone: string | null; email: string | null; told: boolean; student: string; stop: string | null }[]> {
    // A bus the school keeps to its office reaches no family, by message or on the map.
    if ((await this.shows(t)) === 'none') return [];
    // Every family account sees the bus move; messages go only to the guardians the office says get them.
    return (await t.pool.query(
      `select g.user_id, g.phone, g.email, sg.gets_messages told, st.name student, sp.name stop from transport_assignments a join students st on st.id = a.student_id and st.status = 'active'
       join student_guardians sg on sg.student_id = st.id join guardians g on g.id = sg.guardian_id left join transport_stops sp on sp.id = a.stop_id
       where (a.route_id = $1 or a.drop_route_id = $1) and ($2::text is null or st.id = $2)`, [routeId, studentId ?? null])).rows;
  }

  /** Tells the families of a route and whoever watches the buses in the office. */
  private tell(t: TenantCtx, fam: { user_id: string | null }[], e: LiveEvent): Promise<void> {
    return this.stream.emit(t, [BUS_OFFICE, ...fam.flatMap((f) => f.user_id ?? [])], e);
  }

  /** The driver's day: the routes they drive, today's trips, and each stop with who gets on or off there (and whom to call about
   * them, where the school lets its crew see families' numbers). */
  async driverDay(t: TenantCtx, user: AuthedUser) {
    const routes = (await t.pool.query<{ id: string }>('select id from transport_routes where driver_user_id = $1 or attendant_user_id = $1 order by name', [user.id])).rows.map((r) => r.id);
    if (!routes.length) return { routes: [] };
    const all = (await this.sessions(t)).map((s) => ({ ...s, name: itemName(s) }));
    const [rows, riders, marks] = await Promise.all([
      this.routes(t, routes),
      // Each child where this bus picks them up and where it drops them: one row, 'both', when that is the same stop of the same route.
      t.pool.query<{ route_id: string; stop_id: string | null; id: string; name: string; class_name: string; way: 'both' | 'to' | 'from' }>(
        `with a as (select a.*, a.ways = 'both' and a.drop_route_id is null and a.drop_stop_id is null same from transport_assignments a)
         select x.* from (
           select a.route_id, a.stop_id, a.student_id, case when a.same then 'both' else 'to' end way from a where a.route_id = any($1) and a.ways <> 'from'
           union all
           select coalesce(a.drop_route_id, a.route_id), coalesce(a.drop_stop_id, a.stop_id), a.student_id, 'from' from a where coalesce(a.drop_route_id, a.route_id) = any($1) and a.ways <> 'to' and not a.same
         ) y cross join lateral (select y.route_id, y.stop_id, s.id, s.name, c.name class_name, y.way from students s join classes c on c.id = s.class_id where s.id = y.student_id and s.status = 'active') x
         order by x.name`, [routes]),
      t.pool.query<{ trip_id: string; student_id: string; event: string }>('select m.trip_id, m.student_id, m.event from bus_trip_marks m join bus_trips b on b.id = m.trip_id where b.day = $1 and b.route_id = any($2)', [schoolToday(), routes]),
    ]);
    // The parents the office says get messages, the first one first; no number leaves the server while the setting is off.
    const calls = (await this.settings.value<boolean>(t, 'transport.crewCalls', false)) ? (await t.pool.query<{ student_id: string; name: string; phone: string }>(
      `select sg.student_id, g.name, g.phone from student_guardians sg join guardians g on g.id = sg.guardian_id
       where sg.student_id = any($1) and sg.gets_messages and g.phone <> '' order by sg.is_primary desc, g.name`, [riders.rows.map((x) => x.id)])).rows : [];
    // The papers this person carries that run out soon or already have: the bus's and their own to a driver, an attendant's own to them.
    const types = await this.settings.value<TransportDocType[]>(t, 'transport.documents', []);
    const today = schoolToday();
    const due = (r: BusRouteRow) => r.documents.flatMap((d) => {
      const ty = types.find((x) => x.key === d.type);
      if (!ty || !d.expiresOn || (ty.of === 'attendant') === (r.driverUserId === user.id)) return [];
      const left = Math.round((Date.parse(d.expiresOn) - Date.parse(today)) / 86_400_000);
      return left <= ty.remindDays ? [{ name: itemName(ty), expiresOn: d.expiresOn, left }] : [];
    });
    return {
      routes: rows.map((r) => ({
        ...r,
        documentsDue: due(r),
        // The trips this route runs, with from when each is offered (the app starts the one it is time for).
        sessions: all.filter((s) => !r.sessions.length || r.sessions.includes(s.key)).map((s) => ({ ...s, way: tripWay(s) })),
        // A rider's way: the app lists them on the trips that go that way.
        stops: r.stops.map((s) => ({ ...s, riders: riders.rows.filter((x) => x.route_id === r.id && x.stop_id === s.id).map((x) => ({ id: x.id, name: x.name, className: x.class_name, way: x.way,
          calls: calls.filter((c) => c.student_id === x.id).map((c) => ({ name: c.name, phone: c.phone })) })) })),
        marks: marks.rows.filter((m) => r.trips.some((tr) => tr.id === m.trip_id)).map((m) => ({ tripId: m.trip_id, studentId: m.student_id, event: m.event })),
      })),
    };
  }

  async startTrip(t: TenantCtx, user: AuthedUser, routeId: string, kind: string) {
    await this.mayDrive(t, user, routeId);
    const runs = (await t.pool.query<{ sessions: string[] }>('select sessions from transport_routes where id = $1', [routeId])).rows[0]!.sessions ?? [];
    if (!(await this.sessions(t)).some((s) => s.key === kind) || (runs.length && !runs.includes(kind))) throw new ApiError('validation', tx('This route does not run that trip.'));
    const day = schoolToday();
    // One trip at a time on a bus: one left running (the app closed mid-trip) ends when the next starts.
    await t.pool.query('update bus_trips set ended_at = now() where route_id = $1 and day = $2 and kind <> $3 and ended_at is null', [routeId, day, kind]);
    const open = (await t.pool.query<{ id: string }>('select id from bus_trips where route_id = $1 and day = $2 and kind = $3', [routeId, day, kind])).rows[0];
    const id = open?.id ?? newId('trp');
    if (!open) await t.pool.query('insert into bus_trips (id, route_id, day, kind, driver_id) values ($1,$2,$3,$4,$5)', [id, routeId, day, kind, user.id]);
    else await t.pool.query('update bus_trips set ended_at = null where id = $1', [id]);
    const tracked = (await t.pool.query("select 1 from transport_routes where id = $1 and tracker_id <> ''", [routeId])).rowCount;
    if (tracked) await enqueue(this.hubs.hub.o.pool as never, 'transport.poll', t.info.id, { at: Date.now() }, new Date(Date.now() + 5_000));
    const fam = await this.families(t, routeId);
    await this.tell(t, fam, { type: 'bus.trip', data: { routeId, tripId: id, kind, running: true } });
    return { id };
  }

  async endTrip(t: TenantCtx, user: AuthedUser, tripId: string) {
    const trip = await this.trip(t, user, tripId);
    await t.pool.query('update bus_trips set ended_at = now() where id = $1', [tripId]);
    const fam = await this.families(t, trip.route_id);
    await this.tell(t, fam, { type: 'bus.trip', data: { routeId: trip.route_id, tripId, running: false } });
    return { ok: true };
  }

  private async trip(t: TenantCtx, user: AuthedUser, tripId: string): Promise<{ route_id: string; kind: string; ended_at: Date | null }> {
    const trip = (await t.pool.query<{ route_id: string; kind: string; ended_at: Date | null }>('select route_id, kind, ended_at from bus_trips where id = $1', [tripId])).rows[0];
    if (!trip) throw notFound('That trip');
    await this.mayDrive(t, user, trip.route_id);
    return trip;
  }

  /** The bus's position while a trip runs: families see it move, and those whose stop is near are told. */
  async tripPosition(t: TenantCtx, user: AuthedUser, tripId: string, p: BusPosition): Promise<{ ok: true; told: number }> {
    const trip = await this.trip(t, user, tripId);
    if (trip.ended_at) throw new ApiError('conflict', 'This trip has ended.');
    return this.savePosition(t, trip.route_id, p, user.id, trip.kind);
  }

  private async savePosition(t: TenantCtx, routeId: string, p: BusPosition, by: string | null, kind: string): Promise<{ ok: true; told: number }> {
    const [shows, office] = await Promise.all([this.shows(t), this.officeSees(t)]);
    // Nobody may see where the bus is: it is not kept either.
    if (shows !== 'live' && !office) return { ok: true, told: 0 };
    await t.pool.query('insert into bus_positions (route_id, lat, lng, by_user) values ($1,$2,$3,$4) on conflict (route_id) do update set lat = excluded.lat, lng = excluded.lng, at = now(), by_user = excluded.by_user',
      [routeId, p.lat, p.lng, by]);
    const e: LiveEvent = { type: 'bus.position', data: { routeId, lat: p.lat, lng: p.lng, at: new Date().toISOString() } };
    if (office) await this.stream.emit(t, [BUS_OFFICE], e);
    // Where the bus is goes to families only where the school shows it live.
    if (shows !== 'live') return { ok: true, told: 0 };
    const key = `${t.info.slug}|${routeId}`;
    if (Date.now() - (this.heard.get(key) ?? 0) >= FAMILIES_MS) {
      this.heard.set(key, Date.now());
      const fam = await this.families(t, routeId);
      await this.stream.emit(t, fam.flatMap((f) => f.user_id ?? []), e);
    }
    return { ok: true, told: await this.tellNear(t, routeId, p, kind) };
  }

  /** The driver marks a child on or off the bus (or not there): the child's family is told at once. */
  async mark(t: TenantCtx, user: AuthedUser, tripId: string, m: { studentId: string; event: 'boarded' | 'dropped' | 'absent'; stopId: string | null }) {
    const trip = await this.trip(t, user, tripId);
    if (!(await this.settings.value<boolean>(t, 'transport.crewMarks', true))) throw new ApiError('validation', tx('Your school does not mark children on and off the bus.'));
    const rides = await t.pool.query('select 1 from transport_assignments where (route_id = $1 or drop_route_id = $1) and student_id = $2', [trip.route_id, m.studentId]);
    if (!rides.rowCount) throw new ApiError('validation', 'That child does not ride this bus.');
    await t.pool.query('insert into bus_trip_marks (trip_id, student_id, event, stop_id) values ($1,$2,$3,$4) on conflict (trip_id, student_id) do update set event = excluded.event, stop_id = excluded.stop_id, at = now()',
      [tripId, m.studentId, m.event, m.stopId]);
    const fam = await this.families(t, trip.route_id, m.studentId);
    const at = new Date();
    const event = () => (m.event === 'boarded' ? tx('got on') : m.event === 'dropped' ? tx('got off') : tx('was not at'));
    await this.messenger.notify(t, 'bus.dropped', fam.filter((f) => f.told && (f.phone || f.email)).map((f) => ({ to: f.phone ?? '', email: f.email, vars: { student: f.student, stop: () => f.stop ?? tx('the stop'), event, time: () => fmtDate(at, 'time') } })));
    await this.tell(t, fam, { type: 'bus.trip', data: { routeId: trip.route_id, tripId, studentId: m.studentId, event: m.event } });
    return { ok: true };
  }

  /** "Running late" or "broken down": every family on the route is told, and the office sees it on the route. */
  async delay(t: TenantCtx, user: AuthedUser, tripId: string, d: { minutes: number; reason: string }) {
    const trip = await this.trip(t, user, tripId);
    await t.pool.query('update bus_trips set late_minutes = $2, late_reason = $3 where id = $1', [tripId, d.minutes, d.reason]);
    const route = (await t.pool.query<{ name: string }>('select name from transport_routes where id = $1', [trip.route_id])).rows[0]!;
    const fam = await this.families(t, trip.route_id);
    await this.tell(t, fam, { type: 'bus.trip', data: { routeId: trip.route_id, tripId } });
    // One message a family, by phone or (without one) email.
    const seen = new Set<string>();
    const who = fam.filter((f) => f.told && (f.phone || f.email) && !seen.has(f.phone || f.email!) && seen.add(f.phone || f.email!));
    await this.messenger.notify(t, 'bus.late', who.map((f) => ({ to: f.phone ?? '', email: f.email, vars: { route: route.name, minutes: String(d.minutes), reason: d.reason } })));
    await this.audit.record(t, { actorId: user.id, actorName: user.name, action: 'transport.delay', entity: 'route', entityId: trip.route_id, detail: { ...d } });
    return { ok: true, told: who.length };
  }

  /**
   * Buses with GPS trackers: while a trip runs, the tracker company's positions (Integrations → Bus trackers) stand in for the
   * driver's phone, matched by the bus's tracker number. Run every 30 seconds by the school API's worker.
   */
  async pollTrackers(t: TenantCtx): Promise<number> {
    const running = (await t.pool.query<{ route_id: string; tracker_id: string; kind: string }>(
      "select b.route_id, r.tracker_id, b.kind from bus_trips b join transport_routes r on r.id = b.route_id where b.day = $1 and b.ended_at is null and r.tracker_id <> ''", [schoolToday()])).rows;
    if (!running.length) return 0;
    const r = await this.hubs.hub.resolve('tracking', t.info.id, t.info.slug).catch(() => null);
    if (!r?.adapter.tracking) return 0;
    const positions = await r.adapter.tracking.positions(r.ctx);
    let moved = 0;
    for (const run of running) {
      const p = positions.find((x) => x.vehicle.replace(/\s/g, '').toLowerCase() === run.tracker_id.replace(/\s/g, '').toLowerCase());
      if (p) { await this.savePosition(t, run.route_id, { lat: p.lat, lng: p.lng }, null, run.kind); moved++; }
    }
    return moved;
  }

  /** Families whose stop the bus is near are told, once per stop on each of the day's trips. */
  private async tellNear(t: TenantCtx, routeId: string, p: BusPosition, kind: string): Promise<number> {
    const cfg = await this.settings.effective(t);
    if (!cfg.features.includes('transport.liveBus')) return 0;
    const near = await this.settings.value<number>(t, 'transport.nearMinutes', 10);
    const today = schoolToday();
    // To school, the children picked up at a stop are told; home, those dropped there.
    const session = (await this.sessions(t)).find((x) => x.key === kind);
    const way = session ? tripWay(session) : 'to';
    const stops = (await t.pool.query<{ id: string; name: string; lat: number; lng: number }>(
      'select id, name, lat, lng from transport_stops s where route_id = $1 and lat is not null and not exists (select 1 from bus_near_sent n where n.stop_id = s.id and n.day = $2 and n.kind = $3)', [routeId, today, kind])).rows;
    if (!stops.length) return 0;
    // A paid maps service is asked only about stops the bus could reach in time even on a clear road (60 km/h in a straight
    // line), and at most once a minute for a trip: a position arrives every few seconds.
    const key = `${t.info.slug}|${routeId}|${kind}`;
    if (Date.now() - (this.asked.get(key) ?? 0) < 60_000) return 0;
    this.asked.set(key, Date.now());
    if (this.asked.size > 5000) for (const [k, at] of this.asked) if (Date.now() - at > 600_000) this.asked.delete(k);
    const reach = (s: { lat: number; lng: number }) => {
      const rad = Math.PI / 180;
      const a = Math.sin(((s.lat - p.lat) * rad) / 2) ** 2 + Math.cos(p.lat * rad) * Math.cos(s.lat * rad) * Math.sin(((s.lng - p.lng) * rad) / 2) ** 2;
      return 12_742 * Math.asin(Math.sqrt(a)) <= near;
    };
    const close = stops.filter(reach);
    if (!close.length) return 0;
    const maps = await this.hubs.hub.resolve('maps', t.info.id, t.info.slug).catch(() => null);
    let told = 0;
    for (const s of close) {
      const eta = await maps?.adapter.maps?.eta(maps.ctx, [p.lat, p.lng], [s.lat, s.lng]).catch(() => null);
      if (!eta || eta.minutes > near) continue;
      const claimed = await t.pool.query('insert into bus_near_sent (stop_id, day, kind) values ($1,$2,$3) on conflict do nothing', [s.id, today, kind]);
      if (!claimed.rowCount) continue;
      const fams = (await t.pool.query<{ phone: string | null; email: string | null; student: string }>(
        `select g.phone, g.email, st.name student from transport_assignments a join students st on st.id = a.student_id and st.status = 'active'
         join student_guardians sg on sg.student_id = st.id and sg.gets_messages join guardians g on g.id = sg.guardian_id
         where case when $2 = 'to' then a.stop_id = $1 and a.ways <> 'from' else coalesce(a.drop_stop_id, a.stop_id) = $1 and a.ways <> 'to' end`, [s.id, way])).rows;
      told += await this.messenger.notify(t, 'bus.near', fams.filter((f) => f.phone || f.email).map((f) => ({ to: f.phone ?? '', email: f.email, vars: { student: f.student, stop: s.name, minutes: String(eta.minutes) } })));
    }
    return told;
  }

  /**
   * What the app shows a family for one child: the route, the child's own stop, today's trips (running or not, late or not),
   * whether the child got on and off, the bus with an ETA while a trip runs, and whom to call (never the driver).
   */
  async forStudent(t: TenantCtx, studentId: string) {
    const shows = await this.shows(t);
    if (shows === 'none') return null;
    const a = (await t.pool.query<{ route_id: string | null; stop_id: string | null; drop_route_id: string | null; drop_stop_id: string | null; route: string; ways: string; drop_route: string | null; drop_stop: string | null }>(
      `select a.route_id, a.stop_id, a.drop_route_id, a.drop_stop_id, a.route, a.ways, dr.name drop_route, ds.name drop_stop from transport_assignments a left join transport_routes dr on dr.id = a.drop_route_id
         left join transport_stops ds on ds.id = a.drop_stop_id where a.student_id = $1`, [studentId])).rows[0];
    if (!a) return null;
    // How the child rides, said only when it is not both ways from the one stop.
    const away = a.ways !== 'to' && (a.drop_route || a.drop_stop) ? { route: a.drop_route ?? a.route, stop: a.drop_stop ?? '' } : null;
    const rides = a.ways === 'to' ? tx('Only to school')
      : away ? tx(a.ways === 'from' ? 'Only home, by {route}{stop, select, none {} other {, dropped at {stop}}}' : 'Home by {route}{stop, select, none {} other {, dropped at {stop}}}', { route: away.route, stop: away.stop || 'none' })
      : a.ways === 'from' ? tx('Only home') : '';
    const [found, sessions] = await Promise.all([this.routes(t, [a.route_id, a.drop_route_id].filter((x): x is string => !!x)), this.sessions(t)]);
    const goingHome = (r: (typeof found)[number]) => r.trips.some((x) => !x.endedAt && sessions.some((s) => s.key === x.kind && tripWay(s) === 'from'));
    // On the way home it is the bus that brings the child home, its stops in the order and at the times it drops.
    const homeBy = a.ways === 'to' ? undefined : found.find((r) => r.id === (a.drop_route_id ?? a.route_id) && goingHome(r));
    const route = homeBy ?? found.find((r) => r.id === a.route_id);
    const stops = homeBy && homeBy.stops.every((s) => s.dropTime) ? [...homeBy.stops].sort((x, y) => x.dropTime.localeCompare(y.dropTime)) : route?.stops ?? [];
    const calls = await this.settings.value<string>(t, 'transport.familyCalls', 'office');
    const office = await this.settings.value<string>(t, 'school.phone', '');
    if (!route) return { studentId, routeName: a.route, busNumber: '', etaMinutes: 0, progress: 0, live: false, running: false, lastSeen: null, trips: [], marks: [], call: null, stops: [], rides };
    const marks = (await t.pool.query<{ trip_id: string; event: string; at: Date }>('select trip_id, event, at from bus_trip_marks where student_id = $1 and trip_id = any($2)', [studentId, route.trips.map((x) => x.id)])).rows;
    const running = route.trips.some((x) => !x.endedAt);
    const mine = stops.find((s) => s.id === (homeBy ? a.drop_stop_id ?? a.stop_id : a.stop_id));
    const live = shows === 'live' && running && !!route.bus && Date.now() - Date.parse(route.bus.at) < STALE_MS;
    let eta = 0;
    const along = live ? alongRoute(stops, route.bus!) : null;
    if (live && mine?.lat != null && mine.lng != null) {
      const maps = await this.hubs.hub.resolve('maps', t.info.id, t.info.slug).catch(() => null);
      const r = await maps?.adapter.maps?.eta(maps.ctx, [route.bus!.lat, route.bus!.lng], [mine.lat, mine.lng]).catch(() => null);
      eta = r?.minutes ?? 0;
    }
    return {
      studentId, routeId: route.id, routeName: route.name, busNumber: route.vehicle, etaMinutes: eta, progress: along?.progress ?? 0, live, running, lastSeen: shows === 'live' ? route.bus?.at ?? null : null, stopId: mine?.id ?? null,
      trips: route.trips, marks: marks.map((m) => ({ tripId: m.trip_id, event: m.event, at: m.at.toISOString() })),
      bus: live ? route.bus : null,
      driverName: route.driverName,
      // Whom to call about the bus: the attendant or the office, as the school chose; never the driver, who is driving.
      call: calls === 'attendant' && route.attendantPhone ? { name: route.attendantName || tx('Bus attendant'), phone: route.attendantPhone } : calls === 'none' || !office ? null : { name: tx('School office'), phone: office },
      stops: stops.map((s) => ({ id: s.id, name: s.name, time: homeBy ? s.dropTime : s.pickup, lat: s.lat, lng: s.lng, reached: along?.reached.has(s.id) ?? false, isMine: s.id === mine?.id })),
      rides,
    };
  }
}
