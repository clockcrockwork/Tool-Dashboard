/**
 * 予報（P4b、docs/lgd/p4.md「P4b 天気・傘」）: Open-Meteo の応答の読み取りと、天気・傘の表示の計算. 純粋な関数だけ。
 * 取得は `adapter.ts`、取り先の選び方と状態は `feed.ts`。
 *
 * - 応答は外から来るので、形を確かめてから使う（`parseForecast`。数でない・長すぎる・欠けた値は使わない）。読めなければ null。
 * - 時刻は Unix 秒（`timeformat=unixtime`）。その場所の時差（`utc_offset_seconds`）で、その場所の「今日」「何時」を決める
 *   （候補の都市は日本時間。現在地はその場所の時刻帯。仕様書 11章と同じ考え方）。
 * - 保存する形（`Forecast`）に緯度・経度は入れない（現在地を残さない、実装ガイド 6章）。
 * - 値を作り足さない: 欠けた時刻の枠は出さない（見本で埋めない、data-feeds.md 1章）。
 */
import { z } from 'zod';
import { deg, WX_ICON, type WeatherView, type WxCol, type WxDay, type WxIcon, type Tiers } from './weather';

/** 1時間: 時刻（Unix 秒、その時間の始まり）・気温（°C）・湿度（%）・天気のコード（WMO）・昼か・その時間の降水量（mm）. */
export type FcHour = Readonly<{ t: number; temp: number; hum: number | null; code: number; day: boolean; rain: number | null }>;
/** 1日: その日の始まり（Unix 秒）・天気のコード・最高・最低（°C）. */
export type FcDay = Readonly<{ t: number; code: number; hi: number; lo: number }>;
/** 保存する予報: 取得した時刻（ms）・その場所の時差（秒）・1時間ごと・1日ごと. */
export type Forecast = Readonly<{ at: number; off: number; hours: readonly FcHour[]; days: readonly FcDay[] }>;

/** 取得する範囲: 今日から8日（週間の7日と、夜遅くの3時間ごと・12時間の降水に足りる長さ）. */
export const FC_DAYS = 8;
const MAX_HOURS = FC_DAYS * 24 + 48;
const MAX_DAYS = FC_DAYS + 2;

/** 既定の取得先（設定「取得先の URL」で変えられる。自分で立てた Open-Meteo など）. */
export const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';
/** 出典（CC BY 4.0。設定シートとウィジェットの説明に出す）. */
export const OPEN_METEO_CREDIT = '天気のデータ: Open-Meteo.com（CC BY 4.0）';

/** Hosts that may be reached over plain http (a 取得先 run on this computer). */
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
/**
 * 取得先の URL として使えるか: https で、ホストがあり、利用者名・パスワードを含まないもの。http はこの端末で立てた取得先
 * （localhost）だけ（review 2026-12-16 #45: 位置を平文で送らない）.
 */
export function apiUrlOk(raw: string): boolean {
  try {
    const u = new URL(raw);
    const scheme = u.protocol === 'https:' || (u.protocol === 'http:' && LOCAL_HOSTS.includes(u.hostname));
    return scheme && !!u.hostname && !u.username && !u.password;
  } catch {
    return false;
  }
}

/** 1回の取得の URL（緯度・経度は小数2桁まで。都市の座標もそう丸めてから送る）. */
export function forecastUrl(api: string, lat: number, lng: number): string {
  const u = new URL(api);
  const q = u.searchParams;
  q.set('latitude', lat.toFixed(2));
  q.set('longitude', lng.toFixed(2));
  q.set('hourly', 'temperature_2m,relative_humidity_2m,weather_code,is_day,precipitation');
  q.set('daily', 'weather_code,temperature_2m_max,temperature_2m_min');
  q.set('timezone', 'auto');
  q.set('timeformat', 'unixtime');
  q.set('forecast_days', String(FC_DAYS));
  return u.toString();
}

/**
 * Values outside what the weather can be refuse the answer (review 2026-12-16 #45: a broken or fake 取得先 returning 1e300
 * must not be drawn): °C, %, mm per hour, WMO weather codes.
 */
const temp = z.number().min(-100).max(70);
const pct = z.number().min(0).max(100);
const mm = z.number().min(0).max(1000);
const wmo = z.number().int().min(0).max(99);
const col = <T extends z.ZodType>(t: T, max: number) => z.array(t.nullable()).max(max);
const RESPONSE = z.object({
  utc_offset_seconds: z.number().int().min(-14 * 3600).max(14 * 3600),
  hourly: z.object({
    time: z.array(z.number().int()).max(MAX_HOURS),
    temperature_2m: col(temp, MAX_HOURS),
    relative_humidity_2m: col(pct, MAX_HOURS).optional(),
    weather_code: col(wmo, MAX_HOURS),
    is_day: col(z.number().int(), MAX_HOURS).optional(),
    precipitation: col(mm, MAX_HOURS).optional(),
  }),
  daily: z.object({
    time: z.array(z.number().int()).max(MAX_DAYS),
    weather_code: col(wmo, MAX_DAYS),
    temperature_2m_max: col(temp, MAX_DAYS),
    temperature_2m_min: col(temp, MAX_DAYS),
  }),
});

/** Reads an Open-Meteo answer (`at`: when it arrived). Null when it is not one. Hours or days with missing values are left out. */
export function parseForecast(raw: unknown, at: number): Forecast | null {
  const r = RESPONSE.safeParse(raw);
  if (!r.success) return null;
  const { hourly: h, daily: dl, utc_offset_seconds: off } = r.data;
  const hours: FcHour[] = [];
  h.time.forEach((t, i) => {
    const temp = h.temperature_2m[i];
    const code = h.weather_code[i];
    if (temp === null || temp === undefined || code === null || code === undefined) return;
    const hum = h.relative_humidity_2m?.[i] ?? null;
    const rain = h.precipitation?.[i] ?? null;
    hours.push({ t, temp, hum: hum === null ? null : Math.min(100, Math.max(0, hum)), code, day: (h.is_day?.[i] ?? 1) !== 0, rain: rain === null ? null : Math.max(0, rain) });
  });
  const days: FcDay[] = [];
  dl.time.forEach((t, i) => {
    const code = dl.weather_code[i];
    const hi = dl.temperature_2m_max[i];
    const lo = dl.temperature_2m_min[i];
    if (code === null || code === undefined || hi === null || hi === undefined || lo === null || lo === undefined) return;
    days.push({ t, code, hi, lo });
  });
  if (!hours.length && !days.length) return null;
  return { at, off, hours, days };
}

/** A saved forecast read back (the same checks: it was written by this app, but the storage is outside the app). */
export function readSavedForecast(raw: unknown): Forecast | null {
  const H = z.object({ t: z.number().int(), temp, hum: pct.nullable(), code: wmo, day: z.boolean(), rain: mm.nullable() });
  const D = z.object({ t: z.number().int(), code: wmo, hi: temp, lo: temp });
  const F = z.object({ at: z.number().finite(), off: z.number().int(), hours: z.array(H).max(MAX_HOURS), days: z.array(D).max(MAX_DAYS) });
  const r = F.safeParse(raw);
  return r.success ? r.data : null;
}

/**
 * 天気のコード（WMO）の名前とアイコン. アイコンはプロトタイプの4つ（晴れ・くもり・雨・晴れ（夜））に雪を足した5つ。
 * 霧・雷は近いアイコンに名前で分ける（読み上げと title は名前）.
 */
export function wxOf(code: number, day: boolean): readonly [label: string, icon: WxIcon] {
  if (code <= 1) return day ? ['晴れ', 'sun'] : ['晴れ（夜）', 'moon'];
  if (code <= 3) return ['くもり', 'cloud'];
  if (code === 45 || code === 48) return ['霧', 'cloud'];
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return ['雪', 'snow'];
  if (code >= 95) return ['雷雨', 'rain'];
  if (code >= 51) return ['雨', 'rain'];
  return ['くもり', 'cloud'];
}

const HOUR = 3600;
/** The place's wall clock of a Unix second (read with the getUTC* methods). */
const wall = (t: number, off: number): Date => new Date((t + off) * 1000);
/** The start of the place's day that holds `t` (Unix seconds). */
const dayStart = (t: number, off: number): number => Math.floor((t + off) / 86400) * 86400 - off;

/** 朝・昼・夜の時刻（その場所の何時か）. プロトタイプの見本の3つを、その日の決まった時刻の予報にする. */
export const PARTS: readonly (readonly [label: string, hour: number])[] = [['朝', 8], ['昼', 13], ['夜', 19]];

const DOWS = ['日', '月', '火', '水', '木', '金', '土'] as const;

/** The hour of the forecast that holds `t` (Unix seconds), if any. */
function hourAt(f: Forecast, t: number): FcHour | undefined {
  return f.hours.find(h => h.t <= t && t < h.t + HOUR);
}

/**
 * 天気の表示（段階表示は `weatherView` と同じ: 基本・3時間ごと・週間）. 取得した予報から作る。`now` は ms.
 * 欠けた枠は出さない。湿度が無ければ `—`.
 */
export function forecastView(f: Forecast, now: number, unitF: boolean, tiers: Tiers): WeatherView {
  const sec = Math.floor(now / 1000);
  const today = dayStart(sec, f.off);
  const ic = (code: number, day: boolean): readonly [string, string] => {
    const [label, k] = wxOf(code, day);
    return [label, WX_ICON[k][1]];
  };
  const parts: WxCol[] = [];
  for (const [l, hr] of PARTS) {
    const h = hourAt(f, today + hr * HOUR);
    if (!h) continue;
    const [a, d] = ic(h.code, h.day);
    parts.push({ l, a, d, t: deg(Math.round(h.temp), unitF) });
  }
  const cur = hourAt(f, sec);
  const hum = cur?.hum === null || cur?.hum === undefined ? '—' : String(Math.round(cur.hum)) + '%';
  const hours: WxCol[] = [];
  if (tiers.hours) {
    const hr = wall(sec, f.off).getUTCHours();
    const h3 = Math.ceil((hr + 1) / 3) * 3;
    for (let i = 0; i < 8; i++) {
      const h = hourAt(f, today + (h3 + i * 3) * HOUR);
      if (!h) continue;
      const [a, d] = ic(h.code, h.day);
      hours.push({ l: String((h3 + i * 3) % 24), a, d, t: deg(Math.round(h.temp), unitF) });
    }
  }
  const week: WxDay[] = [];
  if (tiers.week) {
    for (const x of f.days) {
      if (x.t + 86400 <= today + HOUR || week.length >= 7) continue;
      const [a, d] = ic(x.code, true);
      const first = week.length === 0 && dayStart(x.t + HOUR, f.off) === today;
      week.push({ l: first ? '今日' : DOWS[wall(x.t + HOUR, f.off).getUTCDay()] ?? '', a, d, hi: deg(Math.round(x.hi), unitF), lo: deg(Math.round(x.lo), unitF) });
    }
  }
  return {
    parts, hum,
    hoursWait: false, hoursOn: tiers.hours && hours.length > 0, hours,
    weekWait: false, weekOn: tiers.week && week.length > 0, week,
  };
}

/**
 * 傘の12本: いまの時間から12時間の、1時間ごとの降水量（mm）. Open-Meteo の降水量はその時刻までの1時間の量なので、
 * 「h時からの1時間」は h+1 時の値。欠けた時間で止める（作り足さない）。`hr` はその場所のいまの時（`rainView` の時刻の文）.
 */
export function forecastRain(f: Forecast, now: number): { rain: number[]; hr: number } {
  const sec = Math.floor(now / 1000);
  const start = Math.floor((sec + f.off) / HOUR) * HOUR - f.off;
  const rain: number[] = [];
  for (let i = 0; i < 12; i++) {
    const v = hourAt(f, start + (i + 1) * HOUR)?.rain;
    if (v === null || v === undefined) break;
    rain.push(v);
  }
  return { rain, hr: wall(sec, f.off).getUTCHours() };
}
