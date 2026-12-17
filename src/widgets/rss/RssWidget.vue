<script setup lang="ts">
/**
 * RSS (rss) — 3×3, net: data. フィードの切替チップ＋選んだフィードの行（行の領域だけを縦に送る）.
 * Prototype: Main.dc.html section data-w="rss" (markup 1021–1039), values `renderVals()` `feeds` `feedItems`.
 *
 * - 設定「データ」（P4d、docs/lgd/p4.md）: 見本（既定。未接続の点。`status.ts`）・中継（購読するフィードを同梱の中継から、`feed.ts`）。
 * - 取得・更新は表示中だけ。5つの状態は共通の枠の覆い（`stateClass`）。選んでいるフィードは記録（`data.ts`）に名前で保存する
 *   （利用者の決定 2026-12-04 U4。プロトタイプは保存しない）。
 * - 中継から取った行は押すと記事を新しいタブで開く（利用者の決定 2026-12-17。http・https だけ、送り元を送らない）。見本の行は
 *   今までどおり押せない.
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { stateClass, stateText } from '../weather/weather';
import { rssView, type Feed } from './rss';
import { RSS_KEY, retryRss, rssFeedOf, rssSource, setRssFeed } from './status';
import { feedFailText, useRss, whyText } from './feed';
import { agoText } from './xml';
import { BY_MINUTE, useShownBy } from '../shared/time';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const feed = useRss(d, w.id);
// 見本は中継から取っている間は何もしない（キーが空）.
const sample = rssSource.use(d, w.id, () => (feed.live.value ? '' : RSS_KEY));
/** 失敗の「最終更新」と、取った行の経過は分の単位（毎秒描き直さない、#30）. */
const minute = useShownBy(d, w.id, BY_MINUTE);
type Row = { t: string; m: string; u: string | null };
const liveFeeds = computed<(Feed & { rows: Row[]; fail: string })[]>(() => {
  const now = minute.value;
  return (feed.feeds.value ?? []).map(f => {
    const rows = f.items.map(i => ({ t: i.t, m: agoText(i.at, now), u: i.u }));
    return { name: f.name, items: rows, rows, fail: f.fail ? feedFailText(f.fail) : '' };
  });
});
const sel = computed(() => rssFeedOf(d, w.id));
const v = computed(() => rssView(feed.live.value ? liveFeeds.value : sample.val, sel.value));
const cur = computed(() => (feed.live.value ? liveFeeds.value[v.value.feeds.findIndex(f => f.on)] : undefined));
const st = computed(() => (feed.live.value ? feed.state.value : sample.st));
const stc = computed(() => stateClass(st.value));
const msg = computed(() => {
  if (!feed.live.value) return stateText(sample.st, sample.st === 'err' ? minute.value : 0);
  const why = feed.why.value;
  if (why && (st.value === 'err' || st.value === 'empty')) return whyText(why, location.origin);
  if (st.value === 'empty') return ['記事はありません', '', ''] as const;
  return stateText(st.value, 0, feed.last.value);
});
const openSettings = (): void => { Object.assign(d.ui, { edit: true, sel: w.id, panel: 'widget', big: null }); };
const retry = (): void => {
  if (!feed.live.value) { retryRss(d, w.id); return; }
  const why = feed.why.value;
  if (why === 'norelay' || why === 'relayurl' || why === 'nosubs' || why === 'origin') openSettings();
  else feed.retry();
};
</script>

<template>
  <WidgetFrame heading="RSS ピッカー" :state-class="stc" :st-msg="msg[0]" :st-act="msg[1]" :st-sub="msg[2]" :connected="feed.live.value" :kept="!feed.live.value || !!feed.feeds.value" @retry="retry">
    <div class="in u-col u-g10">
      <div class="u-flex u-ac u-g8 u-wrap">
        <svg class="i u-a2 rss-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M5 5a14 14 0 0 1 14 14M5 11a8 8 0 0 1 8 8M5.5 18.5h.1" /></svg>
        <button v-for="(f, i) in v.feeds" :key="f.name" class="chip" :class="f.cls" :aria-pressed="f.on" @click="setRssFeed(d, w.id, i)">{{ f.name }}</button>
      </div>
      <div class="scr u-f1 u-minh0 u-flex u-col u-g6">
        <template v-if="cur">
          <p v-if="cur.fail" class="cap rss-item">{{ cur.fail }}</p>
          <p v-else-if="!cur.rows.length" class="cap rss-item">記事はありません</p>
          <template v-for="(n, i) in cur.rows" :key="i">
            <a v-if="n.u" class="u-flex u-ab u-g12 u-mh40 rss-item rss-link" :href="n.u" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer"><span class="u-ell u-f1 u-minw0 u-fs-l">{{ n.t }}</span><span class="cap num">{{ n.m }}</span></a>
            <div v-else class="u-flex u-ab u-g12 u-mh40 rss-item"><span class="u-ell u-f1 u-minw0 u-fs-l">{{ n.t }}</span><span class="cap num">{{ n.m }}</span></div>
          </template>
        </template>
        <template v-else>
          <div v-for="(n, i) in v.items" :key="i" class="u-flex u-ab u-g12 u-mh40 rss-item"><span class="u-ell u-f1 u-minw0 u-fs-l">{{ n.t }}</span><span class="cap num">{{ n.m }}</span></div>
        </template>
      </div>
    </div>
  </WidgetFrame>
</template>

<style scoped>
.in { padding: 16px; }
.rss-icon { margin-right: 2px; }
.rss-item { padding: 0 4px; }
p.rss-item { margin: 0; }
.rss-link { color: inherit; text-decoration: none; }
.rss-link:hover .u-fs-l { text-decoration: underline; }
</style>
