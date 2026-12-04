<script setup lang="ts">
/**
 * メーター (meter) — 2×1. 端末の状態（バッテリー・ストレージ・メモリ）を表示する（利用者の決定 2026-12-03）。
 * Prototype: Main.dc.html section data-w="meter" (markup 1278–1286). 見た目はプロトタイプのまま、値は端末から読む。
 * 表示は共通の `MeterView`、取り先は `device.ts` のフィード（docs/lgd/data-feeds.md）。記録・設定・通信なし。
 * ストレージの行は「大きな記録」（`navigator.storage.estimate()`、IndexedDB など）に絞り、ダッシュボードの設定と記録の保存先
 * （localStorage、約5MB）は「設定の保存先」の行で別に出す（利用者の決定 2026-12-04 U7。プロトタイプは3行）。
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { useFeed } from '../shared/feed';
import MeterView from '../shared/MeterView.vue';
import type { MeterRow } from '../shared/meter';
import { batteryFeed, memoryFeed, storageFeed } from './device';
import { settingsStoreFeed } from './settings-store';

const props = defineProps<{ id: string }>();
useWidget(props.id);
const d = useDash();
const battery = useFeed(d, props.id, batteryFeed());
const storage = useFeed(d, props.id, storageFeed());
const memory = useFeed(d, props.id, memoryFeed());
const settings = useFeed(d, props.id, settingsStoreFeed(d));

const rows = computed<MeterRow[]>(() => [
  { key: 'battery', label: 'バッテリー', icon: 'M4 8h14v8H4zM20.5 10.5v3', reading: battery.value },
  { key: 'storage', label: '大きな記録', icon: 'M5 6h14v12H5zM5 14h14M8 16.5h.1', reading: storage.value },
  { key: 'settings', label: '設定の保存先', icon: 'M7 4h7l4 4v12H7zM14 4v4h4M10 12h5M10 15.5h5', reading: settings.value },
  { key: 'memory', label: 'メモリ', icon: 'M8 8h8v8H8zM10 4.5V8M14 4.5V8M10 16v3.5M14 16v3.5M4.5 10H8M4.5 14H8M16 10h3.5M16 14h3.5', color: 'var(--c2)', reading: memory.value },
]);
</script>

<template>
  <WidgetFrame>
    <MeterView :rows="rows" />
  </WidgetFrame>
</template>
