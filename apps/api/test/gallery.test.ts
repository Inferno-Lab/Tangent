import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schoolToday } from '@tangent/contracts';
import { startHarness, type Harness } from './harness.js';

/** Albums of photos and videos: what may be added and by whom, who shares them, and what a family gets. */
let h: Harness;
let admin: string;
let teacher: string;
let own: string;
let other: string;
beforeAll(async () => {
  h = await startHarness();
  admin = await h.login();
  teacher = await h.login(h.people.classTeacher.email);
  const id = await h.userId(h.people.classTeacher.email);
  own = (await h.schoolSql<{ id: string }>('select id from classes where class_teacher_id = $1', [id]))[0]!.id;
  const mine = await reach(id);
  other = (await h.schoolSql<{ id: string }>('select id from classes where not id = any($1) order by id limit 1', [mine]))[0]!.id;
}, 240_000);
afterAll(async () => { await h?.close(); });

/** The classes a teacher works with, by the one rule for it. */
async function reach(id: string): Promise<string[]> {
  const { classReach } = await import('../src/school/support.js');
  return (await h.schoolSql<{ class_id: string }>(`select class_id from (${classReach('$2')}) r where user_id = $1`, [id, schoolToday(new Date(), 'Asia/Kolkata')])).map((r) => r.class_id);
}

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200)]);
/** The start of an MP4 (or an iPhone's MOV), then nothing a player would show: enough for what the server checks. */
const film = (brand = 'isom', size = 4000) => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from(`ftyp${brand}`), Buffer.alloc(size)]);

async function add(token: string, album: string, name: string, mime: string, data: Buffer) {
  const s = await h.call('POST', '/v1/files', { token, body: { kind: 'gallery', ownerId: album, name, mime, bytes: data.length } });
  if (s.status !== 200) return s;
  await put(s.json.fileId, mime, data);
  return h.call('POST', `/v1/files/${s.json.fileId}/done`, { token });
}
/** The bytes arrive in storage, as the browser or the phone sends them. */
async function put(id: string, mime: string, data: Buffer): Promise<void> {
  const key = (await h.schoolSql<{ k: string }>('select storage_key k from files where id = $1', [id]))[0]!.k;
  await h.registry.query('insert into sandbox_files (key, mime, data) values ($1, $2, $3)', [key, mime, data]);
}
const album = async (token: string, title: string, classId: string | null) => h.call('POST', '/v1/f/albums', { token, body: { title, classId } });
const seen = async (token: string, id: string) => (await h.call('GET', '/v1/f/gallery', { token })).json.find((a: { id: string }) => a.id === id);

async function permit(change: (p: string[]) => string[], run: () => Promise<void>) {
  const id = await h.userId(h.people.classTeacher.email);
  const roles = await h.schoolSql<{ id: string; permissions: string[] }>('select r.id, r.permissions from roles r join user_roles ur on ur.role_id = r.id where ur.user_id = $1', [id]);
  for (const r of roles) await h.schoolSql('update roles set permissions = $2 where id = $1', [r.id, JSON.stringify(change(r.permissions))]);
  await h.schoolSql('update users set token_version = token_version + 1 where id = $1', [id]);
  teacher = await h.login(h.people.classTeacher.email);
  try { await run(); } finally {
    for (const r of roles) await h.schoolSql('update roles set permissions = $2 where id = $1', [r.id, JSON.stringify(r.permissions)]);
  }
}

describe('videos in an album', () => {
  it('are taken with photos, checked for what they are, and kept to the school’s size', async () => {
    const id = (await album(admin, 'Annual day', null)).json.id;
    expect((await add(admin, id, 'a.jpg', 'image/jpeg', JPEG)).json).toMatchObject({ status: 'clean' });
    expect((await add(admin, id, 'dance.mp4', 'video/mp4', film())).json).toMatchObject({ status: 'clean', mime: 'video/mp4' });
    expect((await add(admin, id, 'IMG_1.MOV', 'video/quicktime', film('qt  '))).json).toMatchObject({ status: 'clean', mime: 'video/quicktime' });
    // A photo called a video, an iPhone photo in the same box, and a file that is nothing.
    for (const data of [JPEG, film('heic'), Buffer.alloc(300)]) expect((await add(admin, id, 'x.mp4', 'video/mp4', data)).status).toBe(400);
    expect((await h.call('POST', '/v1/files', { token: admin, body: { kind: 'gallery', ownerId: id, name: 'big.mp4', mime: 'video/mp4', bytes: 101 * 1024 * 1024 } })).status).toBe(400);
    const row = (await h.call('GET', '/v1/gallery', { token: admin })).json.find((a: { id: string }) => a.id === id);
    expect(row).toMatchObject({ photos: 3, videos: 2 });
    // The app knows a video from a photo, and has no picture for one until its small copy is made.
    expect((await h.call('POST', `/v1/gallery/${id}/publish`, { token: admin, body: { published: true } })).status).toBe(200);
    const app = await seen(admin, id);
    expect(app.photos.map((p: { video: boolean; thumbUrl: string }) => [p.video, !!p.thumbUrl])).toEqual([[false, true], [true, false], [true, false]]);
    // A phone plays a video by asking for its parts.
    const link = new URL(app.photos[1].url);
    const part = await h.call('GET', link.pathname, { headers: { range: 'bytes=4-11' } });
    expect([part.status, part.text, part.headers['content-range']]).toEqual([206, 'ftypisom', 'bytes 4-11/4012']);
  });

  it('are off for a school that switches them off, and photos stay', async () => {
    const id = (await album(admin, 'Photos only', null)).json.id;
    await h.entitle({ features: { 'gallery.videos': false } });
    try {
     
      const no = await add(admin, id, 'dance.mp4', 'video/mp4', film());
      expect(no.status).toBe(400);
      expect(no.json.message).not.toMatch(/MP4/);
      expect((await add(admin, id, 'a.jpg', 'image/jpeg', JPEG)).status).toBe(200);
    } finally { await h.entitle({ features: {} }); }
  });
});

describe('a teacher who adds and does not share', () => {
  it('fills the albums of the classes they work with, and the office shares them', async () => {
    await permit((p) => [...p.filter((x) => x !== 'gallery.publish'), 'gallery.read', 'gallery.write'], async () => {
      expect((await album(teacher, 'Not mine', other)).status).toBe(403);
      expect((await album(teacher, 'Everyone', null)).status).toBe(403);
      const made = await album(teacher, 'Clay day', own);
      expect(made.status, JSON.stringify(made.json)).toBe(200);
      const id = made.json.id;
      expect((await add(teacher, id, 'clay.jpg', 'image/jpeg', JPEG)).status).toBe(200);
      expect(await seen(teacher, id)).toMatchObject({ shared: false, mayAdd: true, mayShare: false });
      expect((await h.call('POST', `/v1/f/albums/${id}/publish`, { token: teacher, body: { published: true } })).status).toBe(403);
      expect((await h.call('POST', `/v1/gallery/${id}/publish`, { token: admin, body: { published: true } })).status).toBe(200);
      // Shared: nothing reaches families from here without someone who may share it.
      expect(await seen(teacher, id)).toMatchObject({ shared: true, mayAdd: false });
      expect((await add(teacher, id, 'late.jpg', 'image/jpeg', JPEG)).status).toBe(403);
    });
  });

  it('has nothing to add with when their role does not, and sees only what is shared', async () => {
    const id = (await album(admin, 'Being made', own)).json.id;
    await permit((p) => p.filter((x) => !x.startsWith('gallery.')), async () => {
      expect((await album(teacher, 'No', own)).status).toBe(403);
      expect(await seen(teacher, id)).toBeUndefined();
    });
  });

  // Their phone said “No albums yet” while every family saw the photos.
  it('sees what the school shared with their classes and with everyone, as the families there do', async () => {
    const made = async (title: string, classId: string | null, share = true) => {
      const id = (await album(admin, title, classId)).json.id as string;
      const photo = (await add(admin, id, 'a.jpg', 'image/jpeg', JPEG)).json.id as string;
      if (share) expect((await h.call('POST', `/v1/gallery/${id}/publish`, { token: admin, body: { published: true } })).status).toBe(200);
      return { id, photo };
    };
    const [everyone, mine, theirs, waiting] = [await made('Founders’ day', null), await made('Our garden', own), await made('Their trip', other), await made('Not yet', own, false)];
    await permit((p) => p.filter((x) => !x.startsWith('gallery.')), async () => {
      const opens = async (photo: string) => (await h.call('GET', `/v1/files/${photo}/url`, { token: teacher })).status;
      for (const a of [everyone, mine]) {
        expect((await seen(teacher, a.id))?.photos).toMatchObject([{ id: a.photo }]);
        expect(await opens(a.photo)).toBe(200);
      }
      for (const a of [theirs, waiting]) {
        expect(await seen(teacher, a.id)).toBeUndefined();
        expect(await opens(a.photo)).toBe(403);
      }
    });
  });
});

describe('photos with a notice', () => {
  const notice = (over: Record<string, unknown>) => ({ title: 'Sports day', body: 'Photos from the day.', audience: 'everyone', category: 'general', publish: true, ...over });
  it('go with it when it is sent, and not at all where the school leaves them out', async () => {
    const me = (await h.call('GET', '/v1/me', { token: admin })).json;
    const uid = me.user?.id ?? me.id;
    const body = { kind: 'notice_attachment', ownerId: `new:${uid}`, name: 'day.jpg', mime: 'image/jpeg', bytes: JPEG.length };
    const s = await h.call('POST', '/v1/files', { token: admin, body });
    expect(s.status, JSON.stringify(s.json)).toBe(200);
    await put(s.json.fileId, 'image/jpeg', JPEG);
    await h.call('POST', `/v1/files/${s.json.fileId}/done`, { token: admin });
    const cats = await h.schoolSql<{ value: { key: string }[] }>("select value from settings where key = 'notices.categories'");
    const sent = await h.call('POST', '/v1/notices', { token: admin, body: notice({ fileIds: [s.json.fileId], category: cats[0]?.value[0]?.key ?? 'academic' }) });
    expect(sent.status, JSON.stringify(sent.json)).toBeLessThan(300);
    expect(sent.json).toMatchObject({ status: 'published', files: [{ id: s.json.fileId }] });
    await h.entitle({ features: { 'notices.attachments': false } });
    try { expect((await h.call('POST', '/v1/files', { token: admin, body })).status).toBe(423); }
    finally { await h.entitle({ features: {} }); }
  });
});
