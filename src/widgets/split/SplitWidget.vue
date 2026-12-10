<script setup lang="ts">
/**
 * 割り勘 (split) — 2×2. Prototype: Main.dc.html section data-w="split" (markup 1390–1407); `spl`, `spX` (人数のステッパー:
 * 押し続けると0.5秒後から連続、PageUp/PageDown で10人) in `renderVals()` / `xVals()`. 仕様書 10章「割り勘」.
 * 記録は最後の入力（合計金額・人数・端数の単位、`data.ts`）。端数の扱いはウィジェット設定 `mode`.
 */
import { computed, onBeforeUnmount } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { SPLIT_N_MAX, SPLIT_N_MIN, type SplitData, type SplitUnit } from './data';
import { SPLIT_UNITS, splitMode, splitView } from './split';
import { splitBy, splitCopy, splitSetN, splitSetTotal, splitSetUnit } from './actions';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const sp = computed(() => w.data<SplitData>());
const view = computed(() => splitView(sp.value.total, sp.value.n, sp.value.unit, splitMode(w.cfg('mode'))));
const units = computed(() => SPLIT_UNITS.map(([u, l]) => ({ u, l, on: sp.value.unit === u })));

const by = (m: number): void => { splitBy(d, w.id, m); };

// ----- 押し続けると連続 (prototype stTap / stHold: 0.5 s, then every 90 ms) -----
let holdT: ReturnType<typeof setTimeout> | undefined;
let holdI: ReturnType<typeof setInterval> | undefined;
let held = false;
function endHold(): void {
  clearTimeout(holdT);
  clearInterval(holdI);
  window.removeEventListener('pointerup', endHold);
  window.removeEventListener('pointercancel', endHold);
}
function hold(e: PointerEvent, m: number): void {
  if (e.button) return;
  endHold();
  held = false;
  window.addEventListener('pointerup', endHold);
  window.addEventListener('pointercancel', endHold);
  holdT = setTimeout(() => { held = true; holdI = setInterval(() => { by(m); }, 90); }, 500);
}
function tap(m: number): void {
  if (held) { held = false; return; }
  by(m);
}
onBeforeUnmount(endHold);

function onTotal(e: Event): void {
  const el = e.target as HTMLInputElement;
  if (!splitSetTotal(d, w.id, el.value)) el.value = sp.value.total;
}
function onN(e: Event): void {
  splitSetN(d, w.id, (e.target as HTMLInputElement).value);
}
function onNKey(e: KeyboardEvent): void {
  e.stopPropagation();
  if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); by(e.key === 'PageUp' ? 10 : -10); }
}
const setUnit = (u: SplitUnit): void => { splitSetUnit(d, w.id, u); };
const copy = (): void => { void splitCopy(d, w.id); };
</script>

<template>
  <WidgetFrame>
    <div class="in" style="flex-direction: column; gap: 6px; padding: 14px 16px 8px">
      <div class="cvr"><input class="inp num" type="number" inputmode="numeric" min="0" aria-label="合計金額" placeholder="合計金額" :value="sp.total" style="font-size: var(--fs-xl)" @input="onTotal" @keydown.stop><span class="cap" style="flex: none">円</span></div>
      <div class="fld" style="min-height: 44px"><span>人数</span><div class="stp" role="group" aria-label="人数"><button class="sg" aria-label="人数を減らす" :disabled="sp.n <= SPLIT_N_MIN" @click="tap(-1)" @pointerdown="hold($event, -1)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M6 12h12" /></svg></button><input class="stv num" type="number" inputmode="numeric" min="1" max="99" aria-label="人数" :value="String(sp.n)" @input="onN" @keydown="onNKey"><span class="stu" aria-hidden="true">人</span><button class="sg" aria-label="人数を増やす" :disabled="sp.n >= SPLIT_N_MAX" @click="tap(1)" @pointerdown="hold($event, 1)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M6 12h12M12 6v12" /></svg></button></div></div>
      <div style="flex: 1; min-height: 0; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center">
        <div class="cap">1人あたり</div>
        <div class="num" aria-live="polite" style="font-size: min(22cqh, 40px); font-weight: 300; line-height: 1.15">{{ view.each }}<span class="cap" style="margin-left: 4px">円</span></div>
        <div class="cap num">{{ view.note }}</div>
      </div>
      <div class="ab show">
        <button v-for="su in units" :key="su.u" class="abb" :class="su.on ? 'on' : ''" :aria-pressed="su.on" style="font-size: var(--fs-m)" @click="setUnit(su.u)">{{ su.l }}</button>
        <span class="abs" />
        <button class="abb" aria-label="結果をコピー" @click="copy"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M9 9h10v10H9zM5 15V5h10" /></svg></button>
      </div>
    </div>
  </WidgetFrame>
</template>
