import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { WIDGET_DATA } from '../index';
import { PW_DIGITS, PW_LETTERS, PW_SYMBOLS, cryptoWords, genPassword, pwCharset, pwHasKinds, pwLen, type RandomWords } from './pass';
import { pwCopy, pwOf, pwRegen } from './status';

/** Returns the given words in turn. */
const words = (xs: number[]): RandomWords => n => Uint32Array.from(xs.splice(0, n));

describe('パスワード生成', () => {
  it('character sets are the prototype ones (no l, O, I, 0, 1)', () => {
    expect(pwCharset(false, false)).toBe(PW_LETTERS);
    expect(pwCharset(true, true)).toBe(PW_LETTERS + PW_DIGITS + PW_SYMBOLS);
    expect(pwCharset(true, true)).not.toMatch(/[lOI01]/);
  });
  it('maps random words like the prototype (word % set size)', () => {
    const cs = pwCharset(true, false);
    const xs = [0, 1, 2, 56, 57, 58, 115, 1000];
    expect(cs).toHaveLength(57);
    expect(genPassword({ len: 8, num: true, sym: false }, words([...xs]))).toBe(xs.map(x => cs[x % 57]).join(''));
  });
  it('words at the biased end are drawn again (no modulo bias)', () => {
    const n = pwCharset(true, false).length; // 57
    const limit = 2 ** 32 - (2 ** 32 % n);
    const pw = genPassword({ len: 8, num: true, sym: false }, words([limit, 0, 0, 0, 0, 0, 0, 0, 2 ** 32 - 1, 49]));
    expect(pw).toBe(pwCharset(true, false)[49] + 'a'.repeat(7));
    expect(pw[0]).toBe('2');
  });
  it('a string without a chosen kind is drawn again whole (レビュー 2026-12-04 #27)', () => {
    // 1回目は英字だけ（数字が無い）、2回目は最後に数字 → 2回目を使う.
    const pw = genPassword({ len: 8, num: true, sym: false }, words([0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3, 4, 5, 6, 49]));
    expect(pw).toBe('abcdefg2');
    // 記号もオン: 数字はあるが記号が無い → 引き直す.
    const cs = pwCharset(true, true);
    const sym = cs.indexOf('!');
    expect(genPassword({ len: 8, num: true, sym: true }, words([49, 0, 0, 0, 0, 0, 0, 0, 49, sym, 0, 0, 0, 0, 0, 0]))).toBe('2!aaaaaa');
  });
  it('every chosen kind is in every password (short and long, 2,000 each)', () => {
    for (const len of [8, 16]) {
      for (let i = 0; i < 2000; i++) {
        const pw = genPassword({ len, num: true, sym: true });
        expect(pwHasKinds(pw, true, true)).toBe(true);
      }
    }
    expect(pwHasKinds('abcdefgh', true, false)).toBe(false);
    expect(pwHasKinds('abcdefg2', true, false)).toBe(true);
    expect(pwHasKinds('2345!@#$', false, false)).toBe(false);
  });
  it('a source that never gives every kind makes nothing (no endless loop)', () => {
    expect(() => genPassword({ len: 8, num: true, sym: false }, n => new Uint32Array(n))).toThrow('NO_PASSWORD');
  });
  it('length 8–32; uses crypto.getRandomValues, never Math.random', () => {
    expect([pwLen(4), pwLen(40), pwLen(16), pwLen(NaN)]).toEqual([8, 32, 16, 16]);
    const spy = vi.spyOn(Math, 'random');
    const gv = vi.spyOn(globalThis.crypto, 'getRandomValues');
    const pw = genPassword({ len: 32, num: false, sym: true });
    expect(pw).toHaveLength(32);
    expect(pw).toMatch(/^[a-zA-Z!@#$%&*?\-_]+$/);
    expect(gv).toHaveBeenCalled();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
    gv.mockRestore();
  });
  it('without a cryptographic random source nothing is made', () => {
    vi.stubGlobal('crypto', undefined);
    expect(() => cryptoWords(4)).toThrow('NO_CRYPTO_RANDOM');
    vi.unstubAllGlobals();
  });
});

describe('パスワード生成の状態（保存しない）', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('changing length or characters makes a new one; nothing reaches the saved sections', async () => {
    const store = memoryStore();
    const d = new Dashboard({ store, dataDefs: WIDGET_DATA });
    const stop = d.start();
    const first = pwOf(d, 'pass');
    expect(first).toMatchObject({ len: 16, num: true, sym: false });
    expect(first.pw).toHaveLength(16);
    expect(pwOf(d, 'pass').pw).toBe(first.pw);
    pwRegen(d, 'pass', { len: 20, sym: true });
    const next = pwOf(d, 'pass');
    expect(next).toMatchObject({ len: 20, num: true, sym: true });
    expect(next.pw).toHaveLength(20);
    pwRegen(d, 'pass', { len: 99 });
    expect(pwOf(d, 'pass').len).toBe(32);
    d.setCfg('pass', 'veil', true);
    await nextTick();
    const all = JSON.stringify(Object.fromEntries(store.keys().map(k => [k, store.get(k)]))) + d.exportJson();
    expect(all).not.toContain(pwOf(d, 'pass').pw);
    expect(all).not.toContain(next.pw);
    expect(WIDGET_DATA.pass).toBeUndefined();
    stop();
    expect(pwOf(new Dashboard({ store, dataDefs: WIDGET_DATA }), 'pass').pw).not.toBe(pwOf(d, 'pass').pw);
  });
  it('copy waits for the clipboard and says 「パスワードをコピー」', async () => {
    const d = new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA });
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await expect(pwCopy(d, 'pass')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith(pwOf(d, 'pass').pw);
    expect(d.ui.toasts.map(t => t.text)).toEqual(['パスワードをコピー']);
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new Error('no')) } });
    await expect(pwCopy(d, 'pass')).resolves.toBe(false);
    expect(d.ui.toasts.map(t => t.kind)).toEqual(['ok', 'warn']);
  });
});
