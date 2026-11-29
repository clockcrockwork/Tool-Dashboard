import { describe, expect, it } from 'vitest';
import { effectScope, nextTick } from 'vue';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { REGISTRY } from '../../app/registry/registry';
import { runtimeOf } from '../../app/runtime/runtime';
import { WIDGET_DATA } from '../index';
import { SLIDE_COUNT, slideAt, slideRows, slideSec, slideStep, slideView } from './slides';
import { restartSlideClock, setSlide, slideOf, toggleSlideAuto, useSlideAuto } from './status';

const T0 = new Date(2026, 10, 19, 10, 24, 36).getTime();
const make = (store = memoryStore()): Dashboard => {
  const d = new Dashboard({ store, dataDefs: WIDGET_DATA, setTimeout: () => 0 });
  d.ui.t = T0;
  return d;
};
/** Shown (used without placing: front view). */
const show = (d: Dashboard, on: boolean): void => { Object.assign(d.ui, on ? { big: 'slides', temp: 'slides' } : { big: null, temp: null }); };
const tick = async (d: Dashboard, s: number): Promise<void> => {
  for (let i = 0; i < s; i++) { d.ui.t += 1000; await nextTick(); }
};

describe('スライドショーの計算', () => {
  it('four sample slides, wrap-around steps, the slide under the scroll position', () => {
    expect(SLIDE_COUNT).toBe(4);
    const rows = slideRows(1);
    expect(rows.map(x => [x.n, x.label, x.cls])).toEqual([['01', '1 / 4', ''], ['02', '2 / 4', 'on'], ['03', '3 / 4', ''], ['04', '4 / 4', '']]);
    expect(rows[2]?.bg).toBe('repeating-linear-gradient(45deg, var(--fill2) 0 14px, transparent 14px 28px)');
    expect([slideStep(3, 1), slideStep(0, -1), slideStep(1, 1)]).toEqual([0, 3, 2]);
    expect([slideAt(0, 300), slideAt(440, 300), slideAt(2000, 300), slideAt(10, 0)]).toEqual([0, 1, 3, 0]);
    expect([slideSec(2), slideSec('10'), slideSec(1), slideSec(undefined)]).toEqual([2, 10, 4, 4]);
    expect(slideView(0, true)).toEqual({ pauseLabel: 'スライドの自動再生を一時停止', pauseD: 'M8 5v14M16 5v14', status: 'スライド 1 / 4' });
    expect(slideView(2, false)).toMatchObject({ pauseLabel: 'スライドを自動再生', pauseD: 'M8 5.5v13l11-6.5z', status: 'スライド 3 / 4' });
  });
  it('registry: a display update (refresh while shown), not a run', () => {
    expect(REGISTRY.slides).toMatchObject({ run: 'none', refresh: { every: 1, visible: true } });
    expect(WIDGET_DATA.slides).toBeUndefined();
  });
});

describe('スライドショーの自動再生（表示中だけ）', () => {
  it('advances every 間隔 while shown; not while hidden, nor in a background tab; counts again when shown', async () => {
    const d = make();
    d.setCfg('slides', 'sec', 3);
    const went: number[] = [];
    const scope = effectScope();
    scope.run(() => { useSlideAuto(d, 'slides', (i) => { went.push(i); setSlide(d, 'slides', i); }); });
    // Not shown: the clock does not count.
    await tick(d, 10);
    expect(went).toEqual([]);
    show(d, true);
    await nextTick();
    await tick(d, 2);
    expect(went).toEqual([]);
    await tick(d, 1);
    expect(went).toEqual([1]);
    await tick(d, 3);
    expect(went).toEqual([1, 2]);
    // A background tab: no advance.
    runtimeOf(d).page.shown = false;
    await tick(d, 9);
    expect(went).toEqual([1, 2]);
    // Back in front: counted again from now (not at once).
    runtimeOf(d).page.shown = true;
    await nextTick();
    await tick(d, 2);
    expect(went).toEqual([1, 2]);
    await tick(d, 1);
    expect(went).toEqual([1, 2, 3]);
    await tick(d, 3);
    expect(slideOf(d, 'slides')).toBe(0);
    scope.stop();
  });
  it('a press restarts the interval; the pause button turns 自動再生 off (saved setting) and nothing advances', async () => {
    const d = make();
    show(d, true);
    const scope = effectScope();
    scope.run(() => { useSlideAuto(d, 'slides', (i) => { setSlide(d, 'slides', i); }); });
    await tick(d, 3);
    restartSlideClock(d, 'slides');
    await tick(d, 3);
    expect(slideOf(d, 'slides')).toBe(0);
    await tick(d, 1);
    expect(slideOf(d, 'slides')).toBe(1);
    toggleSlideAuto(d, 'slides');
    expect(d.cfgOf('slides', 'auto')).toBe(false);
    await tick(d, 20);
    expect(slideOf(d, 'slides')).toBe(1);
    toggleSlideAuto(d, 'slides');
    expect(d.cfgOf('slides', 'auto')).toBe(true);
    scope.stop();
    // The component is gone: no more advancing; the slide stays for the next view; a reload starts at the first.
    await tick(d, 20);
    expect(slideOf(d, 'slides')).toBe(1);
    expect(slideOf(make(), 'slides')).toBe(0);
  });
});
