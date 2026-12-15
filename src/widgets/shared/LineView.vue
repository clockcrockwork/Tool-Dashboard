<script setup lang="ts">
/**
 * 折れ線グラフの表示部品（P4a）. 見出し・数・増減と、線と面（viewBox 0 0 100 40）. 見た目はプロトタイプの `line`
 * （Main.dc.html markup 1269–1276）. 数と増減は呼ぶ側が決める（見本は見本の文字、ほかは `lineHead`）.
 */
import { computed } from 'vue';
import { lineArea, lineD } from './charts';

const props = defineProps<{ title: string; value: string; delta: string; values: readonly number[] }>();
const path = computed(() => lineD(props.values));
const area = computed(() => lineArea(props.values));
</script>

<template>
  <div class="u-flex u-ab u-g8"><span class="cap">{{ title }}</span><span class="num u-fs-xl u-fw3">{{ value }}</span><span class="num u-mla u-fs-s">{{ delta }}</span></div>
  <svg aria-hidden="true" viewBox="0 0 100 40" preserveAspectRatio="none" class="u-f1 u-minh0 u-block ln-plot"><path :d="area" class="ln-area" /><path :d="path" fill="none" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round" class="ln-stroke" /></svg>
</template>

<style scoped>
.ln-plot { width: calc(100% + 32px); margin: 0 -16px; }
.ln-area { fill: color-mix(in oklab, var(--c1) 22%, transparent); }
.ln-stroke { stroke: var(--c1); }
</style>
