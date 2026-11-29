import { describe, expect, it } from 'vitest';
import { hostGate } from './host-gate.js';

describe('the console on its own address', () => {
  const C = 'console.tangent.app';
  it('serves everything everywhere without CONSOLE_HOST', () => {
    expect(hostGate('tangent.onrender.com', '/console/v1/fleet', undefined)).toEqual({ pass: true });
  });
  it('serves the console only on its address, and nothing else there', () => {
    expect(hostGate(C, '/console/v1/fleet', C)).toEqual({ pass: true });
    expect(hostGate('CONSOLE.tangent.app:443', '/console/team', C)).toEqual({ pass: true });
    expect(hostGate(C, '/', C)).toEqual({ redirect: '/console/' });
    expect(hostGate(C, '/v1/brand', C)).toEqual({ missing: true });
    expect(hostGate(C, '/s/sunrise-valley', C)).toEqual({ missing: true });
  });
  it('moves console pages from any other address and refuses the console API there', () => {
    expect(hostGate('admin.tangent.app', '/console/team?x=1', C)).toEqual({ redirect: `https://${C}/console/team?x=1` });
    expect(hostGate('admin.tangent.app', '/console/v1/auth/refresh', C)).toEqual({ missing: true });
    expect(hostGate('admin.tangent.app', '/v1/brand', C)).toEqual({ pass: true });
    expect(hostGate('admin.tangent.app', '/consoleish', C)).toEqual({ pass: true });
  });
  it('lets the build workflow and health checks through on any address', () => {
    expect(hostGate('admin.tangent.app', '/console/v1/builds/bld_1/kit', C)).toEqual({ pass: true });
    expect(hostGate(C, '/health', C)).toEqual({ pass: true });
  });
});
