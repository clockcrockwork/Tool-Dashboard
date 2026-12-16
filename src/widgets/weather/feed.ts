/**
 * 天気・傘の取り先（P4b、docs/lgd/p4.md「P4b 天気・傘」）. 設定「データ」で 見本（既定）・Open-Meteo を選ぶ。
 *
 * - 見本: 今までどおり（未接続の輪。何も外へ送らない）。天気の段の模擬は `status.ts`、傘の降り方は設定「サンプル」。
 * - Open-Meteo: 設定「場所」（都市か現在地）の予報を、設定「取得先の URL」から取る。取得・更新は共通の仕組み
 *   （`../shared/source.ts`: 表示中だけ・30分より古ければ取り直す・止めたら古い応答を捨てる・「もう一度」）。
 * - 現在地: 日の出・日の入りと同じ許可のお願い（`useSunGeo`）。位置は丸めて（約1km）取得先に送る（そう書いたカードで聞く）。
 *   使えないあいだは東京の予報を出す（仕様書 11章と同じ）。位置は保存しない。
 * - 最後の予報は端末に残す（`adapter.ts` の `ForecastCache`。利用者の決定 2026-12-16）。次に開いたときは前回の内容を
 *   「更新中」で出し、オフラインなら塗った点で出す（仕様書 2章: 保存した内容は必ず印か更新中を伴わせる）。前回の内容が
 *   無いままオフラインなら「失敗」。
 * - 天気と傘は同じ取り先・同じ読み方（予報1つから両方を作る）。
 */
import { computed, type ComputedRef } from 'vue';
import type { Dashboard } from '../../app/store/store';
import { permOf, type AskCopy } from '../../app/runtime/permission';
import { externalSource, type SourcePlace } from '../shared/source';
import { SUN_FALLBACK, SUN_HERE, SUN_PLACES } from '../sun/sun';
import { sunRuntime, useSunGeo } from '../sun/status';
import { currentForecastAdapter, currentForecastCache, type ForecastAdapter } from './adapter';
import { apiUrlOk, forecastUrl, OPEN_METEO_URL, type Forecast } from './forecast';
import type { WxState } from './weather';

export const FD_SAMPLE = '見本';
export const FD_OPEN_METEO = 'Open-Meteo';
/** 30分より古い予報は、表示中に取り直す（登録の `refresh`）. */
export const FORECAST_REFRESH_MS = 30 * 60_000;

/** 天気・傘の現在地のお願い. 日の出・日の入りと違い、丸めた位置を取得先に送るので、そう書く. */
export const WX_GEO_ASK: AskCopy = {
  title: '現在地の天気を出しますか？', text: '丸めた位置（約1km）を天気の取得先に送ります', ok: '位置を使う', alt: '都市を選ぶ',
  noText: 'アドレスバー左のボタンで許可できます。いまは' + SUN_FALLBACK + 'で表示中', noAlt: '都市を選ぶ',
};

/**
 * 取得のキー: 予報を残す名前（`cacheName`。緯度・経度は入れない）と、取得の URL. URL が空なら取らない
 * （見本・オフライン・取得先の URL が使えない・現在地を問い合わせている間）.
 */
const SEP = '\n';
const keyOf = (name: string, url: string): string => name + SEP + url;
const nameOfKey = (key: string): string => key.split(SEP)[0] ?? '';
const urlOfKey = (key: string): string => key.slice(key.indexOf(SEP) + 1);
/**
 * 予報を残す名前: 場所の名前。取得先が既定でなければ取得先も（review 2026-12-16 #45: 取得先の違う2つが同じ都市の予報を
 * 分け合わない）. 取得先の URL には位置を入れないので、残しても位置は残らない.
 */
export const cacheName = (name: string, api: string): string => (api === OPEN_METEO_URL ? name : name + ' ' + api);

/** 天気・傘で共通の取り先（置いた1個ごとの状態. 同じ場所の予報は端末に1つ残す）. */
export const forecastSource = externalSource<Forecast | null>({
  initial: key => currentForecastCache().get(nameOfKey(key)),
  // 取得は置いた1個ごとの `use`・`retry` に渡す（届いた時刻と、残す場所の名前を入れるため）.
  adapter: () => ({ fetch: () => Promise.reject(new Error('no forecast adapter')) }),
  refreshMs: FORECAST_REFRESH_MS,
  empty: v => !v,
  initialAt: v => v?.at ?? 0,
  skip: key => !urlOfKey(key),
});

export type Where = Readonly<{ name: string; lat: number; lng: number }>;

/** The place of a placement: a city, or 「現在地」 (the rounded position once known; Tokyo until then). */
export function whereOf(d: Dashboard, id: string): Where {
  const loc = String(d.cfgOf(id, 'loc') ?? SUN_FALLBACK);
  const geo = sunRuntime(d).geo;
  if (loc === SUN_HERE && geo) return { name: SUN_HERE, lat: geo.lat, lng: geo.lng };
  const name = loc in SUN_PLACES ? loc : SUN_FALLBACK;
  const ll = SUN_PLACES[name] ?? [35.6895, 139.6917];
  return { name, lat: ll[0], lng: ll[1] };
}

export type ForecastFeed = Readonly<{
  /** 見本のとき（今までどおり）か、取得するとき. */
  live: ComputedRef<boolean>;
  place: SourcePlace<Forecast | null>;
  /** 出す予報（今の場所のもの。無ければ null）. */
  forecast: ComputedRef<Forecast | null>;
  /** 共通の枠に渡す状態. */
  state: ComputedRef<WxState>;
  /** 失敗の「最終更新」: 出している予報を取った時刻（無ければ null）. */
  last: ComputedRef<number | null>;
  /**
   * Why nothing is fetched now (review 2026-12-16 #45): offline without a forecast, or a 取得先 that cannot be used. Then the
   * failure says so instead of 「もう一度」 (which could not fetch). '' otherwise.
   */
  why: ComputedRef<'' | 'offline' | 'url'>;
  /** 「もう一度」「接続する」. */
  retry: () => void;
}>;

/** The failure's text for `why` ([message, action, sub]; the action opens the settings). */
export function whyText(why: 'offline' | 'url'): readonly [string, string, string] {
  return why === 'offline'
    ? ['オフラインです', '', 'つながると取得します']
    : ['取得先の URL を使えません', '設定を開く', 'https:// で始まる URL を入れてください'];
}

/**
 * While the widget is mounted: fetches and refreshes the forecast of its place while it is shown (Open-Meteo only), and
 * asks for the position when its place is 「現在地」. `adapter` replaces the network side (tests).
 */
export function useForecast(d: Dashboard, id: string, adapter?: ForecastAdapter): ForecastFeed {
  const live = computed(() => d.cfgOf(id, 'fd') === FD_OPEN_METEO);
  const api = computed(() => String(d.cfgOf(id, 'api') ?? OPEN_METEO_URL).trim());
  const where = computed(() => whereOf(d, id));
  const key = (): string => {
    const w = where.value;
    // 現在地で位置がまだ無い: 許可の答え（ブラウザから後で届く）か位置を待つ間は取らない（先に東京の座標で1回取らない。
    // review 2026-12-16 #45）。その間は許可のお願いのカードか読み込み中. 断られた・位置を取れなかったときは東京で取る.
    const geo = sunRuntime(d);
    const locating = d.cfgOf(id, 'loc') === SUN_HERE && !geo.geo && !geo.miss && permOf(d, 'geo') !== 'no';
    const ok = live.value && d.ui.online && apiUrlOk(api.value) && !locating;
    return keyOf(cacheName(w.name, api.value), ok ? forecastUrl(api.value, w.lat, w.lng) : '');
  };
  useSunGeo(d, id, () => (live.value ? d.cfgOf(id, 'loc') : null), WX_GEO_ASK);
  const opts = {
    adapter: {
      fetch: (k: string, signal: AbortSignal) => (adapter ?? currentForecastAdapter()).fetch(urlOfKey(k), signal).then((f) => {
        const v: Forecast = { ...f, at: d.now() };
        currentForecastCache().set(nameOfKey(k), v);
        return v;
      }),
    },
  };
  const place = forecastSource.use(d, id, key, opts);
  const forecast = computed<Forecast | null>(() => {
    if (!live.value) return null;
    const name = cacheName(where.value.name, api.value);
    // 場所を変えた直後は、前の場所の予報を出さない（その場所の残した予報か、届くまで読み込み中）.
    if (nameOfKey(place.key) === name) return place.val;
    void place.at;
    return currentForecastCache().get(name);
  });
  const state = computed<WxState>(() => {
    const f = forecast.value;
    if (!apiUrlOk(api.value)) return 'err';
    if (!d.ui.online) return f ? 'ok' : 'err';
    const st = place.st;
    if (!f && (st === 'ok' || st === 'stale')) return 'load';
    return st;
  });
  const why = computed<'' | 'offline' | 'url'>(() => {
    if (!live.value) return '';
    if (!apiUrlOk(api.value)) return 'url';
    return !d.ui.online && !forecast.value ? 'offline' : '';
  });
  return {
    live, place, forecast, state, why,
    last: computed(() => forecast.value?.at ?? null),
    retry: () => { forecastSource.retry(d, id, key(), opts); },
  };
}
