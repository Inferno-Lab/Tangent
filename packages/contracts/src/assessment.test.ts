import { describe, expect, it } from 'vitest';
import { AssessmentStructure, creditGpa, structureFor, yearResult, type SubjectMarks } from './assessment.js';

const structure = (x: object = {}) => AssessmentStructure.parse({ key: 'a', name: 'A', passPct: 33, graceMarks: 5, graceSubjects: 1, retakeUpTo: 1,
  parts: [{ key: 'final', name: 'Final', max: 80, kinds: ['final'], passPct: 0 }, { key: 'internal', name: 'Internal', max: 20, kinds: ['unit'], how: 'best', best: 2 }], ...x });
const subject = (id: string, final: number, units: number[], kind = ''): SubjectMarks => ({ subjectId: id, name: id, kind, credits: null,
  marks: [{ kind: 'final', pct: final, absent: false, on: '2026-03-01' }, ...units.map((pct, i) => ({ kind: 'unit', pct, absent: false, on: `2026-0${i + 1}-01` }))] });

describe('the year’s result', () => {
  it('feeds each part from its exams, best so many, and scales it', () => {
    const r = yearResult([structure()], 9, [subject('maths', 50, [100, 20, 80])]);
    expect(r.subjects[0]).toMatchObject({ total: 58, max: 100, pct: 58, pass: true, parts: [{ got: 40 }, { got: 18 }] });
    expect(r.outcome).toBe('passed');
  });

  it('adds marks only where they are enough, to the subjects that need the fewest, and never to a part failed alone', () => {
    const s = [subject('a', 30, [30, 30]), subject('b', 29, [29, 29]), subject('c', 70, [70, 70])];
    const r = yearResult([structure()], 9, s);
    expect(r.subjects.map((x) => [x.grace, x.pass])).toEqual([[3, true], [0, false], [0, true]]);
    expect(r.outcome).toBe('retake');
    expect(yearResult([structure({ retakeUpTo: 0 })], 9, s).outcome).toBe('repeat');
    const apart = structure({ parts: [{ key: 'th', name: 'Theory', max: 70, kinds: ['final'], passPct: 33 }, { key: 'pr', name: 'Practical', max: 30, kinds: ['unit'], passPct: 33 }] });
    expect(yearResult([apart], 11, [subject('physics', 32, [100])]).subjects[0]).toMatchObject({ pass: false, grace: 0 });
  });

  it('waits for what is not marked yet, and counts an exam missed as nothing', () => {
    const none = { ...subject('a', 50, []), marks: [] };
    expect(yearResult([structure()], 9, [none]).outcome).toBe('incomplete');
    const missed = subject('a', 50, [50]); missed.marks[0] = { ...missed.marks[0]!, absent: true };
    expect(yearResult([structure()], 9, [missed]).subjects[0]!.total).toBe(10);
  });

  it('takes the most particular structure, and weighs a GPA by credits', () => {
    const list = [structure({ key: 'any' }), structure({ key: 'nine', grades: [9] }), structure({ key: 'lab', grades: [9], subjectKinds: ['practical'] })];
    expect([structureFor(list, 5)?.key, structureFor(list, 9)?.key, structureFor(list, 9, 'practical')?.key]).toEqual(['any', 'nine', 'lab']);
    expect(structureFor([structure({ grades: [9] })], 5)).toBeNull();
    expect(creditGpa([{ points: 4, credits: 3 }, { points: 2, credits: 1 }, { points: null, credits: 5 }])).toBe(3.5);
  });
});
