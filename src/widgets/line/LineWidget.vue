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
    <div class="in" style="flex-direction: column; gap: 6px; padding: 14px 16px 0">
      <div style="display: flex; align-items: baseline; gap: 8px"><span class="cap">訪問</span><span class="num" style="font-size: var(--fs-xl); font-weight: 300">1,284</span><span class="num" style="margin-left: auto; font-size: var(--fs-s)">+12%</span></div>
      <svg aria-hidden="true" viewBox="0 0 100 40" preserveAspectRatio="none" style="flex: 1; min-height: 0; width: calc(100% + 32px); margin: 0 -16px; display: block"><path :d="area" style="fill: color-mix(in oklab, var(--c1) 22%, transparent)" /><path :d="path" fill="none" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round" style="stroke: var(--c1)" /></svg>
    </div>
  </WidgetFrame>
</template>
