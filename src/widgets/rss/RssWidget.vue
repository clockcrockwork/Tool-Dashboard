<script setup lang="ts">
/**
 * RSS (rss) — 3×3, net: data. フィードの切替チップ＋選んだフィードの行（行の領域だけを縦に送る）.
 * Prototype: Main.dc.html section data-w="rss" (markup 1021–1039), values `renderVals()` `feeds` `feedItems`.
 *
 * - 見本のデータ（接続の点で見本と示す）。取得・更新は表示中だけ（`status.ts`・`../shared/source.ts`、登録の `refresh`）。
 * - 5つの状態は共通の枠の覆い（`stateClass`）。選んでいるフィードは記録（`data.ts`）に名前で保存する（利用者の決定 2026-12-04 U4。プロトタイプは保存しない）。
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { stateClass, stateText } from '../weather/weather';
import { rssView } from './rss';
import { RSS_KEY, retryRss, rssFeedOf, rssSource, setRssFeed } from './status';
import { BY_MINUTE, useShownBy } from '../shared/time';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const place = rssSource.use(d, w.id, () => RSS_KEY);
const v = computed(() => rssView(place.val, rssFeedOf(d, w.id)));
const stc = computed(() => stateClass(place.st));
/** 失敗の「最終更新」は分の単位（毎秒描き直さない、#30）. */
const minute = useShownBy(d, w.id, BY_MINUTE);
const st = computed(() => stateText(place.st, place.st === 'err' ? minute.value : 0));
</script>

<template>
  <WidgetFrame heading="RSS ピッカー" :state-class="stc" :st-msg="st[0]" :st-act="st[1]" :st-sub="st[2]" @retry="retryRss(d, w.id)">
    <div class="in u-col u-g10">
      <div class="u-flex u-ac u-g8 u-wrap">
        <svg class="i u-a2 rss-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M5 5a14 14 0 0 1 14 14M5 11a8 8 0 0 1 8 8M5.5 18.5h.1" /></svg>
        <button v-for="(f, i) in v.feeds" :key="f.name" class="chip" :class="f.cls" :aria-pressed="f.on" @click="setRssFeed(d, w.id, i)">{{ f.name }}</button>
      </div>
      <div class="scr u-f1 u-minh0 u-flex u-col u-g6">
        <div v-for="(n, i) in v.items" :key="i" class="u-flex u-ab u-g12 u-mh40 rss-item"><span class="u-ell u-f1 u-minw0 u-fs-l">{{ n.t }}</span><span class="cap num">{{ n.m }}</span></div>
      </div>
    </div>
  </WidgetFrame>
</template>

<style scoped>
.in { padding: 16px; }
.rss-icon { margin-right: 2px; }
.rss-item { padding: 0 4px; }
</style>
