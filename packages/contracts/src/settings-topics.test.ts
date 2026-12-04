import { describe, expect, it } from 'vitest';
import { SETTINGS_META, type SettingMeta } from './settings-meta.js';
import { SETTING_TOPICS, topicsFor } from './settings-topics.js';

const meta = SETTINGS_META as Record<string, SettingMeta>;

describe('setting topics', () => {
  it('put every setting of a group that has parts in exactly one of its parts, and only its own', () => {
    const wrong: string[] = [];
    for (const [group, parts] of Object.entries(SETTING_TOPICS)) {
      const listed = parts.flatMap((p) => p.keys);
      for (const k of Object.keys(meta).filter((x) => meta[x]!.group === group)) if (listed.filter((x) => x === k).length !== 1) wrong.push(`${group}: ${k} is in ${listed.filter((x) => x === k).length} parts`);
      for (const k of listed) if (meta[k]?.group !== group) wrong.push(`${group}: ${k} belongs to ${meta[k]?.group ?? 'no group'}`);
    }
    expect(wrong, 'add the setting to a part of its group in settings-topics.ts').toEqual([]);
  });

  it('gives a page the parts of its settings, the rest in one part', () => {
    const parts = topicsFor(['fees.receiptPrefix', 'fees.lateFeePct', 'ptm.remind'], 'Meetings');
    expect(parts.map((p) => [p.key, p.keys])).toEqual([['late', ['fees.lateFeePct']], ['receipts', ['fees.receiptPrefix']], ['rest', ['ptm.remind']]]);
  });
});
