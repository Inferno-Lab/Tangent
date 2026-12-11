import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startHarness, type Harness } from './harness.js';

// A reminder pressed on the dashboard stays done after a reload: the server keeps that it was sent for this register.
let h: Harness;
let token: string;
beforeAll(async () => {
  h = await startHarness();
  token = await h.login();
}, 240_000);
afterAll(async () => {
  await h?.close();
});

const reminder = async () => (await h.call('GET', '/v1/needs-you', { token })).json.find((n: { kind: string }) => n.kind === 'attendance');

describe('the attendance reminder on the dashboard', () => {
  it('is done after it is sent, and stays done when the page loads again', async () => {
    // Whether the latest register is in depends on the hour: take one class's back out so there is one to remind.
    const moved = await h.schoolSql<{ id: string }>(
      "update attendance_sessions set date = date - 1000 where id = (select id from attendance_sessions where date = (select max(date) from attendance_sessions) limit 1) returning id");
    try {
      const before = await reminder();
      expect(before).toMatchObject({ id: 'att_reminder', status: 'pending', decidedAt: null });
      expect((await h.call('POST', '/v1/attendance/remind', { token })).status).toBe(200);
      const after = await reminder();
      expect(after).toMatchObject({ id: 'att_reminder', status: 'approved' });
      expect(after.decidedAt).toEqual(expect.any(String));
      // The dashboard counts only what still waits for the person.
      const d = (await h.call('GET', '/v1/dashboard', { token })).json;
      expect(d.needsYou.find((n: { kind: string }) => n.kind === 'attendance').status).toBe('approved');
      expect(d.approvals.count).toBe(d.needsYou.filter((n: { status: string }) => n.status === 'pending').length);
    } finally {
      if (moved[0]) await h.schoolSql('update attendance_sessions set date = date + 1000 where id = $1', [moved[0].id]);
    }
  });
});
