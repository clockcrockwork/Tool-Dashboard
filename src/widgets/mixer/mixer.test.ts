import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { REGISTRY } from '../../app/registry/registry';
import { runtimeOf } from '../../app/runtime/runtime';
import { runDash, toastTexts } from '../../app/runtime/test-fixtures';
import { Dashboard } from '../../app/store/store';
import { memoryStore, widgetKey } from '../../app/store/persist';
import { WIDGET_DATA, WIDGET_RUNNERS } from '../index';
import { clampLevel, faders, mixButton, mixGains } from './mixer';
import { initialMixer, mixerData, type MixLevels } from './data';
import { resetMixDevice, setMixDevice } from './device';
import { mixLevels, mixOf, mixToggle, setMixLevel } from './status';

const T0 = new Date(2026, 10, 19, 10, 24, 36).getTime();
const flush = async (): Promise<void> => { for (let i = 0; i < 4; i++) await Promise.resolve(); };

type Fake = { opened: number; closed: number; applied: { levels: MixLevels; on: boolean }[]; fail: 'open' | 'resume' | null };
function fakeMix(): Fake {
  const f: Fake = { opened: 0, closed: 0, applied: [], fail: null };
  setMixDevice({
    open: () => {
      if (f.fail === 'open') throw new Error('no audio');
      f.opened++;
      return {
        apply: (levels, on) => { f.applied.push({ levels, on }); },
        resume: () => (f.fail === 'resume' ? Promise.reject(new Error('blocked')) : Promise.resolve()),
        close: () => { f.closed++; },
      };
    },
  });
  return f;
}
const placed = (d: Dashboard): void => { if (!d.g.order.includes('mixer')) d.g.order = [...d.g.order, 'mixer']; };

beforeEach(() => { vi.useFakeTimers({ now: T0 }); });
afterEach(() => { vi.useRealTimers(); resetMixDevice(); });

describe('環境音ミキサーの計算と記録', () => {
  it('faders, gains (prototype scale) and the button', () => {
    expect(faders([60, 35, 0, 0]).map(x => [x.label, x.v, x.h])).toEqual([['雨の音量', 60, '60%'], ['波の音量', 35, '35%'], ['風の音量', 0, '0%'], ['ノイズの音量', 0, '0%']]);
    expect(mixGains([100, 50, 0, 100], true)).toEqual([0.22, 0.3, 0, 0.12]);
    expect(mixGains([100, 50, 0, 100], false)).toEqual([0, 0, 0, 0]);
    expect(mixButton(true)).toEqual({ cls: 'on', label: '環境音を停止', d: 'M8 5v14M16 5v14' });
    expect(mixButton(false).label).toBe('環境音を再生');
    expect([clampLevel('42'), clampLevel(140), clampLevel(-1), clampLevel('x'), clampLevel(3.6)]).toEqual([42, 100, 0, 0, 4]);
  });
  it('the record: levels 60・35・0・0; bad values go back to the defaults; unknown fields dropped', () => {
    expect(initialMixer()).toEqual({ levels: [60, 35, 0, 0] });
    expect(mixerData.sanitize({ levels: [10, 101, -1, 2.5], on: true }, 0)).toEqual({ levels: [10, 35, 0, 0] });
    expect(mixerData.sanitize({ levels: [1, 2, 3] }, 0)).toBeNull();
    expect(mixerData.sanitize({ levels: 'x' }, 0)).toBeNull();
    expect(mixerData.sanitize(null, 0)).toBeNull();
  });
  it('registry: continuous, one only, no Runner, no redraw', () => {
    expect(REGISTRY.mixer).toMatchObject({ run: 'continuous', multi: false, perm: [] });
    expect(REGISTRY.mixer?.refresh).toBeUndefined();
    expect(WIDGET_RUNNERS.mixer).toBeUndefined();
  });
});

describe('環境音の再生（継続実行）', () => {
  it('plays from 「環境音を再生」 only; a slider applies at once and is saved; stop fades to 0', async () => {
    const f = fakeMix();
    const store = memoryStore();
    const r = runDash(store);
    const { d } = r;
    placed(d);
    expect(f.opened).toBe(0);
    mixToggle(d, 'mixer');
    expect(f.opened).toBe(1);
    expect(mixOf(d, 'mixer').on).toBe(true);
    expect(f.applied.at(-1)).toEqual({ levels: [60, 35, 0, 0], on: true });
    setMixLevel(d, 'mixer', 2, '80');
    expect(f.applied.at(-1)).toEqual({ levels: [60, 35, 80, 0], on: true });
    mixToggle(d, 'mixer');
    expect(f.applied.at(-1)).toEqual({ levels: [60, 35, 80, 0], on: false });
    expect(mixOf(d, 'mixer').on).toBe(false);
    // Playing again uses the same audio.
    mixToggle(d, 'mixer');
    expect(f.opened).toBe(1);
    await nextTick();
    const sec = JSON.parse(store.get(widgetKey('mixer')) ?? '{}') as { data: unknown };
    expect(sec.data).toEqual({ levels: [60, 35, 80, 0] });
    expect(store.get(widgetKey('mixer'))).not.toContain('"on"');
    r.stop();
    expect(mixLevels(new Dashboard({ store, dataDefs: WIDGET_DATA }), 'mixer')).toEqual([60, 35, 80, 0]);
  });
  it('実行中の表示（U5）: 「環境音」 while playing; its 止める stops; a refused resume leaves nothing listed', async () => {
    const f = fakeMix();
    const r = runDash();
    const { d } = r;
    placed(d);
    mixToggle(d, 'mixer');
    const a = runtimeOf(d).activities().find(x => x.id === 'mixer');
    expect(a?.label).toBe('環境音');
    a?.stop();
    expect(mixOf(d, 'mixer').on).toBe(false);
    expect(f.applied.at(-1)?.on).toBe(false);
    expect(runtimeOf(d).activities()).toEqual([]);
    f.fail = 'resume';
    mixToggle(d, 'mixer');
    await flush();
    expect(mixOf(d, 'mixer').on).toBe(false);
    expect(runtimeOf(d).activities()).toEqual([]);
    r.stop();
  });
  it('keeps playing when unplaced, on another screen, in front view, closed from temporary use and hidden in public', async () => {
    const f = fakeMix();
    const r = runDash();
    const { d } = r;
    placed(d);
    mixToggle(d, 'mixer');
    d.g.off = { ...d.g.off, mixer: true };
    Object.assign(d.ui, { big: 'mixer', temp: 'mixer' });
    d.go(2);
    Object.assign(d.ui, { big: null, temp: null });
    d.g.gs.veil = true;
    d.setCfg('mixer', 'veil', true);
    await nextTick();
    vi.advanceTimersByTime(60_000);
    expect(mixOf(d, 'mixer').on).toBe(true);
    expect(f.closed).toBe(0);
    expect(runtimeOf(d).active()).toContain('mixer');
    r.stop();
  });
  it('the placement leaving the order closes the audio once; the runtime stopping closes it too', async () => {
    const f = fakeMix();
    const r = runDash();
    const { d } = r;
    placed(d);
    mixToggle(d, 'mixer');
    d.g.order = d.g.order.filter(x => x !== 'mixer');
    await nextTick();
    expect(f.closed).toBe(1);
    expect(mixOf(d, 'mixer').on).toBe(false);
    expect(runtimeOf(d).active()).not.toContain('mixer');
    d.g.order = [...d.g.order, 'mixer'];
    mixToggle(d, 'mixer');
    expect(f.opened).toBe(2);
    r.stop();
    expect(f.closed).toBe(2);
    r.stop();
    expect(f.closed).toBe(2);
  });
  it('cannot play here: says so and stays stopped (opening or the browser refusing to resume)', async () => {
    const f = fakeMix();
    const r = runDash();
    const { d } = r;
    placed(d);
    f.fail = 'open';
    mixToggle(d, 'mixer');
    expect(mixOf(d, 'mixer').on).toBe(false);
    expect(toastTexts(d)).toContain('この環境では音を再生できません');
    f.fail = 'resume';
    mixToggle(d, 'mixer');
    await flush();
    expect(mixOf(d, 'mixer').on).toBe(false);
    expect(f.applied.at(-1)?.on).toBe(false);
    r.stop();
  });
  it('another Dashboard has its own audio and state', () => {
    fakeMix();
    const a = runDash();
    const b = runDash();
    placed(a.d);
    mixToggle(a.d, 'mixer');
    expect(mixOf(b.d, 'mixer').on).toBe(false);
    a.stop();
    b.stop();
  });
});
