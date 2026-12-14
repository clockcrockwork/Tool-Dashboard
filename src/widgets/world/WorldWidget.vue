<script setup lang="ts">
/** 世界時計 (world) — 2×1. 都市と時刻の行. Prototype: Main.dc.html section data-w="world"; `world` in `renderVals()`. */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { BY_MINUTE, useShownBy } from '../shared/time';
import { worldRows } from './world';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
/** 時:分だけを出すので分の単位（毎秒描き直さない、#30）. */
const now = useShownBy(d, w.id, BY_MINUTE);
const rows = computed(() => worldRows(new Date(now.value)));
</script>

<template>
  <WidgetFrame>
    <div class="in u-col u-jc">
      <div v-for="wc in rows" :key="wc.n" class="u-flex u-ab u-jb wd-city"><span class="u-fs-m">{{ wc.n }}</span><span class="num u-fs-xl u-fw3">{{ wc.t }}</span></div>
    </div>
  </WidgetFrame>
</template>

<style scoped>
.in { padding-inline: 18px; }
.wd-city { min-height: 34px; }
</style>
