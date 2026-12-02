<script setup lang="ts">
/**
 * ドーナツグラフ (donut) — 1×1. TODO の「済み / 全部」の割合（プロトタイプ `donutDash`・`todoRatio`）.
 * Prototype: Main.dc.html section data-w="donut" (markup 1110–1118, script 4337–4342・6024–6025).
 * 自分の記録は持たず、最初の TODO の配置（`todo`）の記録を読むだけ（書かない）.
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import type { TodoData } from '../todo/data';
import { donutOf } from '../shared/charts';

const props = defineProps<{ id: string }>();
const d = useDash();
useWidget(props.id);
const v = computed(() => donutOf(d.dataOf<TodoData | undefined>('todo')?.items ?? []));
</script>

<template>
  <WidgetFrame>
    <div class="in" style="align-items: center; justify-content: center">
      <div style="position: relative; height: min(80cqh, 80cqw); aspect-ratio: 1">
        <svg aria-hidden="true" viewBox="0 0 100 100" style="width: 100%; height: 100%; transform: rotate(-90deg)"><circle cx="50" cy="50" r="38" fill="none" stroke-width="12" style="stroke: var(--fill2)" /><circle cx="50" cy="50" r="38" fill="none" stroke-width="12" stroke-linecap="round" :stroke-dasharray="v.dash" style="stroke: var(--c1); transition: stroke-dasharray var(--dur-4)" /></svg>
        <div class="num" style="position: absolute; inset: 0; display: grid; place-items: center; font-size: min(22cqh, 22cqw); font-weight: 300">{{ v.text }}</div>
      </div>
    </div>
  </WidgetFrame>
</template>
