<script setup lang="ts">
/**
 * スライドショー (slides) — 2×2. 止まる位置のある横送り（`.trk`）の4枚＋前後のボタン＋自動再生の止める・再生＋現在位置の印.
 * Prototype: Main.dc.html section data-w="slides"; `slides`, `slideScroll`, `slidePrev`, `slideNext`, `slideToggle`,
 * `slidePauseLabel`, `slidePauseD`, `slideStatus` in `renderVals()` / `xVals()`, the auto advance in `tick()`.
 * 自動で送るのは表示中だけ（status.ts）。動きを減らす設定（`prefers-reduced-motion: reduce`）では自動で送らず、再生を押したときだけ
 * 送る（status.ts）。そのときも横送りの滑らかな動きはしない（CSS の `.trk{scroll-behavior:smooth}` は
 * `prefers-reduced-motion: no-preference` のときだけ）。今のスライドは保存しない.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { slideAt, slideRows, slideStep, slideView } from './slides';
import { restartSlideClock, setSlide, slideOf, toggleSlideAuto, useSlideAuto } from './status';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const trk = ref<HTMLElement | null>(null);
const cur = computed(() => slideOf(d, w.id));
const rows = computed(() => slideRows(cur.value));

/** Moves to slide `i`: scrolls the track (the scroll then sets the slide), or sets it when the track has no width. */
function go(i: number): void {
  const el = trk.value;
  if (el && el.clientWidth) el.scrollTo({ left: i * el.clientWidth });
  else setSlide(d, w.id, i);
}
function step(delta: number): void {
  restartSlideClock(d, w.id);
  go(slideStep(cur.value, delta));
}
const auto = useSlideAuto(d, w.id, go);
const v = computed(() => slideView(cur.value, auto.on.value));

let raf = 0;
function onScroll(): void {
  const el = trk.value;
  if (raf || !el || !el.clientWidth) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    const i = slideAt(el.scrollLeft, el.clientWidth);
    if (i !== slideOf(d, w.id)) { setSlide(d, w.id, i); restartSlideClock(d, w.id); }
  });
}
onMounted(() => {
  // Drawn again (another screen, the front view): show the same slide without moving.
  void nextTick(() => { const el = trk.value; if (el && el.clientWidth) el.scrollLeft = cur.value * el.clientWidth; });
});
onBeforeUnmount(() => { if (raf) cancelAnimationFrame(raf); });
</script>

<template>
  <WidgetFrame>
    <div ref="trk" class="trk" role="group" aria-roledescription="carousel" aria-label="スライド" @scroll="onScroll">
      <div v-for="sl in rows" :key="sl.n" role="group" aria-roledescription="slide" :aria-label="sl.label" :style="{ background: sl.bg }"><span class="num" style="font-size: min(38cqh, 38cqw); font-weight: 200">{{ sl.n }}</span></div>
    </div>
    <button class="btn" aria-label="前のスライド" style="position: absolute; left: 8px; top: calc(50% - 22px)" @click="step(-1)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M14.5 6l-6 6 6 6" /></svg></button>
    <button class="btn" aria-label="次のスライド" style="position: absolute; right: 8px; top: calc(50% - 22px)" @click="step(1)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M9.5 6l6 6-6 6" /></svg></button>
    <button class="btn" :aria-label="v.pauseLabel" style="position: absolute; right: 8px; bottom: 8px" @click="toggleSlideAuto(d, w.id, auto.reduce.value)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path :d="v.pauseD" /></svg></button>
    <span class="vh" role="status">{{ v.status }}</span>
    <div aria-hidden="true" style="position: absolute; left: 0; right: 0; bottom: 12px; display: flex; justify-content: center; gap: 6px; pointer-events: none">
      <span v-for="sl in rows" :key="sl.n" class="sd" :class="sl.cls" />
    </div>
  </WidgetFrame>
</template>
