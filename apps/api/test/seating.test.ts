import { describe, expect, it } from 'vitest';
import { seat } from '../src/school/seating.js';

describe('seating a sitting', () => {
  const a = ['a1', 'a2', 'a3'], b = ['b1', 'b2'];
  it('mixes the classes seat by seat and fills the rooms in order', () => {
    const plan = seat([a, b], [{ id: 'r1', capacity: 3 }, { id: 'r2', capacity: 10 }], true)!;
    expect(plan.map((p) => `${p.roomId}:${p.seat}:${p.student}`)).toEqual(['r1:1:a1', 'r1:2:b1', 'r1:3:a2', 'r2:1:b2', 'r2:2:a3']);
  });
  it('keeps each class together when asked', () => {
    expect(seat([a, b], [{ id: 'r1', capacity: 5 }], false)!.map((p) => p.student)).toEqual(['a1', 'a2', 'a3', 'b1', 'b2']);
  });
  it('says so when the rooms seat too few', () => {
    expect(seat([a, b], [{ id: 'r1', capacity: 4 }], true)).toBeNull();
  });
});
