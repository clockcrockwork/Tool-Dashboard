import { parseForecast, readSavedForecast, type Forecast } from './forecast';

/**
 * 天気の取得の境界. 設定「データ」が見本のとき（既定）: 段のデータが一定時間後に「届いた」ことにするだけで、中身は
 * `sample.ts` の見本を出す（接続の点で見本であることを示す。実際に取得できたとは扱わない）。
 * 取得は `signal` で止められる。止めたあとに届いた応答は、呼んだ側（`status.ts`）でも捨てる。
 */
export type WxTier = 'base' | 'hours' | 'week';

export type WeatherAdapter = Readonly<{
  /** Resolves when the tier's data has arrived; rejects when aborted or failed. */
  fetchTier: (tier: WxTier, signal: AbortSignal) => Promise<void>;
}>;

/** 見本の取得: `ms` 後に届く（約1.1秒の下書き → 表示）. */
export function sampleAdapter(ms = 1100): WeatherAdapter {
  return {
    fetchTier: (_tier, signal) => new Promise<void>((resolve, reject) => {
      if (signal.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
      const t = setTimeout(resolve, ms);
      signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
    }),
  };
}

// ----- P4b: Open-Meteo（docs/lgd/p4.md「P4b 天気・傘」）

/**
 * 予報の取得の境界（天気・傘で共通。`feed.ts` の `forecastSource` が使う）. `url` は `forecastUrl` で作ったもの。
 * 応答の形を確かめ（`parseForecast`）、読めなければ失敗にする。止めたら（`signal`）失敗にする。
 */
export type ForecastAdapter = Readonly<{ fetch: (url: string, signal: AbortSignal) => Promise<Forecast> }>;

export const OPEN_METEO: ForecastAdapter = {
  fetch: async (url, signal) => {
    const res = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer', headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error('HTTP ' + String(res.status));
    // 届いた時刻は呼んだ側が入れる（`feed.ts`、d.now()）.
    const f = parseForecast(await res.json(), 0);
    if (!f) throw new Error('not a forecast');
    return f;
  },
};

let forecastAdapter: ForecastAdapter = OPEN_METEO;
export function currentForecastAdapter(): ForecastAdapter {
  return forecastAdapter;
}
/** Tests and stories: replace the network side. */
export function setForecastAdapter(a: ForecastAdapter | null): void {
  forecastAdapter = a ?? OPEN_METEO;
}

/**
 * 最後の予報（利用者の決定 2026-12-16: 端末に残す）. 次に開いたとき・オフラインのときに「前回の内容」として出す
 * （必ず印か「更新中」を伴わせる。仕様書 2章）。場所の名前（都市の名前か「現在地」）ごとに1つ。緯度・経度は入れない。
 * アプリでは localStorage の `lgd.rt:wx`（保存データの区画 `lgd.v1:` とは別。書き出し・読み込み・ほかのタブへの写しの対象外）。
 */
export type ForecastCache = Readonly<{
  get: (name: string) => Forecast | null;
  set: (name: string, f: Forecast) => void;
  /** 「初期状態に戻す」: 残した予報を全部消す（場所のおおよそが分かるため、review 2026-12-16 #45）. */
  clear: () => void;
}>;

export const FORECAST_KEY_NAME = 'lgd.rt:wx';
/** 残す場所の数（都市5つと現在地）. 古いものから捨てる. */
const KEEP = 6;

export function memoryForecastCache(): ForecastCache {
  const m = new Map<string, Forecast>();
  return { get: n => m.get(n) ?? null, set: (n, f) => { m.set(n, f); }, clear: () => { m.clear(); } };
}

/** The app's cache in `storage` (localStorage). Unreadable or full: this tab's memory only. */
export function storageForecastCache(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): ForecastCache {
  const mem = memoryForecastCache();
  const read = (): Record<string, unknown> => {
    try {
      const v: unknown = JSON.parse(storage.getItem(FORECAST_KEY_NAME) ?? '{}');
      return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
    } catch {
      return {};
    }
  };
  return {
    get: n => mem.get(n) ?? readSavedForecast(read()[n]),
    set: (n, f) => {
      mem.set(n, f);
      const all = { ...read(), [n]: f };
      const kept = Object.entries(all)
        .map(([k, v]) => [k, readSavedForecast(v)] as const)
        .filter((x): x is readonly [string, Forecast] => x[1] !== null)
        .sort((a, b) => b[1].at - a[1].at)
        .slice(0, KEEP);
      try { storage.setItem(FORECAST_KEY_NAME, JSON.stringify(Object.fromEntries(kept))); } catch { /* this tab only */ }
    },
    clear: () => {
      mem.clear();
      try { storage.removeItem(FORECAST_KEY_NAME); } catch { /* nothing kept */ }
    },
  };
}

let forecastCache: ForecastCache = memoryForecastCache();
export function currentForecastCache(): ForecastCache {
  return forecastCache;
}
/** The app sets the device cache (`main.ts`); tests and stories keep memory. */
export function setForecastCache(c: ForecastCache): void {
  forecastCache = c;
}
