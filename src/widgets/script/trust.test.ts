import { afterEach, describe, expect, it } from 'vitest';
import { NEW_CODE, initialScripts } from './script';
import {
  TRUST_KEY_NAME, builtinCode, checkTrust, codeHash, confirmCode, memoryTrustStore, noteEdit, resetTrust, setTrustStore, storageTrustStore,
  trustNow, trustSettled,
} from './trust';

function fakeStorage(): Pick<Storage, 'getItem' | 'setItem'> & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: k => map.get(k) ?? null, setItem: (k, v) => { map.set(k, v); } };
}
const kept = (s: ReturnType<typeof fakeStorage>): Record<string, number> => JSON.parse(s.map.get(TRUST_KEY_NAME) ?? '{}') as Record<string, number>;

afterEach(() => { resetTrust(); });

describe('確かめたコード（P4e、#16 の受け入れ条件）', () => {
  it('the samples and the code of a new script are trusted; anything else is not known until looked up', async () => {
    for (const x of initialScripts().items) expect(trustNow('script', x.id, x.code)).toBe(true);
    expect(builtinCode(NEW_CODE)).toBe(true);
    expect(trustNow('script', 'x1', 'return 1;')).toBeNull();
    expect(await checkTrust('script', 'x1', 'return 1;')).toBe(false);
    expect(trustNow('script', 'x1', 'return 1;')).toBe(false);
  });

  it('edits of trusted code stay trusted (written on this device), and are remembered for a reload', async () => {
    const s = fakeStorage();
    setTrustStore(storageTrustStore(s), () => 5);
    noteEdit('script', 's1', NEW_CODE, 'return 4');
    noteEdit('script', 's1', 'return 4', 'return 42;');
    expect(trustNow('script', 's1', 'return 42;')).toBe(true);
    await trustSettled();
    // Only the latest step of the edits is kept (the one before is removed when the next is added).
    expect(Object.keys(kept(s))).toEqual([await codeHash('return 42;')]);
    // Reload: a fresh tab state with the same device store.
    setTrustStore(storageTrustStore(s));
    expect(trustNow('script', 's1', 'return 42;')).toBeNull();
    expect(await checkTrust('script', 's1', 'return 42;')).toBe(true);
  });

  it('code from elsewhere stays unconfirmed when edited here, until 「実行する」 (利用者の決定 2026-12-21)', async () => {
    const s = fakeStorage();
    setTrustStore(storageTrustStore(s));
    const foreign = 'return input + "!";';
    expect(await checkTrust('script', 'x1', foreign)).toBe(false);
    noteEdit('script', 'x1', foreign, 'return input + "?";');
    expect(trustNow('script', 'x1', 'return input + "?";')).toBe(false);
    // Edited before it was looked up: still unconfirmed (it came from the code before the edit).
    noteEdit('script', 'x2', foreign, foreign + ' ');
    expect(await checkTrust('script', 'x2', foreign + ' ')).toBe(false);
    confirmCode('script', 'x1', 'return input + "?";');
    expect(trustNow('script', 'x1', 'return input + "?";')).toBe(true);
    await trustSettled();
    expect(Object.keys(kept(s))).toEqual([await codeHash('return input + "?";')]);
    // A confirmed hash is not removed by later edits (only the edits' own steps are).
    noteEdit('script', 'x1', 'return input + "?";', 'return 1');
    noteEdit('script', 'x1', 'return 1', 'return 2');
    await trustSettled();
    expect(Object.keys(kept(s)).sort()).toEqual([await codeHash('return input + "?";'), await codeHash('return 2')].sort());
  });

  it('an edit made before the code was looked up counts when the code before it was trusted (from this device)', async () => {
    const s = fakeStorage();
    setTrustStore(storageTrustStore(s));
    confirmCode('script', 'a', 'return "mine";');
    await trustSettled();
    setTrustStore(storageTrustStore(s));
    noteEdit('script', 'a', 'return "mine";', 'return "mine!";');
    expect(trustNow('script', 'a', 'return "mine!";')).toBeNull();
    expect(await checkTrust('script', 'a', 'return "mine!";')).toBe(true);
  });

  it('the same code in another tab: a hash added there counts here at once (the storage is read each time)', async () => {
    const s = fakeStorage();
    const tabA = storageTrustStore(s);
    const tabB = storageTrustStore(s);
    const h = await codeHash('return 7');
    if (!h) throw new Error('no hash');
    expect(tabB.has(h)).toBe(false);
    tabA.add(h, 1);
    expect(tabB.has(h)).toBe(true);
  });

  it('keeps 500 hashes, the most recently used; broken entries are dropped; a store that cannot be written keeps this tab only', () => {
    const s = fakeStorage();
    s.map.set(TRUST_KEY_NAME, JSON.stringify({ nothex: 1, ['a'.repeat(64)]: 'x', ['b'.repeat(64)]: 3 }));
    const st = storageTrustStore(s);
    expect(st.has('b'.repeat(64))).toBe(true);
    expect(st.has('a'.repeat(64))).toBe(false);
    for (let i = 0; i < 520; i++) st.add(i.toString(16).padStart(64, '0'), 10 + i);
    const k = kept(s);
    expect(Object.keys(k)).toHaveLength(500);
    expect(k['0'.repeat(64)]).toBeUndefined();
    expect(k[(519).toString(16).padStart(64, '0')]).toBe(529);
    const full = storageTrustStore({ getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } });
    full.add('c'.repeat(64), 1);
    expect(full.has('c'.repeat(64))).toBe(true);
    const mem = memoryTrustStore();
    mem.add('d'.repeat(64), 1);
    mem.remove('d'.repeat(64));
    expect(mem.has('d'.repeat(64))).toBe(false);
  });

  it('only the hash is kept, never the code', async () => {
    const s = fakeStorage();
    setTrustStore(storageTrustStore(s));
    confirmCode('script', 'x', 'const secret = "token-123"; return secret;');
    await trustSettled();
    expect(s.map.get(TRUST_KEY_NAME)).not.toContain('token-123');
    expect(Object.keys(kept(s))[0]).toMatch(/^[0-9a-f]{64}$/);
  });
});
