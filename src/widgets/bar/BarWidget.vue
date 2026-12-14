<script setup lang="ts">
/**
 * 棒グラフ (bar) — 3×2. 見出し「集中時間」と合計、月〜日の7本（今日の棒だけ強い色）.
 * Prototype: Main.dc.html section data-w="bar" (markup 980–993, script 4400–4404). 見本の値（記録・設定・通信なし）.
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { barCols, barTotal } from '../shared/charts';
import { BY_DAY, useShownBy } from '../shared/time';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
/** 「今日」の棒は日の単位でしか変わらない（毎秒描き直さない、#30）. */
const now = useShownBy(d, w.id, BY_DAY);
const cols = computed(() => barCols(new Date(now.value)));
const total = barTotal();
</script>

<template>
  <WidgetFrame>
    <div class="in u-col u-g10">
      <div class="u-flex u-ab u-jb"><span class="cap">集中時間</span><span class="num u-fs-xl u-fw3">{{ total }}<span class="mut u-fs-s bar-unit">h</span></span></div>
      <div class="u-f1 u-minh0 u-grid u-cols7 u-g10">
        <div v-for="b in cols" :key="b.l" class="u-flex u-col u-g6 u-minh0">
          <div class="u-f1 u-minh0 u-flex bar-cols"><div class="bar" :class="{ on: b.on }" :title="b.tip" :style="{ height: b.h }" /></div>
          <span class="mut u-fs-xs u-tc">{{ b.l }}</span>
        </div>
      </div>
    </div>
  </WidgetFrame>
</template>

<style scoped>
.in { padding: 16px 18px; }
.bar-unit { margin-left: 2px; }
.bar-cols { align-items: flex-end; }
</style>
