/**
 * メーター（端末の状態）の取り先: ブラウザの API を直接読む唯一の場所（ESLint の「Device seams」）。
 * 設計は docs/lgd/data-feeds.md 4章。どれも保存しない・外へ送らない・許可を求めない。
 *
 * ブラウザが読ませてくれる範囲だけを読み、名前にその範囲を書く（端末全体の値に見せない）。
 *  - バッテリー: `navigator.getBattery()`（Chromium 系だけ）。変化は `levelchange` で知らせる。
 *  - ストレージ（表示の名前は「大きな記録」）: `navigator.storage.estimate()`。端末の空き容量ではなく、**このサイトが使える量のうちの
 *    使用中**。IndexedDB などの大きな記録の量で、ダッシュボードの設定の保存先（localStorage）は入らないことが多い。そちらは
 *    `settings-store.ts` の「設定の保存先」（利用者の決定 2026-12-04 U7）。
 *  - メモリ: `performance.memory`（Chromium 系だけ・非標準）。端末のメモリではなく、**このページの JS が使える量のうちの使用中**。
 *    端末全体のメモリ使用率はブラウザから読めない。
 * API が無い環境（Safari・Firefox など）は `none`（「この環境では読めません」）。見本の値で埋めない。
 * ストレージとメモリは変化を知らせないので、表示されたとき（`useFeed`）とタブが前面に戻ったときに読み直す。
 */
import { toPct, type Feed, type Gauge, type Reading } from '../shared/feed';

type BatteryLike = EventTarget & { level: number; charging: boolean };
type NavLike = { getBattery?: () => Promise<BatteryLike>; storage?: { estimate?: () => Promise<{ usage?: number; quota?: number }> } };
type PerfLike = { memory?: { usedJSHeapSize?: number; jsHeapSizeLimit?: number } };

const NONE: Reading<Gauge> = { state: 'none' };
const ERR: Reading<Gauge> = { state: 'err' };
const pctReading = (part: number | undefined, whole: number | undefined, note: string): Reading<Gauge> => {
  const pct = toPct(part ?? NaN, whole ?? NaN);
  return pct === null ? ERR : { state: 'ok', value: { pct }, note };
};

/** タブが前面に戻ったら読み直す（変化を知らせない API 用）. */
function onFront(read: () => Promise<Reading<Gauge>>): (cb: (r: Reading<Gauge>) => void) => () => void {
  return (cb) => {
    const fn = (): void => { if (document.visibilityState === 'visible') void read().then(cb); };
    document.addEventListener('visibilitychange', fn);
    return () => { document.removeEventListener('visibilitychange', fn); };
  };
}

export function batteryFeed(nav: NavLike = navigator): Feed<Gauge> {
  const of = (b: BatteryLike): Reading<Gauge> => pctReading(b.level, 1, b.charging ? '充電中' : '電池で動作中');
  return {
    id: 'device.battery',
    origin: 'device',
    read: async () => {
      if (typeof nav.getBattery !== 'function') return NONE;
      try { return of(await nav.getBattery()); } catch { return ERR; }
    },
    watch: (cb) => {
      if (typeof nav.getBattery !== 'function') return () => {};
      let b: BatteryLike | null = null;
      let off = false;
      const fn = (): void => { if (b) cb(of(b)); };
      nav.getBattery().then((x) => {
        if (off) return;
        b = x;
        x.addEventListener('levelchange', fn);
        x.addEventListener('chargingchange', fn);
      }, () => {});
      return () => {
        off = true;
        b?.removeEventListener('levelchange', fn);
        b?.removeEventListener('chargingchange', fn);
      };
    },
  };
}

export function storageFeed(nav: NavLike = navigator): Feed<Gauge> {
  const read = async (): Promise<Reading<Gauge>> => {
    const est = nav.storage?.estimate;
    if (typeof est !== 'function') return NONE;
    try {
      const e = await est.call(nav.storage);
      return pctReading(e.usage, e.quota, '大きな記録（スケッチ・会話など）の保存先のうち使用中');
    } catch { return ERR; }
  };
  return { id: 'device.storage', origin: 'device', read, watch: onFront(read) };
}

export function memoryFeed(perf: PerfLike = performance as PerfLike): Feed<Gauge> {
  const read = (): Promise<Reading<Gauge>> => {
    const m = perf.memory;
    if (!m) return Promise.resolve({ state: 'none', note: '端末のメモリ使用率はブラウザから読めません' });
    return Promise.resolve(pctReading(m.usedJSHeapSize, m.jsHeapSizeLimit, 'このページが使える量のうち使用中'));
  };
  return { id: 'device.memory', origin: 'device', read, watch: onFront(read) };
}
