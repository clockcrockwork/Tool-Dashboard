<script setup lang="ts">
/**
 * グラフの値が無い・読めないときの1行（P4a）. 値を作り足さない（見本で埋めない、data-feeds.md 1章）ので、グラフの代わりに理由を出す。
 * 読み込み中は何も書かない（一瞬で終わる表の読み込みで文字がちらつかないように）.
 */
import { computed } from 'vue';
import type { FeedState } from './feed';

const props = defineProps<{ state: FeedState; note?: string | undefined; empty: boolean }>();
const text = computed(() => {
  if (props.state === 'load') return '';
  if (props.state === 'ok') return props.empty ? props.note ?? '値がありません。設定の「データ」で値を入れてください' : '';
  return props.note ?? (props.state === 'none' ? 'この環境では読めません' : '値を読めません');
});
</script>

<template>
  <p class="cap u-tc chart-note" :data-state="state">{{ text }}</p>
</template>

<style scoped>
.chart-note { margin: auto 0; }
</style>
