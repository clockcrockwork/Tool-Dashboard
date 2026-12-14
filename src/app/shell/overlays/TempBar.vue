<script setup lang="ts">
/** 一時利用の帯 `.tmpbar` 「‹ 戻る／名前／「ボード名」に追加」 (仕様書 2章「置かずに使う」). Markup: Main.dc.html 691. */
import { computed } from 'vue';
import { useDash } from '../../context';
import { defOf } from '../../registry/instances';
import { IC } from '../../parts/icons';
import Icon from '../../parts/LineIcon.vue';
import { collapse, placeTemp } from '../../store/overlays';
import { targetBoard } from '../../store/sheets';

const d = useDash();
const open = computed(() => !!d.ui.temp && d.ui.big === d.ui.temp);
const name = computed(() => (d.ui.temp && defOf(d.ui.temp) ? d.nameOf(d.ui.temp) : ''));
const place = computed(() => '「' + targetBoard(d).n + '」に追加');
</script>

<template>
  <div class="tmpbar" :class="{ open }"><button class="bk" @click="collapse(d)"><Icon :d="IC.back" />戻る</button><span class="tx">{{ name }}</span><button class="chip u-mh40 u-fw6 u-fs-m tmp-place" @click="placeTemp(d)">{{ place }}</button></div>
</template>

<style scoped>
.tmpbar { padding-left: 4px; }
.bk { margin-left: 0; padding: 0 10px 0 6px; }
.tmp-place { background: var(--a1); color: var(--on-a); }
</style>
