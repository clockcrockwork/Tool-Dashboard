/**
 * テスト用の Open-Meteo の応答（P4b）. 単体テストと e2e が同じものを使う（e2e は `page.route` でこれを返す。本物の取得先へは出ない）.
 * 2026-11-19 0時（日本時間）から8日分。気温はその場所の時と同じ数（13時なら13°）、13時はくもり・19時は雨・ほかは晴れ、
 * 13〜15時の1時間ごとに 1.2mm（傘は「12時ごろに降り始め・15時ごろに止む」）、湿度は 58%。
 */
export const FX_OFF = 9 * 3600;
/** 2026-11-19 0:00 JST (Unix seconds). */
export const FX_START = Date.UTC(2026, 10, 18, 15) / 1000;
/** 2026-11-19 10:24:36 JST (ms): the time the tests use. */
export const FX_NOW = Date.UTC(2026, 10, 19, 1, 24, 36);

export function openMeteoFixture(opts: Readonly<{ hum?: number | null; shift?: number }> = {}): unknown {
  const n = 8 * 24;
  const time = Array.from({ length: n }, (_, i) => FX_START + i * 3600);
  const hr = (i: number): number => i % 24;
  return {
    latitude: 35.7, longitude: 139.7, utc_offset_seconds: FX_OFF, timezone: 'Asia/Tokyo',
    hourly: {
      time,
      temperature_2m: time.map((_, i) => hr(i) + (opts.shift ?? 0)),
      relative_humidity_2m: time.map(() => (opts.hum === undefined ? 58 : opts.hum)),
      weather_code: time.map((_, i) => (hr(i) === 13 ? 3 : hr(i) === 19 ? 61 : 0)),
      is_day: time.map((_, i) => (hr(i) >= 6 && hr(i) < 18 ? 1 : 0)),
      precipitation: time.map((_, i) => (hr(i) >= 13 && hr(i) <= 15 ? 1.2 : 0)),
    },
    daily: {
      time: Array.from({ length: 8 }, (_, i) => FX_START + i * 86400),
      weather_code: [3, 61, 0, 0, 3, 61, 0, 0],
      temperature_2m_max: Array.from({ length: 8 }, (_, i) => 20 + i),
      temperature_2m_min: Array.from({ length: 8 }, (_, i) => 10 + i),
    },
  };
}
