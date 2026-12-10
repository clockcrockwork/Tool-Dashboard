import { describe, expect, it } from 'vitest';
import { effectScope, nextTick, watch } from 'vue';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { runtimeOf } from '../../app/runtime/runtime';
import { BY_DAY, BY_HOUR, BY_MINUTE, useShownBy } from './time';

const T0 = new Date(2026, 10, 19, 10, 24, 10).getTime();
function make(): Dashboard {
  const d = new Dashboard({ store: memoryStore(), dataDefs: {}, now: () => T0, setTimeout: () => 0 });
  d.ui.tour = -1;
  d.ui.t = T0;
  d.g.groups = [{ id: 'g0', n: 'ボード 1' }, { id: 'g1', n: 'ボード 2' }];
  d.g.off = { ...d.g.off, weather: false, rain: false };
  d.g.place = { ...d.g.place, weather: 'g0', rain: 'g1' };
  return d;
}

describe('useShownBy (#30: 区切りが変わったときだけ変わる表示中の時刻)', () => {
  it('changes only when the minute changes; readers are not triggered by the seconds between', async () => {
    const d = make();
    const scope = effectScope();
    let fired = 0;
    const t = scope.run(() => {
      const r = useShownBy(d, 'weather', BY_MINUTE);
      watch(r, () => { fired++; });
      return r;
    });
    expect(t?.value).toBe(T0);
    for (let s = 1; s <= 49; s++) { d.ui.t = T0 + s * 1000; await nextTick(); }
    expect([fired, t?.value]).toEqual([0, T0]);
    d.ui.t = T0 + 50_000; // 10:25:00
    await nextTick();
    expect([fired, t?.value]).toEqual([1, T0 + 50_000]);
    scope.stop();
  });

  it('a placement on another screen or a tab behind keeps its value; it catches up when drawn again', async () => {
    const d = make();
    const scope = effectScope();
    const t = scope.run(() => useShownBy(d, 'rain', BY_MINUTE));
    d.ui.t = T0 + 3_600_000;
    await nextTick();
    expect(t?.value).toBe(T0);
    d.go(d.layout.value.pos.rain?.page ?? 1);
    expect(t?.value).toBe(T0 + 3_600_000);
    runtimeOf(d).page.shown = false;
    d.ui.t = T0 + 7_200_000;
    expect(t?.value).toBe(T0 + 3_600_000);
    runtimeOf(d).page.shown = true;
    expect(t?.value).toBe(T0 + 7_200_000);
    scope.stop();
  });

  it('the hour and the day follow local time', () => {
    const at = (h: number, m: number): number => new Date(2026, 10, 19, h, m).getTime();
    expect(BY_HOUR(at(10, 0))).toBe(BY_HOUR(at(10, 59)));
    expect(BY_HOUR(at(10, 59))).not.toBe(BY_HOUR(at(11, 0)));
    expect(BY_DAY(at(0, 0))).toBe(BY_DAY(at(23, 59)));
    expect(BY_DAY(at(23, 59))).not.toBe(BY_DAY(new Date(2026, 10, 20).getTime()));
  });
});
