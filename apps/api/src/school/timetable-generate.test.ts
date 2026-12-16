import { describe, expect, it } from 'vitest';
import { generateTimetable, type GenInput, type GenPlaced } from './timetable-generate.js';

const week = (n: number, periods: number[]) => Array.from({ length: n }, (_, i) => ({ day: i + 1, periods }));
const clashes = (all: { classId: string; teacherId: string | null; day: number; period: number }[]) => {
  const seen = new Set<string>();
  let n = 0;
  for (const x of all) for (const k of [`c${x.classId}|${x.day}|${x.period}`, ...(x.teacherId ? [`t${x.teacherId}|${x.day}|${x.period}`] : [])]) { if (seen.has(k)) n++; seen.add(k); }
  return n;
};

describe('making a timetable', () => {
  it('places every lesson of two classes sharing teachers, with no clash and each subject spread over the week', () => {
    const inp: GenInput = {
      days: week(5, [1, 2, 3, 4, 5, 6]), busy: [], maxInARow: 4, maxADay: 1,
      lessons: [
        { classId: 'A', subjectId: 'maths', teacherId: 'm', room: null, count: 5 }, { classId: 'B', subjectId: 'maths', teacherId: 'm', room: null, count: 5 },
        { classId: 'A', subjectId: 'eng', teacherId: 'e', room: null, count: 5 }, { classId: 'B', subjectId: 'eng', teacherId: 'e', room: null, count: 5 },
        { classId: 'A', subjectId: 'sci', teacherId: 's', room: 'Lab', count: 4 }, { classId: 'B', subjectId: 'sci', teacherId: 's2', room: 'Lab', count: 4 },
      ],
    };
    const r = generateTimetable(inp);
    expect(r.left).toEqual([]);
    expect(r.placed).toHaveLength(28);
    expect(clashes(r.placed)).toBe(0);
    // One lab: the two science teachers never meet in it.
    const lab = r.placed.filter((p) => p.room === 'Lab').map((p) => `${p.day}|${p.period}`);
    expect(new Set(lab).size).toBe(lab.length);
    // Five maths lessons on five days: one a day.
    for (const c of ['A', 'B']) expect(new Set(r.placed.filter((p) => p.classId === c && p.subjectId === 'maths').map((p) => p.day)).size).toBe(5);
  });

  it('keeps the lessons that stay, works round them, and keeps a teacher to their run of periods', () => {
    const busy = [{ classId: 'A', subjectId: 'pe', teacherId: 'm', room: null, day: 1, period: 1 }];
    const r = generateTimetable({ days: week(2, [1, 2, 3, 4]), busy, maxInARow: 2, maxADay: 4, lessons: [{ classId: 'B', subjectId: 'maths', teacherId: 'm', room: null, count: 5 }] });
    expect(clashes([...busy, ...r.placed])).toBe(0);
    const mine = [...busy, ...r.placed].filter((p) => p.teacherId === 'm');
    for (const d of [1, 2]) {
      const ps = new Set(mine.filter((p) => p.day === d).map((p) => p.period));
      for (const p of [1, 2]) expect(ps.has(p) && ps.has(p + 1) && ps.has(p + 2), `day ${d} from ${p}`).toBe(false);
    }
  });

  it('says what it could not place, rather than placing it twice or in a clash', () => {
    // One teacher, two classes, three periods: six lessons cannot fit.
    const r = generateTimetable({ days: week(1, [1, 2, 3]), busy: [], maxInARow: 3, maxADay: 3,
      lessons: [{ classId: 'A', subjectId: 'x', teacherId: 't', room: null, count: 3 }, { classId: 'B', subjectId: 'x', teacherId: 't', room: null, count: 3 }] });
    expect(r.placed).toHaveLength(3);
    expect(r.left.reduce((n, l) => n + l.n, 0)).toBe(3);
    expect(clashes(r.placed)).toBe(0);
  });

  it('moves a lesson it placed out of the way of one that has nowhere else to go', () => {
    // B is free only in period 1, which its teacher t needs; t's lesson in A can go to period 2 instead.
    for (let seed = 1; seed <= 12; seed++) {
      const busy = [{ classId: 'B', subjectId: 'pe', teacherId: 'p', room: null, day: 1, period: 2 }];
      const r = generateTimetable({ days: [{ day: 1, periods: [1, 2] }], busy, maxInARow: 2, maxADay: 1, seed, tries: 1,
        lessons: [{ classId: 'A', subjectId: 'x', teacherId: 't', room: null, count: 1 }, { classId: 'A', subjectId: 'y', teacherId: 'u', room: null, count: 1 }, { classId: 'B', subjectId: 'z', teacherId: 't', room: null, count: 1 }] });
      expect(r.left, `seed ${seed}`).toEqual([]);
      expect(clashes([...busy, ...r.placed])).toBe(0);
    }
  });

  it('makes the same timetable from the same school and seed, and keeps a short day short', () => {
    const inp: GenInput = { days: [{ day: 1, periods: [1, 2, 3] }, { day: 6, periods: [1] }], busy: [], maxInARow: 3, maxADay: 2,
      lessons: [{ classId: 'A', subjectId: 'x', teacherId: 't', room: null, count: 4 }], seed: 7 };
    const key = (ps: GenPlaced[]) => ps.map((p) => `${p.day}|${p.period}`).sort().join(',');
    expect(key(generateTimetable(inp).placed)).toBe(key(generateTimetable(inp).placed));
    expect(generateTimetable(inp).placed.filter((p) => p.day === 6).every((p) => p.period === 1)).toBe(true);
  });
});
