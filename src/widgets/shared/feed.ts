/**
 * データの取り口（フィード）. 「どう見せるか」（メーター・グラフなどの表示部品）と「どこから取るか」（端末・別のウィジェット・
 * 手入力・外部）を分けるための共通の形。表示部品はフィードの読み取り結果（`Reading`）だけを受け取り、取り先を知らない。
 * 設計と今後の使い方は docs/lgd/data-feeds.md（P2f で決めた。グラフのデータの入れ方は P4 でこの形に載せる）。
 *
 *  - 読み取りは**表示中で、タブが前面のとき**（`drawnNow`）だけ。表示されたときに1回読み、フィードが変化を知らせる
 *    （`watch`）なら、表示中の間だけ購読する。timer で取り直さない（何も起きなければ何もしない、#30）。
 *  - 表示されなくなった・部品が外れた時点で購読を止め、そのあとに届いた古い結果は捨てる。
 *  - 読めないこと（この環境に API が無い）と、読み損ねたこと（失敗）を分ける。どちらも値を作らない（見本を本物に見せない）。
 *  - 読み取りの結果は保存しない（記録にも設定にも入らない）。
 */
import { onScopeDispose, shallowRef, watch, type ShallowRef } from 'vue';
import type { Dashboard } from '../../app/store/store';
import { drawnNow } from './time';

/** 取り先の分類（docs/lgd/data-feeds.md 2章）. */
export type FeedOrigin = 'device' | 'widget' | 'manual' | 'external';

/**
 * 読み取りの状態. `load` 初めて読んでいる、`ok` 値がある、`none` この環境では読めない（API が無い・権限が無い）、
 * `err` 読み損ねた（一時的な失敗）。
 */
export type FeedState = 'load' | 'ok' | 'none' | 'err';

/** 読み取りの結果. `value` は `ok` のときだけ。`note` は人に見せる補足（何を読んだか・なぜ読めないか）. */
export type Reading<T> = Readonly<{ state: FeedState; value?: T; note?: string }>;

export type Feed<T> = Readonly<{
  /** `device.battery` のような、取り先の名前（分類 + 名前）. */
  id: string;
  origin: FeedOrigin;
  /** 1回読む。読めないときは `none`、失敗は `err` で返す（reject しない）. */
  read: () => Promise<Reading<T>>;
  /** 変化を知らせる（あれば）。返り値で購読をやめる。読み取りの結果を渡す. */
  watch?: (cb: (r: Reading<T>) => void) => () => void;
}>;

/** メーター1本分の値: 0〜100 の割合. */
export type Gauge = Readonly<{ pct: number }>;

/** ラベルつきの値1つ（グラフの点・棒・扇形）. */
export type Point = Readonly<{ label: string; v: number }>;
/** 棒・折れ線の値: 並び順のままの点（P4a、docs/lgd/data-feeds.md 5章）. */
export type Series = Readonly<{ points: readonly Point[] }>;
/** 円の値: 全体を分ける項目. */
export type Parts = Readonly<{ items: readonly Point[] }>;
/** ヒートマップの値: マスごとの濃さ 0〜3（古い順）. */
export type Grid = Readonly<{ levels: readonly number[] }>;
/** ドーナツの値: 全体のうちの済み. */
export type Ratio = Readonly<{ done: number; total: number }>;

export const LOADING: Reading<never> = { state: 'load' };

/** 0〜100 に丸めた割合（数でない・範囲外は端に寄せる）. */
export function toPct(part: number, whole: number): number | null {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0) return null;
  return Math.min(100, Math.max(0, part / whole * 100));
}

/**
 * フィードを1つの配置で使う。表示中（`drawnNow`）になるたびに読み、表示中の間だけ `watch` を購読する。
 * component（effect scope）が終わると止まる。古い値で戻さない: 表示が変わる前に始めた読み取りの結果は捨て、同じ表示の間でも、
 * `watch` から値が届いたあとに終わった最初の読み取りは捨てる（`watch` の方が新しい）。
 */
export function useFeed<T>(d: Dashboard, id: string, feed: Feed<T>): ShallowRef<Reading<T>> {
  const out = shallowRef<Reading<T>>(LOADING);
  let seq = 0;
  let unwatch: (() => void) | null = null;
  const stop = (): void => {
    seq++;
    unwatch?.();
    unwatch = null;
  };
  const start = (): void => {
    stop();
    const my = seq;
    /** A value from `watch` arrived in this session: it is newer than the first read, which may finish later (レビュー 2026-12-04 #31). */
    let watched = false;
    void feed.read().then((r) => { if (my === seq && !watched) out.value = r; }, () => { if (my === seq && !watched) out.value = { state: 'err' }; });
    if (feed.watch) unwatch = feed.watch((r) => { if (my === seq) { watched = true; out.value = r; } });
  };
  watch(() => drawnNow(d, id), (on) => { if (on) start(); else stop(); }, { immediate: true });
  onScopeDispose(stop);
  return out;
}
