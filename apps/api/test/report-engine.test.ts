import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COUNTRY_PACKS, schoolToday, type ReportDef } from '@tangent/contracts';
import { startHarness, type Harness } from './harness.js';

// The report engine (report-defs.ts, report-engine.ts): the registers a pack ships run on the school's own data.
let h: Harness;
let admin: string;
const IN = COUNTRY_PACKS.IN!['reports.registers'] as ReportDef[];
const get = (token: string, id: string, q = '') => h.call('GET', `/v1/reports/${id}${q}`, { token });
const n = (v: unknown) => Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0;

beforeAll(async () => {
  h = await startHarness();
  admin = await h.login();
  await h.setSettings({ 'reports.registers': IN });
}, 240_000);
afterAll(async () => {
  await h?.setSettings({ 'reports.registers': [] });
  await h?.close();
});

describe('registers from the country pack', () => {
  it('lists every register on its tab and runs each one', async () => {
    const list = (await h.call('GET', '/v1/reports', { token: admin })).json as { id: string; area: string }[];
    for (const d of IN) expect(list.find((r) => r.id === d.key)?.area, d.key).toBe(d.area);
    for (const d of IN) {
      const r = await get(admin, d.key, '?from=2000-01-01&to=2099-12-31');
      expect(r.status, `${d.key}: ${r.text}`).toBe(200);
      expect(r.json.columns.length, d.key).toBeGreaterThan(0);
    }
  });

  it('adds up what the school took, by mode, as the payments say', async () => {
    const [want] = await h.schoolSql<{ n: number; c: string }>("select coalesce(sum(amount - refunded), 0)::float8 n, count(*) c from payments where cancelled_at is null and paid_on between '2000-01-01' and '2099-12-31'");
    const by = (await get(admin, 'collection-by-mode', '?from=2000-01-01&to=2099-12-31')).json;
    expect(by.rows.reduce((a: number, r: Record<string, number>) => a + Number(r['#sum_amount']), 0)).toBeCloseTo(want!.n, 2);
    expect(by.rows.reduce((a: number, r: Record<string, number>) => a + Number(r['#_count']), 0)).toBe(Number(want!.c));
    // The day book is today's receipts unless dates are chosen.
    const [today] = await h.schoolSql<{ c: string }>('select count(*) c from payments where cancelled_at is null and paid_on = $1', [schoolToday()]);
    expect((await get(admin, 'day-book')).json.rows.length).toBe(Number(today!.c));
  });

  it('counts each defaulter’s months unpaid, not the fees in them', async () => {
    const [d] = await h.schoolSql<{ name: string; admission_no: string; months: string; owed: string }>(`select s.name, s.admission_no, count(distinct to_char(i.due_on, 'YYYY-MM')) months, sum(invoice_owed(i)) owed
      from fee_invoices i join students s on s.id = i.student_id where invoice_owed(i) > 0 and i.due_on < current_date
      group by s.id order by count(*) - count(distinct to_char(i.due_on, 'YYYY-MM')) desc limit 1`);
    const row = (await get(admin, 'defaulters')).json.rows.find((r: Record<string, string>) => r.admissionNo === d!.admission_no);
    expect(Number(row['#_count'])).toBe(Number(d!.months));
    expect(Number(row['#sum_owed'])).toBeCloseTo(Number(d!.owed), 2);
  });

  it('lays the attendance register out day by day, in roll order, with the days present', async () => {
    const cls = await h.classId('8 A');
    const [m] = await h.schoolSql<{ ym: string }>("select to_char(max(x.date), 'YYYY-MM') ym from attendance_sessions x where x.class_id = $1", [cls]);
    const from = `${m!.ym}-01`, to = `${m!.ym}-28`;
    const r = (await get(admin, 'attendance-register', `?classId=${cls}&from=${from}&to=${to}`)).json;
    const days = r.columns.filter((c: { key: string }) => c.key.startsWith('x_'));
    expect(days.length).toBeGreaterThan(0);
    expect(r.rows.map((x: Record<string, string>) => x.rollNo)).toEqual((await h.schoolSql<{ roll_no: string }>("select roll_no from students where class_id = $1 and id in (select m.student_id from attendance_marks m join attendance_sessions x on x.id = m.session_id where x.class_id = $1 and x.date between $2 and $3) order by roll_no nulls last, name", [cls, from, to])).map((x) => x.roll_no ?? ''));
    const first = r.rows[0] as Record<string, string | number>;
    const [present] = await h.schoolSql<{ c: string }>(`select count(*) c from attendance_marks m join attendance_sessions x on x.id = m.session_id join students s on s.id = m.student_id
      where x.class_id = $1 and x.date between $2 and $3 and s.roll_no is not distinct from $4 and s.name = $5 and m.status in ('present','late','half_day')`, [cls, from, to, first.rollNo || null, first.student]);
    expect(n(first._total)).toBe(Number(present!.c));
  });

  it('lays the tabulation register out subject by subject with each total, and lists every paper on the date sheet', async () => {
    const cls = await h.classId('8 A');
    const t = (await get(admin, 'tabulation-register', `?classId=${cls}&from=2000-01-01&to=2099-12-31`)).json;
    expect(t.columns.filter((c: { key: string }) => c.key.startsWith('x_')).length).toBeGreaterThan(1);
    const row = t.rows[0] as Record<string, string | number>;
    const [sum] = await h.schoolSql<{ s: string }>(`select coalesce(sum(m.score), 0) s from exam_marks m join exams e on e.id = m.exam_id join students s on s.id = m.student_id
      where e.class_id = $1 and e.status = 'published' and e.name = $2 and s.name = $3`, [cls, row.exam, row.student]);
    expect(n(row._total)).toBeCloseTo(Number(sum!.s), 2);
    const d = (await get(admin, 'date-sheet', `?classId=${cls}&from=2000-01-01&to=2099-12-31`)).json;
    const [papers] = await h.schoolSql<{ c: string }>('select count(*) c from exam_subjects x join exams e on e.id = x.exam_id where e.class_id = $1', [cls]);
    expect(d.rows.length).toBe(Number(papers!.c));
  });

  it('shows the school’s own names for what it keeps by key', async () => {
    const gender = (await get(admin, 'strength-gender')).json.rows.map((r: Record<string, string>) => r.gender);
    expect(gender).toContain('Female');
    expect(gender).not.toContain('female');
    const modes = (await get(admin, 'collection-by-mode', '?from=2000-01-01&to=2099-12-31')).json.rows.map((r: Record<string, string>) => r.method);
    expect(modes).toContain('Cash');
    const rides = (await get(admin, 'route-strength')).json.rows.map((r: Record<string, string>) => r.rides);
    expect(rides, 'how a child rides, in words').toContain('Both ways');
    expect(rides).not.toContain('both');
    const att = (await get(admin, 'attendance-register', '?from=2000-01-01&to=2099-12-31')).json;
    const cells = new Set(att.rows.flatMap((r: Record<string, string>) => att.columns.filter((c: { key: string }) => c.key.startsWith('x_')).map((c: { key: string }) => r[c.key])).filter(Boolean));
    expect([...cells].every((c) => String(c).length <= 3), [...cells].join(',')).toBe(true);
    // The school's own fields: the column by the field's name, a choice by its option's name.
    const fields = (await h.call('GET', '/v1/settings', { token: admin })).json.values['fields.custom'];
    const cat = fields.student.find((f: { key: string }) => f.key === 'social_category');
    const [s] = await h.schoolSql<{ id: string; admission_no: string }>("select id, admission_no from students where status = 'active' order by admission_no limit 1");
    await h.schoolSql(`update students set custom = coalesce(custom, '{}'::jsonb) || '{"social_category":"obc"}' where id = $1`, [s!.id]);
    const u = (await get(admin, 'udise-students')).json;
    const col = u.columns.find((c: { key: string }) => c.key === 'custom.social_category');
    expect(col.label).toBe(cat.label);
    expect(u.rows.find((r: Record<string, string>) => r.admissionNo === s!.admission_no)['custom.social_category']).toBe('OBC');
  });

  it('keeps a filter’s value a value, and a field the source does not offer out of the settings', async () => {
    const odd: ReportDef = { key: 'odd', title: 'Odd', blurb: '', area: 'Registers', source: 'students', columns: ['student'], where: [{ field: 'student', op: 'is', value: "x' or '1'='1" }], sort: [], period: 'all' };
    await h.setSettings({ 'reports.registers': [...IN, odd] });
    const r = await get(admin, 'odd');
    expect(r.status).toBe(200);
    expect(r.json.rows).toEqual([]);
    const { version } = (await h.call('GET', '/v1/settings', { token: admin })).json;
    const bad = await h.call('PATCH', '/v1/settings', { token: admin, body: { expectedVersion: version, changes: { 'reports.registers': [{ ...odd, columns: ['password_hash'] }] } } });
    expect(bad.status).toBe(400);
    await h.setSettings({ 'reports.registers': IN });
  });

  it('shows a register only to someone who may read its source', async () => {
    const office = await h.login(h.people.office.email);
    const ids = ((await h.call('GET', '/v1/reports', { token: office })).json as { id: string }[]).map((r) => r.id);
    const perms = (await h.call('GET', '/v1/me', { token: office })).json.permissions as string[];
    if (!perms.includes('fees.read')) {
      expect(ids).not.toContain('day-book');
      expect((await get(office, 'day-book')).status).toBe(404);
    }
    const teacher = await h.login(h.people.classTeacher.email);
    expect([403, 404]).toContain((await get(teacher, 'admission-register')).status);
  });

  it('lists the day’s covered lessons on the arrangement register, and only where the school covers lessons', async () => {
    const [slot] = await h.schoolSql<{ id: string; teacher: string; class: string }>(
      'select x.id, u.name teacher, c.name class from live_slots x join users u on u.id = x.teacher_id join classes c on c.id = x.class_id order by x.id limit 1');
    const [other] = await h.schoolSql<{ id: string; name: string }>("select u.id, u.name from users u join staff s on s.user_id = u.id where u.kind = 'staff' and u.status = 'active' and u.name <> $1 order by u.name limit 1", [slot!.teacher]);
    await h.schoolSql("insert into substitutions (id, slot_id, date, teacher_id) values ('sub_reptest', $1, '2026-12-01', $2)", [slot!.id, other!.id]);
    try {
      const r = await get(admin, 'arrangement-register', '?from=2026-12-01&to=2026-12-01');
      expect(r.status, r.text).toBe(200);
      const keys = (r.json.columns as { key: string }[]).map((c) => c.key);
      const rows = (r.json.rows as Record<string, unknown>[]).map((row) => keys.map((k) => row[k]));
      expect(rows.some((row) => row.includes(slot!.class) && row.includes(slot!.teacher) && row.includes(other!.name))).toBe(true);
      // A school that does not cover lessons has no such register to read.
      await h.entitle({ features: { 'timetable.cover': false } });
      try { expect((await get(admin, 'arrangement-register')).status).toBe(404); } finally { await h.entitle({ features: {} }); }
    } finally {
      await h.schoolSql("delete from substitutions where id = 'sub_reptest'");
    }
  });
});

describe('the gate’s registers', () => {
  it('lists each visitor, gate pass and pick-up on the school’s own day and clock', async () => {
    // 20:00 UTC is 01:30 the next morning in the school's zone (Asia/Kolkata).
    await h.schoolSql("insert into visitors (id, name, phone, purpose, id_type, id_number, state, in_at, out_at, badge_no) values ('vis_reptest', 'Ravi Kumar', '9800000000', 'meeting', 'aadhaar', 'XXXX1234', 'out', '2026-12-01T20:00:00Z', '2026-12-01T20:45:00Z', 'VIS-T-1')");
    const [kid] = await h.schoolSql<{ id: string; name: string }>("select id, name from students where status = 'active' order by name limit 1");
    await h.schoolSql("insert into gate_passes (id, number, student_id, leave_at, reason, collector, returns, state, out_at) values ('gp_reptest', 'GP-T-1', $1, '2026-12-02T06:30:00Z', 'Doctor', 'Mother', false, 'left', '2026-12-02T06:35:00Z')", [kid!.id]);
    await h.schoolSql("insert into pickups (id, student_id, name, by_code, at) values ('pk_reptest', $1, 'Uncle Raj', true, '2026-12-02T10:00:00Z')", [kid!.id]);
    try {
      const rowsOf = async (id: string) => { const r = await get(admin, id, '?from=2026-12-02&to=2026-12-02'); expect(r.status, r.text).toBe(200);
        const keys = (r.json.columns as { key: string }[]).map((c) => c.key); return (r.json.rows as Record<string, unknown>[]).map((row) => Object.fromEntries(keys.map((k) => [k, row[k]]))); };
      const v = (await rowsOf('visitor-register')).find((r) => r.name === 'Ravi Kumar');
      expect([v?.inAt, v?.outAt, v?.badgeNo, v?.idNumber]).toEqual(['01:30', '02:15', 'VIS-T-1', 'XXXX1234']);
      const g = (await rowsOf('gate-pass-register')).find((r) => r.number === 'GP-T-1');
      expect([g?.student, g?.leaveAt, g?.outAt, g?.collector]).toEqual([kid!.name, '12:00', '12:05', 'Mother']);
      const p = (await rowsOf('pickup-register')).find((r) => r.collector === 'Uncle Raj');
      expect([p?.student, p?.at]).toEqual([kid!.name, '15:30']);
      // The day before holds none of them: the visitor came in after midnight, the school's time.
      expect((await get(admin, 'visitor-register', '?from=2026-12-01&to=2026-12-01')).json.rows.some((r: Record<string, unknown>) => Object.values(r).includes('Ravi Kumar'))).toBe(false);
    } finally {
      await h.schoolSql("delete from visitors where id = 'vis_reptest'");
      await h.schoolSql("delete from gate_passes where id = 'gp_reptest'");
      await h.schoolSql("delete from pickups where id = 'pk_reptest'");
    }
  });
});
