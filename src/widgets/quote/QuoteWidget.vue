<script setup lang="ts">
/**
 * 名言 (quote) — 2×1. 左に大きな「「」、右に本文と人の名前（文字だけで伝える型）.
 * Prototype: Main.dc.html section data-w="quote" (markup 945–955). 受動（自分では動かない、記録なし）.
 */
import { useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { QUOTE } from './quote';

const props = defineProps<{ id: string }>();
useWidget(props.id);
</script>

<template>
  <WidgetFrame>
    <div class="in u-ac u-g14">
      <div aria-hidden="true" class="u-fn u-fw2 u-lh1 qt-mark">「</div>
      <div class="u-minw0">
        <div class="u-ell u-fw5 qt-text">{{ QUOTE.text }}</div>
        <div class="cap">{{ QUOTE.by }}</div>
      </div>
    </div>
  </WidgetFrame>
</template>

<style scoped>
.in { padding-inline: 18px; }
.qt-mark { font-size: min(58cqh, 22cqw); }
.qt-text { font-size: min(21cqh, 22px); }
</style>
