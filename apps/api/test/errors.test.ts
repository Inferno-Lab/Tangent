import type { ArgumentsHost } from '@nestjs/common';
import { ApiExceptionFilter } from '@tangent/nest-kit';
import { describe, expect, it } from 'vitest';

/** What the filter sends for an error a route did not catch. */
function answer(err: unknown): { status: number; body: { code: string; message: string } } {
  const sent = { status: 0, body: { code: '', message: '' } };
  const reply = { status: (s: number) => { sent.status = s; return reply; }, header: () => reply, send: (b: typeof sent.body) => { sent.body = b; } };
  const req = { id: 'req-1', method: 'POST', url: '/v1/x', headers: {} };
  const host = { switchToHttp: () => ({ getResponse: () => reply, getRequest: () => req }) } as unknown as ArgumentsHost;
  new ApiExceptionFilter().catch(err, host);
  return sent;
}
const pg = (code: string, message: string, detail: string) => Object.assign(new Error(message), { code, detail });

describe('a database rule a route did not check', () => {
  it('says a write that points at something gone is not found', () => {
    const r = answer(pg('23503', 'insert or update on table "notice_reads" violates foreign key constraint "notice_reads_notice_id_fkey"', 'Key (notice_id)=(ntc_x) is not present in table "notices".'));
    expect(r).toMatchObject({ status: 404, body: { code: 'not_found', message: 'That was not found.' } });
  });
  it('says a removal of something still used elsewhere is a conflict', () => {
    const r = answer(pg('23503', 'update or delete on table "rooms" violates foreign key constraint "slots_room_id_fkey" on table "slots"', 'Key (id)=(room_x) is still referenced from table "slots".'));
    expect(r).toMatchObject({ status: 409, body: { code: 'conflict', message: 'It is still in use, so it cannot be removed.' } });
  });
  it('says a second copy of something there once (a double press) is a conflict', () => {
    const r = answer(pg('23505', 'duplicate key value violates unique constraint "x_pkey"', 'Key (id)=(a) already exists.'));
    expect(r).toMatchObject({ status: 409, body: { code: 'conflict', message: 'That is already there.' } });
  });
  it('still hides anything else behind the general words', () => {
    expect(answer(new Error('boom'))).toMatchObject({ status: 500, body: { code: 'internal' } });
  });
});
