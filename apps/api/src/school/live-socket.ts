import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { BusPosition } from '@tangent/contracts';
import { schoolContext } from '@tangent/tenancy';
import type { FastifyInstance } from 'fastify';
import { WebSocketServer, type WebSocket } from 'ws';
import { z } from 'zod';
import { TenantService } from '../tenancy/tenant.js';
import { BUS_OFFICE, StreamService } from './stream.service.js';

const PATH = '/v1/live';
const MAX_SOCKETS = 2000;
/** Someone who has not shown who they are by then is let go. */
const HELLO_MS = 10_000;
const PING_MS = 25_000;
/** How often an open page is asked again whether it may still watch: its token ran out, its role or the school's setting changed. */
const RECHECK_MS = 60_000;
const IDLE_MS = 10 * 60_000;

const Message = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), school: z.string().trim().min(1).max(40), token: z.string().min(1).max(12_000), watch: z.literal('buses').optional() }),
  BusPosition.extend({ type: z.literal('position'), trip: z.string().regex(/^[\w-]{1,64}$/) }),
]);

/**
 * The live bus over one WebSocket, `/v1/live`: the driver's phone sends where the bus is, the office's page is sent every move.
 * The first message says who it is (a browser cannot send headers with a WebSocket, and a token in the address would be logged).
 * What is asked of it goes through the same routes as every other call, inside the server, so who may do what (school, session,
 * permission, module, limits) is decided in one place. A refusal is a message with the route's status (401 sign in again, 403 not
 * yours), then the socket closes with 4000 + it: a proxy in front may drop the closing and its code (Render's does).
 */
@Injectable()
export class LiveSocket implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Live');
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: 16_384 });

  constructor(
    private readonly host: HttpAdapterHost,
    private readonly stream: StreamService,
    private readonly tenants: TenantService,
  ) {}

  onModuleInit(): void {
    this.host.httpAdapter.getHttpServer().on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      if (req.url?.split('?')[0] !== PATH || this.wss.clients.size >= MAX_SOCKETS) return void socket.destroy();
      this.wss.handleUpgrade(req, socket, head, (ws) => this.serve(ws, req));
    });
  }

  onModuleDestroy(): void {
    // The server waits for its connections to end: these would otherwise hold it open.
    for (const ws of this.wss.clients) ws.terminate();
    this.wss.close();
  }

  private serve(ws: WebSocket, req: IncomingMessage): void {
    const fastify = this.host.httpAdapter.getInstance<FastifyInstance>();
    let who: { school: string; token: string } | null = null;
    let off: (() => void) | null = null;
    let waiting = 0;
    let turn = Promise.resolve();
    let alive = true;
    let last = Date.now();
    const say = (m: object) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); };
    const refuse = (status: number) => { say({ type: 'refused', status }); ws.close(4000 + status); };
    const ask = async (method: 'GET' | 'POST', url: string, payload?: object) => (await fastify.inject({
      method, url, payload, remoteAddress: req.socket.remoteAddress,
      headers: {
        // The address the call came to and the client behind the proxy, so the host gate and the rate limit see what they always see.
        ...Object.fromEntries(['host', 'x-forwarded-for', 'x-forwarded-proto', 'user-agent'].flatMap((k) => (req.headers[k] ? [[k, String(req.headers[k])]] : []))),
        'x-school': who!.school, authorization: `Bearer ${who!.token}`,
      },
    })).statusCode;

    const watch = async () => {
      const status = await ask('GET', '/v1/transport/live');
      if (status !== 204) return refuse(status);
      const t = await schoolContext.run({}, () => this.tenants.resolve(who!.school.toLowerCase()));
      if (ws.readyState !== ws.OPEN) return;
      off = this.stream.subscribe(t, BUS_OFFICE, (e) => { if (e.type.startsWith('bus.')) say(e); }, () => refuse(503));
      say({ type: 'ready' });
    };

    const on = async (raw: string) => {
      let json: unknown;
      try { json = JSON.parse(raw); } catch { return refuse(400); }
      const m = Message.safeParse(json);
      if (!m.success) return refuse(400);
      last = Date.now();
      if (m.data.type === 'hello') {
        if (who) return;
        who = { school: m.data.school, token: m.data.token };
        if (m.data.watch) await watch();
        return;
      }
      if (!who) return refuse(401);
      const status = await ask('POST', `/v1/f/driver/trips/${m.data.trip}/position`, { lat: m.data.lat, lng: m.data.lng });
      say({ type: 'sent', status });
      if (status === 401) return refuse(status);
      if (status === 200) clearTimeout(hello);
    };

    const hello = setTimeout(() => { if (!off) refuse(408); }, HELLO_MS);
    const ping = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
      if (!off && Date.now() - last > IDLE_MS) refuse(408);
    }, PING_MS);
    const recheck = setInterval(() => {
      if (off) void ask('GET', '/v1/transport/live').then((s) => { if (s !== 204) refuse(s); }, () => undefined);
    }, RECHECK_MS);

    ws.on('pong', () => { alive = true; });
    ws.on('error', () => undefined);
    ws.on('message', (raw) => {
      // One at a time, in order: the phone waits for each answer, and a long queue is not a phone.
      if (++waiting > 5) return refuse(429);
      turn = turn.then(() => on(String(raw))).catch((err: Error) => { this.log.warn(err.message); refuse(500); }).finally(() => { waiting--; });
    });
    ws.on('close', () => { clearTimeout(hello); clearInterval(ping); clearInterval(recheck); off?.(); });
  }
}
