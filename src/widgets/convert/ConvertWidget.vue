<script setup lang="ts">
/**
 * 単位換算 (convert) — 2×2. Prototype: Main.dc.html section data-w="convert" (markup 1196–1209); `cv`, `cvOut`, `setCvCat`,
 * `setCvIn`, `cvSwap` in `renderVals()`. 種類・入力・入れ替えは保存しない（`status.ts`）.
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { convertView, cvSetCat, cvSetInput, cvSwap, isCvCat } from './convert';
import { cvOf, cvUpdate } from './status';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const s = computed(() => cvOf(d, w.id));
const view = computed(() => convertView(s.value));

function onCat(e: Event): void {
  const v = (e.target as HTMLSelectElement).value;
  if (isCvCat(v)) cvUpdate(d, w.id, x => cvSetCat(x, v));
}
function onInput(e: Event): void {
  const el = e.target as HTMLInputElement;
  cvUpdate(d, w.id, x => cvSetInput(x, el.value));
}
const swap = (): void => { cvUpdate(d, w.id, cvSwap); };
</script>

<template>
  <WidgetFrame>
    <div class="in" style="flex-direction: column; justify-content: center; gap: 8px">
      <select class="inp" aria-label="種類" :value="s.cat" @change="onCat">
        <option value="len">長さ</option>
        <option value="wt">重さ</option>
        <option value="temp">温度</option>
        <option value="data">データ</option>
      </select>
      <div class="cvr"><input class="inp num" type="number" inputmode="decimal" aria-label="入力値" :value="s.input" @input="onInput" @keydown.stop><span class="cap" style="width: 34px; flex: none">{{ view.from }}</span></div>
      <div class="cvr"><button class="btn" aria-label="単位を入れ替え" @click="swap"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M8 5v14M8 19l-3.5-3.5M8 19l3.5-3.5M16 19V5M16 5l-3.5 3.5M16 5l3.5 3.5" /></svg></button><div aria-hidden="true" style="flex: 1; height: 1px; background: var(--fill2)" /></div>
      <div class="cvr"><output class="num" style="flex: 1; min-width: 0; padding-left: 14px; font-size: var(--fs-2xl); font-weight: 300; white-space: nowrap; overflow: hidden">{{ view.out }}</output><span class="cap" style="width: 34px; flex: none">{{ view.to }}</span></div>
    </div>
  </WidgetFrame>
</template>
