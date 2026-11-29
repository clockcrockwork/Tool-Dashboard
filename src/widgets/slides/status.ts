/**
 * スライドショーの今のスライド（画面の一時状態。保存しない）と、自動で送る仕組み.
 *
 * - 今のスライドは置いた1個ごとに Dashboard ごとの表に持つ。部品が作り直されても（画面の移動・前面表示）同じ配置なら同じ1枚。
 *   再読み込みで1枚目に戻る（プロトタイプと同じ）。
 * - 自動で送るのは表示の更新（登録の `run: 'none'`、`refresh`）: **表示中で、タブが前にあるときだけ**、1秒ごとの時計
 *   （`useShownNow`）で間隔を数える。見えない間・裏のタブでは進まず、見えたときは数え直す（戻った途端に送らない）。
 *   前後のボタン・指で送ったとき・止める／再生のときも数え直す（プロトタイプ `_st = 0`）。
 * - 自動再生の止める・再生のボタン（仕様書 3章「音や動きが自動で続くものには必ず止めるボタン」、5章「5秒を超えて自動で動くもの」）は
 *   設定 `auto` を切り替える（プロトタイプ `slideToggle`。利用者の設定なので保存する）。
 */
import { watch } from 'vue';
import type { Dashboard } from '../../app/store/store';
import { drawnNow, useShownNow } from '../shared/time';
import { tempState } from '../shared/temp-state';
import { slideSec, slideStep } from './slides';

/** `cur` the slide shown, `last` when the interval started counting (the 1-second clock `d.ui.t`). */
type Place = { cur: number; last: number };
const places = tempState<Place | null>(() => null);

/** The placement's state for an update (made when there is none). */
function placeOf(d: Dashboard, id: string): Place {
  const p = places.get(d, id);
  if (p) return p;
  places.set(d, id, { cur: 0, last: d.ui.t });
  return places.get(d, id) as Place;
}

/** The slide shown (reading never writes: the first slide until one is set). */
export function slideOf(d: Dashboard, id: string): number {
  return places.get(d, id)?.cur ?? 0;
}
/** Shows slide `i` (from the scroll position, or when there is no track to scroll). */
export function setSlide(d: Dashboard, id: string, i: number): void {
  placeOf(d, id).cur = i;
}
/** Starts counting the interval again (a press, a swipe, play / pause, shown again). */
export function restartSlideClock(d: Dashboard, id: string): void {
  placeOf(d, id).last = d.ui.t;
}

/** 「スライドの自動再生を一時停止」「スライドを自動再生」 (prototype `slideToggle`): the setting `auto`. */
export function toggleSlideAuto(d: Dashboard, id: string): void {
  restartSlideClock(d, id);
  d.setCfg(id, 'auto', !d.cfgOf(id, 'auto'));
}

/**
 * Advances by one each 間隔 while 自動再生 is on and the placement is drawn. `go(i)` moves the view (scrolls the track, which
 * then sets the slide; or sets it directly). Use inside a component or effect scope.
 */
export function useSlideAuto(d: Dashboard, id: string, go: (i: number) => void): void {
  const now = useShownNow(d, id);
  watch(() => drawnNow(d, id), (on) => { if (on) restartSlideClock(d, id); }, { flush: 'sync' });
  watch(now, (t) => {
    if (!d.cfgOf(id, 'auto') || !drawnNow(d, id)) return;
    const p = placeOf(d, id);
    if (t - p.last < slideSec(d.cfgOf(id, 'sec')) * 1000) return;
    p.last = t;
    go(slideStep(p.cur, 1));
  });
}
