<script setup lang="ts">
/**
 * ストップウォッチ (stopwatch) — 2×2. 大きな経過時間＋ラップ3行＋ラップ／スタート・ストップ／リセット.
 * Prototype: Main.dc.html section data-w="stopwatch"; `swTime`, `laps`, `swD`, `swToggle`, `swLap`, `swReset`.
 * 経過は始めた時刻から計算する（stopwatch.ts）。0.1秒の描き直しは、動いていて・表示中で・タブが前にあるときだけ（プロトタイプの
 * 「隠れている間は描き直さない」と、表示中だけ更新、実装ガイド 8章。`useFaceClock`）。計測は Dashboard の実行管理にあり、
 * 見えなくても・未配置でも基準の時刻を持ち続ける（status.ts）。保存しない.
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { useFaceClock } from '../shared/time';
import { PAUSE_D, PLAY_D, elapsed, lapRows, lapSw, swText, toggleSw, SW_IDLE } from './stopwatch';
import { setSw, swOf } from './status';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const s = computed(() => swOf(d, w.id));
/** The time the face was last drawn for (advanced every 0.1 s only while running and shown). */
const at = useFaceClock(d, w.id, () => s.value.run, 100);
const time = computed(() => swText(elapsed(s.value, at.value)));
const laps = computed(() => lapRows(s.value));
const icon = computed(() => (s.value.run ? PAUSE_D : PLAY_D));

function toggle(): void {
  const now = d.now();
  setSw(d, w.id, toggleSw(s.value, now));
  at.value = now;
}
function lap(): void {
  setSw(d, w.id, lapSw(s.value, d.now()));
}
function reset(): void {
  setSw(d, w.id, SW_IDLE);
  at.value = d.now();
}
</script>

<template>
  <WidgetFrame>
    <div class="in u-col u-jb u-ac u-g6">
      <div class="num u-fw3 sw-time">{{ time }}</div>
      <div class="num mut u-f1 u-minh0 u-clip u-w100 u-flex u-col u-ac u-g2 u-fs-m">
        <div v-for="lp in laps" :key="lp.n" class="u-flex u-g14"><span>{{ lp.n }}</span><span class="u-text">{{ lp.t }}</span></div>
      </div>
      <div class="u-flex u-g10">
        <button class="btn" aria-label="ラップ" @click="lap"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M6 20V4M6 5h11l-2.5 4 2.5 4H6" /></svg></button>
        <button class="btn on sw-go" aria-label="スタート・ストップ" :aria-pressed="s.run" @click="toggle"><svg class="i u-i22" aria-hidden="true" viewBox="0 0 24 24"><path :d="icon" /></svg></button>
        <button class="btn" aria-label="リセット" @click="reset"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5" /></svg></button>
      </div>
    </div>
  </WidgetFrame>
</template>

<style scoped>
.in { padding: 16px; }
.sw-time { font-size: min(22cqh, 19cqw); line-height: 1.1; }
.sw-go { min-width: 52px; min-height: 52px; }
</style>
