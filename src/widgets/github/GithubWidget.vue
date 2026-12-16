<script setup lang="ts">
/**
 * GitHub PR (github) — 3×2, net: data. 状態アイコン付きの行（番号・題名・状態）.
 * Prototype: Main.dc.html section data-w="github" (markup 996–1006; the 4 rows are written in the markup).
 *
 * - 設定「データ」（P4c、docs/lgd/p4.md）: 見本（既定。未接続の点。`status.ts`）・GitHub（設定のリポジトリの PR、`feed.ts`）。
 * - 取得・更新は表示中だけ。5つの状態は共通の枠の覆い（`stateClass`）。記録は持たない。
 * - GitHub のときは、縦の大きさに入る数（1マスに2行）だけ出す.
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { stateClass, stateText } from '../weather/weather';
import { prRows } from './github';
import { useGithub, whyText } from './feed';
import { GITHUB_KEY, githubSource, retryGithub } from './status';
import { githubToken } from './token';
import { BY_MINUTE, useShownBy } from '../shared/time';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const feed = useGithub(d, w.id);
// 見本は GitHub から取っている間は何もしない（キーが空）.
const sample = githubSource.use(d, w.id, () => (feed.live.value ? '' : GITHUB_KEY));
const fit = computed(() => 2 * (d.layout.value.pos[w.id]?.h ?? w.def.s[1]));
const rows = computed(() => (feed.live.value ? prRows((feed.rows.value ?? []).slice(0, fit.value)) : prRows(sample.val)));
const st = computed(() => (feed.live.value ? feed.state.value : sample.st));
const stc = computed(() => stateClass(st.value));
/** 失敗の「最終更新」は分の単位（毎秒描き直さない、#30）. */
const minute = useShownBy(d, w.id, BY_MINUTE);
const msg = computed(() => {
  if (!feed.live.value) return stateText(sample.st, sample.st === 'err' ? minute.value : 0);
  const why = feed.why.value;
  if (why && st.value === 'err') return whyText(why, feed.resetAt.value, githubToken.has);
  if (st.value === 'empty') return ['プルリクエストはありません', '', ''] as const;
  return stateText(st.value, 0, feed.last.value);
});
const openSettings = (): void => { Object.assign(d.ui, { edit: true, sel: w.id, panel: 'widget', big: null }); };
const retry = (): void => {
  if (!feed.live.value) { retryGithub(d, w.id); return; }
  const why = feed.why.value;
  if (why === 'repo' || why === 'auth' || why === 'notfound') openSettings();
  else feed.retry();
};
</script>

<template>
  <WidgetFrame heading="GitHub プルリクエスト" :state-class="stc" :st-msg="msg[0]" :st-act="msg[1]" :st-sub="msg[2]" :connected="feed.live.value" :kept="!feed.live.value || !!feed.rows.value" @retry="retry">
    <div class="in u-col u-jc u-g2">
      <div v-for="r in rows" :key="r.key" class="row"><svg class="i" :class="r.icon.cls" role="img" :aria-label="r.st" viewBox="0 0 24 24"><circle v-for="(c, i) in r.icon.circles" :key="i" :cx="c[0]" :cy="c[1]" r="2" /><path :d="r.icon.d" /></svg><span class="mut num u-fs-s">{{ r.num }}</span><span class="tt">{{ r.t }}</span><span class="cap">{{ r.st }}</span></div>
    </div>
  </WidgetFrame>
</template>

<style scoped>
.gh-draft { stroke-dasharray: 2.5 2.5; }
.in { padding-inline: 18px; }
</style>
