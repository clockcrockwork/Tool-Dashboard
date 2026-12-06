<script setup lang="ts">
/**
 * 税込・税抜 (tax) — 2×2. Prototype: Main.dc.html section data-w="tax" (markup 1409–1427); `tx`, `rates`, `rnd` in `renderVals()`.
 * 仕様書 10章「税込・税抜」. 記録は最後の入力（金額・向き・選んだ税率、`data.ts`）。税率の一覧と丸め方はウィジェット設定.
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import type { TaxData, TaxDir } from './data';
import { TAX_DIRS } from './tax';
import { taxCopy, taxSetDir, taxSetRate, taxSetValue, taxViewOf } from './actions';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const tx = computed(() => w.data<TaxData>());
const view = computed(() => taxViewOf(d, w.id));
const dirs = computed(() => TAX_DIRS.map(([k, l]) => ({ k, l, on: tx.value.dir === k })));
const rates = computed(() => view.value.rates.map((r, i) => ({ i, l: String(r) + '%', on: r === view.value.rate })));

function onValue(e: Event): void {
  const el = e.target as HTMLInputElement;
  if (!taxSetValue(d, w.id, el.value)) el.value = tx.value.v;
}
const setDir = (k: TaxDir): void => { taxSetDir(d, w.id, k); };
const setRate = (i: number): void => { taxSetRate(d, w.id, i); };
const copy = (): void => { void taxCopy(d, w.id); };
</script>

<template>
  <WidgetFrame heading="税込・税抜の計算">
    <div class="in" style="flex-direction: column; gap: 8px; padding: 14px 16px 8px">
      <div class="seg" role="group" aria-label="計算の向き" style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); flex: none">
        <button v-for="td in dirs" :key="td.k" class="sg" :class="td.on ? 'on' : ''" :aria-pressed="td.on" style="font-size: var(--fs-m)" @click="setDir(td.k)">{{ td.l }}</button>
      </div>
      <div class="cvr"><input class="inp num" type="number" inputmode="numeric" min="0" :aria-label="view.inLabel" :placeholder="view.inLabel" :value="tx.v" style="font-size: var(--fs-xl)" @input="onValue" @keydown.stop><span class="cap" style="flex: none">円</span></div>
      <div class="ires" aria-live="polite" style="flex: 1; min-height: 0; align-content: center">
        <span class="cap">{{ view.l1 }}</span><span class="v big">{{ view.v1 }}</span>
        <span class="cap">{{ view.l2 }}</span><span class="v">{{ view.v2 }}</span>
        <span class="cap">消費税</span><span class="v">{{ view.v3 }}</span>
      </div>
      <div class="ab show">
        <button v-for="tr in rates" :key="tr.i" class="abb" :class="tr.on ? 'on' : ''" :aria-pressed="tr.on" style="font-size: var(--fs-m)" @click="setRate(tr.i)">{{ tr.l }}</button>
        <span class="abs" />
        <button class="abb" aria-label="結果をコピー" @click="copy"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M9 9h10v10H9zM5 15V5h10" /></svg></button>
      </div>
    </div>
  </WidgetFrame>
</template>
