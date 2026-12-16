/**
 * 天気・傘の取り先（P4b）: 見本は外へ出ない・Open-Meteo は表示中だけ取る・前回の内容とオフライン・場所の変更・失敗.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { memoryForecastCache, setForecastCache, type ForecastAdapter } from './adapter';
import { parseForecast, type Forecast } from './forecast';
import { cacheName, FD_OPEN_METEO, FORECAST_REFRESH_MS, forecastSource, useForecast, whereOf, whyText, type ForecastFeed } from './feed';
import { setWeatherState } from './status';
import { setSunGeo, sunRuntime } from '../sun/status';
import { resetPermBrowser } from '../../app/runtime/permission';
import { fakePerms } from '../../app/runtime/test-fixtures';
import { FX_NOW, openMeteoFixture } from './forecast-fixture';

const FETCH = 500;
const fx = (shift = 0): Forecast => {
  const f = parseForecast(openMeteoFixture({ shift }), 0);
  if (!f) throw new Error('fixture');
  return f;
};

function make(): Dashboard {
  const d = new Dashboard({ store: memoryStore(), dataDefs: {}, now: () => Date.now(), setTimeout: () => 0 });
  d.ui.tour = -1;
  d.g.groups = [{ id: 'g0', n: 'ボード 1' }, { id: 'g1', n: 'ボード 2' }];
  d.g.off = { ...d.g.off, weather: false, rain: false };
  d.g.place = { ...d.g.place, weather: 'g0', rain: 'g0' };
  return d;
}
type Fake = ForecastAdapter & { calls: string[]; fail: boolean; shift: number };
function fake(): Fake {
  const a: Fake = {
    calls: [], fail: false, shift: 0,
    fetch: (url, signal) => new Promise<Forecast>((resolve, reject) => {
      a.calls.push(url);
      const t = setTimeout(() => { if (a.fail) reject(new Error('down')); else resolve(fx(a.shift)); }, FETCH);
      signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
    }),
  };
  return a;
}
function mount(d: Dashboard, id: string, a: ForecastAdapter): { f: ForecastFeed; stop: () => void } {
  const s = effectScope();
  const f = s.run(() => useForecast(d, id, a)) as ForecastFeed;
  return { f, stop: () => { s.stop(); } };
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(FX_NOW); setForecastCache(memoryForecastCache()); });
afterEach(() => { vi.useRealTimers(); resetPermBrowser(); });

describe('見本（既定）', () => {
  it('何も取りに行かない（外へ送らない）', async () => {
    const d = make();
    const a = fake();
    const { f } = mount(d, 'weather', a);
    await vi.advanceTimersByTimeAsync(FETCH * 4);
    expect(a.calls).toEqual([]);
    expect([f.live.value, f.forecast.value]).toEqual([false, null]);
  });
});

describe('Open-Meteo', () => {
  it('表示されたら取りに行き、届くまで読み込み中。届いた予報は端末に残す', async () => {
    const cache = memoryForecastCache();
    setForecastCache(cache);
    const d = make();
    d.setCfg('weather', 'fd', FD_OPEN_METEO);
    const a = fake();
    const { f } = mount(d, 'weather', a);
    expect(a.calls).toHaveLength(1);
    expect(a.calls[0]).toContain('latitude=35.69');
    expect(f.state.value).toBe('load');
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(f.state.value).toBe('ok');
    expect(f.forecast.value?.at).toBe(FX_NOW + FETCH);
    expect(cache.get('東京')?.at).toBe(FX_NOW + FETCH);
  });

  it('表示していない画面では取らない。表示されたら取る', async () => {
    const d = make();
    d.g.place = { ...d.g.place, weather: 'g1' };
    d.setCfg('weather', 'fd', FD_OPEN_METEO);
    const a = fake();
    mount(d, 'weather', a);
    await vi.advanceTimersByTimeAsync(FETCH * 2);
    expect(a.calls).toHaveLength(0);
    d.go(1, false);
    expect(a.calls).toHaveLength(1);
  });

  it('前回の内容は「更新中」で出して取り直し、30分たつまでは取り直さない', async () => {
    const cache = memoryForecastCache();
    cache.set('東京', { ...fx(), at: FX_NOW - 60 * 60_000 });
    setForecastCache(cache);
    const d = make();
    d.setCfg('weather', 'fd', FD_OPEN_METEO);
    const a = fake();
    const { f } = mount(d, 'weather', a);
    expect(f.state.value).toBe('stale');
    expect(f.forecast.value?.at).toBe(FX_NOW - 60 * 60_000);
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(f.state.value).toBe('ok');
    await vi.advanceTimersByTimeAsync(FORECAST_REFRESH_MS - FETCH * 2);
    expect(a.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(FETCH * 2);
    expect(a.calls).toHaveLength(2);
  });

  it('オフライン: 前回の内容があればそのまま（共通の枠が点を塗る）、無ければ失敗。取りに行かない', async () => {
    const d = make();
    d.ui.online = false;
    d.setCfg('weather', 'fd', FD_OPEN_METEO);
    const a = fake();
    const { f } = mount(d, 'weather', a);
    expect(f.state.value).toBe('err');
    expect(a.calls).toHaveLength(0);
    d.ui.online = true;
    expect(a.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(FETCH);
    d.ui.online = false;
    expect(f.state.value).toBe('ok');
    expect(f.forecast.value).not.toBeNull();
  });

  it('取れなかったら失敗（最終更新はその前に取った時刻）。「もう一度」で取り直す', async () => {
    const d = make();
    d.setCfg('weather', 'fd', FD_OPEN_METEO);
    const a = fake();
    const { f } = mount(d, 'weather', a);
    await vi.advanceTimersByTimeAsync(FETCH);
    a.fail = true;
    await vi.advanceTimersByTimeAsync(FORECAST_REFRESH_MS + FETCH);
    expect(f.state.value).toBe('err');
    expect(f.last.value).toBe(FX_NOW + FETCH);
    a.fail = false;
    f.retry();
    expect(f.state.value).toBe('load');
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(f.state.value).toBe('ok');
  });

  it('場所を変えると、前の場所の予報は出さずに取り直す', async () => {
    const d = make();
    d.setCfg('weather', 'fd', FD_OPEN_METEO);
    const a = fake();
    const { f } = mount(d, 'weather', a);
    await vi.advanceTimersByTimeAsync(FETCH);
    d.setCfg('weather', 'loc', '札幌');
    expect(f.forecast.value).toBeNull();
    expect(f.state.value).toBe('load');
    expect(a.calls[1]).toContain('latitude=43.06');
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(f.state.value).toBe('ok');
  });

  it('現在地: 位置が分かるまでは東京。分かったら丸めた位置で取る（位置は残す予報に入らない）', () => {
    const d = make();
    d.setCfg('weather', 'fd', FD_OPEN_METEO);
    d.setCfg('weather', 'loc', '現在地');
    expect(whereOf(d, 'weather').name).toBe('東京');
    setSunGeo(d, { lat: 34.98765, lng: 135.75891 });
    expect(whereOf(d, 'weather')).toEqual({ name: '現在地', lat: 34.99, lng: 135.76 });
  });

  it('取得先の URL が使えないあいだは取らずに失敗', async () => {
    const d = make();
    d.setCfg('weather', 'fd', FD_OPEN_METEO);
    d.setCfg('weather', 'api', 'javascript:alert(1)');
    const a = fake();
    const { f } = mount(d, 'weather', a);
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(a.calls).toHaveLength(0);
    expect(f.state.value).toBe('err');
  });

  it('部品が外れたら取得を止め、あとで届いた応答は使わない', async () => {
    const d = make();
    d.setCfg('rain', 'fd', FD_OPEN_METEO);
    const a = fake();
    const { stop } = mount(d, 'rain', a);
    stop();
    await vi.advanceTimersByTimeAsync(FETCH * 2);
    expect(forecastSource.place(d, 'rain', '').val).toBeNull();
  });

  it('失敗のあと、自動の取り直しが成功したら失敗の覆いを外す。失敗しても次の間隔でまた取る（review 2026-12-16 #45）', async () => {
    const d = make();
    d.setCfg('weather', 'fd', FD_OPEN_METEO);
    const a = fake();
    a.fail = true;
    const { f } = mount(d, 'weather', a);
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(f.state.value).toBe('err');
    // 失敗しても止まったままにしない: 次の間隔で取り直す（失敗からは「更新中」を経る）.
    a.fail = false;
    await vi.advanceTimersByTimeAsync(FORECAST_REFRESH_MS);
    expect(a.calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(f.state.value).toBe('ok');
    expect(f.forecast.value).not.toBeNull();
    // オフライン → オンラインで取り直したときも同じ.
    a.fail = true;
    await vi.advanceTimersByTimeAsync(FORECAST_REFRESH_MS + FETCH);
    expect(f.state.value).toBe('err');
    a.fail = false;
    d.ui.online = false;
    d.ui.online = true;
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(f.state.value).toBe('ok');
  });

  it('表示テストで決めた失敗は、取得が成功しても残す', async () => {
    const d = make();
    d.setCfg('weather', 'fd', FD_OPEN_METEO);
    const a = fake();
    const { f } = mount(d, 'weather', a);
    await vi.advanceTimersByTimeAsync(FETCH);
    setWeatherState(d, 'err');
    await vi.advanceTimersByTimeAsync(FORECAST_REFRESH_MS + FETCH);
    expect(a.calls).toHaveLength(2);
    expect(f.state.value).toBe('err');
  });

  it('取れない理由: オフラインで予報が無い・取得先の URL が使えない（「もう一度」は出さない）', () => {
    const d = make();
    d.setCfg('weather', 'fd', FD_OPEN_METEO);
    d.ui.online = false;
    const { f } = mount(d, 'weather', fake());
    expect(f.why.value).toBe('offline');
    expect(whyText('offline')[1]).toBe('');
    d.setCfg('weather', 'api', 'http://plain.example/x');
    expect(f.why.value).toBe('url');
    expect(whyText('url')[1]).toBe('設定を開く');
  });

  it('現在地を問い合わせている間は取らない（先に東京で取らない）', () => {
    fakePerms();
    const d = make();
    d.setCfg('weather', 'fd', FD_OPEN_METEO);
    d.setCfg('weather', 'loc', '現在地');
    let done: (ok: boolean) => void = () => undefined;
    sunRuntime(d).busy = new Promise<boolean>((res) => { done = res; });
    const a = fake();
    const { f } = mount(d, 'weather', a);
    expect(a.calls).toHaveLength(0);
    expect(f.state.value).toBe('load');
    setSunGeo(d, { lat: 34.98765, lng: 135.75891 });
    sunRuntime(d).busy = null;
    done(true);
    expect(a.calls).toHaveLength(1);
    expect(a.calls[0]).toContain('latitude=34.99');
  });

  it('現在地の位置を取れなかったときは東京で取る', () => {
    fakePerms({ geo: 'granted' });
    const d = make();
    d.setCfg('weather', 'fd', FD_OPEN_METEO);
    d.setCfg('weather', 'loc', '現在地');
    const a = fake();
    mount(d, 'weather', a);
    expect(a.calls).toHaveLength(0);
    sunRuntime(d).miss = true;
    expect(a.calls).toHaveLength(1);
    expect(a.calls[0]).toContain('latitude=35.69');
  });

  it('取得先が既定でなければ、残す予報も分ける（同じ都市でも）', async () => {
    const cache = memoryForecastCache();
    setForecastCache(cache);
    const d = make();
    d.setCfg('weather', 'fd', FD_OPEN_METEO);
    d.setCfg('weather', 'api', 'https://wx.example/v1/forecast');
    const a = fake();
    mount(d, 'weather', a);
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(cache.get('東京')).toBeNull();
    expect(cache.get(cacheName('東京', 'https://wx.example/v1/forecast'))).not.toBeNull();
  });

  it('表示テストの状態は Open-Meteo の天気・傘にも当たる', () => {
    const d = make();
    d.setCfg('weather', 'fd', FD_OPEN_METEO);
    const { f } = mount(d, 'weather', fake());
    setWeatherState(d, 'empty');
    expect(f.state.value).toBe('empty');
  });
});
