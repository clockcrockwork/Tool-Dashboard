<script setup lang="ts">
/**
 * 日の出・日の入り (sun) — 2×1. 一文＋時刻＋24時間の帯、縦2で太陽の通り道と3つの数、縦3以上・大きく表示で7日間（仕様書 11章）.
 * Prototype: Main.dc.html section data-w="sun" (markup 765–797), values `renderVals()` `sunV` and `sunAt()`, `pq.sun` in `xVals()`.
 *
 * - 端末の中の計算だけ（通信しない。接続の点を出さない、登録の `net` なし）。描き直しは表示中だけ、分の単位（`useShownBy`、登録の `refresh`）。
 * - 場所は設定「場所」（`cfg.loc`）。「現在地」の位置は保存しない（`status.ts` の runtime）。許可のお願いは共通の仕組み（`askPerm`）で、
 *   共通の枠が中身の置き換えに出す（登録の `perm: ['geo']`）。
 * - 出ていない段（縦2・縦3）は要素を作らず、計算もしない（`sunTiers`）。
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { BY_MINUTE, useShownBy } from '../shared/time';
import { sunTiers, sunView, sunWhere } from './sun';
import { sunRuntime, useSunGeo } from './status';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const rt = sunRuntime(d);
/** 太陽の位置と「まで」は分の単位（`sunView` は時・分だけを読む。毎秒描き直さない、#30）. */
const now = useShownBy(d, w.id, BY_MINUTE);
const tiers = computed(() => {
  const temp = d.ui.temp === w.id;
  const big = d.ui.big === w.id && (!d.g.off[w.id] || temp);
  const def = w.def.ts ?? w.def.s;
  const pos = d.layout.value.pos[w.id];
  const cells = temp || !pos ? { w: def[0], h: def[1] } : { w: pos.w, h: pos.h };
  return sunTiers(cells, big, temp);
});
const sun = computed(() => sunView(now.value, sunWhere(w.cfg('loc'), rt.geo), tiers.value));
useSunGeo(d, w.id, () => w.cfg('loc'));
</script>

<template>
  <WidgetFrame>
    <div class="in u-col u-jc u-g10">
      <div class="u-flex u-ac u-g12 u-fn">
        <svg class="i sun-icon" aria-hidden="true" viewBox="0 0 24 24"><path :d="sun.icon" /></svg>
        <div class="u-f1 u-minw0 u-flex u-col u-g3">
          <div class="u-ell u-fw5 sun-head">{{ sun.head }}</div>
          <div class="cap num u-ell">{{ sun.sub }}</div>
          <div class="sunb" role="img" :aria-label="sun.label" :style="{ background: sun.band }"><span class="tk sun-q1" /><span class="tk sun-q2" /><span class="tk sun-q3" /><span class="nw" :style="{ left: sun.nowL }" /></div>
        </div>
      </div>
      <div v-if="sun.t2" class="u-f1 u-minh0 u-flex u-col u-g8 sun-more">
        <span class="cap u-fn">{{ sun.place }}</span>
        <svg class="sunarc" viewBox="0 0 240 84" role="img" :aria-label="sun.arcLabel">
          <line x1="0" x2="240" :y1="sun.aHy" :y2="sun.aHy" class="sun-hz" />
          <path :d="sun.aAll" class="sun-path" />
          <path :d="sun.aUp" class="sun-up" />
          <circle :cx="sun.aCx" :cy="sun.aCy" r="6" class="sun-dot" :style="{ fill: sun.aDot }" />
          <text :x="sun.aRx" :y="sun.aTy">{{ sun.aRt }}</text><text :x="sun.aSx" :y="sun.aTy">{{ sun.aSt }}</text>
        </svg>
        <div class="sung">
          <div v-for="sx in sun.stats" :key="sx.l"><span class="cap">{{ sx.l }}</span><b>{{ sx.v }}</b><span class="cap">{{ sx.s }}</span></div>
        </div>
      </div>
      <div v-if="sun.t3" class="sunw" aria-label="7日間の日の出と日の入り" role="group">
        <div v-for="(sd, i) in sun.week" :key="i" class="sunr"><span class="cap">{{ sd.l }}</span><span class="sunb" aria-hidden="true" :style="{ background: sd.band }" /><span class="num"><span class="vh">日の出</span>{{ sd.r }}</span><span class="num"><span class="vh">日の入り</span>{{ sd.s }}</span></div>
      </div>
    </div>
  </WidgetFrame>
</template>

<style scoped>
.sun-dot { stroke: var(--sun-d); stroke-width: 2; }
.in { padding: 12px 16px; }
.sun-icon { width: min(44cqh, 52px); height: min(44cqh, 52px); stroke-width: 1.3; }
.sun-head { font-size: min(17cqh, 19px); line-height: 1.25; }
.sun-q1 { left: 25%; }
.sun-q2 { left: 50%; }
.sun-q3 { left: 75%; }
.sun-more { padding-top: 10px; box-shadow: inset 0 1px 0 var(--fill2); }
.sun-hz { stroke: var(--fill2); stroke-width: 1.5; }
.sun-path { fill: none; stroke: var(--mut); stroke-width: 1.5; stroke-dasharray: 2 4; opacity: .55; }
.sun-up { fill: none; stroke: var(--sun-d); stroke-width: 2.5; stroke-linecap: round; }
</style>
