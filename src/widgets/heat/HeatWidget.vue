<script setup lang="ts">
/**
 * ヒートマップ (heat) — 3×1. 直近20週（140マス、7行）の活動量を4段の濃さで.
 * Prototype: Main.dc.html section data-w="heat" (markup 1137–1143, script 4430–4435). 見本の値（決まった式。記録・設定・通信なし）.
 */
import { useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { HEAT_COLORS, heatLevels } from '../shared/charts';

const props = defineProps<{ id: string }>();
useWidget(props.id);
const cells = heatLevels().map(v => HEAT_COLORS[v] ?? HEAT_COLORS[0]);
</script>

<template>
  <WidgetFrame>
    <div class="in" style="align-items: center; justify-content: flex-end; overflow: hidden">
      <div class="hm" role="img" aria-label="直近20週の活動量">
        <span v-for="(c, i) in cells" :key="i" :style="{ background: c }" />
      </div>
    </div>
  </WidgetFrame>
</template>
