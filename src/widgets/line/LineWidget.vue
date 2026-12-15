<script setup lang="ts">
/**
 * 折れ線グラフ (line) — 2×1. 見出し・数・増減と、線と面.
 * Prototype: Main.dc.html section data-w="line" (markup 1269–1276, script 4491).
 * 設定「データ」（P4a、docs/lgd/p4.md）: 見本（既定。「訪問」の12点と見本の数）・手入力・表。見本でなければ数は最後の値、増減は1つ前との比.
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import ChartNote from '../shared/ChartNote.vue';
import LineView from '../shared/LineView.vue';
import { useChartData } from '../shared/chart-feed';
import { LINE_SAMPLE_HEAD, LINE_SRC, lineHead } from '../shared/charts';
import { toSeries } from '../shared/series';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const data = useChartData(d, w.id);
const view = computed(() => {
  const x = data.value;
  if (x.mode === 'sample') return { values: LINE_SRC, ...LINE_SAMPLE_HEAD, r: null };
  const points = x.r.state === 'ok' ? toSeries(x.r.value ?? []).points : [];
  return { values: points.map(p => p.v), ...lineHead(points), r: x.r };
});
const title = computed(() => String(d.cfgOf(w.id, 'ttl') ?? ''));
</script>

<template>
  <WidgetFrame>
    <div class="in u-col u-g6">
      <LineView v-if="view.values.length" :title="title" :value="view.value" :delta="view.delta" :values="view.values" />
      <ChartNote v-else :state="view.r?.state ?? 'ok'" :note="view.r?.note" :empty="true" />
    </div>
  </WidgetFrame>
</template>

<style scoped>
.in { padding: 14px 16px 0; }
</style>
