<script setup lang="ts">
/**
 * 録音 (recorder) — 2×2. 録音ボタン＋経過時間＋入力レベル＋録音の行（再生・削除）.
 * Prototype: Main.dc.html section data-w="recorder" (markup 1606–1622); `recOn`, `recLabel`, `recD`, `recTime`, `recLevel`,
 * `takes`, `noTakes` in `renderVals()`, `recToggle`, `playTake`, `pq.recorder` in `xVals()`.
 *
 * - 継続実行（登録の `run: 'continuous'`）: 録音中のマイクと MediaRecorder は status.ts が持つので、この部品が作り直されても・
 *   外しても・一時利用を閉じても録音は続く。止めるのは「録音を止める」と、配置が並びから消えたときの後始末だけ。
 * - 経過は始めた時刻から計算し、経過と入力レベルの描き直しは表示中だけ（`useFaceClock`、120ms。登録の `refresh`）。
 * - マイクの許可のお願いは共通の仕組み（`askPerm`）で、共通の枠が中身の置き換えに出す（登録の `perm: ['mic']`）。
 * - 録音は保存しない（再読み込みで消える、最大6件）。
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { useFaceClock } from '../shared/time';
import { levelScale, recView, takeRows } from './recorder';
import { deleteTake, playTake, recLevel, recOf, recToggle } from './status';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const run = computed(() => recOf(d, w.id));
const at = useFaceClock(d, w.id, () => run.value.on, 120);
const v = computed(() => recView(run.value, at.value));
/** Read on each redraw tick (the analyser is not reactive). */
const level = computed(() => {
  if (!run.value.on || !at.value) return levelScale(false, 0);
  return levelScale(true, recLevel(d, w.id));
});
const takes = computed(() => takeRows(run.value));
</script>

<template>
  <WidgetFrame>
    <div class="in u-col u-g8">
      <div class="u-flex u-ac u-g14">
        <button class="btn rec rec-btn" :aria-label="v.label" :aria-pressed="run.on" @click="recToggle(d, w.id)"><svg class="i u-solid u-i24" aria-hidden="true" viewBox="0 0 24 24"><path :d="v.d" /></svg></button>
        <div class="u-f1 u-minw0"><div class="num u-fs-2xl u-fw3 rec-time" aria-live="off">{{ v.time }}</div><div class="lvl" aria-hidden="true"><div :style="{ scale: level + ' 1' }" /></div></div>
      </div>
      <div class="scr u-f1 u-minh0 u-flex u-col">
        <div v-for="tk in takes" :key="tk.id" class="cnr"><button class="btn u-bgnone" :aria-label="tk.pl" @click="playTake(d, w.id, tk.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path :d="tk.d" /></svg></button><span class="num u-f1 u-minw0">{{ tk.t }}</span><span class="cap num">{{ tk.dur }}</span><button class="nb" aria-label="この録音を削除" @click="deleteTake(d, w.id, tk.id)"><svg class="i u-i16" aria-hidden="true" viewBox="0 0 24 24"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></svg></button></div>
        <p v-if="!takes.length" class="cap u-tc rec-empty">録音はまだありません</p>
      </div>
    </div>
  </WidgetFrame>
</template>

<style scoped>
.in { padding: 16px; }
.rec-btn { min-width: 56px; min-height: 56px; }
.rec-time { line-height: 1.2; }
.rec-empty { margin: auto; }
</style>
