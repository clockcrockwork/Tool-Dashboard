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
    <div class="in u-ac u-jc">
      <div class="u-rel u-sq dn-ring">
        <svg aria-hidden="true" viewBox="0 0 100 100" class="u-w100 u-h100 dn-turn"><circle cx="50" cy="50" r="38" fill="none" stroke-width="12" class="dn-track" /><circle cx="50" cy="50" r="38" fill="none" stroke-width="12" stroke-linecap="round" :stroke-dasharray="v.dash" class="dn-arc" /></svg>
        <div class="num u-abs u-inset0 u-grid u-fw3 dn-center">{{ v.text }}</div>
      </div>
    </div>
  </WidgetFrame>
</template>

<style scoped>
.dn-ring { height: min(80cqh, 80cqw); }
.dn-turn { transform: rotate(-90deg); }
.dn-track { stroke: var(--fill2); }
.dn-arc { stroke: var(--c1); transition: stroke-dasharray var(--dur-4); }
.dn-center { place-items: center; font-size: min(22cqh, 22cqw); }
</style>
