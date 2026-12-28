import { describe, expect, it } from 'vitest';
import { AdmissionStages, DEFAULT_ADMISSION_STAGES, admissionStages, papersMissing, seatPlaces, seatPools, stageName } from './admissions.js';
import { gradeChoices } from './grades.js';

describe('a school’s own admission stages', () => {
  it('reads a list saved before stages were its own, and keeps the start and the end for itself', () => {
    expect(AdmissionStages.parse(['applied', 'offer']).map((s) => s.key)).toEqual(['applied', 'offer']);
    expect(AdmissionStages.parse(['offer'])[0]).toMatchObject(DEFAULT_ADMISSION_STAGES[2]!);
    expect(AdmissionStages.safeParse([{ key: 'declined', name: 'Done' }]).success).toBe(false);
    // Any list, an empty or a wrong one too, starts with an enquiry and ends enrolled; the ends take the school's names, wherever they sit in the list.
    expect(admissionStages([]).map((s) => s.name)).toEqual(['Enquiry', 'Enrolled']);
    expect(admissionStages([{ key: 'enrolled', name: 'Joined', needsDate: true }, { key: 'visit', name: 'Visit' }, { key: 'enquiry', name: 'First call' }]).map((s) => [s.name, s.needsDate]))
      .toEqual([['First call', false], ['Visit', false], ['Joined', false]]);
    expect(admissionStages('nonsense').map((s) => s.key)).toEqual(['enquiry', 'applied', 'test', 'offer', 'enrolled']);
    expect(AdmissionStages.safeParse([{ key: 'visit', name: 'Visit' }, { key: 'visit', name: 'Again' }]).success).toBe(false);
    expect(stageName([{ ...DEFAULT_ADMISSION_STAGES[0]!, names: { fr: 'Dossier reçu' } }], 'applied', 'fr')).toBe('Dossier reçu');
  });
  it('holds a child for the needed documents of the stages before, not of the one it goes to', () => {
    const stages = admissionStages([{ key: 'enquiry', name: 'Enquiry', documents: ['Form'], needed: ['Form'] }, { key: 'visit', name: 'Visit', documents: ['Photo', 'ID'], needed: ['Photo'] }]);
    expect(papersMissing(stages, 'visit', {})).toEqual(['Form']);
    expect(papersMissing(stages, 'enrolled', { Form: '2026-01-01' })).toEqual(['Photo']);
    expect(papersMissing(stages, 'enquiry', {})).toEqual([]);
  });
  it('names grades the school’s way, from its classes', () => {
    expect(gradeChoices([{ grade: 8, name: '8 A', section: 'A' }, { grade: 8, name: '8 B', section: 'B' }, { grade: -1, name: 'Nursery Rose', section: 'Rose' }]))
      .toEqual([{ value: -1, name: 'Nursery' }, { value: 8, name: '8' }]);
  });
});

describe('seats and the waitlist', () => {
  it('gives seats in rank order, a category’s kept seats first, and numbers the rest waiting', () => {
    // 4 seats, a quarter kept for RTE: 1 RTE seat and 3 open; one open seat is already offered.
    const { pools } = seatPools(4, [{ key: 'rte', name: 'RTE', share: 25, refLabel: '' }], { '': 1 });
    expect(seatPlaces(pools, [
      { category: '', holds: true }, { category: 'rte', holds: false }, { category: 'rte', holds: false },
      { category: '', holds: false }, { category: '', holds: false }, { category: 'rte', holds: false },
    ]).map((p) => p.place === 'wait' ? `wait ${p.waitNo}` : p.place)).toEqual(['held', 'seat', 'seat', 'seat', 'wait 1', 'wait 2']);
  });
});
