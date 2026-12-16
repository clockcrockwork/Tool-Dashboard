<script setup lang="ts">
/**
 * 傘 (rain) — 2×1, net: data. Prototype: Main.dc.html section data-w="rain" (markup 749–764), values `renderVals()` `wx`.
 * 設定「データ」（P4b、docs/lgd/p4.md）: 見本（既定。設定「サンプル」の降り方）・Open-Meteo（天気と同じ予報、`../weather/feed.ts`）.
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { rainView } from './rain';
import { rainSample } from './sample';
import { forecastRain } from '../weather/forecast';
import { useForecast, whyText } from '../weather/feed';
import { stateClass, stateText } from '../weather/weather';
import { BY_HOUR, useShownBy } from '../shared/time';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const feed = useForecast(d, w.id);
/** 時の単位でしか変わらない（毎秒描き直さない、#30）. */
const hour = useShownBy(d, w.id, BY_HOUR);
const wx = computed(() => {
  const f = feed.forecast.value;
  if (!feed.live.value) return rainView(rainSample(w.cfg('demo')), new Date(hour.value).getHours());
  if (!f) return null;
  const r = forecastRain(f, hour.value);
  return r.rain.length ? rainView(r.rain, r.hr) : null;
});
/** 予報はあるが、この先の降水量が無い（古すぎる前回の内容）: 作り足さずに失敗として出す. */
const st = computed(() => {
  if (!feed.live.value) return 'ok' as const;
  const s = feed.state.value;
  return s === 'ok' && !wx.value ? 'err' as const : s;
});
const stc = computed(() => stateClass(st.value));
const msg = computed(() => {
  const why = feed.why.value;
  return why && st.value === 'err' ? whyText(why) : stateText(st.value, 0, feed.last.value);
});
/** 「もう一度」. 取得先の URL を使えないときは「設定を開く」（feed.why）. */
const retry = (): void => {
  if (feed.why.value === 'url') Object.assign(d.ui, { edit: true, sel: w.id, panel: 'widget', big: null });
  else feed.retry();
};
</script>

<template>
  <WidgetFrame :state-class="stc" :st-msg="msg[0]" :st-act="msg[1]" :st-sub="msg[2]" :connected="feed.live.value" :kept="!feed.live.value || !!feed.forecast.value" @retry="retry">
    <div v-if="wx" class="in u-ac u-g12">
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
