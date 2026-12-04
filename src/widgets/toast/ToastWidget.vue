<script setup lang="ts">
/**
 * トースト通知 (toast) — 2×1. 3つの発火ボタン（お知らせ・完了・警告）.
 * Prototype: Main.dc.html section data-w="toast"; `tInfo`, `tOk`, `tWarn` in `xVals()`.
 * 出すのは共通のトースト（`d.toast`）。表示位置・表示秒数の設定は共通のトーストの仕組みが読む（ToastStack・`Dashboard.toast`）.
 */
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { TOAST_FIRES } from './toast';

const props = defineProps<{ id: string }>();
const d = useDash();
useWidget(props.id);
</script>

<template>
  <WidgetFrame>
    <div class="in" style="align-items: center; justify-content: space-evenly; gap: 8px">
      <button v-for="f in TOAST_FIRES" :key="f.kind" class="btn" :aria-label="f.label" style="width: 52px; height: 52px" @click="d.toast(f.text, f.kind)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24" style="width: 24px; height: 24px"><path :d="f.d" /></svg></button>
    </div>
  </WidgetFrame>
</template>
