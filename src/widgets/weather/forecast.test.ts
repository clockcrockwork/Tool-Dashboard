import { describe, expect, it } from 'vitest';
import { apiUrlOk, forecastRain, forecastUrl, forecastView, OPEN_METEO_URL, parseForecast, readSavedForecast, wxOf } from './forecast';
import { FORECAST_KEY_NAME, storageForecastCache } from './adapter';
import { rainView } from '../rain/rain';
import { FX_NOW, FX_OFF, openMeteoFixture } from './forecast-fixture';

const ALL = { hours: true, week: true };
const fc = () => {
  const f = parseForecast(openMeteoFixture(), 1);
  if (!f) throw new Error('fixture');
  return f;
};

describe('Open-Meteo の応答を読む（P4b）', () => {
  it('形を確かめて、1時間ごと・1日ごとにする。緯度・経度は残さない', () => {
    const f = fc();
    expect(f.off).toBe(FX_OFF);
    expect(f.hours).toHaveLength(192);
    expect(f.days).toHaveLength(8);
    expect(Object.keys(f)).toEqual(['at', 'off', 'hours', 'days']);
  });
  it('形が違う・数でない・長すぎる応答は読まない', () => {
    expect(parseForecast(null, 0)).toBeNull();
    expect(parseForecast({ error: true, reason: 'x' }, 0)).toBeNull();
    const raw = openMeteoFixture() as { hourly: { temperature_2m: unknown[] } };
    raw.hourly.temperature_2m[0] = 'hot';
    expect(parseForecast(raw, 0)).toBeNull();
    const long = openMeteoFixture() as { daily: { time: number[] } };
    long.daily.time = Array.from({ length: 50 }, (_, i) => i);
    expect(parseForecast(long, 0)).toBeNull();
  });
  it('ありえない値（1e300 度・湿度 150%・負の降水量・天気コード 500）の応答は読まない（review 2026-12-16 #45）', () => {
    const set = (f: (r: { hourly: Record<string, unknown[]>; daily: Record<string, unknown[]> }) => void): unknown => {
      const r = openMeteoFixture() as { hourly: Record<string, unknown[]>; daily: Record<string, unknown[]> };
      f(r);
      return r;
    };
    expect(parseForecast(set((r) => { r.hourly.temperature_2m![0] = 1e300; }), 0)).toBeNull();
    expect(parseForecast(set((r) => { r.hourly.relative_humidity_2m![0] = 150; }), 0)).toBeNull();
    expect(parseForecast(set((r) => { r.hourly.precipitation![0] = -1; }), 0)).toBeNull();
    expect(parseForecast(set((r) => { r.daily.weather_code![0] = 500; }), 0)).toBeNull();
    expect(parseForecast(set((r) => { r.daily.temperature_2m_max![0] = -120; }), 0)).toBeNull();
  });
  it('欠けた値（null）の時間は使わない（作り足さない）', () => {
    const raw = openMeteoFixture() as { hourly: { temperature_2m: (number | null)[] } };
    raw.hourly.temperature_2m[8] = null;
    const f = parseForecast(raw, 0);
    expect(f?.hours).toHaveLength(191);
    expect(f && forecastView(f, FX_NOW, false, ALL).parts.map(p => p.l)).toEqual(['昼', '夜']);
  });
  it('残した予報を読み戻すときも同じように確かめる', () => {
    expect(readSavedForecast(fc())).toEqual(fc());
    expect(readSavedForecast({ at: 1, off: 0, hours: [{ t: 1 }], days: [] })).toBeNull();
  });
});

describe('天気の表示（P4b）', () => {
  it('朝（8時）・昼（13時）・夜（19時）と、いまの湿度', () => {
    const v = forecastView(fc(), FX_NOW, false, { hours: false, week: false });
    expect(v.parts.map(p => [p.l, p.a, p.t])).toEqual([['朝', '晴れ', '8°'], ['昼', 'くもり', '13°'], ['夜', '雨', '19°']]);
    expect(v.hum).toBe('58%');
    expect([v.hours, v.week, v.hoursOn, v.weekOn, v.hoursWait, v.weekWait]).toEqual([[], [], false, false, false, false]);
  });
  it('3時間ごとはプロトタイプと同じく次の3の倍数の時から8枠。夜は月', () => {
    const v = forecastView(fc(), FX_NOW, false, ALL);
    expect(v.hours.map(h => [h.l, h.t])).toEqual([['12', '12°'], ['15', '15°'], ['18', '18°'], ['21', '21°'], ['0', '0°'], ['3', '3°'], ['6', '6°'], ['9', '9°']]);
    expect(v.hours[4]?.a).toBe('晴れ（夜）');
  });
  it('週間は今日から7日（曜日はその場所の日付）', () => {
    const v = forecastView(fc(), FX_NOW, false, ALL);
    expect(v.week.map(x => [x.l, x.a, x.hi, x.lo])).toEqual([
      ['今日', 'くもり', '20°', '10°'], ['金', '雨', '21°', '11°'], ['土', '晴れ', '22°', '12°'], ['日', '晴れ', '23°', '13°'],
      ['月', 'くもり', '24°', '14°'], ['火', '雨', '25°', '15°'], ['水', '晴れ', '26°', '16°'],
    ]);
  });
  it('°F と、湿度が無いとき', () => {
    expect(forecastView(fc(), FX_NOW, true, ALL).parts[1]?.t).toBe('55°');
    const f = parseForecast(openMeteoFixture({ hum: null }), 0);
    expect(f && forecastView(f, FX_NOW, false, ALL).hum).toBe('—');
  });
  it('予報が古くて今日の分が無ければ、出す枠も無い（見本で埋めない）', () => {
    const v = forecastView(fc(), FX_NOW + 9 * 86400_000, false, ALL);
    expect([v.parts, v.hours, v.week, v.hum]).toEqual([[], [], [], '—']);
  });
  it('天気のコードの名前とアイコン', () => {
    expect(wxOf(0, true)).toEqual(['晴れ', 'sun']);
    expect(wxOf(1, false)).toEqual(['晴れ（夜）', 'moon']);
    expect(wxOf(45, true)).toEqual(['霧', 'cloud']);
    expect(wxOf(73, true)).toEqual(['雪', 'snow']);
    expect(wxOf(81, true)).toEqual(['雨', 'rain']);
    expect(wxOf(95, true)).toEqual(['雷雨', 'rain']);
  });
});

describe('傘（P4b）', () => {
  it('いまの時間から12時間の降水量（h時からの1時間は h+1 時の値）', () => {
    const r = forecastRain(fc(), FX_NOW);
    expect(r.hr).toBe(10);
    expect(r.rain).toEqual([0, 0, 1.2, 1.2, 1.2, 0, 0, 0, 0, 0, 0, 0]);
    expect(rainView(r.rain, r.hr).sub).toBe('約2時間後、12時ごろに降り始め・15時ごろに止む');
  });
  it('予報の終わりで止める（作り足さない）', () => {
    expect(forecastRain(fc(), FX_NOW + 7 * 86400_000 + 6 * 3600_000).rain).toHaveLength(7);
  });
});

describe('取得先の URL（P4b）', () => {
  it('緯度・経度は小数2桁で送る', () => {
    const u = new URL(forecastUrl(OPEN_METEO_URL, 35.6895, 139.6917));
    expect(u.origin + u.pathname).toBe(OPEN_METEO_URL);
    expect([u.searchParams.get('latitude'), u.searchParams.get('longitude'), u.searchParams.get('timezone'), u.searchParams.get('timeformat')]).toEqual(['35.69', '139.69', 'auto', 'unixtime']);
  });
  it('http・https で、ホストがあり、ユーザー名の無いものだけ', () => {
    expect(apiUrlOk(OPEN_METEO_URL)).toBe(true);
    expect(apiUrlOk('http://localhost:8080/v1/forecast')).toBe(true);
    expect(apiUrlOk('http://127.0.0.1:8080/v1/forecast')).toBe(true);
    // http は端末の中の取得先だけ（位置を平文で送らない、review 2026-12-16 #45）.
    for (const bad of ['', 'javascript:alert(1)', 'ftp://x/y', 'https://u:p@x.example/', 'open-meteo.com', 'http://plain.example/x']) expect(apiUrlOk(bad)).toBe(false);
  });
});

describe('最後の予報を端末に残す（P4b、利用者の決定 2026-12-16）', () => {
  const storage = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); }, m };
  };
  it('場所の名前ごとに残し、別のタブ（別の入れ物）からも読める', () => {
    const s = storage();
    storageForecastCache(s).set('東京', fc());
    expect(storageForecastCache(s).get('東京')).toEqual(fc());
    expect(storageForecastCache(s).get('大阪')).toBeNull();
    expect([...s.m.keys()]).toEqual([FORECAST_KEY_NAME]);
  });
  it('新しい6つだけ。壊れた中身は読まない', () => {
    const s = storage();
    const c = storageForecastCache(s);
    ['a', 'b', 'c', 'd', 'e', 'f', 'g'].forEach((n, i) => { c.set(n, { ...fc(), at: i + 1 }); });
    expect(Object.keys(JSON.parse(s.m.get(FORECAST_KEY_NAME) ?? '{}') as object).sort()).toEqual(['b', 'c', 'd', 'e', 'f', 'g']);
    s.m.set(FORECAST_KEY_NAME, '{bad');
    expect(storageForecastCache(s).get('g')).toBeNull();
  });
  it('「初期状態に戻す」で全部消す（review 2026-12-16 #45）', () => {
    const s = storage();
    const c = storageForecastCache(s);
    c.set('現在地', fc());
    c.clear();
    expect(c.get('現在地')).toBeNull();
    expect(s.m.has(FORECAST_KEY_NAME)).toBe(false);
  });
});
