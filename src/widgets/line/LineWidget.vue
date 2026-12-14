<script setup lang="ts">
/**
 * 折れ線グラフ (line) — 2×1. 「訪問」の数・増減と、12点の線と面.
 * Prototype: Main.dc.html section data-w="line" (markup 1269–1276, script 4491). 見本の値（記録・設定・通信なし）.
 */
import { useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { lineArea, lineD } from '../shared/charts';

const props = defineProps<{ id: string }>();
useWidget(props.id);
const path = lineD();
const area = lineArea();
</script>

<template>
  <WidgetFrame>
    <div class="in u-col u-g6">
      <div class="u-flex u-ab u-g8"><span class="cap">訪問</span><span class="num u-fs-xl u-fw3">1,284</span><span class="num u-mla u-fs-s">+12%</span></div>
      <svg aria-hidden="true" viewBox="0 0 100 40" preserveAspectRatio="none" class="u-f1 u-minh0 u-block ln-plot"><path :d="area" class="ln-area" /><path :d="path" fill="none" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round" class="ln-stroke" /></svg>
    </div>
  </WidgetFrame>
</template>

<style scoped>
.in { padding: 14px 16px 0; }
.ln-plot { width: calc(100% + 32px); margin: 0 -16px; }
.ln-area { fill: color-mix(in oklab, var(--c1) 22%, transparent); }
.ln-stroke { stroke: var(--c1); }
</style>
