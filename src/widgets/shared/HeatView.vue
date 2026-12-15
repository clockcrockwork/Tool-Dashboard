<script setup lang="ts">
/**
 * ヒートマップの表示部品（P4a）. 濃さ 0〜3 のマスを7行で、古い順に左上から縦に並べる. 見た目はプロトタイプの `heat`
 * （Main.dc.html markup 1137–1143）.
 */
import { computed } from 'vue';
import { HEAT_COLORS } from './charts';

const props = defineProps<{ levels: readonly number[]; label: string }>();
const cells = computed(() => props.levels.map(v => HEAT_COLORS[v] ?? HEAT_COLORS[0]));
</script>

<template>
  <div class="hm" role="img" :aria-label="label">
    <span v-for="(c, i) in cells" :key="i" :style="{ background: c }" />
  </div>
</template>
