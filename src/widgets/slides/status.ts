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
 * - **動きを減らす設定**（`prefers-reduced-motion: reduce`。仕様書 5章「動きは既定で止めておき、利用者の環境が動きを許可しているときだけ
 *   動かします」）では、設定「自動再生」がオンでも**自動では送らない**（ボタンは再生の印「スライドを自動再生」）。利用者が再生を押したら、
 *   その配置はこのセッションの間だけ送る（押したことは保存しない。再読み込みでまた止まった状態から）。送るときも横送りの滑らかな動きは
 *   しない（CSS の `.trk{scroll-behavior:smooth}` は `no-preference` のときだけ）。止めるボタンは同じ位置に残す。
 */
import { computed, watch, type ComputedRef, type Ref } from 'vue';
import type { Dashboard } from '../../app/store/store';
import { drawnNow, useShownNow } from '../shared/time';
import { tempState } from '../shared/temp-state';
import { reducedMotion, useReducedMotion } from '../shared/motion';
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

/** With reduced motion: the play button was pressed for this placement (this session only; not saved). */
const played = tempState<boolean>(() => false);

/**
 * Whether the slides advance by themselves: the setting 自動再生, and with reduced motion (`reduce`) only after the play button
 * was pressed in this session.
 */
export function slideAutoOn(d: Dashboard, id: string, reduce: boolean): boolean {
  return !!d.cfgOf(id, 'auto') && (!reduce || played.get(d, id));
}

/**
 * 「スライドの自動再生を一時停止」「スライドを自動再生」 (prototype `slideToggle`): the setting `auto`. With reduced motion, play
 * also marks this placement as played (it then advances until paused or reloaded).
 */
export function toggleSlideAuto(d: Dashboard, id: string, reduce: boolean = reducedMotion()): void {
  restartSlideClock(d, id);
  if (slideAutoOn(d, id, reduce)) {
    played.set(d, id, false);
    d.setCfg(id, 'auto', false);
    return;
  }
  played.set(d, id, true);
  if (!d.cfgOf(id, 'auto')) d.setCfg(id, 'auto', true);
}

/**
 * Advances by one each 間隔 while 自動再生 is on (`slideAutoOn`) and the placement is drawn. `go(i)` moves the view (scrolls the
 * track, which then sets the slide; or sets it directly). Use inside a component or effect scope. Returns whether it advances by
 * itself (`on`, for the pause / play button) and the reduced-motion setting it follows (`reduce`).
 */
export function useSlideAuto(d: Dashboard, id: string, go: (i: number) => void): { on: ComputedRef<boolean>; reduce: Readonly<Ref<boolean>> } {
  const reduce = useReducedMotion();
  const on = computed(() => slideAutoOn(d, id, reduce.value));
  const now = useShownNow(d, id);
  watch(() => drawnNow(d, id), (v) => { if (v) restartSlideClock(d, id); }, { flush: 'sync' });
  watch(on, (v) => { if (v) restartSlideClock(d, id); }, { flush: 'sync' });
  watch(now, (t) => {
    if (!on.value || !drawnNow(d, id)) return;
    const p = placeOf(d, id);
    if (t - p.last < slideSec(d.cfgOf(id, 'sec')) * 1000) return;
    p.last = t;
    go(slideStep(p.cur, 1));
  });
  return { on, reduce };
}
