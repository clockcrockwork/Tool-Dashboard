<script setup lang="ts">
/**
 * 棒グラフの表示部品（P4a。ウィジェットの外でも使える）. 見出しと合計、点ごとの棒（`on` の棒だけ強い色）.
 * 見た目はプロトタイプの `bar`（Main.dc.html markup 980–993）。点が 14 を超えると間を詰め、曜日などのラベルを省く（ツールチップに残る）.
 */
import { computed } from 'vue';
import type { Point } from './feed';
import { barColsOf, barSum } from './charts';

const props = defineProps<{ title: string; unit: string; points: readonly Point[]; on: number }>();
const cols = computed(() => barColsOf(props.points, props.on, props.unit));
const total = computed(() => barSum(props.points));
const dense = computed(() => props.points.length > 14);
</script>

<template>
  <div class="u-flex u-ab u-jb"><span class="cap">{{ title }}</span><span class="num u-fs-xl u-fw3">{{ total }}<span class="mut u-fs-s bar-unit">{{ unit }}</span></span></div>
  <div class="u-f1 u-minh0 u-grid bar-grid" :class="dense ? 'bar-dense' : 'u-g10'" :style="{ '--n': cols.length }">
    <div v-for="(b, i) in cols" :key="i" class="u-flex u-col u-g6 u-minh0">
      <div class="u-f1 u-minh0 u-flex bar-cols"><div class="bar" :class="{ on: b.on }" :title="b.tip" :style="{ height: b.h }" /></div>
      <span v-if="!dense" class="mut u-fs-xs u-tc">{{ b.l }}</span>
    </div>
  </div>
</template>

<style scoped>
.bar-unit { margin-left: 2px; }
.bar-cols { align-items: flex-end; }
.bar-grid { grid-template-columns: repeat(var(--n), minmax(0, 1fr)); }
.bar-dense { gap: 2px; }
</style>
