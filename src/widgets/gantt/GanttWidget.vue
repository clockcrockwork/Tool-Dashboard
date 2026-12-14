<script setup lang="ts">
/**
 * タイムスケジュール (gantt) — 4×1. 今日の時間帯（8〜20時）の横の帯＋現在時刻の線.
 * Prototype: Main.dc.html section data-w="gantt"; `gantt`, `nowLeft`, `nowOp` in `renderVals()`. 時間帯は見本（sample.ts）.
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { useShownNow } from '../shared/time';
import { ganttBars, ganttNowLeft } from './gantt';
import { GANTT_SAMPLE } from './sample';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const now = useShownNow(d, w.id);
const bars = ganttBars(GANTT_SAMPLE);
const nowLeft = computed(() => ganttNowLeft(new Date(now.value)));
const nowOp = computed(() => (w.cfg('now') ? 1 : 0));
</script>

<template>
  <WidgetFrame heading="今日のタイムスケジュール">
    <div class="in u-col u-g6">
      <div class="u-rel u-f1 u-minh0">
        <div v-for="b in bars" :key="b.n" class="gt-bar" :style="{ left: b.l, width: b.w, top: b.t, background: b.c }">{{ b.n }}</div>
        <div aria-hidden="true" class="gt-now" :style="{ left: nowLeft, opacity: nowOp }" />
      </div>
      <div class="mut num u-flex u-jb u-fs-xs" aria-hidden="true"><span>8</span><span>12</span><span>16</span><span>20</span></div>
    </div>
  </WidgetFrame>
</template>

<style scoped>
.gt-bar { position: absolute; height: 28%; border-radius: var(--r1); padding: 0 8px; display: flex; align-items: center; font-size: var(--fs-s); white-space: nowrap; overflow: hidden; }
.gt-now { position: absolute; top: -4px; bottom: -4px; width: 2px; border-radius: 2px; background: var(--text); }
</style>
