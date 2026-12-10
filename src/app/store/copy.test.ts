import { afterEach, describe, expect, it, vi } from 'vitest';
import { Dashboard } from './store';
import { memoryStore } from './persist';
import { COPY_DONE, COPY_FAILED, copyText, writeClipboard } from './copy';
import { sampleNotice } from './overlays';

const T0 = Date.parse('2026-11-19T10:24:36+09:00');
const dash = (): Dashboard => new Dashboard({ store: memoryStore(), dataDefs: {}, now: () => T0, setTimeout: () => 0 });
const texts = (d: Dashboard): string[] => d.ui.toasts.map(t => t.text);
const kinds = (d: Dashboard): string[] => d.ui.toasts.map(t => t.kind);
const flush = async (): Promise<void> => { for (let i = 0; i < 4; i++) await Promise.resolve(); };

afterEach(() => { vi.unstubAllGlobals(); });

describe('コピーの入口（書けたことを確かめてから成功と言う）', () => {
  it('says 「コピーしました」 (or the given text) only after the clipboard took the text', async () => {
    let release: () => void = () => undefined;
    const writeText = vi.fn(() => Promise.resolve());
    writeText.mockImplementationOnce(() => new Promise<void>((r) => { release = r; }));
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const d = dash();
    const p = copyText(d, 'abc');
    await flush();
    expect(writeText).toHaveBeenCalledWith('abc');
    expect(texts(d)).toEqual([]);
    release();
    expect(await p).toBe(true);
    expect(texts(d)).toEqual([COPY_DONE]);
    expect(await copyText(d, 'x', '結果をコピーしました')).toBe(true);
    expect(texts(d).at(-1)).toBe('結果をコピーしました');
    expect(kinds(d)).toEqual(['ok', 'ok']);
  });
  it('refused, no clipboard, no writeText, or a throwing getter: the warning, never a success', async () => {
    const navs: unknown[] = [
      { clipboard: { writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) } },
      { clipboard: { writeText: () => { throw new Error('sync'); } } },
      { clipboard: {} },
      { clipboard: undefined },
      {},
      Object.defineProperty({}, 'clipboard', { get: () => { throw new Error('blocked'); } }),
    ];
    for (const nav of navs) {
      vi.stubGlobal('navigator', nav);
      const d = dash();
      expect(await writeClipboard('a')).toBe(false);
      expect(await copyText(d, 'a', '結果をコピーしました')).toBe(false);
      expect(texts(d)).toEqual([COPY_FAILED]);
      expect(kinds(d)).toEqual(['warn']);
    }
  });
  it('受け取りの帯の「コピー」 goes through the same entry (refused: the warning, the bar closes)', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new Error('denied')) } });
    const d = dash();
    const bar = sampleNotice(d);
    d.ui.rcv = bar;
    bar.act?.();
    await flush();
    expect(d.ui.rcv).toBeNull();
    expect(texts(d)).toEqual([COPY_FAILED]);
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    bar.act?.();
    await flush();
    expect(writeText).toHaveBeenCalledWith('駅前の店、19時に集合');
    expect(texts(d).at(-1)).toBe(COPY_DONE);
  });
});
