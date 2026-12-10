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
    <div class="in" style="flex-direction: column; gap: 10px; padding: 16px 18px">
      <div style="display: flex; align-items: baseline; justify-content: space-between"><span class="cap">集中時間</span><span class="num" style="font-size: var(--fs-xl); font-weight: 300">{{ total }}<span class="mut" style="font-size: var(--fs-s); margin-left: 2px">h</span></span></div>
      <div style="flex: 1; min-height: 0; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 10px">
        <div v-for="b in cols" :key="b.l" style="display: flex; flex-direction: column; gap: 6px; min-height: 0">
          <div style="flex: 1; min-height: 0; display: flex; align-items: flex-end"><div class="bar" :class="{ on: b.on }" :title="b.tip" :style="{ height: b.h }" /></div>
          <span class="mut" style="font-size: var(--fs-xs); text-align: center">{{ b.l }}</span>
        </div>
      </div>
    </div>
  </WidgetFrame>
</template>
