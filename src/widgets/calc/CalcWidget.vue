<script setup lang="ts">
/**
 * 電卓 (calc) — 2×3. Prototype: Main.dc.html section data-w="calc" (markup 1008–1019); `calcDisp`, `keys`, `keyAria` in
 * `renderVals()` and `calc(k)`. 表示と式は保存しない（`status.ts`）。計算は `calc.ts`.
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { CALC_KEYS, keyAria, keyClass, type CalcKey } from './calc';
import { calcOf, calcTap } from './status';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const disp = computed(() => calcOf(d, w.id).cur);
const keys = CALC_KEYS.map(l => ({ l, aria: keyAria(l), cls: keyClass(l) }));
const tap = (k: CalcKey): void => { calcTap(d, w.id, k); };
</script>

<template>
  <WidgetFrame>
    <div class="in" style="flex-direction: column; gap: 10px">
      <div class="num" aria-live="polite" style="flex: 0 0 22%; display: flex; align-items: flex-end; justify-content: flex-end; padding: 0 6px; font-size: clamp(22px, 13cqw, 46px); font-weight: 300; line-height: 1; white-space: nowrap; overflow: hidden">{{ disp }}</div>
      <div style="flex: 1; min-height: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); grid-auto-rows: minmax(0, 1fr); gap: 8px">
        <button v-for="ky in keys" :key="ky.l" class="k num" :class="ky.cls" :aria-label="ky.aria" @click="tap(ky.l)">{{ ky.l }}</button>
      </div>
    </div>
  </WidgetFrame>
</template>
