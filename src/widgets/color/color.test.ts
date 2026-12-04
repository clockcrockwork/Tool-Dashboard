import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dashboard } from '../../app/store/store';
import { memoryStore, widgetKey } from '../../app/store/persist';
import { WIDGET_DATA } from '../index';
import { colorData, initialColor, type ColorData } from './data';
import { colorView, hexCopied, presets } from './color';
import { colorCopy, colorPreset, colorSet } from './actions';

const T0 = new Date(2026, 10, 19, 10, 24, 36).getTime();

describe('カラーピッカーの表示', () => {
  // Values checked against the prototype's hex(h, s, l) run as is.
  it('prototype initial (205, 55, 52) = #4190c8, and the slider ends', () => {
    expect(colorView(initialColor())).toEqual({ hex: '#4190c8', satA: '#858585', satB: '#0a99ff', litM: '#398bc6' });
  });
  it('presets: five hues at 55 / 52', () => {
    expect(presets().map(p => [p.label, p.bg])).toEqual([
      ['色相 205', '#4190c8'], ['色相 28', '#c88041'], ['色相 150', '#41c885'], ['色相 265', '#7941c8'], ['色相 340', '#c8416e'],
    ]);
    expect(hexCopied('#4190c8')).toBe('#4190c8 をコピー');
  });
});

describe('カラーピッカーの記録', () => {
  it('sanitize: unknown fields dropped, out-of-range or broken values become the defaults', () => {
    expect(colorData.sanitize({ hue: 360, sat: 0, lit: 100, x: 1 }, T0)).toEqual({ hue: 360, sat: 0, lit: 100 });
    expect(colorData.sanitize({ hue: 361, sat: -1, lit: 50.5 }, T0)).toEqual(initialColor());
    expect(colorData.sanitize({ hue: '10' }, T0)).toEqual(initialColor());
    expect(colorData.sanitize(7, T0)).toBeNull();
  });
});

describe('カラーピッカーの操作', () => {
  beforeEach(() => { vi.useFakeTimers({ now: T0 }); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  it('sliders and presets are saved and come back', async () => {
    const store = memoryStore();
    const d = new Dashboard({ store, dataDefs: WIDGET_DATA });
    const stop = d.start();
    colorSet(d, 'color', 'hue', 120);
    colorSet(d, 'color', 'sat', 101);
    colorSet(d, 'color', 'lit', 30.4);
    expect(d.dataOf<ColorData>('color')).toEqual({ hue: 120, sat: 55, lit: 30 });
    await vi.runOnlyPendingTimersAsync();
    expect((JSON.parse(store.get(widgetKey('color')) ?? '{}') as { data: ColorData }).data).toEqual({ hue: 120, sat: 55, lit: 30 });
    colorPreset(d, 'color', 340);
    expect(d.dataOf<ColorData>('color')).toEqual({ hue: 340, sat: 55, lit: 52 });
    stop();
  });
  it('copy waits for the clipboard', async () => {
    const d = new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA });
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await expect(colorCopy(d, 'color')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('#4190c8');
    expect(d.ui.toasts.map(t => t.text)).toEqual(['#4190c8 をコピー']);
  });
});
