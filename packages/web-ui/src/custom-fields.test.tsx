import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { FieldDef } from '@tangent/contracts';
import { AddressFields, CustomFieldInputs } from './custom-fields';

const LONG = 'NCC cadet, school football team';
const draw = (f: Partial<FieldDef>) => renderToStaticMarkup(<CustomFieldInputs defs={[{ key: 'x', label: 'Games', kind: 'text', required: false, active: true, ...f } as FieldDef]} values={{}} onChange={() => undefined} />);

describe("the example in a school's own field", () => {
  it('stands in the empty box while it fits there', () => {
    expect(draw({ example: 'Class 1' })).toContain('placeholder="Class 1"');
  });
  it('is read under the box when it is too long to stand whole in it', () => {
    for (const html of [draw({ example: LONG }), draw({ example: LONG, document: true }), renderToStaticMarkup(<AddressFields format={[{ key: 'line1', label: 'Street', required: false, example: LONG }] as never} parts={{} as never} onChange={() => undefined} />)]) {
      expect(html).not.toContain(`placeholder="${LONG}"`);
      expect(html).toContain(`e.g. ${LONG}`);
    }
  });
  it('is read beside the help the field already has', () => {
    expect(draw({ example: LONG, hint: 'The main one only.' })).toMatch(new RegExp(`The main one only\\. e\\.g\\. ${LONG}`));
  });
});
