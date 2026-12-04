import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { REGISTRY } from '../../app/registry/registry';
import { runtimeOf } from '../../app/runtime/runtime';
import { runDash } from '../../app/runtime/test-fixtures';
import { memoryStore } from '../../app/store/persist';
import { WIDGET_DATA, WIDGET_RUNNERS } from '../index';
import { MUSIC_IDLE, TRACK_LEN, musicPos, musicView, toStart, togglePlay } from './music';
import { musicOf, musicRestart, musicToggle } from './status';

const T0 = new Date(2026, 10, 19, 10, 24, 36).getTime();
beforeEach(() => { vi.useFakeTimers({ now: T0 }); });
afterEach(() => { vi.useRealTimers(); });

describe('ミュージックの計算（音を出さない見本）', () => {
  it('starts stopped at 1:12 of 3:34', () => {
    expect(musicView(MUSIC_IDLE, T0)).toEqual({ pct: String(72 / 214 * 100) + '%', cur: '01:12', dur: '03:34', d: 'M8 5.5v13l11-6.5z' });
  });
  it('the position comes from the start time, wraps and keeps playing; pause keeps it', () => {
    const on = togglePlay(MUSIC_IDLE, T0);
    expect(on).toEqual({ on: true, pos: 72, at: T0 });
    expect(musicPos(on, T0 + 10_999)).toBe(82);
    expect(musicPos(on, T0 + (TRACK_LEN - 72) * 1000)).toBe(0);
    expect(musicView(on, T0).d).toBe('M8 5v14M16 5v14');
    const off = togglePlay(on, T0 + 30_000);
    expect(off).toMatchObject({ on: false, pos: 102 });
    expect(musicPos(off, T0 + 999_000)).toBe(102);
    expect(toStart(on, T0 + 5_000)).toEqual({ on: true, pos: 0, at: T0 + 5_000 });
    expect(musicPos({ on: false, pos: -3, at: 0 }, 0)).toBe(TRACK_LEN - 3);
  });
});

describe('ミュージックの再生（継続実行・保存しない）', () => {
  it('registry: continuous, redraw every second while shown, no Runner, no record', () => {
    expect(REGISTRY.music).toMatchObject({ run: 'continuous', refresh: { every: 1, visible: true }, perm: [], net: '' });
    expect(WIDGET_RUNNERS.music).toBeUndefined();
    expect(WIDGET_DATA.music).toBeUndefined();
  });
  it('keeps playing when unplaced, on another screen, in front view, hidden in public; listed as running', async () => {
    const r = runDash();
    const { d } = r;
    d.g.order = [...d.g.order.filter(x => x !== 'music'), 'music'];
    musicToggle(d, 'music');
    expect(runtimeOf(d).active()).toContain('music');
    d.g.off = { ...d.g.off, music: true };
    d.ui.big = 'music';
    d.go(2);
    d.g.gs.veil = true;
    d.setCfg('music', 'veil', true);
    await nextTick();
    vi.advanceTimersByTime(20_000);
    expect(musicOf(d, 'music').on).toBe(true);
    expect(musicPos(musicOf(d, 'music'), d.now())).toBe(92);
    musicRestart(d, 'music');
    expect(musicOf(d, 'music')).toMatchObject({ on: true, pos: 0 });
    musicToggle(d, 'music');
    expect(runtimeOf(d).active()).not.toContain('music');
    r.stop();
  });
  it('実行中の表示（U5）: 「ミュージック」 while playing; its 止める pauses', () => {
    const r = runDash();
    const { d } = r;
    d.g.order = [...d.g.order.filter(x => x !== 'music'), 'music'];
    musicToggle(d, 'music');
    const a = runtimeOf(d).activities().find(x => x.id === 'music');
    expect(a?.label).toBe('ミュージック');
    a?.stop();
    expect(musicOf(d, 'music').on).toBe(false);
    expect(runtimeOf(d).activities()).toEqual([]);
    r.stop();
  });
  it('nothing is saved; a reload starts stopped at 1:12', async () => {
    const store = memoryStore();
    const r = runDash(store);
    musicToggle(r.d, 'music');
    vi.advanceTimersByTime(5_000);
    await nextTick();
    const all = store.keys().map(k => store.get(k) ?? '').join();
    expect(all).not.toContain('"pos"');
    expect(all).not.toContain('playing');
    r.stop();
    expect(musicOf(runDash(store).d, 'music')).toEqual(MUSIC_IDLE);
  });
  it('the placement leaving the order (reading a file, undo) stops it once; the runtime stopping too', async () => {
    const r = runDash();
    const { d } = r;
    if (!d.g.order.includes('music')) d.g.order = [...d.g.order, 'music'];
    musicToggle(d, 'music');
    expect(runtimeOf(d).disposable()).toContain('music');
    d.g.order = d.g.order.filter(x => x !== 'music');
    await nextTick();
    expect(musicOf(d, 'music').on).toBe(false);
    expect(runtimeOf(d).disposable()).not.toContain('music');
    d.g.order = [...d.g.order, 'music'];
    musicToggle(d, 'music');
    r.stop();
    expect(musicOf(d, 'music').on).toBe(false);
  });
});
