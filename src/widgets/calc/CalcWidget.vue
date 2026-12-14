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
    <div class="in u-col u-g10">
      <div class="num u-flex u-je u-fw3 u-lh1 u-nowrap u-clip calc-disp" aria-live="polite">{{ disp }}</div>
      <div class="u-f1 u-minh0 u-grid u-g8 calc-keys">
        <button v-for="ky in keys" :key="ky.l" class="k num" :class="ky.cls" :aria-label="ky.aria" @click="tap(ky.l)">{{ ky.l }}</button>
      </div>
    </div>
  </WidgetFrame>
</template>

<style scoped>
.calc-disp { flex: 0 0 22%; align-items: flex-end; padding: 0 6px; font-size: clamp(22px, 13cqw, 46px); }
.calc-keys { grid-template-columns: repeat(4, minmax(0, 1fr)); grid-auto-rows: minmax(0, 1fr); }
</style>
