import { describe, expect, it } from 'vitest';
import { AssessmentStructure, creditGpa, outcomeWord, standing, structureFor, yearResult, type SubjectMarks } from './assessment.js';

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

  it('says passed with grace apart, and holds back only as the school’s detention rule allows', () => {
    const graced = [subject('a', 30, [30, 30]), subject('c', 70, [70, 70])];
    expect(yearResult([structure()], 9, graced).outcome).toBe('grace');
    const failing = [subject('a', 10, [10, 10]), subject('b', 10, [10, 10])];
    expect(yearResult([structure()], 9, failing).outcome, 'two failed, one retake allowed').toBe('repeat');
    expect(yearResult([structure({ detention: 'never' })], 5, failing).outcome, 'no detention: they move up').toBe('passed');
    expect(yearResult([structure({ detention: 'afterRetake' })], 8, failing).outcome, 'a re-exam first').toBe('retake');
  });

  it('lets a re-exam decide a subject not passed, and holds back after a failed one', () => {
    const st = structure({ detention: 'afterRetake', retakeKind: 'reexam', graceMarks: 0 });
    const re = (s: SubjectMarks, pct: number, absent = false): SubjectMarks => ({ ...s, marks: [...s.marks, { kind: 'reexam', pct, absent, on: '2026-05-01' }] });
    const passedIt = yearResult([st], 8, [re(subject('a', 10, [10]), 40), subject('c', 70, [70])]);
    expect(passedIt.subjects[0]).toMatchObject({ pass: true, retaken: true });
    expect(passedIt.outcome).toBe('passed');
    expect(yearResult([st], 8, [re(subject('a', 10, [10]), 20), subject('c', 70, [70])]).outcome).toBe('repeat');
    expect(yearResult([st], 8, [re(subject('a', 10, [10]), 90, true)]).outcome, 'missing the re-exam fails it').toBe('repeat');
    // A subject passed the first time is not touched by a re-exam mark.
    expect(yearResult([st], 8, [re(subject('c', 70, [70]), 0)]).subjects[0]!.retaken).toBeUndefined();
  });

  it('calls each outcome by the school’s own word, or the usual one', () => {
    const st = structure({ words: { passed: 'Promoted', repeat: 'Detained' } });
    expect([outcomeWord(st, 'passed'), outcomeWord(st, 'repeat'), outcomeWord(st, 'grace'), outcomeWord(null, 'incomplete')]).toEqual(['Promoted', 'Detained', 'Passed with grace marks', 'Not complete yet']);
  });

  it('says where a student stands in a term from the parts marked then, each to its own maximum', () => {
    // A term with only the unit tests: the internal part (20) alone, 70 and 90 at best 2 → 80%.
    const term = [{ ...subject('maths', 0, [70, 90]), marks: subject('maths', 0, [70, 90]).marks.filter((m) => m.kind === 'unit') }];
    expect(standing([structure()], 9, term)).toEqual({ subjects: { maths: 80 }, pct: 80 });
    // The whole term: the final (40 of 80) and the units (18 of 20) → 58%; nothing marked → null.
    expect(standing([structure()], 9, [subject('maths', 50, [100, 80])]).pct).toBe(58);
    expect(standing([structure()], 9, [{ ...subject('maths', 0, []), marks: [] }])).toEqual({ subjects: { maths: null }, pct: null });
  });
});
