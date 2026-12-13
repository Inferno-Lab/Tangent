import { describe, expect, it } from 'vitest';
import { MESSAGE_EVENTS } from './modules.js';

describe('the school’s messages', () => {
  // A family's app is built for its school and named after it: a message that says "the Tangent app" sends them looking for
  // an app they do not have. The school's app name is {app}, filled in for every message.
  it('name the school’s app, never Tangent', () => {
    expect(MESSAGE_EVENTS.filter((m) => /Tangent/.test(m.text)).map((m) => m.key)).toEqual([]);
    expect(MESSAGE_EVENTS.filter((m) => m.text.includes('{app}') && !m.vars.includes('app')).map((m) => m.key)).toEqual([]);
  });
});
