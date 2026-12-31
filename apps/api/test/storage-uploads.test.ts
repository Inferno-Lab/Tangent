import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FILE_KINDS } from '@tangent/contracts';
import { newId } from '@tangent/db';
import { seal } from '@tangent/security';
import { SECRET, startHarness, type Harness } from './harness.js';
import { HubService } from '../src/school/hub.service.js';

// The built-in test storage is the site's own address and its files are clean at once, so what only a real provider does (another
// address, a scanner that takes its time, a phone's token) is played here by servers of our own.

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
let h: Harness;
let admin: string;
let parent: string;
let bucket: Server;
let bucketUrl: string;
const kept = new Map<string, Buffer>();
const hub = () => h.app.get(HubService).hub;

beforeAll(async () => {
  h = await startHarness();
  admin = await h.login();
  parent = await h.login(h.people.parentOfTwo.phone);
  bucket = createServer((req, res) => {
    const key = req.url!.split('?')[0]!;
    if (req.method === 'PUT') { const parts: Buffer[] = []; req.on('data', (d) => parts.push(d)).on('end', () => { kept.set(key, Buffer.concat(parts)); res.end(); }); return; }
    if (req.method === 'DELETE') { kept.delete(key); res.writeHead(204).end(); return; }
    const body = kept.get(key);
    if (body) res.end(body); else res.writeHead(404).end();
  });
  await new Promise<void>((r) => { bucket.listen(0, '127.0.0.1', r); });
  bucketUrl = `http://127.0.0.1:${(bucket.address() as AddressInfo).port}`;
}, 240_000);
afterAll(async () => { bucket?.close(); await h?.close(); });

const call = (token: string, method: string, path: string, body?: unknown) => h.call(method, path, { token, body });
async function connect(provider: string, capability: string, settings: Record<string, unknown>, secrets: Record<string, string> = {}): Promise<string> {
  const id = newId('con');
  await h.registry.query('delete from integration_routes where capability = $1', [capability]);
  await h.registry.query(
    "insert into integration_connections (id, provider, name, scope, state, settings, secrets_sealed, hook_token, created_by) values ($1,$2,$2,'platform','live',$3,$4,$5,'test')",
    [id, provider, JSON.stringify(settings), seal(JSON.stringify(secrets), SECRET), id]);
  await h.registry.query('insert into integration_routes (id, capability, connection_id) values ($1,$2,$3)', [newId('rte'), capability, id]);
  hub().forget();
  return id;
}
const disconnect = async (capability: string) => { await h.registry.query('delete from integration_routes where capability = $1', [capability]); hub().forget(); };
const directive = async (name: string, page = '/s/sunrise-valley') => {
  const csp = String((await h.app.inject({ method: 'GET', url: page })).headers['content-security-policy']);
  return csp.split(';').find((d) => d.trim().startsWith(name))!.trim().split(/\s+/).slice(1);
};
const start = (token: string, kind: string, ownerId: string) => call(token, 'POST', '/v1/files', { kind, ownerId, name: 'photo.png', mime: 'image/png', bytes: PNG.length });
async function upload(token: string, kind: string, ownerId: string) {
  const s = await start(token, kind, ownerId);
  expect(s.status, s.text).toBe(200);
  expect((await fetch(s.json.upload.url, { method: 'PUT', headers: s.json.upload.headers, body: new Uint8Array(PNG) })).ok).toBe(true);
  return { id: s.json.fileId as string, done: await call(token, 'POST', `/v1/files/${s.json.fileId}/done`) };
}
const album = async () => (await call(admin, 'POST', '/v1/gallery', { title: `Sports day ${newId('x')}` })).json.id as string;

describe('what a page may reach', () => {
  it('sends uploads to the connected storage, whichever way it is addressed, and nowhere else', async () => {
    const own = hub().o.baseUrl;
    expect(await directive('connect-src')).toEqual(["'self'", own]);
    await connect('s3', 'storage', { endpoint: 'https://acc.r2.cloudflarestorage.com', region: 'auto', bucket: 'school-files', accessKeyId: 'a' }, { secretAccessKey: 'b' });
    expect(await directive('connect-src')).toEqual(["'self'", own, 'https://school-files.acc.r2.cloudflarestorage.com']);
    await connect('s3', 'storage', { endpoint: 'https://minio.school.example:9000/', region: 'x', bucket: 'files', pathStyle: true, accessKeyId: 'a' }, { secretAccessKey: 'b' });
    expect(await directive('connect-src')).toEqual(["'self'", own, 'https://minio.school.example:9000']);
    await connect('s3', 'storage', { region: 'ap-south-1', bucket: 'files', accessKeyId: 'a' }, { secretAccessKey: 'b' });
    expect(await directive('connect-src')).toContain('https://files.s3.ap-south-1.amazonaws.com');
    // The console holds the vault and uploads nothing straight to storage.
    expect(await directive('connect-src', '/console/')).toEqual(["'self'"]);
    // It does show the pictures of an email, which come from the server's own address.
    expect(await directive('img-src', '/console/')).toContain(own);
    // An address that would break the header is left out, never a page that does not open.
    await connect('s3', 'storage', { endpoint: "https://x;script-src *", region: 'x', bucket: 'files', accessKeyId: 'a' }, { secretAccessKey: 'b' });
    expect(await directive('connect-src')).toEqual(["'self'", own]);
    // The address a file is really sent to is always one the page may reach.
    await connect('s3', 'storage', { endpoint: bucketUrl, region: 'x', bucket: 'files', pathStyle: true, accessKeyId: 'a' }, { secretAccessKey: 'b' });
    const s = await start(admin, 'gallery', await album());
    expect(await directive('connect-src')).toContain(new URL(s.json.upload.url).origin);
    // A gallery video plays from there too, and its picture is made from the file still in the browser.
    expect(await directive('media-src')).toEqual(expect.arrayContaining(['blob:', new URL(s.json.upload.url).origin]));
    await disconnect('storage');
  });

  it('may use each thing in the browser that a page asks for', async () => {
    const policy = String((await h.app.inject({ method: 'GET', url: '/s/sunrise-valley' })).headers['permissions-policy']);
    const uses: Record<string, RegExp> = { camera: /getUserMedia\(\{[^)]*video/, microphone: /getUserMedia\(\{[^)]*audio/, geolocation: /navigator\.geolocation/, payment: /new PaymentRequest/, usb: /navigator\.usb/ };
    const src = ['apps/admin/src', 'packages/web-ui/src'].flatMap((d) => {
      const root = fileURLToPath(new URL(`../../../${d}/`, import.meta.url));
      return readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(`${root}${f}`, 'utf8'));
    }).join('\n');
    for (const [name, use] of Object.entries(uses)) expect(policy, name).toContain(`${name}=(${use.test(src) ? 'self' : ''})`);
    expect(policy).toContain('camera=(self)');
  });

  it('lets a site on another allowed address change things, not only read', async () => {
    const r = await h.app.inject({ method: 'OPTIONS', url: '/v1/me/prefs', headers: { origin: 'https://admin.example', 'access-control-request-method': 'PUT' } });
    for (const m of ['PUT', 'PATCH', 'DELETE']) expect(String(r.headers['access-control-allow-methods'])).toContain(m);
  });
});

describe('files on a real provider', () => {
  beforeAll(async () => { await connect('s3', 'storage', { endpoint: bucketUrl, region: 'x', bucket: 'files', pathStyle: true, accessKeyId: 'a' }, { secretAccessKey: 'b' }); });
  afterAll(async () => { await disconnect('storage'); await disconnect('scanning'); });

  it('never shows an upload that did not arrive, and clears it away', async () => {
    const id = await album();
    const lost = (await start(admin, 'gallery', id)).json.fileId as string;
    expect((await call(admin, 'GET', `/v1/gallery/${id}/photos`)).json).toEqual([]);
    const { done } = await upload(admin, 'gallery', id);
    expect(done.json.status).toBe('clean');
    expect((await call(admin, 'GET', `/v1/gallery/${id}/photos`)).json).toHaveLength(1);
    // Its address has long run out: the next upload clears it, so it stops counting towards the school's storage.
    await h.schoolSql("update files set created_at = now() - interval '2 days' where id = $1", [lost]);
    await start(admin, 'gallery', id);
    expect((await h.schoolSql('select deleted_at from files where id = $1', [lost]))[0].deleted_at).not.toBeNull();
  });

  it('has an upload scanned by the time it is done, waits for a scanner that is away, and refuses a virus', async () => {
    let answer = 'stream: OK\0';
    const { createServer: tcp } = await import('node:net');
    const clam = tcp((s) => { s.on('error', () => undefined); s.on('data', (d) => { if (d.subarray(-4).equals(Buffer.alloc(4))) s.end(answer); }); });
    await new Promise<void>((r) => { clam.listen(0, '127.0.0.1', r); });
    const { port } = clam.address() as AddressInfo;
    await connect('clamav', 'scanning', { host: '127.0.0.1', port });
    const id = await album();
    expect((await upload(admin, 'gallery', id)).done.json.status).toBe('clean');
    answer = 'stream: Eicar-Test-Signature FOUND\0';
    const bad = await upload(admin, 'gallery', id);
    expect(bad.done.status).toBe(423);
    expect(bad.done.json.message).toMatch(/virus check/);
    await new Promise((r) => { clam.close(r); });
    const waits = await upload(admin, 'gallery', id);
    expect(waits.done.json.status).toBe('pending');
    expect((await h.registry.query("select 1 from job_queue where kind = 'files.scan' and payload->>'fileId' = $1", [waits.id])).rowCount).toBe(1);
    await disconnect('scanning');
  });

  it('keeps each person’s own photo and shows it wherever they appear, a child’s after the office has looked', async () => {
    const me = async (token: string) => (await call(token, 'GET', '/v1/f/me')).json;
    const faces = async (token: string, ...ids: string[]) => (await call(token, 'GET', `/v1/files/faces?ids=${ids.join(',')}`)).json as Record<string, string>;
    const mum = await me(parent);
    expect(mum.avatarUrl).toBe('');
    const first = await upload(parent, 'guardian_photo', mum.id);
    const second = await upload(parent, 'guardian_photo', mum.id);
    expect(second.done.json.status).toBe('clean');
    // One photo a person: the new one takes the old one's place.
    expect((await h.schoolSql('select deleted_at from files where id = $1', [first.id]))[0].deleted_at).not.toBeNull();
    expect((await me(parent)).avatarUrl).toContain(second.id);
    const [g] = await h.schoolSql<{ id: string }>('select id from guardians where user_id = $1', [mum.id]);
    expect(Object.keys(await faces(admin, mum.id, g!.id)).sort()).toEqual([mum.id, g!.id].sort());
    // Nobody sets someone else's, and a family cannot look people up.
    const teacher = await h.login(h.people.classTeacher.email);
    const t = await me(teacher);
    expect((await start(parent, 'guardian_photo', t.id)).status).toBe(403);
    expect((await start(parent, 'staff_photo', mum.id)).status).toBe(403);
    expect((await call(parent, 'GET', `/v1/files/faces?ids=${t.id}`)).status).toBe(403);
    // A teacher's own needs no permission over staff.
    expect((await upload(teacher, 'staff_photo', t.id)).done.json.status).toBe('clean');
    expect((await call(parent, 'GET', `/v1/f/teachers/${t.id}`)).json.avatarUrl).not.toBe('');
    // The child's: sent by the parent, used once approved.
    const child = mum.childIds[0] as string;
    const { id } = await upload(parent, 'student_photo', `pending:${child}`);
    expect((await call(parent, 'POST', `/v1/f/students/${child}/photo`, { fileId: id })).json.status).toBe('pending');
    expect(await faces(admin, child)).toEqual({});
    // The office looks at photos families send (DEFAULT_WORKFLOWS).
    const office = await h.login(h.people.office.email);
    const asked = (await call(office, 'GET', '/v1/approvals')).json.find((r: any) => r.kind === 'photo');
    expect(asked).toMatchObject({ requesterId: mum.id, files: [{ id }] });
    expect((await call(office, 'GET', `/v1/files/${id}/url`)).status).toBe(200);
    expect((await call(office, 'POST', `/v1/approvals/${asked.id}/decision`, { decision: 'approve' })).status).toBeLessThan(300);
    expect((await faces(admin, child))[child]).toContain(id);
    expect((await call(parent, 'GET', `/v1/f/students/${child}`)).json.avatarUrl).toContain(id);
  });

  it('has room in the database for every kind of file the API takes', async () => {
    const [c] = await h.schoolSql<{ def: string }>("select pg_get_constraintdef(oid) def from pg_constraint where conname = 'files_kind_check'");
    for (const kind of FILE_KINDS) expect(c!.def).toContain(`'${kind}'`);
  });

  it('lets a family send and open its own files from the app, and nothing else of the files address', async () => {
    const [mine] = await h.schoolSql<{ id: string }>('select s.id from students s join student_guardians sg on sg.student_id = s.id join guardians g on g.id = sg.guardian_id join users u on u.id = g.user_id where u.phone = $1 limit 1', [h.people.parentOfTwo.phone]);
    const [other] = await h.schoolSql<{ id: string }>('select s.id from students s where s.id not in (select sg.student_id from student_guardians sg join guardians g on g.id = sg.guardian_id join users u on u.id = g.user_id where u.phone = $1) limit 1', [h.people.parentOfTwo.phone]);
    const { id, done } = await upload(parent, 'leave_attachment', `leave:${mine!.id}`);
    expect(done.status, done.text).toBe(200);
    expect((await call(parent, 'GET', `/v1/files/${id}/url?download=1`)).status).toBe(200);
    expect((await start(parent, 'leave_attachment', `leave:${other!.id}`)).status).toBe(403);
    expect((await start(parent, 'gallery', await album())).status).toBe(403);
    const theirs = await upload(admin, 'student_document', other!.id);
    expect((await call(parent, 'GET', `/v1/files/${theirs.id}/url`)).status).toBe(403);
    expect((await call(parent, 'POST', `/v1/files/${theirs.id}/done`)).status).toBe(403);
    expect((await call(parent, 'GET', `/v1/files?kind=leave_attachment&owner=leave:${mine!.id}`)).status).toBe(403);
    expect((await call(parent, 'DELETE', `/v1/files/${theirs.id}`)).status).toBe(403);
    expect((await call(parent, 'GET', '/v1/students')).status).toBe(403);
  });
});
