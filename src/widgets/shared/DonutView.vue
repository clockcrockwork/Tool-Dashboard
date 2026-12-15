<script setup lang="ts">
/**
 * ドーナツの表示部品（P4a）. 済みの割合の輪と、真ん中の「済み/全部」. 見た目はプロトタイプの `donut`（Main.dc.html markup 1110–1118）.
 */
import { computed } from 'vue';
import { ratioDonut } from './charts';

const props = defineProps<{ done: number; total: number }>();
const v = computed(() => ratioDonut(props.done, props.total));
</script>

<template>
  <div class="u-rel u-sq dn-ring">
    <svg aria-hidden="true" viewBox="0 0 100 100" class="u-w100 u-h100 dn-turn"><circle cx="50" cy="50" r="38" fill="none" stroke-width="12" class="dn-track" /><circle cx="50" cy="50" r="38" fill="none" stroke-width="12" stroke-linecap="round" :stroke-dasharray="v.dash" class="dn-arc" /></svg>
    <div class="num u-abs u-inset0 u-grid u-fw3 dn-center">{{ v.text }}</div>
  </div>
</template>

<style scoped>
.dn-ring { height: min(80cqh, 80cqw); }
.dn-turn { transform: rotate(-90deg); }
.dn-track { stroke: var(--fill2); }
.dn-arc { stroke: var(--c1); transition: stroke-dasharray var(--dur-4); }
.dn-center { place-items: center; font-size: min(22cqh, 22cqw); }
</style>
