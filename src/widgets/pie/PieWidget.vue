<script setup lang="ts">
/**
 * 円グラフ (pie) — 2×1. 3つまでの項目の円と凡例.
 * Prototype: Main.dc.html section data-w="pie" (markup 1097–1108).
 * 設定「データ」（P4a、docs/lgd/p4.md）: 見本（既定。仕事45%・学習30%・休憩25%）・手入力・表。4つ以上は大きい2つと「その他」.
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import ChartNote from '../shared/ChartNote.vue';
import PieView from '../shared/PieView.vue';
import { useChartData } from '../shared/chart-feed';
import { PIE_SRC } from '../shared/charts';
import { toParts } from '../shared/series';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const data = useChartData(d, w.id);
const view = computed(() => {
  const x = data.value;
  if (x.mode === 'sample') return { items: PIE_SRC, r: null };
  return { items: x.r.state === 'ok' ? toParts(x.r.value ?? []).items : [], r: x.r };
});
</script>

<template>
  <WidgetFrame>
    <div class="in u-ac u-jc">
      <PieView v-if="view.items.length" :items="view.items" />
      <ChartNote v-else :state="view.r?.state ?? 'ok'" :note="view.r?.note" :empty="true" />
    </div>
  </WidgetFrame>
</template>

<style scoped>
.in { gap: 18px; }
</style>
