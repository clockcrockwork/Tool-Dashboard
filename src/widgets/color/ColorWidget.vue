<script setup lang="ts">
/**
 * カラーピッカー (color) — 3×2. Prototype: Main.dc.html section data-w="color" (markup 1040–1061); `hex`, `presets`, `setHue`,
 * `setSat`, `setLit`, `copyHex` in `renderVals()` / `xVals()`. 記録は最後の色相・彩度・明度（`data.ts`）.
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import type { ColorData } from './data';
import { colorView, presets } from './color';
import { colorCopy, colorPreset, colorSet } from './actions';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const c = computed(() => w.data<ColorData>());
const view = computed(() => colorView(c.value));
const swatches = presets();

const set = (k: keyof ColorData, e: Event): void => { colorSet(d, w.id, k, Number((e.target as HTMLInputElement).value)); };
const pick = (h: number): void => { colorPreset(d, w.id, h); };
const copy = (): void => { void colorCopy(d, w.id); };
</script>

<template>
  <WidgetFrame>
    <div class="in" style="gap: 16px; padding: 16px">
      <div style="flex: 0 0 34%; min-width: 0; display: flex; flex-direction: column; gap: 8px">
        <div aria-hidden="true" :style="{ flex: '1', minHeight: '0', borderRadius: 'var(--r3)', background: view.hex, border: '1px solid var(--line)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,.4)' }" />
        <button class="chip num" aria-label="カラーコードをコピー" style="padding: 0 10px; font-size: var(--fs-m)" @click="copy">{{ view.hex }}<svg class="i" aria-hidden="true" viewBox="0 0 24 24" style="width: 16px; height: 16px"><path d="M9 9h10v10H9zM5 15V5h10" /></svg></button>
      </div>
      <div style="flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: space-between">
        <div>
          <input class="rg" type="range" min="0" max="360" aria-label="色相" :value="c.hue" style="background: linear-gradient(90deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)" @input="set('hue', $event)">
          <input class="rg" type="range" min="0" max="100" aria-label="彩度" :value="c.sat" :style="{ background: 'linear-gradient(90deg, ' + view.satA + ', ' + view.satB + ')' }" @input="set('sat', $event)">
          <input class="rg" type="range" min="0" max="100" aria-label="明度" :value="c.lit" :style="{ background: 'linear-gradient(90deg, #000, ' + view.litM + ', #fff)' }" @input="set('lit', $event)">
        </div>
        <div style="display: flex; gap: 8px; flex-wrap: wrap">
          <button v-for="p in swatches" :key="p.h" class="sq" :aria-label="p.label" :style="{ background: p.bg }" @click="pick(p.h)" />
        </div>
      </div>
    </div>
  </WidgetFrame>
</template>
