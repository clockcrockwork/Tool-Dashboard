<script setup lang="ts">
/**
 * 円グラフ (pie) — 2×1. 仕事45%・学習30%・休憩25% の円と凡例.
 * Prototype: Main.dc.html section data-w="pie" (markup 1097–1108). 見本の値（記録・設定・通信なし）.
 */
import { useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';

const props = defineProps<{ id: string }>();
useWidget(props.id);
</script>

<template>
  <WidgetFrame>
    <div class="in" style="align-items: center; justify-content: center; gap: 18px">
      <div role="img" aria-label="仕事45% 学習30% 休憩25%" style="height: min(78cqh, 42cqw); aspect-ratio: 1; flex: none; border-radius: 50%; background: conic-gradient(var(--c1) 0 45%, var(--c2) 45% 75%, var(--fill2) 75% 100%); box-shadow: inset 0 0 0 1px var(--line)" />
      <div class="num" style="display: grid; grid-template-columns: auto auto auto; gap: 6px 8px; align-items: center; font-size: var(--fs-s)">
        <span class="pt" style="background: var(--c1)" /><span>仕事</span><span class="mut">45</span>
        <span class="pt" style="background: var(--c2)" /><span>学習</span><span class="mut">30</span>
        <span class="pt" style="background: var(--fill2)" /><span>休憩</span><span class="mut">25</span>
      </div>
    </div>
  </WidgetFrame>
</template>
