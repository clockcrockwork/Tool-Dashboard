import { describe, expect, it } from 'vitest';
import { FIRED_KEY_NAME, storageFiredLog } from './fired';

function fakeStorage(init: Record<string, string> = {}, failWrite = false): Pick<Storage, 'getItem' | 'setItem'> & { m: Map<string, string> } {
  const m = new Map(Object.entries(init));
  return { m, getItem: k => m.get(k) ?? null, setItem: (k, v) => { if (failWrite) throw new Error('quota'); m.set(k, v); } };
}
const DAY = 24 * 3600_000;

describe('知らせた発火の記録（タブ間で共有）', () => {
  it('a firing recorded by one tab is seen by another tab on the same storage', () => {
    const st = fakeStorage();
    const a = storageFiredLog(st), b = storageFiredLog(st);
    expect(b.has('alarm:alarm:0:1')).toBe(false);
    a.add('alarm:alarm:0:1', 1_000);
    expect(b.has('alarm:alarm:0:1')).toBe(true);
    expect(b.has('alarm:alarm:0:2')).toBe(false);
  });

  it('keeps 2 days and at most 300 entries (newest first); broken or foreign contents read as empty', () => {
    const st = fakeStorage({ [FIRED_KEY_NAME]: '{not json' });
    const log = storageFiredLog(st);
    expect(log.has('x')).toBe(false);
    log.add('old', 0);
    for (let i = 0; i < 320; i++) log.add('k' + String(i), 3 * DAY + i);
    const kept = JSON.parse(st.m.get(FIRED_KEY_NAME) ?? '{}') as Record<string, number>;
    expect(Object.keys(kept)).toHaveLength(300);
    expect('old' in kept).toBe(false);
    expect('k319' in kept && !('k0' in kept)).toBe(true);
    st.m.set(FIRED_KEY_NAME, '[1,2]');
    expect(storageFiredLog(st).has('k319')).toBe(false);
  });

  it('when the storage cannot be written, this tab still remembers what it notified', () => {
    const log = storageFiredLog(fakeStorage({}, true));
    log.add('alarm:alarm:0:1', 1);
    expect(log.has('alarm:alarm:0:1')).toBe(true);
  });
});
