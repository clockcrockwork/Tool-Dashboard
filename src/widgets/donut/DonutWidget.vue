<script setup lang="ts">
/**
 * ドーナツグラフ (donut) — 1×1. 済みの割合と「済み / 全部」（プロトタイプ `donutDash`・`todoRatio`）.
 * Prototype: Main.dc.html section data-w="donut" (markup 1110–1118, script 4337–4342・6024–6025).
 * 設定「データ」（P4a、docs/lgd/p4.md）: TODO（既定。最初の TODO の配置 `todo` の記録を読むだけ、書かない）・手入力（「3/8」）.
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import type { TodoData } from '../todo/data';
import ChartNote from '../shared/ChartNote.vue';
import DonutView from '../shared/DonutView.vue';
import { parseRatio } from '../shared/series';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const v = computed(() => {
  if (d.cfgOf(w.id, 'fd') === '手入力') return parseRatio(String(d.cfgOf(w.id, 'vals') ?? ''));
  const items = d.dataOf<TodoData | undefined>('todo')?.items ?? [];
  return { done: items.filter(x => x.done).length, total: items.length };
});
</script>

<template>
  <WidgetFrame>
    <div class="in u-ac u-jc">
      <DonutView v-if="v" :done="v.done" :total="v.total" />
      <ChartNote v-else state="err" note="値を読めません。設定の「値」に「済み/全部」を入れてください" :empty="false" />
    </div>
  </WidgetFrame>
</template>
