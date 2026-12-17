<script setup lang="ts">
/**
 * 購読するフィードの欄（P4d、ウィジェットの設定で「データ」が中継のとき）. 1行に1つ（名前・URL）、「フィードを追加」で行を足す
 * （利用者の決定 2026-12-17。数は仮に10まで）。記録の `subs`（`data.ts`）に書く。URL の誤りは欄を離れたあとに出す.
 */
import { computed, nextTick, reactive } from 'vue';
import { useDash } from '../../app/context';
import { IC } from '../../app/parts/icons';
import Icon from '../../app/parts/LineIcon.vue';
import { addSub, feedUrlOk, patchSub, removeSub, subsOf, SUBS_MAX } from './subs';
import { SUB_NAME_MAX, SUB_URL_MAX } from './data';

const props = defineProps<{ id: string }>();
const d = useDash();
const touched = reactive<Record<number, boolean>>({});
const rows = computed(() => subsOf(d, props.id).map((s, i) => {
  const bad = !!touched[s.id] && s.url.trim() !== '' && !feedUrlOk(s.url);
  return { s, i, bad, fid: 'ff-' + props.id + '-sub-' + String(s.id) };
}));
const full = computed(() => rows.value.length >= SUBS_MAX);
const val = (e: Event): string => (e.target as HTMLInputElement).value;
async function add(): Promise<void> {
  const nid = addSub(d, props.id);
  if (nid === null) return;
  await nextTick();
  document.getElementById('ff-' + props.id + '-sub-' + String(nid) + '-u')?.focus();
}
</script>

<template>
  <div class="sl">フィード</div>
  <p v-if="!rows.length" class="cap u-m-b6">まだありません。「フィードを追加」で RSS・Atom の URL を入れます。</p>
  <div v-for="r in rows" :key="r.s.id" class="fd-row" role="group" :aria-label="'フィード ' + String(r.i + 1)">
    <div class="itr">
      <input :id="r.fid + '-n'" class="inp fd-name" aria-label="名前" placeholder="名前（空ならサイト名）" :maxlength="SUB_NAME_MAX" :value="r.s.name" @input="patchSub(d, id, r.s.id, { name: val($event) })" @keydown.stop>
      <button class="nb" aria-label="このフィードを削除" @click="removeSub(d, id, r.s.id)"><Icon :d="IC.close" :size="16" /></button>
    </div>
    <div class="itr u-mt4">
      <input :id="r.fid + '-u'" class="inp" :class="r.bad ? 'err' : ''" type="url" inputmode="url" aria-label="フィードの URL" placeholder="https://example.com/feed.xml" :maxlength="SUB_URL_MAX" :aria-invalid="r.bad ? 'true' : 'false'" :aria-describedby="r.bad ? r.fid + '-e' : undefined" :value="r.s.url" @input="patchSub(d, id, r.s.id, { url: val($event) })" @blur="touched[r.s.id] = true" @keydown.stop>
    </div>
    <span v-if="r.bad" :id="r.fid + '-e'" class="ferr u-mt4">http・https のフィードの URL を入れてください</span>
  </div>
  <button class="chip u-w100 u-mt8" :disabled="full" @click="add"><Icon :d="IC.plus" :size="18" />フィードを追加</button>
  <p class="cap u-mt4">名前は切替に出ます。フィードの URL は中継に送り、中継がフィードを取ります。{{ full ? '購読できるのは' + String(SUBS_MAX) + '件までです。' : '' }}</p>
</template>

<style scoped>
.fd-row + .fd-row { margin-top: 10px; }
</style>
