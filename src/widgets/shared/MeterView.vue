<script setup lang="ts">
/**
 * メーターの表示部品（プロトタイプ Main.dc.html section data-w="meter" の `.mt` の行）. 取り先を知らず、行ごとの読み取り結果
 * （`Reading<Gauge>`）だけを受け取る。メーター（端末の状態）以外のウィジェットも、取り先を変えてこの表示を使える
 * （docs/lgd/data-feeds.md 3章）。
 *
 * 値が無いとき（読み込み中・読めない・失敗）は帯を空にし、数の代わりに記号を出す。見本の値で埋めない。
 */
import { meterText, type MeterRow } from './meter';

defineProps<{ rows: readonly MeterRow[] }>();
</script>

<template>
  <div class="in" style="flex-direction: column; justify-content: center; gap: 12px; padding-inline: 18px">
    <div v-for="r in rows" :key="r.key" class="mt" :title="r.label + '：' + meterText(r.reading).title" :data-meter="r.key" :data-state="r.reading.state">
      <svg class="i" role="img" :aria-label="r.label" viewBox="0 0 24 24"><path :d="r.icon" /></svg>
      <div class="mtb"><div :style="{ width: String(r.reading.value?.pct ?? 0) + '%', ...(r.color ? { background: r.color } : {}) }" /></div>
      <span class="cap num" style="width: 20px; text-align: right">{{ meterText(r.reading).num }}</span>
    </div>
  </div>
</template>
