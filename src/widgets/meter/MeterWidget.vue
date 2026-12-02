<script setup lang="ts">
/**
 * メーター (meter) — 2×1. バッテリー 82・ストレージ 61・メモリ 47 の3本.
 * Prototype: Main.dc.html section data-w="meter" (markup 1278–1286). 見本の値（端末の値は読まない。記録・設定・通信なし）.
 */
import { useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';

const props = defineProps<{ id: string }>();
useWidget(props.id);
</script>

<template>
  <WidgetFrame>
    <div class="in" style="flex-direction: column; justify-content: center; gap: 12px; padding-inline: 18px">
      <div class="mt"><svg class="i" role="img" aria-label="バッテリー" viewBox="0 0 24 24"><path d="M4 8h14v8H4zM20.5 10.5v3" /></svg><div class="mtb"><div style="width: 82%" /></div><span class="cap num" style="width: 20px; text-align: right">82</span></div>
      <div class="mt"><svg class="i" role="img" aria-label="ストレージ" viewBox="0 0 24 24"><path d="M5 6h14v12H5zM5 14h14M8 16.5h.1" /></svg><div class="mtb"><div style="width: 61%" /></div><span class="cap num" style="width: 20px; text-align: right">61</span></div>
      <div class="mt"><svg class="i" role="img" aria-label="メモリ" viewBox="0 0 24 24"><path d="M8 8h8v8H8zM10 4.5V8M14 4.5V8M10 16v3.5M14 16v3.5M4.5 10H8M4.5 14H8M16 10h3.5M16 14h3.5" /></svg><div class="mtb"><div style="width: 47%; background: var(--c2)" /></div><span class="cap num" style="width: 20px; text-align: right">47</span></div>
    </div>
  </WidgetFrame>
</template>
