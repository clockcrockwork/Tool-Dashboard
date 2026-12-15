<script setup lang="ts">
/**
 * 円グラフの表示部品（P4a）. 3つまでの項目の円と凡例（色は並び順に c1・c2・fill2）. 見た目はプロトタイプの `pie`
 * （Main.dc.html markup 1097–1108）. 区切りは CSS の変数で渡す（`--p1`・`--p2`）.
 */
import { computed } from 'vue';
import type { Point } from './feed';
import { pieOf } from './charts';

const props = defineProps<{ items: readonly Point[] }>();
const v = computed(() => pieOf(props.items));
</script>

<template>
  <div role="img" :aria-label="v.aria" class="u-sq u-fn pie-disc" :style="{ '--p1': v.p1, '--p2': v.p2 }" />
  <div class="num u-grid u-ac u-fs-s pie-legend">
    <template v-for="r in v.rows" :key="r.n"><span class="pt" :class="'pie-pt' + r.n" /><span>{{ r.label }}</span><span class="mut">{{ r.pct }}</span></template>
  </div>
</template>

<style scoped>
.pie-disc { height: min(78cqh, 42cqw); border-radius: 50%; background: conic-gradient(var(--c1) 0 var(--p1), var(--c2) var(--p1) var(--p2), var(--fill2) var(--p2) 100%); box-shadow: inset 0 0 0 1px var(--line); }
.pie-legend { grid-template-columns: auto auto auto; gap: 6px 8px; }
.pie-pt1 { background: var(--c1); }
.pie-pt2 { background: var(--c2); }
.pie-pt3 { background: var(--fill2); }
</style>
