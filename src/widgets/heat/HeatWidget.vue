<script setup lang="ts">
/**
 * ヒートマップ (heat) — 3×1. 7行のマスを4段の濃さで.
 * Prototype: Main.dc.html section data-w="heat" (markup 1137–1143, script 4430–4435).
 * 設定「データ」（P4a、docs/lgd/p4.md）: 見本（既定。直近20週・140マスの決まった式）・手入力・表。新しい値を後ろにして140マスまで、最大値を3とした4段.
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import ChartNote from '../shared/ChartNote.vue';
import HeatView from '../shared/HeatView.vue';
import { useChartData } from '../shared/chart-feed';
import { heatLevels } from '../shared/charts';
import { toGrid } from '../shared/series';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const data = useChartData(d, w.id);
const SAMPLE = heatLevels();
const view = computed(() => {
  const x = data.value;
  if (x.mode === 'sample') return { levels: SAMPLE, label: '直近20週の活動量', r: null };
  const levels = x.r.state === 'ok' ? toGrid(x.r.value ?? []).levels : [];
  return { levels, label: String(levels.length) + '個の値の大きさ', r: x.r };
});
</script>

<template>
  <WidgetFrame>
    <div class="in u-ac u-je u-clip">
      <HeatView v-if="view.levels.length" :levels="view.levels" :label="view.label" />
      <ChartNote v-else :state="view.r?.state ?? 'ok'" :note="view.r?.note" :empty="true" />
    </div>
  </WidgetFrame>
</template>
