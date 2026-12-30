import { expect, it } from 'vitest';
import { addedModules, moduleByKey, priceMonth } from './index.js';

const school = { id: 's', name: 'S', country: 'IN', plan: 'basic', students_count: 120, per: 300, plan_name: 'Basic', plan_modules: ['people', 'fees'],
  entitlement: { modules: ['school', 'people', 'fees', 'library'], dates: {} }, contract: {} };
const amounts = (contract: object) => priceMonth({ ...school, contract }, '2026-12-31')?.lines.map((l) => l.amount);

it('prices a school by the list, or by its own price for the plan and for each added module', () => {
  const library = moduleByKey('library')!.addOnPerStudentYear;
  expect(addedModules(school, '2026-12-31').map((m) => m.key)).toEqual(['library']);
  expect(amounts({})).toEqual([3000, library * 10]);
  expect(amounts({ perStudentYear: 250, modules: { library: 12 } })).toEqual([2500, 120]);
  expect(amounts({ perStudentYear: 0, modules: { library: 0 } })).toEqual([0, 0]);
});
it('needs a rate in another currency only for what has no price of its own', () => {
  expect(amounts({ currency: 'USD', perStudentYear: 4 })).toBeUndefined();
  expect(amounts({ currency: 'USD', perStudentYear: 4, modules: { library: 1 } })).toEqual([40, 10]);
  expect(amounts({ currency: 'USD', rate: 0.01, modules: { library: 1 } })).toEqual([30, 10]);
});
