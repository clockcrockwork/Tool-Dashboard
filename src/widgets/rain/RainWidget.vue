<script setup lang="ts">
/** 傘 (rain) — 2×1, net: data. Prototype: Main.dc.html section data-w="rain" (markup 749–764), values `renderVals()` `wx`. */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { rainView } from './rain';
import { rainSample } from './sample';
import { BY_HOUR, useShownBy } from '../shared/time';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
/** 時の単位でしか変わらない（毎秒描き直さない、#30）. */
const hour = useShownBy(d, w.id, BY_HOUR);
const wx = computed(() => rainView(rainSample(w.cfg('demo')), new Date(hour.value).getHours()));
</script>

<template>
  <WidgetFrame>
    <div class="in u-ac u-g12">
      <svg class="i rn-icon" aria-hidden="true" viewBox="0 0 24 24"><path :d="wx.icon" /></svg>
      <div class="u-f1 u-minw0 u-flex u-col u-g3">
        <div class="u-ell u-fw5 rn-head">{{ wx.head }}</div>
        <div class="cap u-ell">{{ wx.sub }}</div>
        <div role="img" :aria-label="wx.label" class="u-grid u-g2 rn-bars">
          <span v-for="(rb, i) in wx.bars" :key="i" class="rn-bar" :style="{ height: rb.h, background: rb.c }" />
        </div>
      </div>
    </div>
  </WidgetFrame>
</template>

<style scoped>
.rn-bar { border-radius: 3px; }
.in { padding-inline: 16px; }
.rn-icon { width: min(44cqh, 52px); height: min(44cqh, 52px); stroke-width: 1.3; }
.rn-head { font-size: min(17cqh, 19px); line-height: 1.25; }
.rn-bars { grid-template-columns: repeat(12, minmax(0, 1fr)); align-items: end; height: min(17cqh, 22px); margin-top: 2px; }
</style>
