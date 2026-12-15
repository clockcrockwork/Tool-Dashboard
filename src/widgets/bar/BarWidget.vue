<script setup lang="ts">
/**
 * 棒グラフ (bar) — 3×2. 見出しと合計、点ごとの棒.
 * Prototype: Main.dc.html section data-w="bar" (markup 980–993, script 4400–4404).
 * 設定「データ」（P4a、docs/lgd/p4.md）: 見本（既定。「集中時間」の月〜日、今日の棒だけ強い色）・手入力・表。見本でなければ最後の棒が強い色.
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import BarView from '../shared/BarView.vue';
import ChartNote from '../shared/ChartNote.vue';
import { useChartData } from '../shared/chart-feed';
import { sampleBar } from '../shared/charts';
import { toSeries } from '../shared/series';
import { BY_DAY, useShownBy } from '../shared/time';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
/** 見本の「今日」の棒は日の単位でしか変わらない（毎秒描き直さない、#30）. */
const now = useShownBy(d, w.id, BY_DAY);
const data = useChartData(d, w.id);
const view = computed(() => {
  const x = data.value;
  if (x.mode === 'sample') return { ...sampleBar(new Date(now.value)), r: null };
  const points = x.r.state === 'ok' ? toSeries(x.r.value ?? []).points : [];
  return { points, on: points.length - 1, r: x.r };
});
const title = computed(() => String(d.cfgOf(w.id, 'ttl') ?? ''));
const unit = computed(() => String(d.cfgOf(w.id, 'unit') ?? ''));
</script>

<template>
  <WidgetFrame>
    <div class="in u-col u-g10">
      <BarView v-if="view.points.length" :title="title" :unit="unit" :points="view.points" :on="view.on" />
      <ChartNote v-else :state="view.r?.state ?? 'ok'" :note="view.r?.note" :empty="true" />
    </div>
  </WidgetFrame>
</template>

<style scoped>
.in { padding: 16px 18px; }
</style>
