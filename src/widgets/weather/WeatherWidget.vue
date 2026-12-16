<script setup lang="ts">
/**
 * 天気 (weather) — 2×1, net: data. 朝・昼・夜＋湿度、縦2以上で3時間ごと、縦2以上かつ横3以上または縦3以上で週間.
 * Prototype: Main.dc.html section data-w="weather" (markup 723–747), values `renderVals()` `wd`.
 * 設定「データ」（P4b、docs/lgd/p4.md）: 見本（既定。段は約1秒の下書きのあとに出す模擬）・Open-Meteo（`feed.ts`）.
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { stateClass, stateText, weatherTiers, weatherView } from './weather';
import { forecastView } from './forecast';
import { useForecast, whyText } from './feed';
import { retryWeather, useWeatherTiers, weatherRuntime } from './status';
import { BY_HOUR, BY_MINUTE, useShownBy } from '../shared/time';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const rt = weatherRuntime(d);
const tiers = computed(() => {
  const def = w.def.s;
  const pos = d.layout.value.pos[w.id];
  return weatherTiers(pos ? { w: pos.w, h: pos.h } : { w: def[0], h: def[1] }, !!d.g.off[w.id]);
});
const feed = useForecast(d, w.id);
// 見本の段のデータは表示中のときだけ取りに行き・更新する（status.ts）. unmount で止まる。Open-Meteo のときは模擬しない.
const place = useWeatherTiers(d, w.id, () => tiers.value, { on: () => !feed.live.value });
/** 予報は時の単位、失敗の「最終更新」は分の単位でしか変わらない（毎秒描き直さない、#30）. */
const hour = useShownBy(d, w.id, BY_HOUR);
const minute = useShownBy(d, w.id, BY_MINUTE);
const unitF = computed(() => w.cfg('unit') === '°F');
const v = computed(() => {
  const f = feed.forecast.value;
  if (!feed.live.value) return weatherView(new Date(hour.value), unitF.value, tiers.value, place.ready);
  // Open-Meteo で予報がまだ無い（読み込み中・失敗）: 見本の値を覆いの下にも置かない（見本を本物に見せない）.
  if (!f) return { parts: [], hum: '—', hoursWait: false, hoursOn: false, weekWait: false, weekOn: false, hours: [], week: [] };
  return forecastView(f, hour.value, unitF.value, tiers.value);
});
const st = computed(() => (feed.live.value ? feed.state.value : rt.st));
const stc = computed(() => stateClass(st.value));
const msg = computed(() => {
  const why = feed.why.value;
  if (why && st.value === 'err') return whyText(why);
  return stateText(st.value, st.value === 'err' ? minute.value : 0, feed.live.value ? feed.last.value : undefined);
});
/** 「もう一度」. 取得先の URL を使えないときは「設定を開く」（feed.why）. */
const retry = (): void => {
  if (feed.why.value === 'url') Object.assign(d.ui, { edit: true, sel: w.id, panel: 'widget', big: null });
  else if (feed.live.value) feed.retry();
  else retryWeather(d);
};
</script>

<template>
  <WidgetFrame :state-class="stc" :st-msg="msg[0]" :st-act="msg[1]" :st-sub="msg[2]" :connected="feed.live.value" :kept="!feed.live.value || !!feed.forecast.value" @retry="retry">
    <div class="in u-col u-jc u-g10">
      <div class="u-flex u-ac u-g8">
        <div v-for="wp in v.parts" :key="wp.l" class="wcol u-f1"><span class="cap">{{ wp.l }}</span><svg class="i wx-icon" role="img" :aria-label="wp.a" viewBox="0 0 24 24"><path :d="wp.d" /></svg><span class="num u-fs-xl u-fw3 wx-val">{{ wp.t }}</span></div>
        <div class="wcol whum u-fn"><span class="cap">湿度</span><svg class="i u-mut wx-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3.5c3.2 4 5.5 6.9 5.5 10a5.5 5.5 0 0 1-11 0c0-3.1 2.3-6 5.5-10z" /></svg><span class="num u-fs-xl u-fw3 wx-val">{{ v.hum }}</span></div>
      </div>
      <div v-if="v.hoursWait" class="skl" role="status" aria-label="3時間ごとの天気を読み込み中" />
      <div v-if="v.hoursOn" class="u-grid u-g2 wx-hours">
        <div v-for="(wh, i) in v.hours" :key="i" class="wcol"><span class="cap num">{{ wh.l }}</span><svg class="i u-i18" role="img" :aria-label="wh.a" viewBox="0 0 24 24"><path :d="wh.d" /></svg><span class="num u-fs-m">{{ wh.t }}</span></div>
      </div>
      <div v-if="v.weekWait" class="skl" role="status" aria-label="週間天気を読み込み中" />
      <div v-if="v.weekOn" class="u-grid u-cols7 u-g2 wx-days">
        <div v-for="(ww, i) in v.week" :key="i" class="wcol"><span class="cap">{{ ww.l }}</span><svg class="i u-i18" role="img" :aria-label="ww.a" viewBox="0 0 24 24"><path :d="ww.d" /></svg><span class="num u-fs-m">{{ ww.hi }}</span><span class="cap num">{{ ww.lo }}</span></div>
      </div>
    </div>
  </WidgetFrame>
</template>

<style scoped>
.in { padding: 12px 16px; }
.wx-icon { width: 26px; height: 26px; stroke-width: 1.4; }
.wx-val { line-height: 1.2; }
.whum { padding-left: 12px; box-shadow: inset 1px 0 0 var(--fill2); }
.wx-hours { grid-template-columns: repeat(8, minmax(0, 1fr)); padding-top: 10px; box-shadow: inset 0 1px 0 var(--fill2); }
.wx-days { padding-top: 10px; box-shadow: inset 0 1px 0 var(--fill2); }
</style>
