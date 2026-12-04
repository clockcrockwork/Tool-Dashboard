<script setup lang="ts">
/**
 * サイコロ (dice) — 1×1. 面全体がボタンで、押すと振る（大きな出目＋`d6`）.
 * Prototype: Main.dc.html section data-w="dice"; `dice`, `diceLabel`, `rollDice` in `renderVals()`.
 * 面の数は設定 `sides`（6・10・20）。乱数は crypto.getRandomValues。出目は保存しない（status.ts）。受動（登録の `run: 'none'`）.
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { diceView, sidesOf } from './dice';
import { diceOf, rollDice } from './status';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const v = computed(() => diceView(diceOf(d, w.id), sidesOf(w.cfg('sides'))));
</script>

<template>
  <WidgetFrame>
    <button aria-label="サイコロを振る" style="position: absolute; inset: 0; width: 100%; appearance: none; border: 0; background: none; cursor: pointer; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px" @click="rollDice(d, w.id)"><span class="num" aria-live="polite" style="font-size: min(50cqh, 50cqw); font-weight: 200; line-height: 1">{{ v.n }}</span><span class="cap num">{{ v.label }}</span></button>
  </WidgetFrame>
</template>
